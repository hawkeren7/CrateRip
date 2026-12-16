import { Download, Loader2, Play, Shuffle } from 'lucide-react';
import type {
  AudioFormatId,
  AudioSourceMode,
  PlaylistMetadata,
} from '../types/playlist.ts';
import { AUDIO_PRESET_LIST } from '../utils/audio.ts';
import { formatTotalDuration } from '../utils/spotify.ts';

interface PlaylistHeaderProps {
  playlist: PlaylistMetadata;
  selectedCount: number;
  formatId: AudioFormatId;
  onFormatChange: (val: AudioFormatId) => void;
  sourceMode: AudioSourceMode;
  onSourceModeChange: (val: AudioSourceMode) => void;
  embedCover: boolean;
  onEmbedCoverChange: (val: boolean) => void;
  onStartDownload: () => void;
  onPlayAll: () => void;
  onShufflePlay: () => void;
  isStartingJob: boolean;
  isJobRunning: boolean;
}

export function PlaylistHeader({
  playlist,
  selectedCount,
  formatId,
  onFormatChange,
  sourceMode,
  onSourceModeChange,
  embedCover,
  onEmbedCoverChange,
  onStartDownload,
  onPlayAll,
  onShufflePlay,
  isStartingJob,
  isJobRunning,
}: PlaylistHeaderProps) {
  const coverSrc =
    playlist.coverArtUrl ||
    '/src/assets/images/default_album_cover_1797432144430.jpg';

  return (
    <div className="rounded-xl border border-white/10 bg-[#12161B] p-5 sm:p-6">
      <div className="flex flex-col lg:flex-row gap-5 lg:items-center justify-between">
        <div className="flex items-center gap-4 sm:gap-5 min-w-0">
          <div className="h-20 w-20 sm:h-28 sm:w-28 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#0B0E11]">
            <img
              src={coverSrc}
              alt={`${playlist.title} cover art`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              onError={(e) => {
                e.currentTarget.src =
                  '/src/assets/images/default_album_cover_1797432144430.jpg';
              }}
            />
          </div>

          <div className="min-w-0">
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-white line-clamp-2 [text-wrap:balance]">
              {playlist.title}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-[#9CA3AF]">
              <span className="text-[#D1D5DB]">{playlist.subtitle}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {playlist.tracks.length}{' '}
                {playlist.tracks.length === 1 ? 'track' : 'tracks'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatTotalDuration(playlist.totalDurationMs)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onPlayAll}
            disabled={playlist.tracks.length === 0}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#171C23] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1E252E] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[42px]"
          >
            <Play className="h-4 w-4 fill-current text-[#1DB954]" aria-hidden="true" />
            <span>Play All</span>
          </button>

          <button
            type="button"
            onClick={onShufflePlay}
            disabled={playlist.tracks.length === 0}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#171C23] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1E252E] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[42px]"
          >
            <Shuffle className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
            <span>Shuffle</span>
          </button>

          <button
            type="button"
            onClick={onStartDownload}
            disabled={selectedCount === 0 || isStartingJob || isJobRunning}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1DB954] px-5 py-2.5 text-sm font-semibold text-[#06120A] hover:bg-[#22C55E] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer min-h-[42px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            {isStartingJob || isJobRunning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Processing Queue</span>
              </>
            ) : (
              <>
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download Selected ({selectedCount})</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4 border-t border-white/8 pt-5">
        <div>
          <label
            htmlFor="audio-format-select"
            className="block text-xs font-medium text-[#9CA3AF] mb-1.5"
          >
            Output Quality &amp; Format
          </label>
          <select
            id="audio-format-select"
            value={formatId}
            onChange={(e) => onFormatChange(e.target.value as AudioFormatId)}
            className="w-full rounded-lg border border-white/12 bg-[#0B0E11] px-3 py-2 text-sm text-white focus:border-[#1DB954] focus:outline-none focus:ring-2 focus:ring-[#1DB954]/30"
          >
            {AUDIO_PRESET_LIST.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label} ({preset.bitrateLabel})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="audio-source-select"
            className="block text-xs font-medium text-[#9CA3AF] mb-1.5"
          >
            Audio Source Mode
          </label>
          <select
            id="audio-source-select"
            value={sourceMode}
            onChange={(e) =>
              onSourceModeChange(e.target.value as AudioSourceMode)
            }
            className="w-full rounded-lg border border-white/12 bg-[#0B0E11] px-3 py-2 text-sm text-white focus:border-[#1DB954] focus:outline-none focus:ring-2 focus:ring-[#1DB954]/30"
          >
            <option value="auto">Auto (Full Track → Official Preview)</option>
            <option value="full_only">Full Track Only (YouTube / Audius)</option>
            <option value="preview_only">Official Preview (Fast 30s)</option>
          </select>
        </div>

        <div className="flex items-end pb-1.5 md:col-span-2 2xl:col-span-1">
          <label className="inline-flex items-center gap-2.5 text-sm text-[#D1D5DB] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={embedCover}
              onChange={(e) => onEmbedCoverChange(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-[#0B0E11] accent-[#1DB954] cursor-pointer"
            />
            <span>Embed cover art &amp; ID3 tags</span>
          </label>
        </div>
      </div>
    </div>
  );
}
