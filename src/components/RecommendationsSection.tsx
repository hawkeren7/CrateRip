import React, { memo, useEffect, useState } from 'react';
import {
  Heart,
  Loader2,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { CustomCrate, TrackItem } from '../types/playlist.ts';
import {
  RECOMMENDATION_MOODS,
  type RecommendationMoodId,
} from '../utils/recommendations.ts';
import { formatDuration } from '../utils/spotify.ts';

const DEFAULT_COVER = '/src/assets/images/default_album_cover_1797432144430.jpg';

interface RecommendationsSectionProps {
  moodId: RecommendationMoodId;
  onSelectMood: (moodId: RecommendationMoodId) => void;
  seedTrack: TrackItem | null;
  seedQuery: string | null;
  onSubmitSeedQuery: (query: string) => void;
  onClearSeed: () => void;
  basisLabel: string;
  tracks: TrackItem[];
  isLoading: boolean;
  error: string | null;
  onRefresh: () => void;
  onPlayTrack: (track: TrackItem, contextTracks: TrackItem[]) => void;
  onPlayAll: (tracks: TrackItem[]) => void;
  onFindSimilar: (track: TrackItem) => void;
  onStartRadio: (track: TrackItem) => void;
  playingTrackKey: string | null;
  isAudioPlaying: boolean;
  likedIds: Set<string>;
  onToggleLike: (track: TrackItem) => void;
  crates: CustomCrate[];
  onAddToCrate: (crateId: string, track: TrackItem) => void;
}

export const RecommendationsSection = memo(function RecommendationsSection({
  moodId,
  onSelectMood,
  seedTrack,
  seedQuery,
  onSubmitSeedQuery,
  onClearSeed,
  basisLabel,
  tracks,
  isLoading,
  error,
  onRefresh,
  onPlayTrack,
  onPlayAll,
  onFindSimilar,
  onStartRadio,
  playingTrackKey,
  isAudioPlaying,
  likedIds,
  onToggleLike,
  crates,
  onAddToCrate,
}: RecommendationsSectionProps) {
  const [seedInput, setSeedInput] = useState(seedQuery ?? '');
  const [openCrateMenuTrackId, setOpenCrateMenuTrackId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    setSeedInput(seedQuery ?? '');
  }, [seedQuery]);

  useEffect(() => {
    if (!openCrateMenuTrackId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenCrateMenuTrackId(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-rec-crate-menu]')) {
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

  const handleSeedFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = seedInput.trim();
    if (trimmed.length < 2) return;
    onSubmitSeedQuery(trimmed);
  };

  const hasCustomSeed = Boolean(seedTrack || (seedQuery && seedQuery.trim().length >= 2));

  return (
    <section
      aria-labelledby="recommended-songs-heading"
      className="rounded-xl border border-white/10 bg-[#12161B] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#1DB954] shrink-0" aria-hidden="true" />
            <h2
              id="recommended-songs-heading"
              className="font-display text-lg sm:text-xl font-semibold text-white"
            >
              Recommended Songs
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#9CA3AF] truncate">{basisLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={handleSeedFormSubmit}
            className="flex items-center gap-1.5 w-full sm:w-auto"
          >
            <div className="relative flex-1 sm:w-60">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#6B7280]"
                aria-hidden="true"
              />
              <label htmlFor="rec-seed-input" className="sr-only">
                Search an artist, song, or mood for recommendations
              </label>
              <input
                id="rec-seed-input"
                type="text"
                value={seedInput}
                onChange={(e) => setSeedInput(e.target.value)}
                placeholder="Recommend by artist or song..."
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-lg border border-white/12 bg-[#0B0E11] pl-8 pr-7 py-1.5 text-xs text-white placeholder:text-[#6B7280] focus:border-[#1DB954] focus:outline-none"
              />
              {seedInput && (
                <button
                  type="button"
                  aria-label="Clear recommendation search"
                  onClick={() => {
                    setSeedInput('');
                    if (hasCustomSeed) onClearSeed();
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#6B7280] hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={seedInput.trim().length < 2 || isLoading}
              className="rounded-lg border border-white/12 bg-[#171C23] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#222A35] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              Find
            </button>
          </form>

          <button
            type="button"
            disabled={tracks.length === 0}
            onClick={() => onPlayAll(tracks)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1DB954] px-3 py-1.5 text-xs font-semibold text-[#06120A] hover:bg-[#22C55E] disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Play All</span>
          </button>

          <button
            type="button"
            disabled={isLoading}
            onClick={onRefresh}
            aria-label="Refresh song recommendations"
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#0B0E11] px-3 py-1.5 text-xs font-medium text-[#D1D5DB] hover:border-white/25 hover:text-white disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Mood / Genre underline tab strip */}
      <div className="flex items-center justify-between gap-3 border-b border-white/8 overflow-x-auto">
        <div
          role="tablist"
          aria-label="Recommendation moods and genres"
          className="flex items-center gap-1 min-w-max"
        >
          {RECOMMENDATION_MOODS.map((mood) => {
            const active = !hasCustomSeed && moodId === mood.id;
            return (
              <button
                key={mood.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectMood(mood.id)}
                className={`relative px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'text-[#4ADE80]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                {mood.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-1.5 bottom-0 h-[2px] bg-[#1DB954]"
                  />
                )}
              </button>
            );
          })}
        </div>

        {hasCustomSeed && (
          <button
            type="button"
            onClick={onClearSeed}
            className="mb-1.5 inline-flex shrink-0 items-center gap-1 rounded-md border border-[#1DB954]/40 bg-[#1DB954]/10 px-2 py-1 text-[11px] font-medium text-[#4ADE80] hover:bg-[#1DB954]/20 cursor-pointer whitespace-nowrap"
          >
            <span>Reset seed</span>
            <X className="h-3 w-3" aria-hidden="true" />
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#FCA5A5]"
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

      {isLoading && tracks.length === 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5" aria-busy="true">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="flex items-center gap-3 rounded-lg border border-white/6 bg-[#0E1217] p-2.5 animate-pulse"
            >
              <div className="h-12 w-12 shrink-0 rounded bg-white/8" />
              <div className="flex-1 space-y-2 min-w-0">
                <div className="h-3 w-2/3 rounded bg-white/10" />
                <div className="h-2.5 w-1/2 rounded bg-white/6" />
              </div>
              <div className="h-3 w-9 rounded bg-white/6" />
            </div>
          ))}
        </div>
      )}

      {!isLoading && !error && tracks.length === 0 && (
        <div className="rounded-lg border border-white/8 bg-[#0E1217] p-8 text-center text-xs text-[#9CA3AF]">
          No recommendations found for that seed. Try another artist name, song title, or mood tab.
        </div>
      )}

      {tracks.length > 0 && (
        <div
          className={`grid grid-cols-1 md:grid-cols-2 gap-2.5 transition-opacity ${
            isLoading ? 'opacity-60' : 'opacity-100'
          }`}
        >
          {tracks.map((track) => {
            const isCurrent = playingTrackKey === `stream:${track.id}`;
            const isPlayingThis = isCurrent && isAudioPlaying;
            const isLiked = likedIds.has(track.id);
            const menuOpen = openCrateMenuTrackId === track.id;

            return (
              <div
                key={track.id}
                className={`group relative flex items-center gap-3 rounded-lg border p-2.5 transition-colors ${
                  isCurrent
                    ? 'border-[#1DB954]/50 bg-[#1DB954]/8'
                    : 'border-white/8 bg-[#0E1217] hover:border-white/18 hover:bg-[#161C24]'
                }`}
              >
                <button
                  type="button"
                  aria-label={
                    isPlayingThis ? `Pause ${track.title}` : `Play ${track.title}`
                  }
                  onClick={() => onPlayTrack(track, tracks)}
                  className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md border border-white/10 bg-[#0B0E11] cursor-pointer"
                >
                  <img
                    src={track.coverArtUrl || DEFAULT_COVER}
                    alt={`${track.title} album art`}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                    onError={(e) => {
                      e.currentTarget.src = DEFAULT_COVER;
                    }}
                  />
                  <span
                    className={`absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity ${
                      isPlayingThis
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                    }`}
                  >
                    {isPlayingThis ? (
                      <Pause
                        className="h-4 w-4 fill-current text-[#4ADE80]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Play
                        className="h-4 w-4 fill-current text-white"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track, tracks)}
                    className={`block w-full truncate text-left text-sm font-medium cursor-pointer ${
                      isCurrent ? 'text-[#4ADE80]' : 'text-white hover:underline'
                    }`}
                  >
                    {track.title}
                  </button>
                  <div className="truncate text-xs text-[#9CA3AF] mt-0.5">
                    {track.artist}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label={
                      isLiked
                        ? `Remove ${track.title} from liked songs`
                        : `Like ${track.title}`
                    }
                    onClick={() => onToggleLike(track)}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer ${
                      isLiked
                        ? 'text-[#1DB954] hover:bg-white/8'
                        : 'text-[#6B7280] hover:bg-white/8 hover:text-white'
                    }`}
                  >
                    <Heart
                      className={`h-3.5 w-3.5 ${isLiked ? 'fill-current' : ''}`}
                      aria-hidden="true"
                    />
                  </button>

                  <button
                    type="button"
                    aria-label={`Find songs similar to ${track.title}`}
                    title="More like this"
                    onClick={() => onFindSimilar(track)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#6B7280] hover:bg-[#1DB954]/15 hover:text-[#4ADE80] transition-colors cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    aria-label={`Start Song Radio for ${track.title}`}
                    title="Go to Song Radio"
                    onClick={() => onStartRadio(track)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#6B7280] hover:bg-[#1DB954]/15 hover:text-[#4ADE80] transition-colors cursor-pointer"
                  >
                    <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  <div className="relative" data-rec-crate-menu>
                    <button
                      type="button"
                      aria-label={`Add ${track.title} to a crate`}
                      aria-expanded={menuOpen}
                      onClick={() =>
                        setOpenCrateMenuTrackId((prev) =>
                          prev === track.id ? null : track.id,
                        )
                      }
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#6B7280] hover:bg-white/8 hover:text-white transition-colors cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    {menuOpen && (
                      <div className="absolute right-0 bottom-full mb-1.5 z-40 w-44 rounded-lg border border-white/15 bg-[#161C24] p-1.5 shadow-xl">
                        <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                          Add to crate
                        </div>
                        {crates.length === 0 ? (
                          <div className="px-2 py-1.5 text-[11px] text-[#9CA3AF]">
                            Create a crate in the sidebar first.
                          </div>
                        ) : (
                          crates.map((crate) => {
                            const exists = crate.tracks.some(
                              (t) => t.id === track.id,
                            );
                            return (
                              <button
                                key={crate.id}
                                type="button"
                                disabled={exists}
                                onClick={() => {
                                  onAddToCrate(crate.id, track);
                                  setOpenCrateMenuTrackId(null);
                                }}
                                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs text-[#E6E9EE] hover:bg-white/10 disabled:opacity-50 cursor-pointer"
                              >
                                <span className="truncate">{crate.name}</span>
                                {exists && (
                                  <span className="text-[10px] text-[#4ADE80]">
                                    Added
                                  </span>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>

                  <span className="hidden sm:inline-block w-10 text-right font-mono text-[11px] text-[#6B7280] tabular-nums">
                    {formatDuration(track.durationMs)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {isLoading && tracks.length > 0 && (
        <div className="flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#4ADE80]" aria-hidden="true" />
          <span>Refreshing recommendations...</span>
        </div>
      )}
    </section>
  );
});
