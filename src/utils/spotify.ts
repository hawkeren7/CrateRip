import type {
  PlaylistMetadata,
  SpotifyEntityType,
  TrackItem,
} from '../types/playlist.ts';

export interface ParsedSpotifyTarget {
  type: SpotifyEntityType;
  id: string;
  canonicalUrl: string;
  embedUrl: string;
}

const SPOTIFY_ID_REGEX = /^[A-Za-z0-9]{22}$/;
const ALLOWED_SPOTIFY_HOSTS = new Set(['open.spotify.com']);

const ALLOWED_AUDIO_HOSTS = new Set([
  'p.scdn.co',
  'audio-ssl.itunes.apple.com',
]);

const ALLOWED_IMAGE_HOSTS = new Set([
  'i.scdn.co',
]);

function isSafeHttpsUrl(
  rawUrl: string | null | undefined,
  exactHosts: Set<string>,
  suffixHosts: string[],
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    const host = parsed.hostname.toLowerCase();
    if (exactHosts.has(host)) return parsed.toString();
    if (suffixHosts.some((suffix) => host.endsWith(suffix) && host.length > suffix.length)) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function validateSpotifyCdnUrl(rawUrl: string | null | undefined): string | null {
  return isSafeHttpsUrl(
    rawUrl,
    new Set([...ALLOWED_AUDIO_HOSTS, ...ALLOWED_IMAGE_HOSTS]),
    ['.scdn.co', '.spotifycdn.com', '.mzstatic.com'],
  );
}

export function validateTrustedPreviewAudioUrl(rawUrl: string | null | undefined): string | null {
  return isSafeHttpsUrl(rawUrl, ALLOWED_AUDIO_HOSTS, [
    '.scdn.co',
    '.spotifycdn.com',
    '.saavncdn.com',
  ]);
}

export function parseYoutubeVideoId(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^[A-Za-z0-9_-]{11}$/.test(trimmed) ? trimmed : null;
}

export function stripControlChars(value: string, maxLength = 180): string {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function parseSpotifyUrl(rawInput: string): ParsedSpotifyTarget {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Enter a public Spotify playlist, album, or track URL.');
  }

  if (trimmed.startsWith('spotify:')) {
    const parts = trimmed.split(':');
    if (parts.length >= 3) {
      const entityType = parts[1];
      const entityId = parts[2];
      if (
        (entityType === 'playlist' ||
          entityType === 'album' ||
          entityType === 'track') &&
        SPOTIFY_ID_REGEX.test(entityId)
      ) {
        return {
          type: entityType,
          id: entityId,
          canonicalUrl: `https://open.spotify.com/${entityType}/${entityId}`,
          embedUrl: `https://open.spotify.com/embed/${entityType}/${entityId}`,
        };
      }
    }
    throw new Error(
      'Invalid Spotify URI. Expected spotify:playlist:<id>, spotify:album:<id>, or spotify:track:<id>.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      'Enter a valid Spotify link (for example, https://open.spotify.com/playlist/...).',
    );
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only HTTPS Spotify links are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('Invalid Spotify URL.');
  }

  if (!ALLOWED_SPOTIFY_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(
      'Only open.spotify.com links are accepted. Paste a public Spotify playlist, album, or track URL.',
    );
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  const filteredSegments =
    segments[0]?.startsWith('intl-') ? segments.slice(1) : segments;

  const entityType = filteredSegments[0];
  const entityId = filteredSegments[1];

  if (
    (entityType !== 'playlist' &&
      entityType !== 'album' &&
      entityType !== 'track') ||
    !entityId ||
    !SPOTIFY_ID_REGEX.test(entityId)
  ) {
    throw new Error(
      'Could not find a valid Spotify playlist, album, or track ID in that URL.',
    );
  }

  return {
    type: entityType,
    id: entityId,
    canonicalUrl: `https://open.spotify.com/${entityType}/${entityId}`,
    embedUrl: `https://open.spotify.com/embed/${entityType}/${entityId}`,
  };
}

interface NextDataTrack {
  uri?: string;
  uid?: string;
  title?: string;
  subtitle?: string;
  isExplicit?: boolean;
  duration?: number;
  audioPreview?: {
    url?: string;
  } | null;
}

interface NextDataEntity {
  type?: string;
  id?: string;
  name?: string;
  title?: string;
  subtitle?: string;
  duration?: number;
  isExplicit?: boolean;
  coverArt?: {
    sources?: Array<{ url?: string; width?: number | null; height?: number | null }>;
  };
  visualIdentity?: {
    image?: Array<{ url?: string; maxWidth?: number }>;
  };
  audioPreview?: {
    url?: string;
  } | null;
  trackList?: NextDataTrack[];
}

function pickBestCoverArt(entity: NextDataEntity): string | null {
  const sources = entity.coverArt?.sources ?? [];
  for (const src of sources) {
    const safe = validateSpotifyCdnUrl(src.url);
    if (safe) return safe;
  }
  const viImages = entity.visualIdentity?.image ?? [];
  for (const img of viImages) {
    const safe = validateSpotifyCdnUrl(img.url);
    if (safe) return safe;
  }
  return null;
}

function parseTrackIdFromUri(uri: string | undefined, fallbackIndex: number): string {
  if (uri && uri.startsWith('spotify:track:')) {
    const candidate = uri.split(':')[2];
    if (candidate && SPOTIFY_ID_REGEX.test(candidate)) {
      return candidate;
    }
  }
  return `track_${fallbackIndex + 1}`;
}

function cleanArtistText(raw: string | undefined): string {
  if (!raw) return 'Unknown Artist';
  return stripControlChars(raw.replace(/\u00a0/g, ' '), 180) || 'Unknown Artist';
}

export function extractPlaylistFromEmbedHtml(
  html: string,
  entityType: SpotifyEntityType,
  entityId: string,
): PlaylistMetadata {
  const match = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/,
  );
  if (!match?.[1]) {
    throw new Error(
      'Unable to read Spotify playlist metadata. Make sure the playlist is public.',
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(match[1]);
  } catch {
    throw new Error('Spotify returned malformed metadata.');
  }

  const entity = (
    parsedJson as {
      props?: {
        pageProps?: {
          state?: {
            data?: {
              entity?: NextDataEntity;
            };
          };
        };
      };
    }
  )?.props?.pageProps?.state?.data?.entity;

  if (!entity || (!entity.title && !entity.name)) {
    throw new Error(
      'Playlist not found or is private. Only public Spotify playlists, albums, and tracks are supported.',
    );
  }

  const playlistTitle = stripControlChars(
    entity.title || entity.name || 'Untitled Playlist',
    140,
  ) || 'Untitled Playlist';
  const subtitle = cleanArtistText(
    entity.subtitle || (entityType === 'playlist' ? 'Spotify Playlist' : 'Spotify'),
  );
  const coverArtUrl = pickBestCoverArt(entity);

  let tracks: TrackItem[] = [];

  if (entityType === 'track') {
    const durationMs = typeof entity.duration === 'number' ? entity.duration : 0;
    tracks = [
      {
        id: entityId,
        uri: `spotify:track:${entityId}`,
        trackNumber: 1,
        title: playlistTitle,
        artist: subtitle,
        album: playlistTitle,
        durationMs,
        explicit: Boolean(entity.isExplicit),
        coverArtUrl,
        audioPreviewUrl: validateTrustedPreviewAudioUrl(entity.audioPreview?.url),
      },
    ];
  } else {
    const rawList = Array.isArray(entity.trackList) ? entity.trackList : [];
    tracks = rawList.map((item, idx) => {
      const trackId = parseTrackIdFromUri(item.uri, idx);
      return {
        id: trackId,
        uri: item.uri ?? `spotify:track:${trackId}`,
        trackNumber: idx + 1,
        title: stripControlChars(item.title || `Track ${idx + 1}`, 180) || `Track ${idx + 1}`,
        artist: cleanArtistText(item.subtitle),
        album: playlistTitle,
        durationMs: typeof item.duration === 'number' ? item.duration : 0,
        explicit: Boolean(item.isExplicit),
        coverArtUrl: entityType === 'album' ? coverArtUrl : null,
        audioPreviewUrl: validateTrustedPreviewAudioUrl(item.audioPreview?.url),
      };
    });
  }

  if (tracks.length === 0) {
    throw new Error('This Spotify playlist appears to be empty or private.');
  }

  const totalDurationMs = tracks.reduce(
    (sum, t) => sum + (Number.isFinite(t.durationMs) ? t.durationMs : 0),
    0,
  );

  return {
    id: entityId,
    type: entityType,
    title: playlistTitle,
    subtitle,
    coverArtUrl,
    canonicalUrl: `https://open.spotify.com/${entityType}/${entityId}`,
    totalDurationMs,
    tracks,
  };
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatTotalDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 min';
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} hr`;
  return `${hours} hr ${minutes} min`;
}
