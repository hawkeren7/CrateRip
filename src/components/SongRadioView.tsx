import { memo } from 'react';
import {
  FolderPlus,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Shuffle,
} from 'lucide-react';
import type {
  CustomCrate,
  DownloadJobState,
  TrackDownloadState,
  TrackItem,
} from '../types/playlist.ts';
import { TrackTable } from './TrackTable.tsx';

const DEFAULT_COVER = '/src/assets/images/default_album_cover_1797432144430.jpg';

interface SongRadioViewProps {
  seedTrack: TrackItem;
  subtitle: string;
  tracks: TrackItem[];
  isLoading: boolean;
  error: string | null;
  selectedIds: Set<string>;
  onToggleTrack: (trackId: string) => void;
  onSelectAll: (visibleIds: string[]) => void;
  onClearSelection: () => void;
  activeJob: DownloadJobState | null;
  playingTrackKey: string | null;
  isAudioPlaying: boolean;
  onPlayTrack: (
    track: TrackItem,
    jobTrack: TrackDownloadState | null,
    contextTracks: TrackItem[],
  ) => void;
  onPlayAll: (tracks: TrackItem[], useShuffle: boolean) => void;
  onRefresh: () => void;
  onSaveAsCrate: (name: string, tracks: TrackItem[]) => void;
  onStartRadio: (track: TrackItem) => void;
  likedIds: Set<string>;
  onToggleLike: (track: TrackItem) => void;
  crates: CustomCrate[];
  onAddToCrate: (crateId: string, track: TrackItem) => void;
}

export const SongRadioView = memo(function SongRadioView({
  seedTrack,
  subtitle,
  tracks,
  isLoading,
  error,
  selectedIds,
  onToggleTrack,
  onSelectAll,
  onClearSelection,
  activeJob,
  playingTrackKey,
  isAudioPlaying,
  onPlayTrack,
  onPlayAll,
  onRefresh,
  onSaveAsCrate,
  onStartRadio,
  likedIds,
  onToggleLike,
  crates,
  onAddToCrate,
}: SongRadioViewProps) {
  const coverSrc = seedTrack.coverArtUrl || DEFAULT_COVER;
  const stationTitle = `${seedTrack.title} Radio`;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-white/10 bg-[#12161B] p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row gap-5 lg:items-center justify-between">
          <div className="flex items-center gap-4 sm:gap-5 min-w-0">
            <div className="relative h-20 w-20 sm:h-28 sm:w-28 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#0B0E11]">
              <img
                src={coverSrc}
                alt={`${seedTrack.title} radio cover`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
                onError={(e) => {
                  e.currentTarget.src = DEFAULT_COVER;
                }}
              />
              <span
                aria-hidden="true"
                className="absolute bottom-1.5 right-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#0B0E11]/90 border border-[#1DB954]/50 text-[#4ADE80]"
              >
                <Radio className="h-3.5 w-3.5" />
              </span>
            </div>

            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#4ADE80]">
                Song Radio
              </div>
              <h1 className="mt-1 font-display text-xl sm:text-2xl font-semibold text-white line-clamp-2 [text-wrap:balance]">
                {stationTitle}
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm text-[#9CA3AF]">
                {subtitle}
                {tracks.length > 0 && (
                  <span className="whitespace-nowrap">
                    {' · '}
                    <span className="font-mono tabular-nums">
                      {tracks.length} tracks
                    </span>
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => onPlayAll(tracks, false)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1DB954] px-4 py-2.5 text-sm font-semibold text-[#06120A] hover:bg-[#22C55E] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[40px]"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              <span>Play Radio</span>
            </button>

            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => onPlayAll(tracks, true)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#171C23] px-3.5 py-2.5 text-sm font-semibold text-white hover:bg-[#1E252E] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[40px]"
            >
              <Shuffle className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
              <span>Shuffle</span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={onRefresh}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#0B0E11] px-3.5 py-2.5 text-sm font-medium text-[#D1D5DB] hover:border-white/25 hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[40px]"
            >
              <RefreshCw
                className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh Mix</span>
            </button>

            <button
              type="button"
              disabled={tracks.length === 0}
              onClick={() => onSaveAsCrate(stationTitle.slice(0, 48), tracks)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#0B0E11] px-3.5 py-2.5 text-sm font-medium text-[#D1D5DB] hover:border-[#1DB954]/50 hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[40px]"
            >
              <FolderPlus className="h-4 w-4 text-[#4ADE80]" aria-hidden="true" />
              <span>Save Crate</span>
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 px-4 py-3 flex items-center justify-between gap-3 text-sm text-[#FCA5A5]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="font-semibold text-white underline underline-offset-2 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {isLoading && tracks.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-[#12161B] p-12 flex flex-col items-center justify-center gap-3 text-sm text-[#9CA3AF]">
          <Loader2
            className="h-6 w-6 animate-spin text-[#1DB954]"
            aria-hidden="true"
          />
          <span>Building Song Radio from &ldquo;{seedTrack.title}&rdquo;...</span>
        </div>
      ) : tracks.length > 0 ? (
        <TrackTable
          tracks={tracks}
          selectedIds={selectedIds}
          onToggleTrack={onToggleTrack}
          onSelectAll={onSelectAll}
          onClearSelection={onClearSelection}
          activeJob={activeJob}
          playingTrackKey={playingTrackKey}
          isAudioPlaying={isAudioPlaying}
          onPlayTrack={(t, jt) => onPlayTrack(t, jt, tracks)}
          likedIds={likedIds}
          onToggleLike={onToggleLike}
          crates={crates}
          onAddToCrate={onAddToCrate}
          onStartRadio={onStartRadio}
        />
      ) : (
        <div className="rounded-xl border border-white/10 bg-[#12161B] p-10 text-center text-sm text-[#9CA3AF]">
          Could not find similar tracks for this station. Try refreshing the mix or choosing another song.
        </div>
      )}
    </div>
  );
});
