import { ArrowUpRight, Disc3, Download, Play, X } from 'lucide-react';
import { CURATED_PLAYLISTS } from '../data/curatedPlaylists.ts';
import type {
  AudioFormatId,
  AudioSourceMode,
  CustomCrate,
  DownloadJobState,
  PlaylistMetadata,
  TrackDownloadState,
  TrackItem,
} from '../types/playlist.ts';
import { AUDIO_PRESET_LIST } from '../utils/audio.ts';
import type { RecommendationMoodId } from '../utils/recommendations.ts';
import { RecommendationsSection } from './RecommendationsSection.tsx';
import { TrackTable } from './TrackTable.tsx';

interface DiscoverViewProps {
  onLoadSpotifyUrl: (url: string) => void;
  recentPlaylists: PlaylistMetadata[];
  searchQueryLabel: string | null;
  searchResults: TrackItem[];
  isSearching: boolean;
  selectedIds: Set<string>;
  onToggleTrack: (id: string) => void;
  onSelectAll: (ids: string[]) => void;
  onClearSelection: () => void;
  activeJob: DownloadJobState | null;
  playingTrackKey: string | null;
  isAudioPlaying: boolean;
  onPlayTrack: (
    track: TrackItem,
    jobTrack: TrackDownloadState | null,
    contextTracks: TrackItem[],
  ) => void;
  likedIds: Set<string>;
  onToggleLike: (track: TrackItem) => void;
  crates: CustomCrate[];
  onAddToCrate: (crateId: string, track: TrackItem) => void;
  formatId: AudioFormatId;
  onFormatChange: (val: AudioFormatId) => void;
  sourceMode: AudioSourceMode;
  onSourceModeChange: (val: AudioSourceMode) => void;
  onDownloadSearchSelection: () => void;
  isStartingJob: boolean;
  onClearSearch: () => void;
  recMoodId: RecommendationMoodId;
  onSelectRecMood: (moodId: RecommendationMoodId) => void;
  recSeedTrack: TrackItem | null;
  recSeedQuery: string | null;
  onSubmitRecSeedQuery: (query: string) => void;
  onClearRecSeed: () => void;
  recBasisLabel: string;
  recTracks: TrackItem[];
  isLoadingRecs: boolean;
  recError: string | null;
  onRefreshRecs: () => void;
  onPlayAllRecs: (tracks: TrackItem[]) => void;
  onFindSimilarTrack: (track: TrackItem) => void;
}

export function DiscoverView({
  onLoadSpotifyUrl,
  recentPlaylists,
  searchQueryLabel,
  searchResults,
  isSearching,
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
  formatId,
  onFormatChange,
  sourceMode,
  onSourceModeChange,
  onDownloadSearchSelection,
  isStartingJob,
  onClearSearch,
  recMoodId,
  onSelectRecMood,
  recSeedTrack,
  recSeedQuery,
  onSubmitRecSeedQuery,
  onClearRecSeed,
  recBasisLabel,
  recTracks,
  isLoadingRecs,
  recError,
  onRefreshRecs,
  onPlayAllRecs,
  onFindSimilarTrack,
}: DiscoverViewProps) {
  const selectedSearchCount = searchResults.filter((t) =>
    selectedIds.has(t.id),
  ).length;

  return (
    <div className="space-y-8">
      {searchQueryLabel && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-xl font-semibold text-white">
                  Search results for &ldquo;{searchQueryLabel}&rdquo;
                </h2>
                <button
                  type="button"
                  onClick={onClearSearch}
                  className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-[#12161B] px-2 py-1 text-[11px] font-medium text-[#9CA3AF] hover:text-white cursor-pointer"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              </div>
              <p className="mt-0.5 text-xs text-[#9CA3AF]">
                {isSearching
                  ? 'Searching catalog...'
                  : `${searchResults.length} playable tracks · play inline, heart, add to crates, or transcode`}
              </p>
            </div>

            {searchResults.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="search-format-select" className="sr-only">
                  Export format
                </label>
                <select
                  id="search-format-select"
                  value={formatId}
                  onChange={(e) => onFormatChange(e.target.value as AudioFormatId)}
                  className="rounded-lg border border-white/12 bg-[#12161B] px-3 py-1.5 text-xs text-white focus:border-[#1DB954] focus:outline-none"
                >
                  {AUDIO_PRESET_LIST.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <label htmlFor="search-source-select" className="sr-only">
                  Audio source mode
                </label>
                <select
                  id="search-source-select"
                  value={sourceMode}
                  onChange={(e) =>
                    onSourceModeChange(e.target.value as AudioSourceMode)
                  }
                  className="rounded-lg border border-white/12 bg-[#12161B] px-3 py-1.5 text-xs text-white focus:border-[#1DB954] focus:outline-none"
                >
                  <option value="auto">Auto Source</option>
                  <option value="full_only">Full Track Only</option>
                  <option value="preview_only">Preview Only</option>
                </select>
                <button
                  type="button"
                  disabled={selectedSearchCount === 0 || isStartingJob}
                  onClick={onDownloadSearchSelection}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1DB954] px-3.5 py-1.5 text-xs font-semibold text-[#06120A] hover:bg-[#22C55E] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download ({selectedSearchCount})</span>
                </button>
              </div>
            )}
          </div>

          {!isSearching && searchResults.length > 0 && (
            <TrackTable
              tracks={searchResults}
              selectedIds={selectedIds}
              onToggleTrack={onToggleTrack}
              onSelectAll={onSelectAll}
              onClearSelection={onClearSelection}
              activeJob={activeJob}
              playingTrackKey={playingTrackKey}
              isAudioPlaying={isAudioPlaying}
              onPlayTrack={(t, jt) => onPlayTrack(t, jt, searchResults)}
              likedIds={likedIds}
              onToggleLike={onToggleLike}
              crates={crates}
              onAddToCrate={onAddToCrate}
            />
          )}

          {!isSearching && searchResults.length === 0 && (
            <div className="rounded-xl border border-white/10 bg-[#12161B] p-8 text-center text-sm text-[#9CA3AF]">
              No tracks found for that search. Try a different song title or artist name.
            </div>
          )}
        </section>
      )}

      {!searchQueryLabel && (
        <section className="grid grid-cols-1 lg:grid-cols-12 rounded-xl border border-white/10 bg-[#12161B] overflow-hidden items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
                Stream, organize, and archive playlists in studio audio formats
              </h1>
              <p className="mt-2.5 text-sm text-[#9CA3AF] leading-relaxed">
                Search any artist or song in the top bar, load public Spotify playlists or albums, sculpt playback with the 5-band Equalizer, build custom crates, and export verified MP3 320 kbps, FLAC, AAC, or OPUS archives.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onLoadSpotifyUrl(CURATED_PLAYLISTS[0].url)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1DB954] px-4 py-2.5 text-sm font-semibold text-[#06120A] hover:bg-[#22C55E] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>Load Today&apos;s Top Hits</span>
              </button>
              <button
                type="button"
                onClick={() => onLoadSpotifyUrl(CURATED_PLAYLISTS[1].url)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/12 bg-[#171C23] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1F2630] transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Open lofi beats</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[200px] bg-[#0E1217] border-t lg:border-t-0 lg:border-l border-white/8">
            <img
              src="/src/assets/images/studio_vinyl_archival_1797432144483.jpg"
              alt="Audio mastering studio desk with brushed black DAC and vinyl crate"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0B0E11]/85 via-transparent to-transparent flex items-end p-5">
              <div className="flex items-center gap-2 text-xs text-[#D1D5DB]">
                <Disc3 className="h-4 w-4 text-[#1DB954]" aria-hidden="true" />
                <span>5-Band Studio EQ · FFmpeg &amp; FFprobe</span>
              </div>
            </div>
          </div>
        </section>
      )}

      <RecommendationsSection
        moodId={recMoodId}
        onSelectMood={onSelectRecMood}
        seedTrack={recSeedTrack}
        seedQuery={recSeedQuery}
        onSubmitSeedQuery={onSubmitRecSeedQuery}
        onClearSeed={onClearRecSeed}
        basisLabel={recBasisLabel}
        tracks={recTracks}
        isLoading={isLoadingRecs}
        error={recError}
        onRefresh={onRefreshRecs}
        onPlayTrack={(t, ctx) => onPlayTrack(t, null, ctx)}
        onPlayAll={onPlayAllRecs}
        onFindSimilar={onFindSimilarTrack}
        playingTrackKey={playingTrackKey}
        isAudioPlaying={isAudioPlaying}
        likedIds={likedIds}
        onToggleLike={onToggleLike}
        crates={crates}
        onAddToCrate={onAddToCrate}
      />

      {recentPlaylists.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold text-white">
            Recently Loaded
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {recentPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => onLoadSpotifyUrl(pl.canonicalUrl)}
                className="group flex items-center gap-3 rounded-xl border border-white/10 bg-[#12161B] p-3 text-left hover:border-white/25 hover:bg-[#171D24] transition-colors cursor-pointer"
              >
                <img
                  src={
                    pl.coverArtUrl ||
                    '/src/assets/images/default_album_cover_1797432144430.jpg'
                  }
                  alt={pl.title}
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 shrink-0 rounded-md object-cover border border-white/10"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">
                    {pl.title}
                  </div>
                  <div className="text-xs text-[#9CA3AF] font-mono tabular-nums mt-0.5">
                    {pl.tracks.length} tracks
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-4">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-lg font-semibold text-white">
            Curated Spotify Playlists
          </h2>
          <span className="text-xs text-[#9CA3AF]">
            Click any playlist to stream &amp; export
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {CURATED_PLAYLISTS.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onLoadSpotifyUrl(card.url)}
              className="group flex flex-col justify-between rounded-xl border border-white/10 bg-[#12161B] p-4 text-left hover:border-white/25 hover:bg-[#171D24] transition-colors cursor-pointer"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-[#9CA3AF]">
                  <span>{card.genre}</span>
                  <ArrowUpRight
                    className="h-3.5 w-3.5 text-[#6B7280] group-hover:text-[#1DB954] transition-colors"
                    aria-hidden="true"
                  />
                </div>
                <div className="mt-2 font-display text-base font-semibold text-white">
                  {card.title}
                </div>
                <p className="mt-1 text-xs text-[#9CA3AF] leading-relaxed">
                  {card.subtitle}
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-white/6 flex items-center justify-between text-xs font-medium text-[#D1D5DB]">
                <span>Load into Player</span>
                <Play className="h-3.5 w-3.5 text-[#1DB954]" aria-hidden="true" />
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
