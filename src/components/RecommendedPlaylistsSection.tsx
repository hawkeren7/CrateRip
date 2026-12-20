import { memo } from 'react';
import { ArrowUpRight, ListMusic, Play, RefreshCw } from 'lucide-react';
import {
  PLAYLIST_REC_CATEGORIES,
  type PlaylistRecCategory,
  type PlaylistRecItem,
} from '../utils/recommendations.ts';

interface RecommendedPlaylistsSectionProps {
  category: PlaylistRecCategory;
  onSelectCategory: (cat: PlaylistRecCategory) => void;
  basisLabel: string;
  playlists: PlaylistRecItem[];
  onRefresh: () => void;
  onLoadSpotifyUrl: (url: string) => void;
}

export const RecommendedPlaylistsSection = memo(function RecommendedPlaylistsSection({
  category,
  onSelectCategory,
  basisLabel,
  playlists,
  onRefresh,
  onLoadSpotifyUrl,
}: RecommendedPlaylistsSectionProps) {
  return (
    <section
      aria-labelledby="recommended-playlists-heading"
      className="rounded-xl border border-white/10 bg-[#12161B] p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <ListMusic
              className="h-4 w-4 text-[#1DB954] shrink-0"
              aria-hidden="true"
            />
            <h2
              id="recommended-playlists-heading"
              className="font-display text-lg sm:text-xl font-semibold text-white"
            >
              Recommended Playlists
            </h2>
          </div>
          <p className="mt-1 text-xs text-[#9CA3AF] truncate">{basisLabel}</p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          aria-label="Refresh playlist recommendations"
          className="inline-flex self-start sm:self-auto items-center gap-1.5 rounded-lg border border-white/12 bg-[#0B0E11] px-3 py-1.5 text-xs font-medium text-[#D1D5DB] hover:border-white/25 hover:text-white cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      <div className="border-b border-white/8 overflow-x-auto">
        <div
          role="tablist"
          aria-label="Playlist recommendation categories"
          className="flex items-center gap-1 min-w-max"
        >
          {PLAYLIST_REC_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectCategory(cat.id)}
                className={`relative px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'text-[#4ADE80]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                {cat.label}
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
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {playlists.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => onLoadSpotifyUrl(card.url)}
            className="group relative flex flex-col justify-between rounded-xl border border-white/10 bg-[#0E1217] p-4 text-left hover:border-white/25 hover:bg-[#161C24] transition-colors cursor-pointer overflow-hidden"
          >
            <span
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-[2px] opacity-80 group-hover:opacity-100 transition-opacity"
              style={{ backgroundColor: card.accentHex }}
            />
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
              <span>Open Playlist</span>
              <Play
                className="h-3.5 w-3.5"
                style={{ color: card.accentHex }}
                aria-hidden="true"
              />
            </div>
          </button>
        ))}
      </div>
    </section>
  );
});
