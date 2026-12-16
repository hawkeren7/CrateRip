import React, { useState } from 'react';
import {
  Compass,
  Download,
  FolderPlus,
  Heart,
  KeyRound,
  ListMusic,
  Plus,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import type { CustomCrate, WorkspaceTab } from '../types/playlist.ts';

interface SidebarNavProps {
  activeTab: WorkspaceTab;
  activeCrateId: string | null;
  onSelectTab: (tab: WorkspaceTab, crateId?: string | null) => void;
  hasActivePlaylist: boolean;
  likedCount: number;
  crates: CustomCrate[];
  onCreateCrate: (name: string) => void;
  onDeleteCrate: (crateId: string) => void;
  activeJobCount: number;
  hasCookies: boolean;
  onOpenCookies: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

export function SidebarNav({
  activeTab,
  activeCrateId,
  onSelectTab,
  hasActivePlaylist,
  likedCount,
  crates,
  onCreateCrate,
  onDeleteCrate,
  activeJobCount,
  hasCookies,
  onOpenCookies,
  isMobileOpen,
  onCloseMobile,
}: SidebarNavProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [newCrateName, setNewCrateName] = useState('');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCrateName.trim();
    if (!trimmed) return;
    onCreateCrate(trimmed);
    setNewCrateName('');
    setIsCreating(false);
  };

  const navItemClass = (isActive: boolean) =>
    `flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
      isActive
        ? 'bg-[#18202A] text-white'
        : 'text-[#9CA3AF] hover:bg-white/5 hover:text-white'
    }`;

  const content = (
    <div className="flex h-full flex-col justify-between bg-[#0E1217] border-r border-white/8 p-4">
      <div className="space-y-6 overflow-y-auto">
        <div className="flex items-center justify-between px-2">
          <button
            type="button"
            onClick={() => {
              onSelectTab('discover');
              onCloseMobile();
            }}
            className="font-display text-xl font-bold tracking-tight text-white cursor-pointer whitespace-nowrap"
          >
            CrateRip
          </button>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={onCloseMobile}
            className="lg:hidden rounded-md p-1.5 text-[#9CA3AF] hover:bg-white/8 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Library navigation" className="space-y-1">
          <button
            type="button"
            onClick={() => {
              onSelectTab('discover');
              onCloseMobile();
            }}
            className={navItemClass(activeTab === 'discover')}
          >
            <span className="flex items-center gap-2.5">
              <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Discover &amp; Search</span>
            </span>
          </button>

          {hasActivePlaylist && (
            <button
              type="button"
              onClick={() => {
                onSelectTab('playlist');
                onCloseMobile();
              }}
              className={navItemClass(activeTab === 'playlist')}
            >
              <span className="flex items-center gap-2.5">
                <ListMusic className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Active Playlist</span>
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onSelectTab('liked');
              onCloseMobile();
            }}
            className={navItemClass(activeTab === 'liked')}
          >
            <span className="flex items-center gap-2.5">
              <Heart className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Liked Songs</span>
            </span>
            <span className="font-mono text-xs text-[#6B7280] tabular-nums">
              {likedCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('queue');
              onCloseMobile();
            }}
            className={navItemClass(activeTab === 'queue')}
          >
            <span className="flex items-center gap-2.5">
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Downloads</span>
            </span>
            {activeJobCount > 0 && (
              <span className="font-mono text-xs text-[#4ADE80] tabular-nums">
                {activeJobCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectTab('specs');
              onCloseMobile();
            }}
            className={navItemClass(activeTab === 'specs')}
          >
            <span className="flex items-center gap-2.5">
              <Settings2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Formats &amp; Guide</span>
            </span>
          </button>
        </nav>

        <div className="border-t border-white/8 pt-4">
          <div className="flex items-center justify-between px-2 mb-2">
            <span className="text-xs font-semibold text-[#9CA3AF]">
              My Crates
            </span>
            <button
              type="button"
              aria-label="Create new crate"
              onClick={() => setIsCreating((v) => !v)}
              className="rounded-md p-1 text-[#9CA3AF] hover:bg-white/8 hover:text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {isCreating && (
            <form onSubmit={handleCreate} className="mb-2.5 px-1 space-y-2">
              <label htmlFor="new-crate-name" className="sr-only">
                New crate name
              </label>
              <input
                id="new-crate-name"
                type="text"
                value={newCrateName}
                onChange={(e) => setNewCrateName(e.target.value)}
                placeholder="Crate name..."
                maxLength={48}
                className="w-full rounded-md border border-white/15 bg-[#0B0E11] px-2.5 py-1.5 text-xs text-white placeholder:text-[#6B7280] focus:border-[#1DB954] focus:outline-none"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="submit"
                  className="flex-1 rounded-md bg-[#1DB954] px-2.5 py-1 text-xs font-semibold text-[#06120A] hover:bg-[#22C55E] cursor-pointer"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => setIsCreating(false)}
                  className="rounded-md border border-white/10 px-2.5 py-1 text-xs text-[#9CA3AF] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {crates.length === 0 ? (
            <p className="px-2 text-xs text-[#6B7280] leading-relaxed">
              Save favorite tracks into custom crates for playback or batch ZIP export.
            </p>
          ) : (
            <div className="space-y-1">
              {crates.map((crate) => {
                const isSelected =
                  activeTab === 'crate' && activeCrateId === crate.id;
                return (
                  <div
                    key={crate.id}
                    className={`group flex items-center justify-between rounded-lg pr-1 transition-colors ${
                      isSelected
                        ? 'bg-[#18202A] text-white'
                        : 'text-[#9CA3AF] hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTab('crate', crate.id);
                        onCloseMobile();
                      }}
                      className="flex flex-1 items-center gap-2.5 px-3 py-2 text-left text-xs font-medium min-w-0 cursor-pointer"
                    >
                      <FolderPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{crate.name}</span>
                      <span className="ml-auto font-mono text-[11px] text-[#6B7280] tabular-nums">
                        {crate.tracks.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete crate ${crate.name}`}
                      onClick={() => onDeleteCrate(crate.id)}
                      className="rounded p-1 text-[#6B7280] hover:text-[#FCA5A5] opacity-70 group-hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-white/8 pt-3">
        <button
          type="button"
          onClick={() => {
            onOpenCookies();
            onCloseMobile();
          }}
          className={`flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            hasCookies
              ? 'border-[#1DB954]/50 bg-[#1DB954]/15 text-[#4ADE80] hover:bg-[#1DB954]/25'
              : 'border-white/12 bg-[#141920] text-[#E6E9EE] hover:bg-[#1B222C]'
          }`}
        >
          <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{hasCookies ? 'Cookies Attached' : 'Full-Track Cookies'}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen">
        {content}
      </aside>

      {isMobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[264px] max-w-[85vw] h-full">
            {content}
          </aside>
        </div>
      )}
    </>
  );
}
