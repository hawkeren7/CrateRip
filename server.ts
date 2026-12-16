import { ZipArchive } from 'archiver';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import {
  buildContentDispositionHeader,
  sanitizeFilename,
} from './src/utils/audio.ts';
import { stripControlChars } from './src/utils/spotify.ts';
import {
  createDownloadJob,
  fetchSpotifyPlaylist,
  fetchVerifiedPreviewResponse,
  getJobRecord,
  getTrackedFile,
  resolveTrackPlaybackStream,
  searchMusicCatalog,
  startJobCleanupTimer,
} from './server/audioPipeline.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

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

async function startServer() {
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

  app.get('/api/search', searchLimiter, async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const tracks = await searchMusicCatalog(q);
      res.json({ tracks });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to search music catalog.';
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

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CrateRip server running on http://localhost:${PORT}`);
  });
}

void startServer();
