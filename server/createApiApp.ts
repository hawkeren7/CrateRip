import { ZipArchive } from 'archiver';
import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import {
  buildContentDispositionHeader,
  sanitizeFilename,
} from '../src/utils/audio.ts';
import { stripControlChars } from '../src/utils/spotify.ts';
import {
  createDownloadJob,
  fetchRecommendedTracks,
  fetchSongRadioTracks,
  fetchSpotifyPlaylist,
  fetchVerifiedPreviewResponse,
  getJobRecord,
  getTrackedFile,
  resolveTrackPlaybackStream,
  searchMusicCatalog,
  startJobCleanupTimer,
} from './audioPipeline.ts';

function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  const cleanup = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of hits.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) hits.delete(ip);
      else hits.set(ip, fresh);
    }
  }, Math.max(60000, windowMs));
  cleanup.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) ?? []).filter((t) => t > cutoff);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: 'Rate limit reached. Please wait a moment before trying again.',
      });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

export function createApiApp(options?: {
  winExePath?: string | null;
  androidApkPath?: string | null;
}) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '512kb' }));

  // Baseline security headers (preserving iframe preview compatibility)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    next();
  });

  startJobCleanupTimer();

  const fetchLimiter = createRateLimiter(30, 60 * 1000);
  const jobLimiter = createRateLimiter(12, 5 * 60 * 1000);
  const searchLimiter = createRateLimiter(40, 60 * 1000);
  const previewLimiter = createRateLimiter(120, 60 * 1000);
  const streamResolveLimiter = createRateLimiter(80, 60 * 1000);

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const DESKTOP_CHUNK_BYTES = 4 * 1024 * 1024;
  const MAX_DESKTOP_CHUNK_BYTES = 8 * 1024 * 1024;

  app.get('/api/desktop/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const exePath = options?.winExePath;
    const exeExists = Boolean(exePath && fs.existsSync(exePath));
    const exeSize = exeExists && exePath ? fs.statSync(exePath).size : null;

    const apkPath = options?.androidApkPath;
    const apkExists = Boolean(apkPath && fs.existsSync(apkPath));
    const apkSize = apkExists && apkPath ? fs.statSync(apkPath).size : null;

    res.json({
      available: exeExists,
      filename: 'CrateRip-win-x64.exe',
      sizeBytes: exeSize,
      chunkSizeBytes: DESKTOP_CHUNK_BYTES,
      androidApk: {
        available: apkExists,
        filename: 'CrateRip-android.apk',
        sizeBytes: apkSize,
      },
    });
  });

  app.get('/api/desktop/android-apk', async (_req, res) => {
    const apkPath = options?.androidApkPath;
    if (!apkPath || !fs.existsSync(apkPath)) {
      res.status(404).json({ error: 'Android APK build not found.' });
      return;
    }

    try {
      const apkBuf = await fs.promises.readFile(apkPath);
      const sha256 = crypto.createHash('sha256').update(apkBuf).digest('hex');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader(
        'Content-Disposition',
        buildContentDispositionHeader('CrateRip-android.apk'),
      );
      res.setHeader('Content-Length', String(apkBuf.byteLength));
      res.setHeader('X-File-Sha256', sha256);
      res.status(200).end(apkBuf);
    } catch {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to read Android APK file.' });
      } else {
        res.end();
      }
    }
  });

  app.get('/api/desktop/win-exe', async (req, res) => {
    const exePath = options?.winExePath;
    if (!exePath || !fs.existsSync(exePath)) {
      res.status(404).json({ error: 'Windows executable build not found.' });
      return;
    }

    const stat = fs.statSync(exePath);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Accept-Ranges', 'bytes');

    // Explicit chunked transfer (?offset=...&length=...) stays well below proxy 32 MiB caps
    if (req.query.offset !== undefined) {
      const rawOffset = Number(req.query.offset);
      const rawLength =
        req.query.length !== undefined
          ? Number(req.query.length)
          : DESKTOP_CHUNK_BYTES;

      if (
        !Number.isInteger(rawOffset) ||
        rawOffset < 0 ||
        rawOffset >= stat.size ||
        !Number.isInteger(rawLength) ||
        rawLength <= 0
      ) {
        res.status(400).json({ error: 'Invalid chunk offset or length.' });
        return;
      }

      const safeLength = Math.min(
        rawLength,
        MAX_DESKTOP_CHUNK_BYTES,
        stat.size - rawOffset,
      );

      let handle: fs.promises.FileHandle | null = null;
      try {
        handle = await fs.promises.open(exePath, 'r');
        const chunkBuf = Buffer.allocUnsafe(safeLength);
        let bytesReadTotal = 0;
        while (bytesReadTotal < safeLength) {
          const { bytesRead } = await handle.read(
            chunkBuf,
            bytesReadTotal,
            safeLength - bytesReadTotal,
            rawOffset + bytesReadTotal,
          );
          if (bytesRead === 0) break;
          bytesReadTotal += bytesRead;
        }
        const finalBuf =
          bytesReadTotal === safeLength
            ? chunkBuf
            : chunkBuf.subarray(0, bytesReadTotal);
        const sha256 = crypto
          .createHash('sha256')
          .update(finalBuf)
          .digest('hex');

        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', String(finalBuf.byteLength));
        res.setHeader('X-Total-Size', String(stat.size));
        res.setHeader('X-Chunk-Offset', String(rawOffset));
        res.setHeader('X-Chunk-Length', String(finalBuf.byteLength));
        res.setHeader('X-Chunk-Sha256', sha256);
        res.status(200).end(finalBuf);
      } catch {
        if (!res.headersSent) {
          res.status(500).json({ error: 'Failed to read Windows executable chunk.' });
        } else {
          res.end();
        }
      } finally {
        await handle?.close().catch(() => {});
      }
      return;
    }

    res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
    res.setHeader(
      'Content-Disposition',
      buildContentDispositionHeader('CrateRip-win-x64.exe'),
    );

    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (match) {
        const start = Number(match[1]);
        const end = match[2]
          ? Math.min(Number(match[2]), stat.size - 1)
          : stat.size - 1;
        if (start >= 0 && start <= end && end < stat.size) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          const stream = fs.createReadStream(exePath, { start, end });
          stream.on('error', () => res.end());
          res.on('close', () => stream.destroy());
          stream.pipe(res);
          return;
        }
      }
    }

    res.setHeader('Content-Length', String(stat.size));
    const stream = fs.createReadStream(exePath);
    stream.on('error', () => res.end());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  });

  app.get('/api/search', searchLimiter, async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const rawLimit =
        typeof req.query.limit === 'string' ? Number(req.query.limit) : 25;
      const tracks = await searchMusicCatalog(q, rawLimit);
      res.json({ tracks });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to search music catalog.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/recommendations', searchLimiter, async (req, res) => {
    try {
      const body = req.body as {
        queries?: unknown;
        excludeIds?: unknown;
        limit?: unknown;
      };
      const queries = Array.isArray(body?.queries)
        ? body.queries.filter((q): q is string => typeof q === 'string')
        : [];
      const excludeIds = Array.isArray(body?.excludeIds)
        ? body.excludeIds.filter((id): id is string => typeof id === 'string')
        : [];
      const limit = typeof body?.limit === 'number' ? body.limit : 12;

      const result = await fetchRecommendedTracks({
        queries,
        excludeIds,
        limit,
      });
      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to load song recommendations.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/song-radio', searchLimiter, async (req, res) => {
    try {
      const body = req.body as {
        title?: unknown;
        artist?: unknown;
        album?: unknown;
        durationMs?: unknown;
        excludeIds?: unknown;
        variation?: unknown;
        limit?: unknown;
      };
      const result = await fetchSongRadioTracks({
        title: typeof body?.title === 'string' ? body.title : '',
        artist: typeof body?.artist === 'string' ? body.artist : '',
        album: typeof body?.album === 'string' ? body.album : undefined,
        durationMs: typeof body?.durationMs === 'number' ? body.durationMs : 0,
        excludeIds: Array.isArray(body?.excludeIds)
          ? body.excludeIds.filter((id): id is string => typeof id === 'string')
          : [],
        variation: typeof body?.variation === 'number' ? body.variation : 0,
        limit: typeof body?.limit === 'number' ? body.limit : 20,
      });
      res.json(result);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to build Song Radio right now.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/tracks/resolve-stream', streamResolveLimiter, async (req, res) => {
    try {
      const body = req.body as {
        title?: unknown;
        artist?: unknown;
        durationMs?: unknown;
        audioPreviewUrl?: unknown;
      };
      const title = typeof body.title === 'string' ? body.title : '';
      const artist = typeof body.artist === 'string' ? body.artist : '';
      if (!title.trim() || !artist.trim()) {
        res.status(400).json({ error: 'Track title and artist are required.' });
        return;
      }
      const stream = await resolveTrackPlaybackStream({
        title,
        artist,
        durationMs: typeof body.durationMs === 'number' ? body.durationMs : 0,
        audioPreviewUrl:
          typeof body.audioPreviewUrl === 'string' ? body.audioPreviewUrl : null,
      });
      res.json({ stream });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to resolve full song stream.';
      res.status(404).json({ error: message });
    }
  });

  app.post('/api/playlist/fetch', fetchLimiter, async (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url : '';
      const playlist = await fetchSpotifyPlaylist(url);
      res.json({ playlist });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load Spotify playlist.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/stream/preview', previewLimiter, async (req, res) => {
    try {
      const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
      const rangeHeader =
        typeof req.headers.range === 'string' ? req.headers.range : undefined;
      const upstream = await fetchVerifiedPreviewResponse(rawUrl, rangeHeader);

      if (!upstream.ok && upstream.status !== 206) {
        res.status(502).json({ error: 'Preview stream unavailable.' });
        return;
      }

      const rawType = (upstream.headers.get('content-type') || 'audio/mpeg')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (
        !rawType.startsWith('audio/') &&
        rawType !== 'application/octet-stream' &&
        rawType !== 'video/mp4'
      ) {
        res.status(502).json({ error: 'Upstream returned unexpected content type.' });
        return;
      }

      res.status(upstream.status);
      res.setHeader('Content-Type', rawType);
      res.setHeader('Accept-Ranges', 'bytes');
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (!upstream.body) {
        res.status(502).end();
        return;
      }

      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('stream/web').ReadableStream,
      );
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      res.on('close', () => nodeStream.destroy());
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(400).json({ error: 'Invalid or unavailable audio stream.' });
      }
    }
  });

  app.post('/api/jobs', jobLimiter, async (req, res) => {
    try {
      const body = req.body as {
        playlistTitle?: unknown;
        tracks?: unknown;
        formatId?: unknown;
        sourceMode?: unknown;
        embedCover?: unknown;
        cookiesTxt?: unknown;
      };

      const job = await createDownloadJob({
        playlistTitle:
          typeof body.playlistTitle === 'string'
            ? body.playlistTitle
            : 'Spotify Playlist',
        tracks: Array.isArray(body.tracks) ? body.tracks : [],
        formatId: body.formatId ?? 'mp3_320',
        sourceMode: body.sourceMode ?? 'auto',
        embedCover: body.embedCover !== false,
        cookiesTxt: typeof body.cookiesTxt === 'string' ? body.cookiesTxt : null,
      });

      res.status(201).json({ job });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not start download job.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/jobs/:jobId', (req, res) => {
    const record = getJobRecord(req.params.jobId);
    if (!record) {
      res.status(404).json({ error: 'Download job not found or expired.' });
      return;
    }
    res.json({ job: record.state });
  });

  app.get('/api/jobs/:jobId/tracks/:trackId/file', (req, res) => {
    const fileInfo = getTrackedFile(req.params.jobId, req.params.trackId);
    if (!fileInfo || !fs.existsSync(fileInfo.filePath)) {
      res.status(404).json({ error: 'Audio file not ready or expired.' });
      return;
    }

    const asDownload = req.query.download === '1';
    const stat = fs.statSync(fileInfo.filePath);
    res.setHeader('Content-Type', fileInfo.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');

    if (asDownload) {
      res.setHeader(
        'Content-Disposition',
        buildContentDispositionHeader(fileInfo.filename),
      );
    }

    const range = req.headers.range;
    if (range && !asDownload) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (match) {
        const start = Number(match[1]);
        const end = match[2]
          ? Math.min(Number(match[2]), stat.size - 1)
          : stat.size - 1;
        if (start >= 0 && start <= end && end < stat.size) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          const stream = fs.createReadStream(fileInfo.filePath, { start, end });
          stream.on('error', () => res.end());
          res.on('close', () => stream.destroy());
          stream.pipe(res);
          return;
        }
      }
    }

    res.setHeader('Content-Length', String(stat.size));
    const stream = fs.createReadStream(fileInfo.filePath);
    stream.on('error', () => res.end());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  });

  app.get('/api/jobs/:jobId/zip', (req, res) => {
    const record = getJobRecord(req.params.jobId);
    if (!record) {
      res.status(404).json({ error: 'Download job not found or expired.' });
      return;
    }

    const readyTracks = record.state.tracks.filter(
      (t) =>
        t.status === 'ready' &&
        t.outputFilename &&
        record.trackFiles.has(t.trackId),
    );
    if (readyTracks.length === 0) {
      res
        .status(400)
        .json({ error: 'No completed audio tracks ready for ZIP export.' });
      return;
    }

    const zipName = `${sanitizeFilename(record.state.playlistTitle, 60)}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', buildContentDispositionHeader(zipName));

    const archive = new ZipArchive({ zlib: { level: 5 } });
    archive.on('error', () => {
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.end();
      }
    });
    res.on('close', () => {
      if (!res.writableEnded) {
        archive.destroy();
      }
    });
    archive.pipe(res);

    const safePlaylistHeader = stripControlChars(record.state.playlistTitle, 120);
    const m3uLines = ['#EXTM3U', `#PLAYLIST:${safePlaylistHeader}`];

    for (const t of readyTracks) {
      const filePath = record.trackFiles.get(t.trackId);
      if (filePath && t.outputFilename && fs.existsSync(filePath)) {
        archive.file(filePath, { name: t.outputFilename });
        const dur = Math.round(t.probe?.durationSec ?? 30);
        const safeArtist = stripControlChars(t.artist, 120);
        const safeTitle = stripControlChars(t.title, 120);
        m3uLines.push(`#EXTINF:${dur},${safeArtist} - ${safeTitle}`);
        m3uLines.push(t.outputFilename);
      }
    }

    archive.append(m3uLines.join('\n') + '\n', { name: 'playlist.m3u' });
    void archive.finalize();
  });

  return app;
}
