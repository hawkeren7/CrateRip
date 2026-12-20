import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Heart,
  Loader2,
  Pause,
  Play,
  Plus,
  Radio,
  Search,
  Trash2,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CustomCrate,
  DownloadJobState,
  TrackDownloadState,
  TrackItem,
} from '../types/playlist.ts';
import { formatBytes, formatSampleRate } from '../utils/audio.ts';
import { formatDuration } from '../utils/spotify.ts';

type StatusFilter = 'all' | 'ready' | 'active' | 'failed';

interface TrackTableProps {
  tracks: TrackItem[];
  selectedIds: Set<string>;
  onToggleTrack: (trackId: string) => void;
  onSelectAll: (visibleIds: string[]) => void;
  onClearSelection: () => void;
  activeJob: DownloadJobState | null;
  playingTrackKey: string | null;
  isAudioPlaying: boolean;
  onPlayTrack: (track: TrackItem, jobTrack: TrackDownloadState | null) => void;
  likedIds: Set<string>;
  onToggleLike: (track: TrackItem) => void;
  crates: CustomCrate[];
  onAddToCrate: (crateId: string, track: TrackItem) => void;
  onRemoveFromCurrentCrate?: (trackId: string) => void;
  onStartRadio?: (track: TrackItem) => void;
}

export const TrackTable = memo(function TrackTable({
  tracks,
  selectedIds,
  onToggleTrack,
  onSelectAll,
  onClearSelection,
  activeJob,
  playingTrackKey,
  isAudioPlaying,
  onPlayTrack,
  likedIds,
  onToggleLike,
  crates,
  onAddToCrate,
  onRemoveFromCurrentCrate,
  onStartRadio,
}: TrackTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [openCrateMenuTrackId, setOpenCrateMenuTrackId] = useState<string | null>(
    null,
  );
  const tableWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openCrateMenuTrackId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenCrateMenuTrackId(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-crate-menu-root]')) {
        setOpenCrateMenuTrackId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [openCrateMenuTrackId]);

  const jobTrackMap = useMemo(() => {
    const map = new Map<string, TrackDownloadState>();
    if (activeJob) {
      for (const jt of activeJob.tracks) {
        map.set(jt.trackId, jt);
      }
    }
    return map;
  }, [activeJob]);

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tracks.filter((t) => {
      const jt = jobTrackMap.get(t.id);
      if (statusFilter === 'ready' && jt?.status !== 'ready') return false;
      if (
        statusFilter === 'active' &&
        (!jt ||
          !['queued', 'resolving', 'downloading', 'transcoding'].includes(
            jt.status,
          ))
      ) {
        return false;
      }
      if (statusFilter === 'failed' && jt?.status !== 'failed') return false;

      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q)
      );
    });
  }, [tracks, searchQuery, statusFilter, jobTrackMap]);

  const visibleIds = useMemo(
    () => filteredTracks.map((t) => t.id),
    [filteredTracks],
  );

  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  return (
    <div
      ref={tableWrapperRef}
      className="rounded-xl border border-white/10 bg-[#12161B] overflow-visible"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/8 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6B7280]"
              aria-hidden="true"
            />
            <label htmlFor="track-filter-input" className="sr-only">
              Filter tracks by title or artist
            </label>
            <input
              id="track-filter-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by track or artist..."
              className="w-full rounded-lg border border-white/12 bg-[#0B0E11] pl-9 pr-3 py-1.5 text-sm text-white placeholder:text-[#6B7280] focus:border-[#1DB954] focus:outline-none focus:ring-2 focus:ring-[#1DB954]/30"
            />
          </div>

          {activeJob && (
            <div
              role="tablist"
              aria-label="Filter tracks by download status"
              className="flex items-center gap-1 rounded-lg bg-[#0B0E11] p-1 border border-white/8"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'ready', label: 'Ready' },
                  { id: 'active', label: 'Active' },
                  { id: 'failed', label: 'Failed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-[#1D242E] text-white'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono text-[#9CA3AF] tabular-nums">
            Showing {filteredTracks.length} of {tracks.length}
          </span>
          <span aria-hidden="true" className="text-white/15">
            |
          </span>
          <button
            type="button"
            onClick={() =>
              allVisibleSelected
                ? onClearSelection()
                : onSelectAll(visibleIds)
            }
            className="font-medium text-[#D1D5DB] hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            {allVisibleSelected ? 'Clear Selection' : 'Select All Visible'}
          </button>
        </div>
      </div>

      {filteredTracks.length === 0 ? (
        <div className="p-10 text-center">
          <p className="text-sm font-medium text-white">No tracks match your filter</p>
          <p className="mt-1 text-xs text-[#9CA3AF]">
            Clear your search query or switch the status filter back to All.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('all');
            }}
            className="mt-4 rounded-lg border border-white/12 bg-[#171C23] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1E252E] cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-white/8 text-[11px] font-medium text-[#9CA3AF]">
                <th scope="col" className="w-10 py-2.5 pl-4 pr-2">
                  <input
                    type="checkbox"
                    aria-label="Select all visible tracks"
                    checked={allVisibleSelected}
                    onChange={() =>
                      allVisibleSelected
                        ? onClearSelection()
                        : onSelectAll(visibleIds)
                    }
                    className="h-4 w-4 rounded border-white/20 bg-[#0B0E11] accent-[#1DB954] cursor-pointer"
                  />
                </th>
                <th scope="col" className="w-9 py-2.5 px-2 text-right font-mono">
                  #
                </th>
                <th scope="col" className="py-2.5 px-3">
                  Track
                </th>
                <th scope="col" className="w-16 py-2.5 px-2.5 text-right font-mono whitespace-nowrap">
                  Length
                </th>
                <th scope="col" className="min-w-[185px] py-2.5 px-3 hidden sm:table-cell whitespace-nowrap">
                  Audio Output
                </th>
                <th scope="col" className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6 text-sm">
              {filteredTracks.map((track, idx) => {
                const isSelected = selectedIds.has(track.id);
                const isLiked = likedIds.has(track.id);
                const jt = jobTrackMap.get(track.id) ?? null;
                const trackPlayKey =
                  jt?.status === 'ready' && activeJob
                    ? `job:${activeJob.jobId}:${track.id}`
                    : `stream:${track.id}`;
                const isCurrentRow = playingTrackKey === trackPlayKey;
                const isThisPlaying = isCurrentRow && isAudioPlaying;
                const canPlay = Boolean(track.title);

                return (
                  <tr
                    key={track.id}
                    className={`transition-colors hover:bg-white/[0.03] ${
                      isSelected ? 'bg-[#1DB954]/[0.04]' : ''
                    }`}
                  >
                    <td className="py-2.5 pl-4 pr-2 align-middle">
                      <input
                        type="checkbox"
                        aria-label={`Select ${track.title}`}
                        checked={isSelected}
                        onChange={() => onToggleTrack(track.id)}
                        className="h-4 w-4 rounded border-white/20 bg-[#0B0E11] accent-[#1DB954] cursor-pointer"
                      />
                    </td>

                    <td className="py-2.5 px-2 text-right font-mono text-xs text-[#6B7280] tabular-nums align-middle">
                      {idx + 1}
                    </td>

                    <td className="py-2.5 px-3 align-middle">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={
                            track.coverArtUrl ||
                            '/src/assets/images/default_album_cover_1797432144430.jpg'
                          }
                          alt={`${track.title} cover`}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="h-9 w-9 shrink-0 rounded object-cover border border-white/8 bg-[#0B0E11]"
                          onError={(e) => {
                            e.currentTarget.src =
                              '/src/assets/images/default_album_cover_1797432144430.jpg';
                          }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`font-medium truncate max-w-[160px] sm:max-w-[200px] 2xl:max-w-[280px] ${
                                isCurrentRow ? 'text-[#4ADE80]' : 'text-white'
                              }`}
                            >
                              {track.title}
                            </span>
                            {track.explicit && (
                              <span
                                title="Explicit"
                                className="font-mono text-[10px] font-semibold text-[#9CA3AF] shrink-0"
                              >
                                [E]
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#9CA3AF] truncate max-w-[160px] sm:max-w-[200px] 2xl:max-w-[280px]">
                            {track.artist}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-2.5 px-2.5 text-right font-mono text-xs text-[#9CA3AF] tabular-nums align-middle whitespace-nowrap">
                      {formatDuration(track.durationMs)}
                    </td>

                    <td className="py-2.5 px-3 align-middle hidden sm:table-cell">
                      {!jt ? (
                        <span className="text-xs text-[#6B7280] whitespace-nowrap">
                          Full song playback &amp; export
                        </span>
                      ) : jt.status === 'ready' ? (
                        <div className="flex flex-col gap-0.5 min-w-[175px]">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-[#4ADE80] whitespace-nowrap">
                            <CheckCircle2
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              {jt.probe?.codec || 'AUDIO'}
                              {jt.probe?.bitrateKbps
                                ? ` · ${jt.probe.bitrateKbps} kbps`
                                : ''}
                              {jt.probe?.sizeBytes
                                ? ` · ${formatBytes(jt.probe.sizeBytes)}`
                                : ''}
                            </span>
                          </div>
                          <span className="text-[11px] text-[#9CA3AF] whitespace-nowrap truncate max-w-[215px]">
                            {[
                              formatSampleRate(jt.probe?.sampleRateHz ?? null),
                              jt.sourceLabel,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </div>
                      ) : jt.status === 'failed' ? (
                        <div className="flex items-start gap-1.5 text-xs text-[#FCA5A5]">
                          <AlertTriangle
                            className="h-3.5 w-3.5 mt-0.5 shrink-0 text-[#F87171]"
                            aria-hidden="true"
                          />
                          <span className="line-clamp-2">
                            {jt.error || 'Failed'}
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs text-[#FBBF24] whitespace-nowrap">
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin shrink-0"
                            aria-hidden="true"
                          />
                          <span className="capitalize">{jt.status}...</span>
                        </div>
                      )}
                    </td>

                    <td className="py-2.5 pl-2 pr-4 align-middle text-right">
                      <div className="relative inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          aria-label={
                            isLiked
                              ? `Remove ${track.title} from Liked Songs`
                              : `Like ${track.title}`
                          }
                          aria-pressed={isLiked}
                          onClick={() => onToggleLike(track)}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                            isLiked
                              ? 'border-[#1DB954]/40 bg-[#1DB954]/15 text-[#4ADE80]'
                              : 'border-white/10 bg-[#171C23] text-[#9CA3AF] hover:border-white/25 hover:text-white'
                          }`}
                        >
                          <Heart
                            className={`h-3.5 w-3.5 ${isLiked ? 'fill-current' : ''}`}
                            aria-hidden="true"
                          />
                        </button>

                        {onStartRadio && (
                          <button
                            type="button"
                            aria-label={`Start Song Radio for ${track.title}`}
                            title="Go to Song Radio"
                            onClick={() => onStartRadio(track)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#171C23] text-[#9CA3AF] hover:border-[#1DB954]/50 hover:text-[#4ADE80] transition-colors cursor-pointer"
                          >
                            <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}

                        {crates.length > 0 && !onRemoveFromCurrentCrate && (
                          <div className="relative" data-crate-menu-root>
                            <button
                              type="button"
                              aria-label={`Add ${track.title} to crate`}
                              onClick={() =>
                                setOpenCrateMenuTrackId((prev) =>
                                  prev === track.id ? null : track.id,
                                )
                              }
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#171C23] text-[#9CA3AF] hover:border-white/25 hover:text-white transition-colors cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>

                            {openCrateMenuTrackId === track.id && (
                              <div
                                role="menu"
                                className="absolute right-0 top-9 z-30 w-44 rounded-lg border border-white/15 bg-[#161C24] p-1.5 text-left shadow-xl"
                              >
                                <div className="px-2 py-1 text-[11px] font-medium text-[#9CA3AF]">
                                  Add to crate
                                </div>
                                {crates.map((crate) => (
                                  <button
                                    key={crate.id}
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      onAddToCrate(crate.id, track);
                                      setOpenCrateMenuTrackId(null);
                                    }}
                                    className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-white hover:bg-white/10 cursor-pointer"
                                  >
                                    <span className="truncate">{crate.name}</span>
                                    <span className="font-mono text-[10px] text-[#6B7280] tabular-nums">
                                      {crate.tracks.length}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {onRemoveFromCurrentCrate && (
                          <button
                            type="button"
                            aria-label={`Remove ${track.title} from crate`}
                            onClick={() => onRemoveFromCurrentCrate(track.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-[#171C23] text-[#9CA3AF] hover:border-[#DC2626]/40 hover:text-[#FCA5A5] transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={!canPlay}
                          aria-label={
                            isThisPlaying
                              ? `Pause ${track.title}`
                              : `Play ${track.title}`
                          }
                          onClick={() => onPlayTrack(track, jt)}
                          className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                            isCurrentRow
                              ? 'border-[#1DB954]/60 bg-[#1DB954]/15 text-[#4ADE80]'
                              : 'border-white/10 bg-[#171C23] text-[#E6E9EE] hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {isThisPlaying ? (
                            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>

                        {jt?.status === 'ready' && activeJob && (
                          <a
                            href={`/api/jobs/${activeJob.jobId}/tracks/${track.id}/file?download=1`}
                            download={jt.outputFilename || undefined}
                            aria-label={`Download ${track.title}`}
                            className="inline-flex h-8 items-center gap-1 rounded-md bg-[#1DB954] px-2.5 text-xs font-semibold text-[#06120A] hover:bg-[#22C55E] transition-colors whitespace-nowrap"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Save</span>
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
});
