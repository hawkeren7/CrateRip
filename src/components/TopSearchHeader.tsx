import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Clock,
  Loader2,
  Menu,
  Play,
  Radio,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { TrackItem } from '../types/playlist.ts';
import { formatDuration } from '../utils/spotify.ts';

interface TopSearchHeaderProps {
  queryInput: string;
  onQueryChange: (val: string) => void;
  onSubmitQuery: (overrideQuery?: string) => void;
  isLoading: boolean;
  error: string | null;
  onOpenMobileNav: () => void;
  isEqDrawerOpen: boolean;
  onToggleEqDrawer: () => void;
  hasActiveAudio: boolean;
  recentSearches: string[];
  onClearRecentSearches: () => void;
  onPlaySuggestedTrack: (track: TrackItem, allSuggestions: TrackItem[]) => void;
  onFindSimilarTrack: (track: TrackItem) => void;
  onStartRadio: (track: TrackItem) => void;
}

const DEFAULT_COVER = '/src/assets/images/default_album_cover_1797432144430.jpg';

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
  recentSearches,
  onClearRecentSearches,
  onPlaySuggestedTrack,
  onFindSimilarTrack,
  onStartRadio,
}: TopSearchHeaderProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<TrackItem[]>([]);
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const trimmedQuery = queryInput.trim();
  const isSpotifyLink =
    trimmedQuery.includes('open.spotify.com') ||
    trimmedQuery.startsWith('spotify:') ||
    trimmedQuery.startsWith('http://') ||
    trimmedQuery.startsWith('https://');

  // Press "/" anywhere outside an input to focus the search bar
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      inputRef.current?.focus();
      setIsOpen(true);
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  // Close dropdown on click outside
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [isOpen]);

  // Live debounced autocomplete suggestions
  useEffect(() => {
    abortRef.current?.abort();

    if (!isOpen || isSpotifyLink || trimmedQuery.length < 2) {
      setSuggestions([]);
      setIsSuggesting(false);
      setHighlightedIndex(-1);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsSuggesting(true);

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmedQuery)}&limit=6`,
          { signal: controller.signal },
        );
        if (!res.ok) {
          setSuggestions([]);
          return;
        }
        const data = (await res.json()) as { tracks?: TrackItem[] };
        if (!controller.signal.aborted) {
          setSuggestions(data.tracks ?? []);
          setHighlightedIndex(-1);
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setSuggestions([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSuggesting(false);
        }
      }
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery, isOpen, isSpotifyLink]);

  const showSuggestionsMode = !isSpotifyLink && trimmedQuery.length >= 2;
  const showRecentMode = !isSpotifyLink && trimmedQuery.length < 2 && recentSearches.length > 0;
  const dropdownVisible = isOpen && (showSuggestionsMode || showRecentMode);
  const selectableCount = showSuggestionsMode
    ? suggestions.length
    : showRecentMode
      ? recentSearches.length
      : 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (dropdownVisible && highlightedIndex >= 0) {
      if (showSuggestionsMode && suggestions[highlightedIndex]) {
        const chosen = suggestions[highlightedIndex];
        onPlaySuggestedTrack(chosen, suggestions);
        setIsOpen(false);
        return;
      }
      if (showRecentMode && recentSearches[highlightedIndex]) {
        const chosenQuery = recentSearches[highlightedIndex];
        onQueryChange(chosenQuery);
        setIsOpen(false);
        onSubmitQuery(chosenQuery);
        return;
      }
    }
    setIsOpen(false);
    onSubmitQuery();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setIsOpen(false);
      setHighlightedIndex(-1);
      return;
    }
    if (!dropdownVisible || selectableCount === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % selectableCount);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev <= 0 ? selectableCount - 1 : prev - 1));
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-white/8 bg-[#0B0E11]">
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

          <div ref={containerRef} className="relative flex-1 min-w-0">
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
                  ref={inputRef}
                  id="omni-search-input"
                  type="text"
                  role="combobox"
                  aria-autocomplete="list"
                  aria-expanded={dropdownVisible}
                  aria-controls="search-suggestions-listbox"
                  value={queryInput}
                  onFocus={() => setIsOpen(true)}
                  onChange={(e) => {
                    onQueryChange(e.target.value);
                    setIsOpen(true);
                  }}
                  onKeyDown={handleInputKeyDown}
                  placeholder="Search songs, artists, or paste a Spotify playlist / album URL..."
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-lg border border-white/12 bg-[#12161B] pl-10 pr-16 py-2 text-sm text-white placeholder:text-[#6B7280] focus:border-[#1DB954] focus:outline-none focus:ring-2 focus:ring-[#1DB954]/30"
                />
                <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {queryInput ? (
                    <button
                      type="button"
                      aria-label="Clear search query"
                      onClick={() => {
                        onQueryChange('');
                        setSuggestions([]);
                        inputRef.current?.focus();
                      }}
                      className="rounded p-1 text-[#9CA3AF] hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  ) : (
                    <kbd className="hidden sm:inline-flex items-center justify-center rounded border border-white/12 bg-[#0B0E11] px-1.5 py-0.5 font-mono text-[10px] text-[#6B7280]">
                      /
                    </kbd>
                  )}
                </div>

                {dropdownVisible && (
                  <div
                    id="search-suggestions-listbox"
                    role="listbox"
                    aria-label="Search suggestions"
                    className="absolute left-0 right-0 top-full mt-2 z-50 rounded-xl border border-white/12 bg-[#12161B] shadow-2xl shadow-black/60 overflow-hidden"
                  >
                {showRecentMode && (
                  <div className="p-2">
                    <div className="flex items-center justify-between px-2.5 py-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                        Recent Searches
                      </span>
                      <button
                        type="button"
                        onClick={onClearRecentSearches}
                        className="text-[11px] font-medium text-[#9CA3AF] hover:text-white cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                    {recentSearches.map((term, idx) => {
                      const active = highlightedIndex === idx;
                      return (
                        <button
                          key={term}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onMouseEnter={() => setHighlightedIndex(idx)}
                          onClick={() => {
                            onQueryChange(term);
                            setIsOpen(false);
                            onSubmitQuery(term);
                          }}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#1B222C] text-white'
                              : 'text-[#D1D5DB] hover:bg-white/6'
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" aria-hidden="true" />
                          <span className="truncate flex-1">{term}</span>
                          <ArrowRight className="h-3 w-3 shrink-0 text-[#6B7280]" aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                )}

                {showSuggestionsMode && (
                  <div className="p-2">
                    <div className="flex items-center justify-between px-2.5 py-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                        Quick Matches
                      </span>
                      {isSuggesting && (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin text-[#4ADE80]"
                          aria-hidden="true"
                        />
                      )}
                    </div>

                    {!isSuggesting && suggestions.length === 0 ? (
                      <div className="px-2.5 py-4 text-center text-xs text-[#9CA3AF]">
                        No quick matches for &ldquo;{trimmedQuery}&rdquo;. Press Enter to run a full search.
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        {suggestions.map((track, idx) => {
                          const active = highlightedIndex === idx;
                          return (
                            <div
                              key={track.id}
                              role="option"
                              aria-selected={active}
                              onMouseEnter={() => setHighlightedIndex(idx)}
                              className={`group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 transition-colors ${
                                active
                                  ? 'bg-[#1B222C] text-white'
                                  : 'hover:bg-white/6 text-[#E6E9EE]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  onPlaySuggestedTrack(track, suggestions);
                                  setIsOpen(false);
                                }}
                                className="flex flex-1 min-w-0 items-center gap-3 text-left cursor-pointer"
                              >
                                <div className="relative h-9 w-9 shrink-0 rounded overflow-hidden border border-white/10 bg-[#0B0E11]">
                                  <img
                                    src={track.coverArtUrl || DEFAULT_COVER}
                                    alt=""
                                    referrerPolicy="no-referrer"
                                    className="h-full w-full object-cover"
                                  />
                                  <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <Play className="h-3.5 w-3.5 fill-current text-[#4ADE80]" aria-hidden="true" />
                                  </span>
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-sm font-medium text-white">
                                    {track.title}
                                  </div>
                                  <div className="truncate text-xs text-[#9CA3AF]">
                                    {track.artist}
                                  </div>
                                </div>
                              </button>
                              <button
                                type="button"
                                aria-label={`Recommend songs similar to ${track.title}`}
                                title="Recommend similar songs"
                                onClick={() => {
                                  onFindSimilarTrack(track);
                                  setIsOpen(false);
                                }}
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#9CA3AF] hover:bg-[#1DB954]/15 hover:text-[#4ADE80] cursor-pointer"
                              >
                                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Start Song Radio for ${track.title}`}
                                title="Start Song Radio"
                                onClick={() => {
                                  onStartRadio(track);
                                  setIsOpen(false);
                                }}
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#9CA3AF] hover:bg-[#1DB954]/15 hover:text-[#4ADE80] cursor-pointer"
                              >
                                <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <span className="font-mono text-xs text-[#6B7280] tabular-nums shrink-0 pr-1">
                                {formatDuration(track.durationMs)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="mt-1.5 pt-1.5 border-t border-white/8">
                      <button
                        type="button"
                        onClick={() => {
                          setIsOpen(false);
                          onSubmitQuery();
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs font-semibold text-[#4ADE80] hover:bg-[#1DB954]/10 transition-colors cursor-pointer"
                      >
                        <span>View all results for &ldquo;{trimmedQuery}&rdquo;</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
                  </div>
                )}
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
          </div>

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
