import React from 'react';
import {
  AlertCircle,
  ArrowRight,
  Loader2,
  Menu,
  Search,
  SlidersHorizontal,
} from 'lucide-react';

interface TopSearchHeaderProps {
  queryInput: string;
  onQueryChange: (val: string) => void;
  onSubmitQuery: () => void;
  isLoading: boolean;
  error: string | null;
  onOpenMobileNav: () => void;
  isEqDrawerOpen: boolean;
  onToggleEqDrawer: () => void;
  hasActiveAudio: boolean;
}

export function TopSearchHeader({
  queryInput,
  onQueryChange,
  onSubmitQuery,
  isLoading,
  error,
  onOpenMobileNav,
  isEqDrawerOpen,
  onToggleEqDrawer,
  hasActiveAudio,
}: TopSearchHeaderProps) {
  const isSpotifyLink =
    queryInput.trim().includes('open.spotify.com') ||
    queryInput.trim().startsWith('spotify:');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmitQuery();
  };

  return (
    <header className="sticky top-0 z-30 border-b border-white/8 bg-[#0B0E11]/95 backdrop-blur-md">
      <div className="mx-auto max-w-[1200px] px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-label="Open navigation menu"
            onClick={onOpenMobileNav}
            className="lg:hidden inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-[#12161B] text-white hover:bg-[#192028] cursor-pointer"
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
          </button>

          <form
            onSubmit={handleSubmit}
            className="flex flex-1 items-center gap-2.5 min-w-0"
          >
            <div className="relative flex-1 min-w-0">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6B7280]"
                aria-hidden="true"
              />
              <label htmlFor="omni-search-input" className="sr-only">
                Paste Spotify URL or search songs and artists
              </label>
              <input
                id="omni-search-input"
                type="text"
                value={queryInput}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Search songs, artists, or paste a Spotify playlist / album URL..."
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-lg border border-white/12 bg-[#12161B] pl-10 pr-4 py-2 text-sm text-white placeholder:text-[#6B7280] focus:border-[#1DB954] focus:outline-none focus:ring-2 focus:ring-[#1DB954]/30"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1DB954] px-4 py-2 text-sm font-semibold text-[#06120A] hover:bg-[#22C55E] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px]"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span className="hidden sm:inline">Loading</span>
                </>
              ) : (
                <>
                  <span>{isSpotifyLink ? 'Load Playlist' : 'Search'}</span>
                  <ArrowRight className="h-4 w-4 hidden sm:inline" aria-hidden="true" />
                </>
              )}
            </button>
          </form>

          <button
            type="button"
            onClick={onToggleEqDrawer}
            aria-pressed={isEqDrawerOpen}
            className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[38px] ${
              isEqDrawerOpen
                ? 'border-[#1DB954]/60 bg-[#1DB954]/15 text-[#4ADE80]'
                : 'border-white/12 bg-[#12161B] text-[#E6E9EE] hover:bg-[#192028]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">
              {hasActiveAudio ? 'Queue & EQ' : 'Equalizer'}
            </span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-2.5 flex items-start gap-2 rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 px-3 py-2 text-xs sm:text-sm text-[#FCA5A5]"
          >
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-[#F87171]" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </header>
  );
}
