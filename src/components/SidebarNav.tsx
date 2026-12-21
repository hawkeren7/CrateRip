import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Compass,
  Download,
  FolderPlus,
  Heart,
  KeyRound,
  ListMusic,
  Loader2,
  MonitorDown,
  Plus,
  Radio,
  Settings2,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import type { CustomCrate, WorkspaceTab } from '../types/playlist.ts';

async function sha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface SidebarNavProps {
  activeTab: WorkspaceTab;
  activeCrateId: string | null;
  onSelectTab: (tab: WorkspaceTab, crateId?: string | null) => void;
  hasActivePlaylist: boolean;
  hasActiveRadio?: boolean;
  likedCount: number;
  crates: CustomCrate[];
  onCreateCrate: (name: string) => void;
  onDeleteCrate: (crateId: string) => void;
  activeJobCount: number;
  hasCookies: boolean;
  onOpenCookies: () => void;
  hasActiveAudio?: boolean;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

export const SidebarNav = memo(function SidebarNav({
  activeTab,
  activeCrateId,
  onSelectTab,
  hasActivePlaylist,
  hasActiveRadio = false,
  likedCount,
  crates,
  onCreateCrate,
  onDeleteCrate,
  activeJobCount,
  hasCookies,
  onOpenCookies,
  hasActiveAudio = false,
  isMobileOpen,
  onCloseMobile,
}: SidebarNavProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [newCrateName, setNewCrateName] = useState('');
  const [exeInfo, setExeInfo] = useState<{
    available: boolean;
    sizeBytes: number | null;
    chunkSizeBytes: number;
  }>({ available: false, sizeBytes: null, chunkSizeBytes: 4 * 1024 * 1024 });
  const [apkInfo, setApkInfo] = useState<{
    available: boolean;
    sizeBytes: number | null;
  }>({ available: false, sizeBytes: null });
  const [exeProgress, setExeProgress] = useState<{
    downloading: boolean;
    loadedBytes: number;
    totalBytes: number;
    error: string | null;
  }>({ downloading: false, loadedBytes: 0, totalBytes: 0, error: null });
  const [apkProgress, setApkProgress] = useState<{
    downloading: boolean;
    error: string | null;
  }>({ downloading: false, error: null });
  const exeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/desktop/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            available?: boolean;
            sizeBytes?: number | null;
            chunkSizeBytes?: number;
            androidApk?: {
              available?: boolean;
              sizeBytes?: number | null;
            };
          } | null,
        ) => {
          if (!active || !data) return;
          if (data.available) {
            setExeInfo({
              available: true,
              sizeBytes: data.sizeBytes ?? null,
              chunkSizeBytes: data.chunkSizeBytes || 4 * 1024 * 1024,
            });
          }
          if (data.androidApk?.available) {
            setApkInfo({
              available: true,
              sizeBytes: data.androidApk.sizeBytes ?? null,
            });
          }
        },
      )
      .catch(() => {});
    return () => {
      active = false;
      exeAbortRef.current?.abort();
    };
  }, []);

  const handleDownloadAndroidApk = async () => {
    if (apkProgress.downloading) return;
    setApkProgress({ downloading: true, error: null });
    try {
      const res = await fetch('/api/desktop/android-apk', {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        throw new Error(`APK download failed (HTTP ${res.status}).`);
      }
      const buf = await res.arrayBuffer();
      if (buf.byteLength < 1024) {
        throw new Error('Downloaded APK appears incomplete.');
      }
      const header = new Uint8Array(buf, 0, 2);
      if (header[0] !== 0x50 || header[1] !== 0x4b) {
        throw new Error('Invalid Android APK signature.');
      }
      const expectedHash = res.headers.get('x-file-sha256');
      if (expectedHash) {
        const actualHash = await sha256Hex(buf);
        if (actualHash && actualHash !== expectedHash) {
          throw new Error('APK checksum verification failed.');
        }
      }
      const blob = new Blob([new Uint8Array(buf)], {
        type: 'application/vnd.android.package-archive',
      });
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = 'CrateRip-android.apk';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
      setApkProgress({ downloading: false, error: null });
    } catch (err) {
      setApkProgress({
        downloading: false,
        error:
          err instanceof Error ? err.message : 'Unable to download Android .apk.',
      });
    }
  };

  const handleDownloadWinExe = async () => {
    if (exeProgress.downloading) {
      exeAbortRef.current?.abort();
      exeAbortRef.current = null;
      setExeProgress({
        downloading: false,
        loadedBytes: 0,
        totalBytes: 0,
        error: null,
      });
      return;
    }

    const controller = new AbortController();
    exeAbortRef.current = controller;

    try {
      const statusRes = await fetch('/api/desktop/status', {
        cache: 'no-store',
        credentials: 'same-origin',
        signal: controller.signal,
      });
      if (!statusRes.ok) {
        throw new Error(`Status check failed (${statusRes.status}).`);
      }
      const statusData = (await statusRes.json()) as {
        available?: boolean;
        sizeBytes?: number | null;
        chunkSizeBytes?: number;
      };
      const totalBytes = Number(statusData.sizeBytes || 0);
      const chunkSize = Number(statusData.chunkSizeBytes || 4 * 1024 * 1024);
      if (!statusData.available || totalBytes <= 0) {
        throw new Error('Windows executable is currently unavailable.');
      }

      setExeProgress({
        downloading: true,
        loadedBytes: 0,
        totalBytes,
        error: null,
      });

      const parts: BlobPart[] = [];
      let offset = 0;

      while (offset < totalBytes) {
        const expectedLen = Math.min(chunkSize, totalBytes - offset);
        let chunkArrayBuf: ArrayBuffer | null = null;
        let lastErr: Error | null = null;

        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            const chunkRes = await fetch(
              `/api/desktop/win-exe?offset=${offset}&length=${expectedLen}&v=${totalBytes}`,
              {
                cache: 'no-store',
                credentials: 'same-origin',
                signal: controller.signal,
              },
            );
            if (!chunkRes.ok) {
              throw new Error(`Chunk request failed (HTTP ${chunkRes.status}).`);
            }
            const contentType = (
              chunkRes.headers.get('content-type') || ''
            ).toLowerCase();
            if (
              contentType.includes('text/html') ||
              contentType.includes('application/json') ||
              (!contentType.includes('octet-stream') &&
                !contentType.includes('portable-executable'))
            ) {
              throw new Error(
                `Unexpected response type (${contentType || 'unknown'}).`,
              );
            }

            const buf = await chunkRes.arrayBuffer();
            if (buf.byteLength !== expectedLen) {
              throw new Error(
                `Incomplete chunk (${buf.byteLength} of ${expectedLen} bytes).`,
              );
            }

            const expectedHash = chunkRes.headers.get('x-chunk-sha256');
            if (expectedHash) {
              const actualHash = await sha256Hex(buf);
              if (actualHash && actualHash !== expectedHash) {
                throw new Error('Chunk checksum mismatch.');
              }
            }

            if (offset === 0) {
              const header = new Uint8Array(buf, 0, 2);
              if (header[0] !== 0x4d || header[1] !== 0x5a) {
                throw new Error('Invalid Windows executable signature.');
              }
            }

            chunkArrayBuf = buf;
            break;
          } catch (err) {
            if (controller.signal.aborted) throw err;
            lastErr =
              err instanceof Error ? err : new Error('Chunk download failed.');
            if (attempt < 3) {
              await new Promise((r) => setTimeout(r, 350 * attempt));
            }
          }
        }

        if (!chunkArrayBuf) {
          throw lastErr || new Error('Failed to download executable chunk.');
        }

        parts.push(new Uint8Array(chunkArrayBuf));
        offset += chunkArrayBuf.byteLength;
        setExeProgress({
          downloading: true,
          loadedBytes: offset,
          totalBytes,
          error: null,
        });
      }

      const blob = new Blob(parts, {
        type: 'application/vnd.microsoft.portable-executable',
      });
      if (blob.size !== totalBytes) {
        throw new Error(
          `Size verification failed (${blob.size} of ${totalBytes} bytes).`,
        );
      }

      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = 'CrateRip-win-x64.exe';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

      setExeProgress({
        downloading: false,
        loadedBytes: 0,
        totalBytes: 0,
        error: null,
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      const msg =
        err instanceof Error ? err.message : 'Unable to download Windows .exe.';
      setExeProgress({
        downloading: false,
        loadedBytes: 0,
        totalBytes: 0,
        error: msg,
      });
    } finally {
      if (exeAbortRef.current === controller) {
        exeAbortRef.current = null;
      }
    }
  };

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

          {hasActiveRadio && (
            <button
              type="button"
              onClick={() => {
                onSelectTab('radio');
                onCloseMobile();
              }}
              className={navItemClass(activeTab === 'radio')}
            >
              <span className="flex items-center gap-2.5">
                <Radio className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Song Radio</span>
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

      <div className="border-t border-white/8 pt-3 space-y-2">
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

        {exeInfo.available && (
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => void handleDownloadWinExe()}
              className="relative overflow-hidden flex w-full items-center justify-center gap-2 rounded-lg border border-white/12 bg-[#0B0E11] px-3 py-2 text-xs font-semibold text-[#D1D5DB] hover:border-[#1DB954]/50 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              {exeProgress.downloading && exeProgress.totalBytes > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 bg-[#1DB954]/20 origin-left transition-transform duration-150"
                  style={{
                    transform: `scaleX(${Math.min(
                      1,
                      Math.max(0, exeProgress.loadedBytes / exeProgress.totalBytes),
                    )})`,
                  }}
                />
              )}
              {exeProgress.downloading ? (
                <Loader2
                  className="relative z-10 h-3.5 w-3.5 shrink-0 animate-spin text-[#4ADE80]"
                  aria-hidden="true"
                />
              ) : (
                <MonitorDown
                  className="relative z-10 h-3.5 w-3.5 shrink-0 text-[#4ADE80]"
                  aria-hidden="true"
                />
              )}
              <span className="relative z-10 tabular-nums">
                {exeProgress.downloading && exeProgress.totalBytes > 0
                  ? `Downloading ${Math.round(
                      (exeProgress.loadedBytes / exeProgress.totalBytes) * 100,
                    )}% (${Math.round(exeProgress.loadedBytes / (1024 * 1024))}/${Math.round(
                      exeProgress.totalBytes / (1024 * 1024),
                    )} MB)`
                  : `Windows .exe${
                      exeInfo.sizeBytes
                        ? ` (${Math.round(exeInfo.sizeBytes / (1024 * 1024))} MB)`
                        : ''
                    }`}
              </span>
            </button>
            {exeProgress.error && (
              <p className="px-1 text-[11px] leading-snug text-[#FCA5A5]">
                {exeProgress.error}
              </p>
            )}
          </div>
        )}

        {apkInfo.available && (
          <div className="space-y-1">
            <button
              type="button"
              disabled={apkProgress.downloading}
              onClick={() => void handleDownloadAndroidApk()}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/12 bg-[#0B0E11] px-3 py-2 text-xs font-semibold text-[#D1D5DB] hover:border-[#1DB954]/50 hover:text-white disabled:opacity-60 transition-colors whitespace-nowrap cursor-pointer"
            >
              {apkProgress.downloading ? (
                <Loader2
                  className="h-3.5 w-3.5 shrink-0 animate-spin text-[#4ADE80]"
                  aria-hidden="true"
                />
              ) : (
                <Smartphone
                  className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]"
                  aria-hidden="true"
                />
              )}
              <span className="tabular-nums">
                {apkProgress.downloading
                  ? 'Downloading APK...'
                  : `Android .apk${
                      apkInfo.sizeBytes
                        ? apkInfo.sizeBytes >= 1024 * 1024
                          ? ` (${(apkInfo.sizeBytes / (1024 * 1024)).toFixed(1)} MB)`
                          : ` (${Math.round(apkInfo.sizeBytes / 1024)} KB)`
                        : ''
                    }`}
              </span>
            </button>
            {apkProgress.error && (
              <p className="px-1 text-[11px] leading-snug text-[#FCA5A5]">
                {apkProgress.error}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block w-[248px] shrink-0 sticky top-0 h-screen bg-[#0E1217] ${
          hasActiveAudio ? 'pb-[88px]' : ''
        }`}
      >
        {content}
      </aside>

      {isMobileOpen && (
        <div className="fixed inset-0 z-[60] flex lg:hidden">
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
});
