import type {
  DownloadJobState,
  PlaylistMetadata,
  ResolvedStreamResponse,
  TrackDownloadState,
  TrackItem,
} from '../src/types/playlist.ts';
import {
  buildTrackOutputFilename,
  extractYouTubeMusicCandidates,
  isCleanStudioVariantMatch,
  pickBestFullTrackCandidate,
} from '../src/utils/audio.ts';
import {
  buildRadioStationSubtitle,
  buildSongRadioQueries,
  dedupeAndFilterRecommendations,
  extractYouTubeMusicRadioTracks,
  pickBestDeezerArtist,
  roundRobinMergeTracks,
  trackDedupKey,
  type DeezerArtistCandidate,
} from '../src/utils/recommendations.ts';
import {
  extractPlaylistFromEmbedHtml,
  parseSpotifyUrl,
  stripControlChars,
  validateSpotifyCdnUrl,
  validateTrustedPreviewAudioUrl,
} from '../src/utils/spotify.ts';

interface NativeHttpResult {
  ok: boolean;
  status: number;
  body: string;
  error?: string;
}

interface CrateRipNativeBridge {
  httpRequest(
    method: string,
    url: string,
    headersJson: string,
    body: string,
  ): string;
  downloadFile(url: string, filename: string, mimeType: string): void;
}

declare global {
  interface Window {
    CrateRipNative?: CrateRipNativeBridge;
  }
}

const native = window.CrateRipNative;
const originalFetch = window.fetch.bind(window);
const searchCache = new Map<string, { at: number; tracks: TrackItem[] }>();
const playlistCache = new Map<string, { at: number; data: PlaylistMetadata }>();
const radioCache = new Map<string, { at: number; tracks: TrackItem[]; source: string }>();
const androidJobs = new Map<string, DownloadJobState>();

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function nativeFetch(
  url: string,
  opts?: { method?: string; headers?: Record<string, string>; body?: string },
): NativeHttpResult {
  if (!native) {
    return { ok: false, status: 0, body: '', error: 'Native bridge unavailable' };
  }
  try {
    const raw = native.httpRequest(
      opts?.method || 'GET',
      url,
      JSON.stringify(opts?.headers || {}),
      opts?.body || '',
    );
    return JSON.parse(raw) as NativeHttpResult;
  } catch (err) {
    return {
      ok: false,
      status: 0,
      body: '',
      error: err instanceof Error ? err.message : 'Native request failed',
    };
  }
}

function normalizeMatchTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

async function searchItunes(rawQuery: string, limit = 25): Promise<TrackItem[]> {
  const q = stripControlChars(rawQuery, 100);
  if (q.length < 2) {
    throw new Error('Enter at least 2 characters to search songs or artists.');
  }
  const safeLimit = Math.max(1, Math.min(25, Math.floor(Number(limit) || 25)));
  const cacheKey = q.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
    return cached.tracks.slice(0, safeLimit);
  }

  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    q,
  )}&entity=song&media=music&limit=25`;
  const res = nativeFetch(url);
  if (!res.ok) {
    throw new Error('Catalog search is temporarily unavailable. Check your internet connection.');
  }

  const json = JSON.parse(res.body) as {
    results?: Array<{
      trackId?: number;
      trackName?: string;
      artistName?: string;
      collectionName?: string;
      trackTimeMillis?: number;
      trackExplicitness?: string;
      artworkUrl100?: string;
      previewUrl?: string;
    }>;
  };

  const tracks: TrackItem[] = (json.results ?? [])
    .filter((r) => r.trackId && r.trackName && r.artistName)
    .map((r, idx) => {
      const rawArt = r.artworkUrl100
        ? r.artworkUrl100.replace('/100x100bb.', '/600x600bb.')
        : null;
      return {
        id: `it_${r.trackId}`,
        uri: `itunes:track:${r.trackId}`,
        trackNumber: idx + 1,
        title: stripControlChars(r.trackName || `Track ${idx + 1}`, 180),
        artist: stripControlChars(r.artistName || 'Unknown Artist', 180),
        album: stripControlChars(r.collectionName || 'Single', 180),
        durationMs: typeof r.trackTimeMillis === 'number' ? r.trackTimeMillis : 0,
        explicit: r.trackExplicitness === 'explicit',
        coverArtUrl: validateSpotifyCdnUrl(rawArt),
        audioPreviewUrl: validateTrustedPreviewAudioUrl(r.previewUrl),
      };
    });

  searchCache.set(cacheKey, { at: Date.now(), tracks });
  return tracks.slice(0, safeLimit);
}

async function fetchPlaylist(rawUrl: string): Promise<PlaylistMetadata> {
  const target = parseSpotifyUrl(rawUrl);
  const key = `${target.type}:${target.id}`;
  const cached = playlistCache.get(key);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
    return cached.data;
  }

  const res = nativeFetch(target.embedUrl, {
    headers: {
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  if (!res.ok) {
    if (res.status === 404) {
      throw new Error('Spotify playlist not found. Ensure the link is public.');
    }
    throw new Error(`Could not reach Spotify (HTTP ${res.status}).`);
  }

  const metadata = extractPlaylistFromEmbedHtml(res.body, target.type, target.id);

  // Enrich first 12 tracks with oEmbed covers asynchronously
  for (const track of metadata.tracks.slice(0, 12)) {
    if (!track.coverArtUrl && /^[A-Za-z0-9]{22}$/.test(track.id)) {
      const oembed = nativeFetch(
        `https://open.spotify.com/oembed?url=${encodeURIComponent(
          `https://open.spotify.com/track/${track.id}`,
        )}`,
      );
      if (oembed.ok) {
        try {
          const j = JSON.parse(oembed.body) as { thumbnail_url?: string };
          const safe = validateSpotifyCdnUrl(j.thumbnail_url);
          if (safe) track.coverArtUrl = safe;
        } catch {
          // Ignore individual cover lookup failure
        }
      }
    }
    if (!track.coverArtUrl && metadata.coverArtUrl) {
      track.coverArtUrl = metadata.coverArtUrl;
    }
  }
  for (const track of metadata.tracks) {
    if (!track.coverArtUrl && metadata.coverArtUrl) {
      track.coverArtUrl = metadata.coverArtUrl;
    }
  }

  playlistCache.set(key, { at: Date.now(), data: metadata });
  return metadata;
}

function findJioSaavnFullTrack(
  artist: string,
  title: string,
  expectedDurationMs = 0,
): { url: string; durationSec: number } | null {
  try {
    const primaryArtist = artist.split(',')[0]?.trim() || artist;
    const query = `${primaryArtist} ${title}`.trim();
    const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&q=${encodeURIComponent(
      query,
    )}`;
    const res = nativeFetch(searchUrl);
    if (!res.ok) return null;

    const json = JSON.parse(res.body) as {
      results?: Array<{
        song?: string;
        primary_artists?: string;
        duration?: string;
        encrypted_media_url?: string;
      }>;
    };

    const expectedTitleTokens = normalizeMatchTokens(title);
    const expectedArtistTokens = normalizeMatchTokens(primaryArtist);
    if (expectedTitleTokens.length === 0 || expectedArtistTokens.length === 0) {
      return null;
    }

    const mapped = (json.results ?? [])
      .filter((r) => Boolean(r.song && r.primary_artists && r.encrypted_media_url))
      .map((r) => ({
        raw: r,
        title: r.song || '',
        artistLine: r.primary_artists || '',
        durationSec: Number(r.duration) || 0,
      }))
      .filter((c) => {
        if (c.durationSec < 45) return false;
        if (!isCleanStudioVariantMatch(c.title, title)) return false;
        const ct = c.title.toLowerCase();
        const ca = c.artistLine.toLowerCase();
        return (
          expectedTitleTokens.every((t) => ct.includes(t)) &&
          expectedArtistTokens.some((t) => ca.includes(t))
        );
      });

    const picked = pickBestFullTrackCandidate(
      mapped,
      artist,
      title,
      expectedDurationMs,
    );
    if (!picked?.raw.encrypted_media_url) return null;

    const authApi = `https://www.jiosaavn.com/api.php?__call=song.generateAuthToken&url=${encodeURIComponent(
      picked.raw.encrypted_media_url,
    )}&bitrate=320&api_version=4&_format=json&ctx=web6dot0&_marker=0`;
    const authRes = nativeFetch(authApi);
    if (!authRes.ok) return null;

    const authJson = JSON.parse(authRes.body) as { auth_url?: string };
    const rewrittenUrl = authJson.auth_url?.replace(
      'https://web.saavncdn.com/',
      'https://aac.saavncdn.com/',
    );
    const safeUrl = validateTrustedPreviewAudioUrl(rewrittenUrl);
    if (!safeUrl) return null;

    return { url: safeUrl, durationSec: picked.durationSec };
  } catch {
    return null;
  }
}

function searchYouTubeMusic(
  artist: string,
  title: string,
  expectedDurationMs = 0,
) {
  try {
    const primaryArtist = artist.split(',')[0]?.trim() || artist;
    const query = `${primaryArtist} ${title}`.trim();
    const res = nativeFetch(
      'https://music.youtube.com/youtubei/v1/search?prettyPrint=false',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20241120.01.00',
            },
          },
          query,
          params: 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D',
        }),
      },
    );
    if (!res.ok) return [];
    const json = JSON.parse(res.body) as unknown;
    const raw = extractYouTubeMusicCandidates(json).slice(0, 8);
    const best = pickBestFullTrackCandidate(raw, artist, title, expectedDurationMs);
    return best
      ? [best, ...raw.filter((c) => c.videoId !== best.videoId)].slice(0, 4)
      : raw.slice(0, 4);
  } catch {
    return [];
  }
}

function findAudiusFullTrackUrl(artist: string, title: string): string | null {
  try {
    const primaryArtist = artist.split(',')[0]?.trim() || artist;
    const query = `${primaryArtist} ${title}`.trim();
    const res = nativeFetch(
      `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(
        query,
      )}&app_name=CrateRip`,
    );
    if (!res.ok) return null;
    const json = JSON.parse(res.body) as {
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        user?: { name?: string };
      }>;
    };
    const expectedTitleTokens = normalizeMatchTokens(title);
    const expectedArtistTokens = normalizeMatchTokens(primaryArtist);
    const match = (json.data ?? []).find((c) => {
      if (!c.id || !c.title || !c.user?.name || (c.duration ?? 0) < 45) return false;
      const ct = c.title.toLowerCase();
      const ca = c.user.name.toLowerCase();
      return (
        expectedTitleTokens.every((t) => ct.includes(t)) &&
        expectedArtistTokens.some((t) => ca.includes(t))
      );
    });
    if (!match?.id) return null;
    return `https://api.audius.co/v1/tracks/${encodeURIComponent(
      match.id,
    )}/stream?app_name=CrateRip`;
  } catch {
    return null;
  }
}

async function resolveStream(params: {
  title: string;
  artist: string;
  durationMs: number;
  audioPreviewUrl: string | null;
}): Promise<ResolvedStreamResponse> {
  const title = stripControlChars(params.title, 180);
  const artist = stripControlChars(params.artist, 180);
  const durationMs = Number.isFinite(params.durationMs) ? params.durationMs : 0;
  const safePreview = validateTrustedPreviewAudioUrl(params.audioPreviewUrl);
  const fallbackPreviewUrl = safePreview
    ? `/api/stream/preview?url=${encodeURIComponent(safePreview)}`
    : null;

  const saavn = findJioSaavnFullTrack(artist, title, durationMs);
  if (saavn) {
    return {
      mode: 'audio',
      streamUrl: `/api/stream/preview?url=${encodeURIComponent(saavn.url)}`,
      videoId: null,
      sourceLabel: 'Full Song · 320 kbps AAC',
      durationSec: saavn.durationSec,
      fallbackPreviewUrl,
    };
  }

  const ytm = searchYouTubeMusic(artist, title, durationMs);
  if (ytm.length > 0) {
    return {
      mode: 'youtube',
      streamUrl: null,
      videoId: ytm[0].videoId,
      videoIds: ytm.map((c) => c.videoId),
      sourceLabel: 'Full Song · YouTube Music',
      durationSec: ytm[0].durationSec,
      fallbackPreviewUrl,
    };
  }

  if (fallbackPreviewUrl) {
    return {
      mode: 'audio',
      streamUrl: fallbackPreviewUrl,
      videoId: null,
      sourceLabel: '30s Preview',
      durationSec: 30,
      fallbackPreviewUrl,
    };
  }

  throw new Error('No streamable full song or preview found for this track.');
}

async function handleApiRequest(url: URL, init?: RequestInit): Promise<Response> {
  const pathname = url.pathname;
  const method = (init?.method || 'GET').toUpperCase();

  try {
    if (pathname === '/api/health') {
      return jsonResponse({ status: 'ok', runtime: 'android-standalone' });
    }

    if (pathname === '/api/desktop/status') {
      return jsonResponse({
        available: false,
        filename: 'CrateRip-win-x64.exe',
        sizeBytes: null,
        chunkSizeBytes: 4 * 1024 * 1024,
        androidApk: { available: false, filename: 'CrateRip-android.apk', sizeBytes: null },
      });
    }

    if (pathname === '/api/search' && method === 'GET') {
      const q = url.searchParams.get('q') || '';
      const limit = Number(url.searchParams.get('limit') || '25');
      const tracks = await searchItunes(q, limit);
      return jsonResponse({ tracks });
    }

    if (pathname === '/api/recommendations' && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}')) as {
        queries?: string[];
        excludeIds?: string[];
        limit?: number;
      };
      const queries = Array.from(
        new Set(
          (body.queries ?? [])
            .map((q) => stripControlChars(String(q || ''), 80))
            .filter((q) => q.length >= 2),
        ),
      ).slice(0, 3);
      if (queries.length === 0) {
        return jsonResponse({ error: 'Provide at least one seed query.' }, 400);
      }
      const groups: TrackItem[][] = [];
      for (const q of queries) {
        try {
          groups.push(await searchItunes(q, 12));
        } catch {
          // Ignore single seed failure
        }
      }
      if (groups.length === 0) {
        return jsonResponse({ error: 'Recommendations unavailable offline.' }, 503);
      }
      const merged = roundRobinMergeTracks(groups);
      const tracks = dedupeAndFilterRecommendations(
        merged,
        new Set(body.excludeIds ?? []),
        new Set<string>(),
        body.limit || 12,
      );
      return jsonResponse({ tracks, usedQueries: queries });
    }

    if (pathname === '/api/song-radio' && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}')) as {
        title?: string;
        artist?: string;
        album?: string;
        durationMs?: number;
        excludeIds?: string[];
        variation?: number;
        limit?: number;
      };
      const title = stripControlChars(String(body.title || ''), 180);
      const artist = stripControlChars(String(body.artist || ''), 180);
      if (!title || !artist) {
        return jsonResponse({ error: 'Track title and artist are required.' }, 400);
      }
      const safeLimit = Math.max(1, Math.min(30, Math.floor(Number(body.limit) || 20)));
      const variation = Math.max(0, Math.floor(Number(body.variation) || 0));
      const durationMs = Number.isFinite(body.durationMs) ? Number(body.durationMs) : 0;
      const excludeIds = new Set(Array.isArray(body.excludeIds) ? body.excludeIds : []);
      const excludeKeys = new Set<string>([trackDedupKey(title, artist)]);
      const cacheKey = `${artist.toLowerCase()}::${title.toLowerCase()}`;

      const cached = radioCache.get(cacheKey);
      if (cached && Date.now() - cached.at < 10 * 60 * 1000 && cached.tracks.length >= 5) {
        const filtered = dedupeAndFilterRecommendations(cached.tracks, excludeIds, excludeKeys, 50);
        const offset = filtered.length > safeLimit ? (variation * 6) % filtered.length : 0;
        const rotated: TrackItem[] = [];
        for (let i = 0; i < Math.min(safeLimit, filtered.length); i++) {
          const t = filtered[(offset + i) % filtered.length];
          rotated.push({ ...t, trackNumber: i + 1 });
        }
        return jsonResponse({
          tracks: rotated,
          subtitle: buildRadioStationSubtitle(rotated, artist),
          source: cached.source,
        });
      }

      // 1. Primary: Real YouTube Music RDAMVM radio mix
      const ytmSeed = searchYouTubeMusic(artist, title, durationMs);
      const seedVideoId = ytmSeed[0]?.videoId;
      if (seedVideoId) {
        const nxtRes = nativeFetch(
          'https://music.youtube.com/youtubei/v1/next?prettyPrint=false',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              context: {
                client: {
                  clientName: 'WEB_REMIX',
                  clientVersion: '1.20241120.01.00',
                },
              },
              videoId: seedVideoId,
              playlistId: `RDAMVM${seedVideoId}`,
              enablePersistentPlaylistPanel: true,
            }),
          },
        );
        if (nxtRes.ok) {
          try {
            const parsed = JSON.parse(nxtRes.body) as unknown;
            const pool = extractYouTubeMusicRadioTracks(parsed);
            const filtered = dedupeAndFilterRecommendations(pool, excludeIds, excludeKeys, 50);
            if (filtered.length >= 6) {
              radioCache.set(cacheKey, {
                at: Date.now(),
                tracks: filtered,
                source: 'youtube_radio',
              });
              const offset = filtered.length > safeLimit ? (variation * 6) % filtered.length : 0;
              const picked: TrackItem[] = [];
              for (let i = 0; i < Math.min(safeLimit, filtered.length); i++) {
                const t = filtered[(offset + i) % filtered.length];
                picked.push({ ...t, trackNumber: i + 1 });
              }
              return jsonResponse({
                tracks: picked,
                subtitle: buildRadioStationSubtitle(picked, artist),
                source: 'youtube_radio',
              });
            }
          } catch {
            // Fall through to Deezer related artists
          }
        }
      }

      // 2. Secondary: Deezer related artists -> iTunes catalog search
      const primary = artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]?.trim() || artist;
      try {
        const dzSearch = nativeFetch(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(primary)}&limit=6`,
        );
        if (dzSearch.ok) {
          const dzJson = JSON.parse(dzSearch.body) as { data?: DeezerArtistCandidate[] };
          const best = pickBestDeezerArtist(dzJson.data ?? [], primary);
          if (best) {
            const relRes = nativeFetch(
              `https://api.deezer.com/artist/${encodeURIComponent(String(best.id))}/related?limit=12`,
            );
            if (relRes.ok) {
              const relJson = JSON.parse(relRes.body) as { data?: Array<{ name?: string }> };
              const relNames = (relJson.data ?? [])
                .map((a) => stripControlChars(a.name || '', 80))
                .filter((n) => n.length >= 2);
              if (relNames.length > 0) {
                const groups: TrackItem[][] = [];
                const start = (variation * 3) % relNames.length;
                for (let i = 0; i < Math.min(4, relNames.length); i++) {
                  try {
                    groups.push(await searchItunes(relNames[(start + i) % relNames.length], 8));
                  } catch {
                    // Skip failed artist lookup
                  }
                }
                if (groups.length > 0) {
                  const merged = roundRobinMergeTracks(groups);
                  const tracks = dedupeAndFilterRecommendations(
                    merged,
                    excludeIds,
                    excludeKeys,
                    safeLimit,
                  );
                  if (tracks.length > 0) {
                    return jsonResponse({
                      tracks,
                      subtitle: buildRadioStationSubtitle(tracks, artist),
                      source: 'deezer_related',
                    });
                  }
                }
              }
            }
          }
        }
      } catch {
        // Fall through to query fallback
      }

      // 3. Fallback: buildSongRadioQueries + iTunes search
      const { queries } = buildSongRadioQueries(
        {
          id: 'seed',
          uri: 'seed',
          trackNumber: 1,
          title,
          artist,
          album: body.album || 'Single',
          durationMs,
          explicit: false,
          coverArtUrl: null,
          audioPreviewUrl: null,
        },
        variation,
      );
      const groups: TrackItem[][] = [];
      for (const q of queries) {
        try {
          groups.push(await searchItunes(q, 10));
        } catch {
          // Skip
        }
      }
      if (groups.length === 0) {
        return jsonResponse({ error: 'Song Radio unavailable offline.' }, 503);
      }
      const tracks = dedupeAndFilterRecommendations(
        roundRobinMergeTracks(groups),
        excludeIds,
        excludeKeys,
        safeLimit,
      );
      return jsonResponse({
        tracks,
        subtitle: buildRadioStationSubtitle(tracks, artist),
        source: 'catalog_fallback',
      });
    }

    if (pathname === '/api/playlist/fetch' && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}')) as { url?: string };
      const playlist = await fetchPlaylist(String(body.url || ''));
      return jsonResponse({ playlist });
    }

    if (pathname === '/api/tracks/resolve-stream' && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}')) as {
        title?: string;
        artist?: string;
        durationMs?: number;
        audioPreviewUrl?: string | null;
      };
      const stream = await resolveStream({
        title: String(body.title || ''),
        artist: String(body.artist || ''),
        durationMs: Number(body.durationMs || 0),
        audioPreviewUrl:
          typeof body.audioPreviewUrl === 'string' ? body.audioPreviewUrl : null,
      });
      return jsonResponse({ stream });
    }

    if (pathname === '/api/jobs' && method === 'POST') {
      const body = JSON.parse(String(init?.body || '{}')) as {
        playlistTitle?: string;
        tracks?: TrackItem[];
        formatId?: string;
        sourceMode?: string;
        embedCover?: boolean;
      };
      const chosen = Array.isArray(body.tracks) ? body.tracks : [];
      if (chosen.length === 0) {
        return jsonResponse({ error: 'Select at least one track.' }, 400);
      }
      const jobId = Array.from({ length: 32 }, () =>
        Math.floor(Math.random() * 16).toString(16),
      ).join('');
      const trackStates: TrackDownloadState[] = chosen.map((t, idx) => ({
        trackId: t.id,
        trackNumber: t.trackNumber || idx + 1,
        title: t.title,
        artist: t.artist,
        album: t.album || body.playlistTitle || 'CrateRip',
        coverArtUrl: t.coverArtUrl,
        status: 'queued',
        sourceUsed: 'none',
        sourceLabel: '',
        outputFilename: null,
        probe: null,
        error: null,
      }));
      const job: DownloadJobState = {
        jobId,
        playlistTitle: body.playlistTitle || 'CrateRip Mix',
        formatId: (body.formatId as DownloadJobState['formatId']) || 'aac_256',
        sourceMode: (body.sourceMode as DownloadJobState['sourceMode']) || 'auto',
        embedCover: Boolean(body.embedCover),
        createdAt: Date.now(),
        status: 'running',
        completedCount: 0,
        failedCount: 0,
        totalCount: trackStates.length,
        tracks: trackStates,
      };
      androidJobs.set(jobId, job);

      // Dispatch native Android DownloadManager downloads asynchronously
      window.setTimeout(() => {
        for (const ts of trackStates) {
          const src = chosen.find((t) => t.id === ts.trackId);
          if (!src) continue;
          const saavn = findJioSaavnFullTrack(src.artist, src.title, src.durationMs);
          const audiusUrl = !saavn
            ? findAudiusFullTrackUrl(src.artist, src.title)
            : null;
          const previewUrl = validateTrustedPreviewAudioUrl(src.audioPreviewUrl);
          const dlUrl = saavn?.url || audiusUrl || previewUrl;
          if (dlUrl && native) {
            const filename = buildTrackOutputFilename(
              ts.trackNumber,
              ts.artist,
              ts.title,
              audiusUrl ? 'mp3' : 'm4a',
            );
            native.downloadFile(dlUrl, filename, audiusUrl ? 'audio/mpeg' : 'audio/mp4');
            ts.status = 'ready';
            ts.sourceUsed = saavn
              ? 'jiosaavn_full'
              : audiusUrl
                ? 'audius_full'
                : 'itunes_preview';
            ts.sourceLabel = saavn
              ? 'Saved Full Song (320 kbps AAC)'
              : audiusUrl
                ? 'Saved Full Song (Audius MP3)'
                : 'Saved 30s Preview (M4A)';
            ts.outputFilename = filename;
            job.completedCount += 1;
          } else {
            ts.status = 'failed';
            ts.error = 'No direct audio file found for on-device download.';
            job.failedCount += 1;
          }
        }
        job.status =
          job.failedCount > 0 ? 'completed_with_errors' : 'completed';
      }, 150);

      return jsonResponse({ job }, 201);
    }

    if (pathname.startsWith('/api/jobs/') && method === 'GET') {
      const parts = pathname.split('/');
      const jobId = parts[3];
      const job = androidJobs.get(jobId);
      if (!job) return jsonResponse({ error: 'Job not found.' }, 404);
      return jsonResponse({ job });
    }

    return jsonResponse({ error: 'Endpoint unavailable on standalone Android mode.' }, 404);
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Request failed.' },
      400,
    );
  }
}

if (native) {
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    try {
      const parsed = new URL(rawUrl, window.location.origin);
      if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/')) {
        return handleApiRequest(parsed, init);
      }
    } catch {
      // Fall through to native fetch
    }
    return originalFetch(input, init);
  };
}
