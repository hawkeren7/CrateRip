import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { promisify } from 'node:util';
import type {
  AudioFormatId,
  AudioSourceMode,
  DownloadJobState,
  PlaylistMetadata,
  ResolvedAudioSource,
  ResolvedStreamResponse,
  TrackDownloadState,
  TrackItem,
} from '../src/types/playlist.ts';
import {
  AUDIO_PRESETS,
  buildFfmpegArgs,
  buildTrackOutputFilename,
  extractYouTubeMusicCandidates,
  isCleanStudioVariantMatch,
  parseFfprobeSummary,
  pickBestFullTrackCandidate,
  type YtmCandidate,
} from '../src/utils/audio.ts';
import {
  extractPlaylistFromEmbedHtml,
  parseSpotifyUrl,
  parseYoutubeVideoId,
  stripControlChars,
  validateSpotifyCdnUrl,
  validateTrustedPreviewAudioUrl,
} from '../src/utils/spotify.ts';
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

const execFileAsync = promisify(execFile);

const IS_WIN = process.platform === 'win32';
const JOBS_ROOT = path.join(os.tmpdir(), 'craterip-jobs');
const BIN_DIR = path.join(os.tmpdir(), 'craterip-bin');
const YT_DLP_PATH = path.join(BIN_DIR, IS_WIN ? 'yt-dlp.exe' : 'yt-dlp');
const YT_DLP_DOWNLOAD_URL = IS_WIN
  ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
  : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';
const JOB_TTL_MS = 30 * 60 * 1000;
const MAX_TRACKS_PER_JOB = 100;
const MAX_CONCURRENT_JOBS = 6;
const MAX_STORED_JOBS = 24;
const MAX_RAW_DOWNLOAD_BYTES = 100 * 1024 * 1024; // 100 MB cap per track
const TRACK_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
const JOB_ID_PATTERN = /^[a-f0-9]{32}$/;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface CachedPlaylist {
  fetchedAt: number;
  data: PlaylistMetadata;
}

interface CachedSearch {
  fetchedAt: number;
  tracks: TrackItem[];
}

export interface InternalJobRecord {
  state: DownloadJobState;
  jobDir: string;
  trackFiles: Map<string, string>;
  cookiesTxt: string | null;
}

const playlistCache = new Map<string, CachedPlaylist>();
const searchCache = new Map<string, CachedSearch>();
const ytmCache = new Map<string, { fetchedAt: number; candidates: YtmCandidate[] }>();
const songRadioCache = new Map<
  string,
  { fetchedAt: number; tracks: TrackItem[]; source: 'youtube_radio' | 'deezer_related' }
>();
const activeJobs = new Map<string, InternalJobRecord>();

export function assertValidTrackId(id: string): string {
  if (!TRACK_ID_PATTERN.test(id)) {
    throw new Error('Invalid track identifier.');
  }
  return id;
}

export function assertValidJobId(id: string): string {
  if (!JOB_ID_PATTERN.test(id)) {
    throw new Error('Invalid job identifier.');
  }
  return id;
}

export function assertConfinedPath(baseDir: string, targetPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Unsafe path outside working directory');
  }
  return resolvedTarget;
}

function isSafeRedirectTarget(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '0.0.0.0' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '::' ||
      host.startsWith('::ffff:') ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 15000,
  headers: Record<string, string> = {},
): Promise<Response> {
  let currentUrl = url;
  for (let hop = 0; hop < 4; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': USER_AGENT,
          ...headers,
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return res;
        const resolved = new URL(location, currentUrl).toString();
        if (!isSafeRedirectTarget(resolved)) {
          throw new Error('Blocked unsafe redirect target.');
        }
        currentUrl = resolved;
        continue;
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error('Too many redirects.');
}

async function fetchTrackCoverUrl(trackId: string): Promise<string | null> {
  if (!/^[A-Za-z0-9]{22}$/.test(trackId)) return null;
  try {
    const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(
      `https://open.spotify.com/track/${trackId}`,
    )}`;
    const res = await fetchWithTimeout(oembedUrl, 5000);
    if (!res.ok) return null;
    const json = (await res.json()) as { thumbnail_url?: string };
    return validateSpotifyCdnUrl(json.thumbnail_url);
  } catch {
    return null;
  }
}

async function enrichTrackCovers(tracks: TrackItem[], maxEnrich = 35): Promise<void> {
  const missing = tracks.filter((t) => !t.coverArtUrl).slice(0, maxEnrich);
  const concurrency = 5;
  for (let i = 0; i < missing.length; i += concurrency) {
    const batch = missing.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (track) => {
        const cover = await fetchTrackCoverUrl(track.id);
        if (cover) {
          track.coverArtUrl = cover;
        }
      }),
    );
  }
}

export async function fetchSpotifyPlaylist(rawUrl: string): Promise<PlaylistMetadata> {
  const target = parseSpotifyUrl(rawUrl);
  const cacheKey = `${target.type}:${target.id}`;
  const cached = playlistCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 5 * 60 * 1000) {
    return cached.data;
  }

  const res = await fetchWithTimeout(target.embedUrl, 15000, {
    Accept: 'text/html,application/xhtml+xml',
    'Accept-Language': 'en-US,en;q=0.9',
  });

  if (!res.ok) {
    if (res.status === 404) {
      throw new Error(
        'Spotify playlist not found. Check that the link is correct and set to public.',
      );
    }
    throw new Error(`Spotify returned HTTP ${res.status} while loading metadata.`);
  }

  const html = await res.text();
  const metadata = extractPlaylistFromEmbedHtml(html, target.type, target.id);

  await enrichTrackCovers(metadata.tracks, 35);

  for (const track of metadata.tracks) {
    if (!track.coverArtUrl && metadata.coverArtUrl) {
      track.coverArtUrl = metadata.coverArtUrl;
    }
  }

  playlistCache.set(cacheKey, {
    fetchedAt: Date.now(),
    data: metadata,
  });

  return metadata;
}

export async function searchMusicCatalog(
  rawQuery: string,
  limit = 25,
): Promise<TrackItem[]> {
  const q = stripControlChars(rawQuery, 100);
  if (q.length < 2) {
    throw new Error('Enter at least 2 characters to search songs or artists.');
  }

  const safeLimit = Math.max(1, Math.min(25, Math.floor(Number(limit) || 25)));
  const cacheKey = q.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 5 * 60 * 1000) {
    return cached.tracks.slice(0, safeLimit);
  }

  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
    q,
  )}&entity=song&media=music&limit=25`;
  const res = await fetchWithTimeout(url, 10000);
  if (!res.ok) {
    throw new Error('Catalog search is temporarily unavailable.');
  }

  const json = (await res.json()) as {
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

  const results = json.results ?? [];
  const tracks: TrackItem[] = results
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

  searchCache.set(cacheKey, { fetchedAt: Date.now(), tracks });
  return tracks.slice(0, safeLimit);
}

export async function fetchRecommendedTracks(params: {
  queries: string[];
  excludeIds?: string[];
  limit?: number;
}): Promise<{ tracks: TrackItem[]; usedQueries: string[] }> {
  const safeQueries = Array.from(
    new Set(
      (params.queries ?? [])
        .map((q) => stripControlChars(String(q || ''), 80))
        .filter((q) => q.length >= 2),
    ),
  ).slice(0, 3);

  if (safeQueries.length === 0) {
    throw new Error('Provide at least one artist, song, or mood seed.');
  }

  const safeLimit = Math.max(1, Math.min(24, Math.floor(Number(params.limit) || 12)));
  const excludeIds = new Set(
    (params.excludeIds ?? [])
      .filter((id) => typeof id === 'string' && id.length <= 80)
      .slice(0, 200),
  );

  const settled = await Promise.allSettled(
    safeQueries.map((q) => searchMusicCatalog(q, 12)),
  );
  const groups = settled
    .filter((r): r is PromiseFulfilledResult<TrackItem[]> => r.status === 'fulfilled')
    .map((r) => r.value);

  if (groups.length === 0) {
    throw new Error('Recommendations are temporarily unavailable.');
  }

  const merged = roundRobinMergeTracks(groups);
  const tracks = dedupeAndFilterRecommendations(
    merged,
    excludeIds,
    new Set<string>(),
    safeLimit,
  );

  return { tracks, usedQueries: safeQueries };
}

async function fetchYouTubeMusicRadioPool(
  artist: string,
  title: string,
  durationMs: number,
): Promise<TrackItem[]> {
  try {
    const candidates = await searchYouTubeMusicCandidates(artist, title, durationMs);
    const seedVideoId = candidates[0]?.videoId;
    if (!seedVideoId) return [];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(
        'https://music.youtube.com/youtubei/v1/next?prettyPrint=false',
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': USER_AGENT,
          },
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
      if (!res.ok) return [];
      const json = (await res.json()) as unknown;
      return extractYouTubeMusicRadioTracks(json);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return [];
  }
}

async function fetchDeezerRelatedArtistNames(artist: string): Promise<string[]> {
  const primary = artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0]?.trim() || artist.trim();
  if (primary.length < 2) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const searchRes = await fetch(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(primary)}&limit=6`,
      { signal: controller.signal, headers: { 'User-Agent': USER_AGENT } },
    );
    if (!searchRes.ok) return [];
    const searchJson = (await searchRes.json()) as { data?: DeezerArtistCandidate[] };
    const matched = pickBestDeezerArtist(searchJson.data ?? [], primary);
    if (!matched) return [];

    const relRes = await fetch(
      `https://api.deezer.com/artist/${encodeURIComponent(String(matched.id))}/related?limit=12`,
      { signal: controller.signal, headers: { 'User-Agent': USER_AGENT } },
    );
    if (!relRes.ok) return [];
    const relJson = (await relRes.json()) as { data?: Array<{ name?: string }> };
    return (relJson.data ?? [])
      .map((a) => stripControlChars(a.name || '', 80))
      .filter((n) => n.length >= 2);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSongRadioTracks(params: {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  excludeIds?: string[];
  variation?: number;
  limit?: number;
}): Promise<{
  tracks: TrackItem[];
  subtitle: string;
  source: 'youtube_radio' | 'deezer_related' | 'catalog_fallback';
}> {
  const title = stripControlChars(params.title || '', 180);
  const artist = stripControlChars(params.artist || '', 180);
  if (title.length < 1 || artist.length < 1) {
    throw new Error('Track title and artist are required for Song Radio.');
  }

  const safeLimit = Math.max(1, Math.min(30, Math.floor(Number(params.limit) || 20)));
  const variation = Math.max(0, Math.floor(Number(params.variation) || 0));
  const durationMs = Number.isFinite(params.durationMs) ? Number(params.durationMs) : 0;
  const excludeIds = new Set(
    (params.excludeIds ?? [])
      .filter((id) => typeof id === 'string' && id.length <= 80)
      .slice(0, 200),
  );
  const excludeKeys = new Set<string>([trackDedupKey(title, artist)]);
  const cacheKey = `${artist.toLowerCase()}::${title.toLowerCase()}`;

  const cached = songRadioCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 10 * 60 * 1000 && cached.tracks.length >= 5) {
    const filtered = dedupeAndFilterRecommendations(
      cached.tracks,
      excludeIds,
      excludeKeys,
      50,
    );
    const offset = filtered.length > safeLimit ? (variation * 6) % filtered.length : 0;
    const rotated: TrackItem[] = [];
    for (let i = 0; i < Math.min(safeLimit, filtered.length); i++) {
      const t = filtered[(offset + i) % filtered.length];
      rotated.push({ ...t, trackNumber: i + 1 });
    }
    return {
      tracks: rotated,
      subtitle: buildRadioStationSubtitle(rotated, artist),
      source: cached.source,
    };
  }

  // 1. Primary: Real YouTube Music RDAMVM song-level radio mix (works for every genre & language)
  const ytmPool = await fetchYouTubeMusicRadioPool(artist, title, durationMs);
  const ytmFiltered = dedupeAndFilterRecommendations(
    ytmPool,
    excludeIds,
    excludeKeys,
    50,
  );
  if (ytmFiltered.length >= 6) {
    songRadioCache.set(cacheKey, {
      fetchedAt: Date.now(),
      tracks: ytmFiltered,
      source: 'youtube_radio',
    });
    const offset = ytmFiltered.length > safeLimit ? (variation * 6) % ytmFiltered.length : 0;
    const picked: TrackItem[] = [];
    for (let i = 0; i < Math.min(safeLimit, ytmFiltered.length); i++) {
      const t = ytmFiltered[(offset + i) % ytmFiltered.length];
      picked.push({ ...t, trackNumber: i + 1 });
    }
    return {
      tracks: picked,
      subtitle: buildRadioStationSubtitle(picked, artist),
      source: 'youtube_radio',
    };
  }

  // 2. Secondary: Real Deezer listener-affinity related artists
  const relatedNames = await fetchDeezerRelatedArtistNames(artist);
  if (relatedNames.length > 0) {
    const startIdx = (variation * 3) % relatedNames.length;
    const pickedArtists: string[] = [];
    for (let i = 0; i < Math.min(5, relatedNames.length); i++) {
      pickedArtists.push(relatedNames[(startIdx + i) % relatedNames.length]);
    }
    const settled = await Promise.allSettled(
      pickedArtists.map((name) => searchMusicCatalog(name, 8)),
    );
    const groups = settled
      .filter((r): r is PromiseFulfilledResult<TrackItem[]> => r.status === 'fulfilled')
      .map((r) => r.value);
    if (groups.length > 0) {
      const merged = roundRobinMergeTracks(groups);
      const tracks = dedupeAndFilterRecommendations(
        merged,
        excludeIds,
        excludeKeys,
        safeLimit,
      );
      if (tracks.length > 0) {
        return {
          tracks,
          subtitle: buildRadioStationSubtitle(tracks, artist),
          source: 'deezer_related',
        };
      }
    }
  }

  // 3. Final fallback: curated artist affinity & seed queries
  const { queries } = buildSongRadioQueries(
    {
      id: 'seed',
      uri: 'seed',
      trackNumber: 1,
      title,
      artist,
      album: params.album || 'Single',
      durationMs,
      explicit: false,
      coverArtUrl: null,
      audioPreviewUrl: null,
    },
    variation,
  );
  const fallback = await fetchRecommendedTracks({
    queries,
    excludeIds: Array.from(excludeIds),
    limit: Math.min(24, safeLimit),
  });
  const cleaned = dedupeAndFilterRecommendations(
    fallback.tracks,
    excludeIds,
    excludeKeys,
    safeLimit,
  );
  return {
    tracks: cleaned,
    subtitle: buildRadioStationSubtitle(cleaned, artist),
    source: 'catalog_fallback',
  };
}

async function ensureYtDlpBinary(): Promise<string> {
  try {
    await fs.access(YT_DLP_PATH, IS_WIN ? fs.constants.F_OK : fs.constants.X_OK);
    return YT_DLP_PATH;
  } catch {
    await fs.mkdir(BIN_DIR, { recursive: true });
    const res = await fetchWithTimeout(YT_DLP_DOWNLOAD_URL, 45000);
    if (!res.ok || !res.body) {
      throw new Error('Could not initialize yt-dlp audio resolver');
    }
    const tmpBin = `${YT_DLP_PATH}.tmp`;
    await pipeline(
      Readable.fromWeb(res.body as unknown as import('stream/web').ReadableStream),
      createWriteStream(tmpBin, { mode: 0o755 }),
    );
    if (!IS_WIN) {
      await fs.chmod(tmpBin, 0o755);
    }
    await fs.rename(tmpBin, YT_DLP_PATH);
    return YT_DLP_PATH;
  }
}

async function downloadFileFromVerifiedUrl(
  url: string,
  destPath: string,
): Promise<void> {
  const res = await fetchWithTimeout(url, 30000);
  if (!res.ok || !res.body) {
    throw new Error(`Audio stream returned HTTP ${res.status}`);
  }
  const declaredSize = Number(res.headers.get('content-length') ?? 0);
  if (declaredSize > MAX_RAW_DOWNLOAD_BYTES) {
    throw new Error('Upstream audio exceeds maximum allowed size.');
  }

  let written = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      written += chunk.length;
      if (written > MAX_RAW_DOWNLOAD_BYTES) {
        cb(new Error('Upstream audio exceeded size limit.'));
        return;
      }
      cb(null, chunk);
    },
  });

  await pipeline(
    Readable.fromWeb(res.body as unknown as import('stream/web').ReadableStream),
    limiter,
    createWriteStream(destPath),
  );
}

function normalizeMatchTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

async function tryAudiusFullTrack(
  artist: string,
  title: string,
  destPath: string,
): Promise<boolean> {
  try {
    const primaryArtist = artist.split(',')[0]?.trim() || artist;
    const query = `${primaryArtist} ${title}`.trim();
    const searchUrl = `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(
      query,
    )}&app_name=CrateRip`;
    const res = await fetchWithTimeout(searchUrl, 8000);
    if (!res.ok) return false;
    const json = (await res.json()) as {
      data?: Array<{
        id?: string;
        title?: string;
        duration?: number;
        user?: { name?: string };
      }>;
    };
    const candidates = json.data ?? [];
    const expectedTitleTokens = normalizeMatchTokens(title);
    const expectedArtistTokens = normalizeMatchTokens(primaryArtist);
    if (expectedTitleTokens.length === 0 || expectedArtistTokens.length === 0) {
      return false;
    }

    const match = candidates.find((c) => {
      if (!c.id || !c.title || !c.user?.name || (c.duration ?? 0) < 45) {
        return false;
      }
      const candTitle = c.title.toLowerCase();
      const candArtist = c.user.name.toLowerCase();
      const titleMatched = expectedTitleTokens.every((tok) =>
        candTitle.includes(tok),
      );
      const artistMatched = expectedArtistTokens.some((tok) =>
        candArtist.includes(tok),
      );
      return titleMatched && artistMatched;
    });

    if (!match?.id) return false;
    const streamUrl = `https://api.audius.co/v1/tracks/${encodeURIComponent(
      match.id,
    )}/stream?app_name=CrateRip`;
    await downloadFileFromVerifiedUrl(streamUrl, destPath);
    const stat = await fs.stat(destPath);
    return stat.size > 64 * 1024;
  } catch {
    return false;
  }
}

async function tryItunesPreviewFallback(
  artist: string,
  title: string,
  destPath: string,
): Promise<boolean> {
  try {
    const primaryArtist = artist.split(',')[0]?.trim() || artist;
    const query = `${primaryArtist} ${title}`.trim();
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(
      query,
    )}&entity=song&media=music&limit=5`;
    const res = await fetchWithTimeout(url, 8000);
    if (!res.ok) return false;
    const json = (await res.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        previewUrl?: string;
      }>;
    };
    const expectedTitleTokens = normalizeMatchTokens(title);
    const expectedArtistTokens = normalizeMatchTokens(primaryArtist);
    const match = (json.results ?? []).find((c) => {
      if (!c.previewUrl || !c.trackName || !c.artistName) return false;
      const candTitle = c.trackName.toLowerCase();
      const candArtist = c.artistName.toLowerCase();
      return (
        expectedTitleTokens.some((tok) => candTitle.includes(tok)) &&
        expectedArtistTokens.some((tok) => candArtist.includes(tok))
      );
    });
    const safeUrl = validateTrustedPreviewAudioUrl(match?.previewUrl);
    if (!safeUrl) return false;
    await downloadFileFromVerifiedUrl(safeUrl, destPath);
    const stat = await fs.stat(destPath);
    return stat.size > 32 * 1024;
  } catch {
    return false;
  }
}

async function findJioSaavnFullTrackUrl(
  artist: string,
  title: string,
  expectedDurationMs = 0,
): Promise<{ url: string; durationSec: number } | null> {
  try {
    const primaryArtist = artist.split(',')[0]?.trim() || artist;
    const query = `${primaryArtist} ${title}`.trim();
    const searchUrl = `https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&cc=in&includeMetaTags=1&q=${encodeURIComponent(
      query,
    )}`;
    const res = await fetchWithTimeout(searchUrl, 8000);
    if (!res.ok) return null;
    const json = (await res.json()) as {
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
        const candTitle = c.title.toLowerCase();
        const candArtist = c.artistLine.toLowerCase();
        const titleOk = expectedTitleTokens.every((t) => candTitle.includes(t));
        const artistOk = expectedArtistTokens.some((t) => candArtist.includes(t));
        return titleOk && artistOk;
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
    const authRes = await fetchWithTimeout(authApi, 8000);
    if (!authRes.ok) return null;
    const authJson = (await authRes.json()) as { auth_url?: string };
    const rewrittenUrl = authJson.auth_url?.replace(
      'https://web.saavncdn.com/',
      'https://aac.saavncdn.com/',
    );
    const safeUrl = validateTrustedPreviewAudioUrl(rewrittenUrl);
    if (!safeUrl) return null;

    // Verify stream responds cleanly before returning
    const probeRes = await fetchWithTimeout(safeUrl, 5000, {
      Range: 'bytes=0-63',
    });
    if (!probeRes.ok && probeRes.status !== 206) {
      return null;
    }

    return { url: safeUrl, durationSec: picked.durationSec };
  } catch {
    return null;
  }
}

async function searchYouTubeMusicCandidates(
  artist: string,
  title: string,
  expectedDurationMs = 0,
): Promise<YtmCandidate[]> {
  const primaryArtist = artist.split(',')[0]?.trim() || artist;
  const cacheKey = `${primaryArtist.toLowerCase()}::${title.toLowerCase()}`;
  const cached = ytmCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
    return cached.candidates;
  }

  try {
    const query = `${primaryArtist} ${title}`.trim();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    let json: unknown = null;
    try {
      const res = await fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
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
      });
      if (!res.ok) return [];
      json = await res.json();
    } finally {
      clearTimeout(timer);
    }

    const rawCandidates = extractYouTubeMusicCandidates(json).slice(0, 8);
    const best = pickBestFullTrackCandidate(
      rawCandidates,
      artist,
      title,
      expectedDurationMs,
    );
    const ordered: YtmCandidate[] = best
      ? [best, ...rawCandidates.filter((c) => c.videoId !== best.videoId)].slice(0, 4)
      : rawCandidates.slice(0, 4);

    ytmCache.set(cacheKey, { fetchedAt: Date.now(), candidates: ordered });
    return ordered;
  } catch {
    return [];
  }
}

async function tryYouTubeFullTrack(
  artist: string,
  title: string,
  destBasePath: string,
  cookiesTxt: string | null,
  jobDir: string,
  directVideoId?: string | null,
): Promise<{ ok: boolean; filePath: string | null; reason: string | null }> {
  let cookiePath: string | null = null;
  try {
    const binPath = await ensureYtDlpBinary();
    const primaryArtist = artist.split(',')[0]?.trim() || artist;
    const safeVideoId = parseYoutubeVideoId(directVideoId);
    const target = safeVideoId
      ? `https://www.youtube.com/watch?v=${safeVideoId}`
      : `ytsearch1:${primaryArtist} - ${title} audio`;
    const outputTemplate = `${destBasePath}.%(ext)s`;

    const args = [
      '--no-playlist',
      '--js-runtimes',
      'node',
      '--format',
      'bestaudio/best',
      '--max-filesize',
      '95M',
      '--no-warnings',
      '--socket-timeout',
      '15',
      '-o',
      outputTemplate,
    ];

    if (cookiesTxt && cookiesTxt.trim().length > 0) {
      cookiePath = assertConfinedPath(
        jobDir,
        path.join(jobDir, `cookies-${crypto.randomUUID()}.txt`),
      );
      await fs.writeFile(cookiePath, cookiesTxt, { mode: 0o600 });
      args.push('--cookies', cookiePath);
    }

    args.push('--', target);

    await execFileAsync(binPath, args, {
      timeout: 45000,
      maxBuffer: 4 * 1024 * 1024,
    });

    const parentDir = path.dirname(destBasePath);
    const prefix = path.basename(destBasePath) + '.';
    const entries = await fs.readdir(parentDir);
    const downloaded = entries.find(
      (name) => name.startsWith(prefix) && !name.endsWith('.part'),
    );
    if (!downloaded) {
      return {
        ok: false,
        filePath: null,
        reason: 'No matching full-length audio stream found',
      };
    }
    const fullPath = assertConfinedPath(jobDir, path.join(parentDir, downloaded));
    return { ok: true, filePath: fullPath, reason: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Sign in to confirm') || msg.includes('not a bot')) {
      return {
        ok: false,
        filePath: null,
        reason:
          'YouTube requires browser cookies on cloud servers (attach cookies.txt in Full-Track Cookies).',
      };
    }
    return { ok: false, filePath: null, reason: 'Full-length match unavailable' };
  } finally {
    if (cookiePath) {
      await fs.unlink(cookiePath).catch(() => {});
    }
  }
}

async function processSingleTrack(
  record: InternalJobRecord,
  trackState: TrackDownloadState,
  sourceTrack: TrackItem,
): Promise<void> {
  const { state, jobDir, cookiesTxt } = record;
  const preset = AUDIO_PRESETS[state.formatId];
  const safeTrackId = assertValidTrackId(trackState.trackId);

  const rawBase = assertConfinedPath(
    jobDir,
    path.join(jobDir, `raw-${safeTrackId}`),
  );
  const coverPath = assertConfinedPath(
    jobDir,
    path.join(jobDir, `cover-${safeTrackId}.jpg`),
  );
  const outFilename = buildTrackOutputFilename(
    trackState.trackNumber,
    trackState.artist,
    trackState.title,
    preset.extension,
  );
  const outPath = assertConfinedPath(jobDir, path.join(jobDir, outFilename));

  let downloadedInputPath: string | null = null;
  let hasCoverFile = false;

  try {
    trackState.status = 'resolving';

    const safeCoverUrl = validateSpotifyCdnUrl(trackState.coverArtUrl);
    if (state.embedCover && preset.supportsEmbeddedCover && safeCoverUrl) {
      try {
        await downloadFileFromVerifiedUrl(safeCoverUrl, coverPath);
        const stat = await fs.stat(coverPath);
        if (stat.size > 100) {
          hasCoverFile = true;
        }
      } catch {
        hasCoverFile = false;
      }
    }

    let resolvedSource: ResolvedAudioSource = 'none';
    let sourceLabel = '';
    let ytErrorReason: string | null = null;

    trackState.status = 'downloading';

    if (state.sourceMode === 'auto' || state.sourceMode === 'full_only') {
      const saavnMatch = await findJioSaavnFullTrackUrl(
        trackState.artist,
        trackState.title,
        sourceTrack.durationMs,
      );
      if (saavnMatch) {
        const saavnPath = `${rawBase}.saavn.m4a`;
        try {
          await downloadFileFromVerifiedUrl(saavnMatch.url, saavnPath);
          const stat = await fs.stat(saavnPath);
          if (stat.size > 64 * 1024) {
            downloadedInputPath = saavnPath;
            resolvedSource = 'jiosaavn_full';
            sourceLabel = 'Full Track · 320 kbps AAC';
          }
        } catch {
          // Continue to next full-track source
        }
      }
    }

    if (
      !downloadedInputPath &&
      (state.sourceMode === 'auto' || state.sourceMode === 'full_only')
    ) {
      const ytmList = await searchYouTubeMusicCandidates(
        trackState.artist,
        trackState.title,
        sourceTrack.durationMs,
      );
      const ytResult = await tryYouTubeFullTrack(
        trackState.artist,
        trackState.title,
        rawBase,
        cookiesTxt,
        jobDir,
        ytmList[0]?.videoId,
      );
      if (ytResult.ok && ytResult.filePath) {
        downloadedInputPath = ytResult.filePath;
        resolvedSource = 'youtube_full';
        sourceLabel = 'Full Track · YouTube Music';
      } else {
        ytErrorReason = ytResult.reason;
      }
    }

    if (
      !downloadedInputPath &&
      (state.sourceMode === 'auto' || state.sourceMode === 'full_only')
    ) {
      const audiusPath = `${rawBase}.audius.mp3`;
      const audiusOk = await tryAudiusFullTrack(
        trackState.artist,
        trackState.title,
        audiusPath,
      );
      if (audiusOk) {
        downloadedInputPath = audiusPath;
        resolvedSource = 'audius_full';
        sourceLabel = 'Full Track · Audius';
      }
    }

    if (
      !downloadedInputPath &&
      (state.sourceMode === 'auto' || state.sourceMode === 'preview_only')
    ) {
      const safePreviewUrl = validateTrustedPreviewAudioUrl(
        sourceTrack.audioPreviewUrl,
      );
      if (safePreviewUrl) {
        const previewPath = `${rawBase}.preview.m4a`;
        await downloadFileFromVerifiedUrl(safePreviewUrl, previewPath);
        downloadedInputPath = previewPath;
        const isApple = safePreviewUrl.includes('itunes.apple.com');
        resolvedSource = isApple ? 'itunes_preview' : 'spotify_preview';
        sourceLabel = isApple
          ? '30s Preview · Apple AAC'
          : '30s Preview · Spotify CDN';
      } else {
        const fallbackPath = `${rawBase}.itunes.m4a`;
        const ok = await tryItunesPreviewFallback(
          trackState.artist,
          trackState.title,
          fallbackPath,
        );
        if (ok) {
          downloadedInputPath = fallbackPath;
          resolvedSource = 'itunes_preview';
          sourceLabel = '30s Preview · Apple AAC';
        }
      }
    }

    if (!downloadedInputPath) {
      throw new Error(
        ytErrorReason ||
          (state.sourceMode === 'full_only'
            ? 'Full-length audio requires YouTube cookies on cloud servers.'
            : 'No audio stream available for this track.'),
      );
    }

    trackState.status = 'transcoding';
    const ffmpegArgs = buildFfmpegArgs({
      inputPath: downloadedInputPath,
      coverPath: hasCoverFile ? coverPath : null,
      outputPath: outPath,
      formatId: state.formatId,
      metadata: {
        title: trackState.title,
        artist: trackState.artist,
        album: trackState.album || state.playlistTitle,
        trackNumber: trackState.trackNumber,
      },
    });

    await execFileAsync('ffmpeg', ffmpegArgs, {
      timeout: 60000,
      maxBuffer: 4 * 1024 * 1024,
    });

    const outStat = await fs.stat(outPath);
    const { stdout: probeStdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        outPath,
      ],
      { timeout: 10000 },
    );

    const probe = parseFfprobeSummary(probeStdout, outStat.size);

    record.trackFiles.set(safeTrackId, outPath);
    trackState.sourceUsed = resolvedSource;
    trackState.sourceLabel = sourceLabel;
    trackState.outputFilename = outFilename;
    trackState.probe = probe;
    trackState.status = 'ready';
    trackState.error = null;
  } catch (err) {
    trackState.status = 'failed';
    const rawMsg =
      err instanceof Error ? err.message : 'Audio transcoding failed.';
    trackState.error = rawMsg.includes('ENOENT')
      ? 'FFmpeg not found on system PATH. Install FFmpeg (e.g. winget install Gyan.FFmpeg) to transcode tracks.'
      : rawMsg;
  } finally {
    if (downloadedInputPath) {
      await fs.unlink(downloadedInputPath).catch(() => {});
    }
    if (hasCoverFile) {
      await fs.unlink(coverPath).catch(() => {});
    }
  }
}

async function runJobQueue(
  record: InternalJobRecord,
  sourceTracks: TrackItem[],
): Promise<void> {
  const trackLookup = new Map(sourceTracks.map((t) => [t.id, t]));
  const concurrency = 2;
  let index = 0;

  async function worker() {
    while (index < record.state.tracks.length) {
      const currentIdx = index++;
      const trackState = record.state.tracks[currentIdx];
      const sourceTrack = trackLookup.get(trackState.trackId);
      if (!sourceTrack) {
        trackState.status = 'failed';
        trackState.error = 'Track metadata missing';
      } else {
        await processSingleTrack(record, trackState, sourceTrack);
      }
      record.state.completedCount = record.state.tracks.filter(
        (t) => t.status === 'ready',
      ).length;
      record.state.failedCount = record.state.tracks.filter(
        (t) => t.status === 'failed',
      ).length;
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  record.cookiesTxt = null;
  record.state.status =
    record.state.failedCount > 0 ? 'completed_with_errors' : 'completed';
}

function evictOldestCompletedJobIfNeeded(): void {
  if (activeJobs.size < MAX_STORED_JOBS) return;
  for (const [oldId, oldRec] of activeJobs.entries()) {
    if (oldRec.state.status !== 'running') {
      activeJobs.delete(oldId);
      void fs.rm(oldRec.jobDir, { recursive: true, force: true }).catch(() => {});
      if (activeJobs.size < MAX_STORED_JOBS) break;
    }
  }
}

export async function createDownloadJob(params: {
  playlistTitle: string;
  tracks: TrackItem[];
  formatId: unknown;
  sourceMode: unknown;
  embedCover: unknown;
  cookiesTxt?: unknown;
}): Promise<DownloadJobState> {
  const runningCount = Array.from(activeJobs.values()).filter(
    (j) => j.state.status === 'running',
  ).length;
  if (runningCount >= MAX_CONCURRENT_JOBS) {
    throw new Error(
      'Server transcode queue is busy. Please wait a moment and try again.',
    );
  }

  const formatId = String(params.formatId) as AudioFormatId;
  if (!Object.prototype.hasOwnProperty.call(AUDIO_PRESETS, formatId)) {
    throw new Error('Unsupported audio format requested.');
  }

  const sourceMode = String(params.sourceMode) as AudioSourceMode;
  if (
    sourceMode !== 'auto' &&
    sourceMode !== 'full_only' &&
    sourceMode !== 'preview_only'
  ) {
    throw new Error('Unsupported audio source mode.');
  }

  if (!Array.isArray(params.tracks) || params.tracks.length === 0) {
    throw new Error('Select at least one track to download.');
  }
  if (params.tracks.length > MAX_TRACKS_PER_JOB) {
    throw new Error(`Maximum ${MAX_TRACKS_PER_JOB} tracks per download batch.`);
  }

  let sanitizedCookies: string | null = null;
  if (typeof params.cookiesTxt === 'string' && params.cookiesTxt.trim().length > 0) {
    if (params.cookiesTxt.length > 256 * 1024) {
      throw new Error('Cookies file exceeds 256 KB limit.');
    }
    sanitizedCookies = params.cookiesTxt.replace(/\0/g, '');
  }

  evictOldestCompletedJobIfNeeded();

  const jobId = crypto.randomBytes(16).toString('hex');
  await fs.mkdir(JOBS_ROOT, { recursive: true });
  const jobDir = assertConfinedPath(JOBS_ROOT, path.join(JOBS_ROOT, jobId));
  await fs.mkdir(jobDir, { recursive: true });

  const cleanPlaylistTitle =
    stripControlChars(String(params.playlistTitle || 'Spotify Playlist'), 120) ||
    'Spotify Playlist';

  const normalizedTracks: TrackItem[] = params.tracks.map((t, i) => {
    const safeId = assertValidTrackId(String(t?.id ?? ''));
    const num = Number(t?.trackNumber);
    const boundedTrackNumber =
      Number.isInteger(num) && num >= 1 && num <= 999 ? num : i + 1;
    return {
      id: safeId,
      uri: stripControlChars(String(t?.uri ?? ''), 120),
      trackNumber: boundedTrackNumber,
      title: stripControlChars(String(t?.title || `Track ${i + 1}`), 180) || `Track ${i + 1}`,
      artist: stripControlChars(String(t?.artist || 'Unknown Artist'), 180) || 'Unknown Artist',
      album: stripControlChars(String(t?.album || cleanPlaylistTitle), 180) || cleanPlaylistTitle,
      durationMs: Number.isFinite(Number(t?.durationMs)) ? Number(t.durationMs) : 0,
      explicit: Boolean(t?.explicit),
      coverArtUrl: validateSpotifyCdnUrl(t?.coverArtUrl),
      audioPreviewUrl: validateTrustedPreviewAudioUrl(t?.audioPreviewUrl),
    };
  });

  const trackStates: TrackDownloadState[] = normalizedTracks.map((t) => ({
    trackId: t.id,
    trackNumber: t.trackNumber,
    title: t.title,
    artist: t.artist,
    album: t.album,
    coverArtUrl: t.coverArtUrl,
    status: 'queued',
    sourceUsed: 'none',
    sourceLabel: '',
    outputFilename: null,
    probe: null,
    error: null,
  }));

  const state: DownloadJobState = {
    jobId,
    playlistTitle: cleanPlaylistTitle,
    formatId,
    sourceMode,
    embedCover: Boolean(params.embedCover),
    createdAt: Date.now(),
    status: 'running',
    completedCount: 0,
    failedCount: 0,
    totalCount: trackStates.length,
    tracks: trackStates,
  };

  const record: InternalJobRecord = {
    state,
    jobDir,
    trackFiles: new Map(),
    cookiesTxt: sanitizedCookies,
  };

  activeJobs.set(jobId, record);
  void runJobQueue(record, normalizedTracks);

  return state;
}

export function getJobRecord(jobId: string): InternalJobRecord | null {
  if (!JOB_ID_PATTERN.test(jobId)) return null;
  return activeJobs.get(jobId) ?? null;
}

export function getTrackedFile(
  jobId: string,
  trackId: string,
): { filePath: string; filename: string; mimeType: string } | null {
  const record = getJobRecord(jobId);
  if (!record || !TRACK_ID_PATTERN.test(trackId)) return null;
  const filePath = record.trackFiles.get(trackId);
  if (!filePath) return null;
  const trackState = record.state.tracks.find((t) => t.trackId === trackId);
  if (!trackState?.outputFilename) return null;
  const preset = AUDIO_PRESETS[record.state.formatId];
  return {
    filePath: assertConfinedPath(record.jobDir, filePath),
    filename: trackState.outputFilename,
    mimeType: preset.mimeType,
  };
}

export async function fetchVerifiedPreviewResponse(
  rawUrl: string,
  rangeHeader?: string,
): Promise<Response> {
  const safeUrl = validateTrustedPreviewAudioUrl(rawUrl);
  if (!safeUrl) {
    throw new Error('Untrusted audio stream URL.');
  }
  const headers: Record<string, string> = {};
  if (rangeHeader && /^bytes=\d+-\d*$/.test(rangeHeader)) {
    headers.Range = rangeHeader;
  }
  return fetchWithTimeout(safeUrl, 15000, headers);
}

export async function resolveTrackPlaybackStream(params: {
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

  // 1. Direct full-track 320kbps AAC audio stream (supports live Web Audio 5-Band EQ)
  const saavnMatch = await findJioSaavnFullTrackUrl(artist, title, durationMs);
  if (saavnMatch) {
    return {
      mode: 'audio',
      streamUrl: `/api/stream/preview?url=${encodeURIComponent(saavnMatch.url)}`,
      videoId: null,
      sourceLabel: 'Full Song · 320 kbps AAC',
      durationSec: saavnMatch.durationSec,
      fallbackPreviewUrl,
    };
  }

  // 2. Exact official full-length track from YouTube Music (with backup candidates)
  const ytmList = await searchYouTubeMusicCandidates(artist, title, durationMs);
  if (ytmList.length > 0) {
    return {
      mode: 'youtube',
      streamUrl: null,
      videoId: ytmList[0].videoId,
      videoIds: ytmList.map((c) => c.videoId),
      sourceLabel: 'Full Song · YouTube Music',
      durationSec: ytmList[0].durationSec,
      fallbackPreviewUrl,
    };
  }

  // 3. Fallback to official 30s CDN preview if full match isn't found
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

  throw new Error('No streamable full song or preview was found for this track.');
}

export function startJobCleanupTimer(): void {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [jobId, record] of activeJobs.entries()) {
      if (
        record.state.status !== 'running' &&
        now - record.state.createdAt > JOB_TTL_MS
      ) {
        activeJobs.delete(jobId);
        void fs.rm(record.jobDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  }, 5 * 60 * 1000);
  timer.unref();
}
