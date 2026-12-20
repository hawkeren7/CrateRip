export type SpotifyEntityType = 'playlist' | 'album' | 'track';

export type AudioFormatId =
  | 'mp3_320'
  | 'flac'
  | 'aac_256'
  | 'opus_192'
  | 'mp3_192';

export type AudioSourceMode = 'auto' | 'full_only' | 'preview_only';

export type RepeatMode = 'off' | 'all' | 'one';

export type WorkspaceTab =
  | 'discover'
  | 'playlist'
  | 'radio'
  | 'liked'
  | 'crate'
  | 'queue'
  | 'specs';

export interface AudioQualityPreset {
  id: AudioFormatId;
  label: string;
  shortLabel: string;
  extension: 'mp3' | 'flac' | 'm4a' | 'opus';
  mimeType: string;
  bitrateLabel: string;
  codecLabel: string;
  description: string;
  supportsEmbeddedCover: boolean;
}

export interface TrackItem {
  id: string;
  uri: string;
  trackNumber: number;
  title: string;
  artist: string;
  album: string;
  durationMs: number;
  explicit: boolean;
  coverArtUrl: string | null;
  audioPreviewUrl: string | null;
}

export interface PlaylistMetadata {
  id: string;
  type: SpotifyEntityType;
  title: string;
  subtitle: string;
  coverArtUrl: string | null;
  canonicalUrl: string;
  totalDurationMs: number;
  tracks: TrackItem[];
}

export interface CustomCrate {
  id: string;
  name: string;
  createdAt: number;
  tracks: TrackItem[];
}

export type TrackJobStatus =
  | 'queued'
  | 'resolving'
  | 'downloading'
  | 'transcoding'
  | 'ready'
  | 'failed';

export type PlaybackEngineMode = 'audio' | 'youtube';

export interface ResolvedStreamResponse {
  mode: PlaybackEngineMode;
  streamUrl: string | null;
  videoId: string | null;
  videoIds?: string[];
  sourceLabel: string;
  durationSec: number | null;
  fallbackPreviewUrl: string | null;
}

export type ResolvedAudioSource =
  | 'youtube_full'
  | 'jiosaavn_full'
  | 'audius_full'
  | 'spotify_preview'
  | 'itunes_preview'
  | 'none';

export interface AudioProbeSummary {
  codec: string;
  bitrateKbps: number | null;
  sampleRateHz: number | null;
  channels: number | null;
  durationSec: number | null;
  sizeBytes: number;
}

export interface TrackDownloadState {
  trackId: string;
  trackNumber: number;
  title: string;
  artist: string;
  album: string;
  coverArtUrl: string | null;
  status: TrackJobStatus;
  sourceUsed: ResolvedAudioSource;
  sourceLabel: string;
  outputFilename: string | null;
  probe: AudioProbeSummary | null;
  error: string | null;
}

export interface DownloadJobState {
  jobId: string;
  playlistTitle: string;
  formatId: AudioFormatId;
  sourceMode: AudioSourceMode;
  embedCover: boolean;
  createdAt: number;
  status: 'running' | 'completed' | 'completed_with_errors';
  completedCount: number;
  failedCount: number;
  totalCount: number;
  tracks: TrackDownloadState[];
}

export interface CuratedPlaylistCard {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  accentHex: string;
  genre: string;
}
