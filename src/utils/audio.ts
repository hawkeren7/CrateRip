import type {
  AudioFormatId,
  AudioProbeSummary,
  AudioQualityPreset,
  RepeatMode,
} from '../types/playlist.ts';

export const AUDIO_PRESETS: Record<AudioFormatId, AudioQualityPreset> = {
  mp3_320: {
    id: 'mp3_320',
    label: 'MP3 320 kbps',
    shortLabel: 'MP3 320',
    extension: 'mp3',
    mimeType: 'audio/mpeg',
    bitrateLabel: '320 kbps CBR',
    codecLabel: 'LAME MP3',
    description: 'Maximum MP3 compatibility with ID3v2.3 tags and embedded artwork.',
    supportsEmbeddedCover: true,
  },
  flac: {
    id: 'flac',
    label: 'FLAC Lossless',
    shortLabel: 'FLAC',
    extension: 'flac',
    mimeType: 'audio/flac',
    bitrateLabel: '16-bit / 44.1 kHz',
    codecLabel: 'FLAC',
    description: 'Uncompressed PCM waveform wrapped in lossless FLAC with Vorbis tags.',
    supportsEmbeddedCover: true,
  },
  aac_256: {
    id: 'aac_256',
    label: 'M4A / AAC 256 kbps',
    shortLabel: 'AAC 256',
    extension: 'm4a',
    mimeType: 'audio/mp4',
    bitrateLabel: '256 kbps',
    codecLabel: 'AAC-LC',
    description: 'Apple & mobile friendly MP4 audio container with faststart streaming.',
    supportsEmbeddedCover: true,
  },
  opus_192: {
    id: 'opus_192',
    label: 'OPUS 192 kbps',
    shortLabel: 'OPUS 192',
    extension: 'opus',
    mimeType: 'audio/opus',
    bitrateLabel: '192 kbps VBR',
    codecLabel: 'libopus',
    description: 'Transparent perceptual efficiency at 48 kHz for archival listening.',
    supportsEmbeddedCover: false,
  },
  mp3_192: {
    id: 'mp3_192',
    label: 'MP3 192 kbps',
    shortLabel: 'MP3 192',
    extension: 'mp3',
    mimeType: 'audio/mpeg',
    bitrateLabel: '192 kbps CBR',
    codecLabel: 'LAME MP3',
    description: 'Compact MP3 export ideal for portable players and smaller ZIP archives.',
    supportsEmbeddedCover: true,
  },
};

export const AUDIO_PRESET_LIST: AudioQualityPreset[] = [
  AUDIO_PRESETS.mp3_320,
  AUDIO_PRESETS.flac,
  AUDIO_PRESETS.aac_256,
  AUDIO_PRESETS.opus_192,
  AUDIO_PRESETS.mp3_192,
];

export function sanitizeFilename(rawName: string, maxLength = 80): string {
  const cleaned = rawName
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, '');

  if (!cleaned) return 'track';
  return cleaned.slice(0, maxLength).trim() || 'track';
}

export function buildContentDispositionHeader(rawFilename: string): string {
  const cleanName = sanitizeFilename(rawFilename, 140);
  // Strict ASCII fallback avoids Node ERR_INVALID_CHAR on non-ASCII titles (e.g., curly apostrophes)
  const asciiFallback = cleanName
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/["\\;]/g, '')
    .trim() || 'download';

  const encodedUtf8 = encodeURIComponent(cleanName).replace(
    /['()*!]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`;
}

export function buildTrackOutputFilename(
  trackNumber: number,
  artist: string,
  title: string,
  extension: string,
): string {
  const paddedNum = String(Math.max(1, trackNumber)).padStart(2, '0');
  const safeArtist = sanitizeFilename(artist, 45);
  const safeTitle = sanitizeFilename(title, 65);
  const safeExt = extension.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp3';
  return `${paddedNum} - ${safeArtist} - ${safeTitle}.${safeExt}`;
}

export interface FfmpegBuildOptions {
  inputPath: string;
  coverPath: string | null;
  outputPath: string;
  formatId: AudioFormatId;
  metadata: {
    title: string;
    artist: string;
    album: string;
    trackNumber: number;
  };
}

export function buildFfmpegArgs(options: FfmpegBuildOptions): string[] {
  const preset = AUDIO_PRESETS[options.formatId];
  const args: string[] = ['-y', '-v', 'error', '-i', options.inputPath];

  const attachCover = Boolean(options.coverPath && preset.supportsEmbeddedCover);
  if (attachCover && options.coverPath) {
    args.push('-i', options.coverPath);
  }

  args.push('-map', '0:a:0');

  if (attachCover) {
    args.push('-map', '1:v:0', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic');
  } else {
    args.push('-vn');
  }

  switch (options.formatId) {
    case 'mp3_320':
      args.push(
        '-c:a',
        'libmp3lame',
        '-b:a',
        '320k',
        '-ar',
        '44100',
        '-id3v2_version',
        '3',
      );
      break;
    case 'mp3_192':
      args.push(
        '-c:a',
        'libmp3lame',
        '-b:a',
        '192k',
        '-ar',
        '44100',
        '-id3v2_version',
        '3',
      );
      break;
    case 'flac':
      args.push(
        '-c:a',
        'flac',
        '-compression_level',
        '8',
        '-sample_fmt',
        's16',
        '-ar',
        '44100',
      );
      break;
    case 'aac_256':
      args.push(
        '-c:a',
        'aac',
        '-b:a',
        '256k',
        '-ar',
        '44100',
        '-movflags',
        '+faststart',
      );
      break;
    case 'opus_192':
      args.push('-c:a', 'libopus', '-b:a', '192k', '-vbr', 'on', '-ar', '48000');
      break;
  }

  args.push(
    '-metadata',
    `title=${options.metadata.title}`,
    '-metadata',
    `artist=${options.metadata.artist}`,
    '-metadata',
    `album=${options.metadata.album}`,
    '-metadata',
    `track=${options.metadata.trackNumber}`,
    options.outputPath,
  );

  return args;
}

export function parseFfprobeSummary(
  stdout: string,
  sizeBytes: number,
): AudioProbeSummary {
  try {
    const parsed = JSON.parse(stdout) as {
      format?: {
        duration?: string;
        bit_rate?: string;
        size?: string;
      };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        sample_rate?: string;
        channels?: number;
        bit_rate?: string;
      }>;
    };

    const audioStream = parsed.streams?.find((s) => s.codec_type === 'audio');
    const rawBitrate = Number(audioStream?.bit_rate ?? parsed.format?.bit_rate ?? 0);
    const rawSampleRate = Number(audioStream?.sample_rate ?? 0);
    const rawDuration = Number(parsed.format?.duration ?? 0);
    const parsedSize = Number(parsed.format?.size ?? sizeBytes);

    return {
      codec: (audioStream?.codec_name ?? 'audio').toUpperCase(),
      bitrateKbps: rawBitrate > 0 ? Math.round(rawBitrate / 1000) : null,
      sampleRateHz: rawSampleRate > 0 ? rawSampleRate : null,
      channels:
        typeof audioStream?.channels === 'number' ? audioStream.channels : null,
      durationSec: rawDuration > 0 ? Number(rawDuration.toFixed(1)) : null,
      sizeBytes: Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : sizeBytes,
    };
  } catch {
    return {
      codec: 'AUDIO',
      bitrateKbps: null,
      sampleRateHz: null,
      channels: null,
      durationSec: null,
      sizeBytes,
    };
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

export function formatSampleRate(hz: number | null): string {
  if (!hz || hz <= 0) return '';
  return `${(hz / 1000).toFixed(1).replace(/\.0$/, '')} kHz`;
}

export function getNextQueueIndex(params: {
  currentIndex: number;
  queueLength: number;
  repeatMode: RepeatMode;
  shuffle: boolean;
  randomValue?: number;
}): number | null {
  const { currentIndex, queueLength, repeatMode, shuffle, randomValue } = params;
  if (queueLength <= 0) return null;
  if (repeatMode === 'one' && currentIndex >= 0 && currentIndex < queueLength) {
    return currentIndex;
  }
  if (shuffle && queueLength > 1) {
    const r = typeof randomValue === 'number' ? randomValue : Math.random();
    const candidate = Math.floor(r * (queueLength - 1));
    return candidate >= currentIndex ? candidate + 1 : candidate;
  }
  const next = currentIndex + 1;
  if (next < queueLength) return next;
  return repeatMode === 'all' ? 0 : null;
}

export function getPrevQueueIndex(params: {
  currentIndex: number;
  queueLength: number;
  repeatMode: RepeatMode;
}): number | null {
  const { currentIndex, queueLength, repeatMode } = params;
  if (queueLength <= 0) return null;
  if (currentIndex > 0) return currentIndex - 1;
  return repeatMode === 'all' ? queueLength - 1 : 0;
}

export interface EqPreset {
  id: string;
  label: string;
  gains: [number, number, number, number, number];
}

export const EQ_BANDS_HZ = [60, 230, 910, 3600, 14000] as const;

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', label: 'Flat Studio', gains: [0, 0, 0, 0, 0] },
  { id: 'bass', label: 'Bass Boost', gains: [6, 4, 0, 0, 1] },
  { id: 'vocal', label: 'Vocal Clarity', gains: [-2, -1, 3, 4, 2] },
  { id: 'electronic', label: 'Electronic', gains: [5, 2, -1, 3, 5] },
  { id: 'late_night', label: 'Late Night', gains: [3, 2, 0, -2, -3] },
];

export interface YtmCandidate {
  videoId: string;
  title: string;
  artistLine: string;
  durationSec: number | null;
}

export function parseClockDurationSec(text: string): number | null {
  const match = text.match(/\b(?:(\d+):)?(\d{1,2}):(\d{2})\b/);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const mins = Number(match[2]);
  const secs = Number(match[3]);
  if (!Number.isFinite(hours) || !Number.isFinite(mins) || !Number.isFinite(secs)) {
    return null;
  }
  return hours * 3600 + mins * 60 + secs;
}

export function extractYouTubeMusicCandidates(innertubeJson: unknown): YtmCandidate[] {
  const results: YtmCandidate[] = [];
  const seen = new Set<string>();

  function walk(node: unknown): void {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    const renderer = obj.musicResponsiveListItemRenderer as
      | {
          playlistItemData?: { videoId?: string };
          flexColumns?: Array<{
            musicResponsiveListItemFlexColumnRenderer?: {
              text?: { runs?: Array<{ text?: string }> };
            };
          }>;
        }
      | undefined;

    if (renderer?.playlistItemData?.videoId) {
      const videoId = renderer.playlistItemData.videoId;
      if (/^[A-Za-z0-9_-]{11}$/.test(videoId) && !seen.has(videoId)) {
        seen.add(videoId);
        const title = (
          renderer.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer
            ?.text?.runs ?? []
        )
          .map((r) => r.text ?? '')
          .join('')
          .trim();
        const artistLine = (
          renderer.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer
            ?.text?.runs ?? []
        )
          .map((r) => r.text ?? '')
          .join('')
          .trim();
        results.push({
          videoId,
          title,
          artistLine,
          durationSec: parseClockDurationSec(artistLine),
        });
      }
    }

    for (const val of Object.values(obj)) {
      walk(val);
    }
  }

  walk(innertubeJson);
  return results;
}

const UNWANTED_VARIANT_WORDS = [
  'karaoke',
  'nightcore',
  'sped up',
  'slowed',
  '8d audio',
  'instrumental',
  'piano version',
  'lullaby',
  'cover',
  'remix',
  'bootleg',
];

function tokenizeNormalized(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

export function isCleanStudioVariantMatch(
  candidateTitle: string,
  expectedTitle: string,
): boolean {
  const candLower = candidateTitle.toLowerCase();
  const expLower = expectedTitle.toLowerCase();
  for (const tag of UNWANTED_VARIANT_WORDS) {
    if (candLower.includes(tag) && !expLower.includes(tag)) {
      return false;
    }
  }
  return true;
}

export function pickBestFullTrackCandidate<
  T extends { title: string; artistLine: string; durationSec: number | null },
>(
  candidates: T[],
  expectedArtist: string,
  expectedTitle: string,
  expectedDurationMs?: number,
): T | null {
  if (candidates.length === 0) return null;
  const primaryArtist = expectedArtist.split(',')[0]?.trim() || expectedArtist;
  const artistTokens = tokenizeNormalized(primaryArtist);
  const titleTokens = tokenizeNormalized(expectedTitle);
  const expectedSec =
    expectedDurationMs && expectedDurationMs > 0
      ? Math.round(expectedDurationMs / 1000)
      : null;

  let best: T | null = null;
  let bestScore = -Infinity;

  candidates.forEach((cand, idx) => {
    let score = Math.max(0, 10 - idx * 2); // slight preference for top search rank
    const candTitleLower = cand.title.toLowerCase();
    const candArtistLower = cand.artistLine.toLowerCase();

    if (!isCleanStudioVariantMatch(cand.title, expectedTitle)) {
      score -= 40;
    }

    const titleHits = titleTokens.filter((t) => candTitleLower.includes(t)).length;
    score += titleHits * 12;

    const artistHits = artistTokens.filter((t) => candArtistLower.includes(t)).length;
    score += artistHits * 15;

    if (cand.durationSec !== null) {
      if (cand.durationSec < 45) score -= 50;
      if (expectedSec !== null) {
        const diff = Math.abs(cand.durationSec - expectedSec);
        if (diff <= 5) score += 20;
        else if (diff <= 15) score += 10;
        else if (diff > 60) score -= 25;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  });

  return best;
}

