import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Play, Shuffle } from 'lucide-react';
import type {
  AudioFormatId,
  AudioSourceMode,
  CustomCrate,
  DownloadJobState,
  PlaylistMetadata,
  RepeatMode,
  ResolvedStreamResponse,
  TrackDownloadState,
  TrackItem,
  WorkspaceTab,
} from './types/playlist.ts';
import {
  AudioPlayerBar,
  type ActiveAudioItem,
} from './components/AudioPlayerBar.tsx';
import { CookiesModal } from './components/CookiesModal.tsx';
import { DiscoverView } from './components/DiscoverView.tsx';
import { FormatSpecSection } from './components/FormatSpecSection.tsx';
import { NowPlayingDrawer } from './components/NowPlayingDrawer.tsx';
import { PlaylistHeader } from './components/PlaylistHeader.tsx';
import { QueuePanel } from './components/QueuePanel.tsx';
import { SidebarNav } from './components/SidebarNav.tsx';
import { TopSearchHeader } from './components/TopSearchHeader.tsx';
import { TrackTable } from './components/TrackTable.tsx';
import { AUDIO_PRESET_LIST, getNextQueueIndex, getPrevQueueIndex } from './utils/audio.ts';
import {
  buildRecommendationQueries,
  normalizeRecentSearches,
  type RecommendationMoodId,
} from './utils/recommendations.ts';
import { parseSpotifyUrl } from './utils/spotify.ts';

const STORAGE_LIKED_KEY = 'craterip_liked_tracks_v1';
const STORAGE_CRATES_KEY = 'craterip_custom_crates_v1';
const STORAGE_RECENT_KEY = 'craterip_recent_playlists_v1';
const STORAGE_EQ_KEY = 'craterip_eq_gains_v1';
const STORAGE_RECENT_SEARCHES_KEY = 'craterip_recent_searches_v1';
const STORAGE_RECENT_TRACKS_KEY = 'craterip_recent_tracks_v1';

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('discover');
  const [activeCrateId, setActiveCrateId] = useState<string | null>(null);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);

  const [queryInput, setQueryInput] = useState('');
  const [isLoadingTopBar, setIsLoadingTopBar] = useState(false);
  const [topBarError, setTopBarError] = useState<string | null>(null);

  const [playlist, setPlaylist] = useState<PlaylistMetadata | null>(null);
  const [searchQueryLabel, setSearchQueryLabel] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<TrackItem[]>([]);

  const [likedTracks, setLikedTracks] = useState<TrackItem[]>(() =>
    readStoredJson<TrackItem[]>(STORAGE_LIKED_KEY, []),
  );
  const [crates, setCrates] = useState<CustomCrate[]>(() =>
    readStoredJson<CustomCrate[]>(STORAGE_CRATES_KEY, []),
  );
  const [recentPlaylists, setRecentPlaylists] = useState<PlaylistMetadata[]>(
    () => readStoredJson<PlaylistMetadata[]>(STORAGE_RECENT_KEY, []),
  );
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    readStoredJson<string[]>(STORAGE_RECENT_SEARCHES_KEY, []),
  );
  const [recentTracks, setRecentTracks] = useState<TrackItem[]>(() =>
    readStoredJson<TrackItem[]>(STORAGE_RECENT_TRACKS_KEY, []),
  );

  // Song recommendations state
  const [recMoodId, setRecMoodId] = useState<RecommendationMoodId>('for_you');
  const [recSeedTrack, setRecSeedTrack] = useState<TrackItem | null>(null);
  const [recSeedQuery, setRecSeedQuery] = useState<string | null>(null);
  const [recVariation, setRecVariation] = useState(0);
  const [recTracks, setRecTracks] = useState<TrackItem[]>([]);
  const [recBasisLabel, setRecBasisLabel] = useState('Starter studio picks · Like or play songs to personalize');
  const [isLoadingRecs, setIsLoadingRecs] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [formatId, setFormatId] = useState<AudioFormatId>('mp3_320');
  const [sourceMode, setSourceMode] = useState<AudioSourceMode>('auto');
  const [embedCover, setEmbedCover] = useState(true);

  const [cookiesTxt, setCookiesTxt] = useState('');
  const [isCookiesOpen, setIsCookiesOpen] = useState(false);

  const [activeJob, setActiveJob] = useState<DownloadJobState | null>(null);
  const [isStartingJob, setIsStartingJob] = useState(false);
  const [jobError, setJobError] = useState<string | null>(null);

  // Music player & queue state
  const [playQueue, setPlayQueue] = useState<TrackItem[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);
  const [audioItem, setAudioItem] = useState<ActiveAudioItem | null>(null);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [audioTime, setAudioTime] = useState({ current: 0, duration: 0 });
  const [volume, setVolume] = useState(0.85);
  const [isMuted, setIsMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [isEqDrawerOpen, setIsEqDrawerOpen] = useState(false);
  const [eqGains, setEqGains] = useState<number[]>(() =>
    readStoredJson<number[]>(STORAGE_EQ_KEY, [0, 0, 0, 0, 0]),
  );
  const [analyserNode, setAnalyserNode] = useState<AnalyserNode | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const streamCacheRef = useRef<Map<string, ResolvedStreamResponse>>(new Map());
  const recAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LIKED_KEY, JSON.stringify(likedTracks));
    } catch {
      // Ignore storage quota errors
    }
  }, [likedTracks]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CRATES_KEY, JSON.stringify(crates));
    } catch {
      // Ignore storage quota errors
    }
  }, [crates]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_RECENT_KEY,
        JSON.stringify(recentPlaylists.slice(0, 4)),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [recentPlaylists]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_EQ_KEY, JSON.stringify(eqGains));
    } catch {
      // Ignore storage quota errors
    }
  }, [eqGains]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_RECENT_SEARCHES_KEY,
        JSON.stringify(recentSearches.slice(0, 6)),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [recentSearches]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_RECENT_TRACKS_KEY,
        JSON.stringify(recentTracks.slice(0, 12)),
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [recentTracks]);

  const likedTracksRef = useRef(likedTracks);
  const recentTracksRef = useRef(recentTracks);
  useEffect(() => {
    likedTracksRef.current = likedTracks;
  }, [likedTracks]);
  useEffect(() => {
    recentTracksRef.current = recentTracks;
  }, [recentTracks]);

  const loadRecommendations = useCallback(
    async (opts?: {
      moodId?: RecommendationMoodId;
      seedTrack?: TrackItem | null;
      seedQuery?: string | null;
      variation?: number;
    }) => {
      const nextMood = opts?.moodId ?? recMoodId;
      const nextSeedTrack =
        opts && 'seedTrack' in opts ? (opts.seedTrack ?? null) : recSeedTrack;
      const nextSeedQuery =
        opts && 'seedQuery' in opts ? (opts.seedQuery ?? null) : recSeedQuery;
      const nextVariation = opts?.variation ?? recVariation;

      const { queries, basisLabel } = buildRecommendationQueries({
        moodId: nextMood,
        likedTracks: likedTracksRef.current,
        recentTracks: recentTracksRef.current,
        seedTrack: nextSeedTrack,
        seedQuery: nextSeedQuery,
        variation: nextVariation,
      });

      recAbortRef.current?.abort();
      const controller = new AbortController();
      recAbortRef.current = controller;

      setRecBasisLabel(basisLabel);
      setIsLoadingRecs(true);
      setRecError(null);

      try {
        const excludeIds = nextSeedTrack
          ? [nextSeedTrack.id]
          : likedTracksRef.current.slice(0, 40).map((t) => t.id);

        const res = await fetch('/api/recommendations', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ queries, excludeIds, limit: 12 }),
        });
        const data = (await res.json()) as {
          tracks?: TrackItem[];
          error?: string;
        };
        if (controller.signal.aborted) return;
        if (!res.ok || !data.tracks) {
          throw new Error(data.error || 'Could not load recommendations.');
        }
        setRecTracks(data.tracks);
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setRecError(
          err instanceof Error
            ? err.message
            : 'Unable to load song recommendations.',
        );
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingRecs(false);
        }
      }
    },
    [recMoodId, recSeedTrack, recSeedQuery, recVariation],
  );

  // Fetch initial recommendations on mount
  useEffect(() => {
    void loadRecommendations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFindSimilarTrack = useCallback(
    (track: TrackItem) => {
      setRecSeedTrack(track);
      setRecSeedQuery(null);
      setRecVariation(0);
      setActiveTab('discover');
      void loadRecommendations({
        seedTrack: track,
        seedQuery: null,
        variation: 0,
      });
    },
    [loadRecommendations],
  );

  const likedIds = useMemo(
    () => new Set(likedTracks.map((t) => t.id)),
    [likedTracks],
  );

  const activeCrate = useMemo(
    () => crates.find((c) => c.id === activeCrateId) ?? null,
    [crates, activeCrateId],
  );

  const loadSpotifyUrl = useCallback(async (rawUrl: string) => {
    setTopBarError(null);
    setJobError(null);

    try {
      parseSpotifyUrl(rawUrl);
    } catch (err) {
      setTopBarError(
        err instanceof Error ? err.message : 'Enter a valid Spotify link.',
      );
      return;
    }

    setQueryInput(rawUrl);
    setIsLoadingTopBar(true);
    try {
      const res = await fetch('/api/playlist/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: rawUrl }),
      });
      const data = (await res.json()) as {
        playlist?: PlaylistMetadata;
        error?: string;
      };
      if (!res.ok || !data.playlist) {
        throw new Error(data.error || 'Could not load playlist.');
      }
      setPlaylist(data.playlist);
      setSelectedIds(new Set(data.playlist.tracks.map((t) => t.id)));
      setActiveTab('playlist');
      setRecentPlaylists((prev) => {
        const filtered = prev.filter((p) => p.id !== data.playlist!.id);
        return [data.playlist!, ...filtered].slice(0, 4);
      });
    } catch (err) {
      setTopBarError(
        err instanceof Error ? err.message : 'Unable to fetch Spotify playlist.',
      );
    } finally {
      setIsLoadingTopBar(false);
    }
  }, []);

  const handleOmniSubmit = useCallback(
    async (overrideQuery?: string) => {
      const trimmed = (overrideQuery ?? queryInput).trim();
      setTopBarError(null);
      if (!trimmed) {
        setTopBarError('Enter a song/artist search query or paste a Spotify URL.');
        return;
      }

      if (
        trimmed.includes('open.spotify.com') ||
        trimmed.startsWith('spotify:') ||
        trimmed.startsWith('http://') ||
        trimmed.startsWith('https://')
      ) {
        await loadSpotifyUrl(trimmed);
        return;
      }

      setRecentSearches((prev) => normalizeRecentSearches(prev, trimmed));
      setIsLoadingTopBar(true);
      setSearchQueryLabel(trimmed);
      setActiveTab('discover');
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`);
        const data = (await res.json()) as {
          tracks?: TrackItem[];
          error?: string;
        };
        if (!res.ok || !data.tracks) {
          throw new Error(data.error || 'Catalog search failed.');
        }
        setSearchResults(data.tracks);
        setSelectedIds(new Set());
      } catch (err) {
        setTopBarError(
          err instanceof Error ? err.message : 'Catalog search failed.',
        );
      } finally {
        setIsLoadingTopBar(false);
      }
    },
    [queryInput, loadSpotifyUrl],
  );

  // Poll active download job
  useEffect(() => {
    if (!activeJob || activeJob.status !== 'running') return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/jobs/${activeJob.jobId}`);
        if (!res.ok) return;
        const data = (await res.json()) as { job?: DownloadJobState };
        if (data.job) {
          setActiveJob(data.job);
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 900);
    return () => clearInterval(timer);
  }, [activeJob]);

  const startPlaybackFromTrack = useCallback(
    async (
      track: TrackItem,
      jobTrack: TrackDownloadState | null,
      contextTracks: TrackItem[],
    ) => {
      const isTranscoded = jobTrack?.status === 'ready' && Boolean(activeJob);
      const key =
        isTranscoded && activeJob
          ? `job:${activeJob.jobId}:${track.id}`
          : `stream:${track.id}`;

      if (audioItem?.key === key) {
        setIsAudioPlaying((prev) => !prev);
        return;
      }

      streamAbortRef.current?.abort();

      const idxInContext = contextTracks.findIndex((t) => t.id === track.id);
      setPlayQueue(contextTracks);
      setQueueIndex(idxInContext >= 0 ? idxInContext : 0);
      setRecentTracks((prev) =>
        [track, ...prev.filter((t) => t.id !== track.id)].slice(0, 12),
      );

      if (isTranscoded && activeJob) {
        setAudioItem({
          key,
          trackId: track.id,
          mode: 'audio',
          src: `/api/jobs/${activeJob.jobId}/tracks/${track.id}/file`,
          videoId: null,
          fallbackPreviewSrc: null,
          title: track.title,
          artist: track.artist,
          coverArtUrl: track.coverArtUrl,
          sourceNote: `Full Audio · ${jobTrack?.probe?.codec || 'Transcode'}`,
        });
        setAudioTime({ current: 0, duration: 0 });
        setIsAudioPlaying(true);
        return;
      }

      const cached = streamCacheRef.current.get(track.id);
      if (cached) {
        setAudioItem({
          key,
          trackId: track.id,
          mode: cached.mode,
          src: cached.streamUrl,
          videoId: cached.videoId,
          videoIds: cached.videoIds,
          fallbackPreviewSrc: cached.fallbackPreviewUrl,
          title: track.title,
          artist: track.artist,
          coverArtUrl: track.coverArtUrl,
          sourceNote: cached.sourceLabel,
        });
        setAudioTime({ current: 0, duration: cached.durationSec ?? 0 });
        setIsAudioPlaying(true);
        return;
      }

      const previewFallback = track.audioPreviewUrl
        ? `/api/stream/preview?url=${encodeURIComponent(track.audioPreviewUrl)}`
        : null;

      setAudioItem({
        key,
        trackId: track.id,
        mode: 'audio',
        src: null,
        videoId: null,
        fallbackPreviewSrc: previewFallback,
        title: track.title,
        artist: track.artist,
        coverArtUrl: track.coverArtUrl,
        sourceNote: 'Finding full song...',
        isResolving: true,
      });
      setAudioTime({
        current: 0,
        duration: track.durationMs > 0 ? Math.round(track.durationMs / 1000) : 0,
      });
      setIsAudioPlaying(true);

      const controller = new AbortController();
      streamAbortRef.current = controller;

      try {
        const res = await fetch('/api/tracks/resolve-stream', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: track.title,
            artist: track.artist,
            durationMs: track.durationMs,
            audioPreviewUrl: track.audioPreviewUrl,
          }),
        });
        const data = (await res.json()) as {
          stream?: ResolvedStreamResponse;
        };
        if (controller.signal.aborted) return;

        if (res.ok && data.stream) {
          streamCacheRef.current.set(track.id, data.stream);
          setAudioItem({
            key,
            trackId: track.id,
            mode: data.stream.mode,
            src: data.stream.streamUrl,
            videoId: data.stream.videoId,
            videoIds: data.stream.videoIds,
            fallbackPreviewSrc: data.stream.fallbackPreviewUrl,
            title: track.title,
            artist: track.artist,
            coverArtUrl: track.coverArtUrl,
            sourceNote: data.stream.sourceLabel,
            isResolving: false,
          });
          setAudioTime({
            current: 0,
            duration:
              data.stream.durationSec ??
              (track.durationMs > 0 ? Math.round(track.durationMs / 1000) : 0),
          });
          setIsAudioPlaying(true);
          return;
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }

      if (previewFallback) {
        setAudioItem({
          key,
          trackId: track.id,
          mode: 'audio',
          src: previewFallback,
          videoId: null,
          fallbackPreviewSrc: previewFallback,
          title: track.title,
          artist: track.artist,
          coverArtUrl: track.coverArtUrl,
          sourceNote: '30s Preview',
          isResolving: false,
        });
        setIsAudioPlaying(true);
      } else {
        setIsAudioPlaying(false);
        setAudioItem((prev) =>
          prev?.key === key
            ? { ...prev, isResolving: false, sourceNote: 'Stream unavailable' }
            : prev,
        );
      }
    },
    [activeJob, audioItem?.key],
  );

  const jumpToQueueIndex = useCallback(
    (nextIndex: number, queueOverride?: TrackItem[]) => {
      const q = queueOverride ?? playQueue;
      const track = q[nextIndex];
      if (!track) return;
      const jt =
        activeJob?.tracks.find(
          (t) => t.trackId === track.id && t.status === 'ready',
        ) ?? null;

      void startPlaybackFromTrack(track, jt, q);
    },
    [playQueue, activeJob, startPlaybackFromTrack],
  );

  const handleNextTrack = useCallback(() => {
    const nextIdx = getNextQueueIndex({
      currentIndex: queueIndex,
      queueLength: playQueue.length,
      repeatMode,
      shuffle,
    });
    if (nextIdx === null) {
      setIsAudioPlaying(false);
      return;
    }
    jumpToQueueIndex(nextIdx);
  }, [queueIndex, playQueue.length, repeatMode, shuffle, jumpToQueueIndex]);

  const handlePrevTrack = useCallback(() => {
    const prevIdx = getPrevQueueIndex({
      currentIndex: queueIndex,
      queueLength: playQueue.length,
      repeatMode,
    });
    if (prevIdx !== null) {
      jumpToQueueIndex(prevIdx);
    }
  }, [queueIndex, playQueue.length, repeatMode, jumpToQueueIndex]);

  const handlePlayAll = (tracks: TrackItem[], useShuffle: boolean) => {
    if (tracks.length === 0) return;
    setShuffle(useShuffle);
    const startIdx = useShuffle
      ? Math.floor(Math.random() * tracks.length)
      : 0;
    jumpToQueueIndex(startIdx, tracks);
  };

  // Global keyboard shortcuts for playback
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!audioItem) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsAudioPlaying((p) => !p);
      } else if (e.key.toLowerCase() === 'm') {
        setIsMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'n') {
        handleNextTrack();
      } else if (e.key.toLowerCase() === 'p') {
        handlePrevTrack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [audioItem, handleNextTrack, handlePrevTrack]);

  const handleToggleLike = (track: TrackItem) => {
    setLikedTracks((prev) => {
      const exists = prev.some((t) => t.id === track.id);
      if (exists) return prev.filter((t) => t.id !== track.id);
      return [track, ...prev];
    });
  };

  const handleCreateCrate = (name: string) => {
    const newCrate: CustomCrate = {
      id: `crate_${Date.now().toString(36)}`,
      name: name.slice(0, 48),
      createdAt: Date.now(),
      tracks: [],
    };
    setCrates((prev) => [...prev, newCrate]);
    setActiveCrateId(newCrate.id);
    setActiveTab('crate');
  };

  const handleDeleteCrate = (crateId: string) => {
    setCrates((prev) => prev.filter((c) => c.id !== crateId));
    if (activeCrateId === crateId) {
      setActiveCrateId(null);
      setActiveTab('discover');
    }
  };

  const handleAddToCrate = (crateId: string, track: TrackItem) => {
    setCrates((prev) =>
      prev.map((c) => {
        if (c.id !== crateId) return c;
        if (c.tracks.some((t) => t.id === track.id)) return c;
        return { ...c, tracks: [...c.tracks, track] };
      }),
    );
  };

  const handleRemoveFromCrate = (crateId: string, trackId: string) => {
    setCrates((prev) =>
      prev.map((c) =>
        c.id === crateId
          ? { ...c, tracks: c.tracks.filter((t) => t.id !== trackId) }
          : c,
      ),
    );
  };

  const startBatchDownload = async (batchTitle: string, chosenTracks: TrackItem[]) => {
    if (chosenTracks.length === 0) return;
    setJobError(null);
    setIsStartingJob(true);
    try {
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playlistTitle: batchTitle,
          tracks: chosenTracks,
          formatId,
          sourceMode,
          embedCover,
          cookiesTxt: cookiesTxt || null,
        }),
      });
      const data = (await res.json()) as {
        job?: DownloadJobState;
        error?: string;
      };
      if (!res.ok || !data.job) {
        throw new Error(data.error || 'Could not start transcoding job.');
      }
      setActiveJob(data.job);
    } catch (err) {
      setJobError(
        err instanceof Error ? err.message : 'Failed to create download job.',
      );
    } finally {
      setIsStartingJob(false);
    }
  };

  const handleToggleTrack = (trackId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(trackId)) next.delete(trackId);
      else next.add(trackId);
      return next;
    });
  };

  const handleSelectAll = (visibleIds: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of visibleIds) next.add(id);
      return next;
    });
  };

  const renderLibraryCollection = (
    title: string,
    subtitle: string,
    tracks: TrackItem[],
    removeHandler?: (trackId: string) => void,
  ) => {
    const selectedCollectionTracks = tracks.filter((t) => selectedIds.has(t.id));
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-white/10 bg-[#12161B] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-white">
              {title}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#9CA3AF]">
              {subtitle} · <span className="font-mono tabular-nums">{tracks.length} tracks</span>
            </p>
          </div>

          {tracks.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => handlePlayAll(tracks, false)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#171C23] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E252E] cursor-pointer whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current text-[#1DB954]" aria-hidden="true" />
                <span>Play All</span>
              </button>
              <button
                type="button"
                onClick={() => handlePlayAll(tracks, true)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-[#171C23] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1E252E] cursor-pointer whitespace-nowrap"
              >
                <Shuffle className="h-4 w-4 text-[#9CA3AF]" aria-hidden="true" />
                <span>Shuffle</span>
              </button>
              <label htmlFor="collection-format-select" className="sr-only">
                Export Format
              </label>
              <select
                id="collection-format-select"
                value={formatId}
                onChange={(e) => setFormatId(e.target.value as AudioFormatId)}
                className="rounded-lg border border-white/12 bg-[#0B0E11] px-3 py-2 text-xs text-white focus:border-[#1DB954] focus:outline-none"
              >
                {AUDIO_PRESET_LIST.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={selectedCollectionTracks.length === 0 || isStartingJob}
                onClick={() =>
                  void startBatchDownload(title, selectedCollectionTracks)
                }
                className="inline-flex items-center gap-2 rounded-lg bg-[#1DB954] px-4 py-2 text-sm font-semibold text-[#06120A] hover:bg-[#22C55E] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download ({selectedCollectionTracks.length})</span>
              </button>
            </div>
          )}
        </div>

        {activeJob && <QueuePanel job={activeJob} />}

        {tracks.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#12161B] p-10 text-center">
            <p className="text-sm font-semibold text-white">Nothing here yet</p>
            <p className="mt-1 text-xs text-[#9CA3AF]">
              Heart tracks or add songs from Discover &amp; Search or any loaded Spotify playlist.
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('discover')}
              className="mt-4 rounded-lg bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#06120A] hover:bg-[#22C55E] cursor-pointer"
            >
              Browse Discover &amp; Search
            </button>
          </div>
        ) : (
          <TrackTable
            tracks={tracks}
            selectedIds={selectedIds}
            onToggleTrack={handleToggleTrack}
            onSelectAll={handleSelectAll}
            onClearSelection={() => setSelectedIds(new Set())}
            activeJob={activeJob}
            playingTrackKey={audioItem?.key ?? null}
            isAudioPlaying={isAudioPlaying}
            onPlayTrack={(t, jt) => startPlaybackFromTrack(t, jt, tracks)}
            likedIds={likedIds}
            onToggleLike={handleToggleLike}
            crates={crates}
            onAddToCrate={handleAddToCrate}
            onRemoveFromCurrentCrate={removeHandler}
          />
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#0B0E11] text-[#E6E9EE] flex">
      <SidebarNav
        activeTab={activeTab}
        activeCrateId={activeCrateId}
        onSelectTab={(tab, crateId) => {
          setActiveTab(tab);
          if (crateId !== undefined) setActiveCrateId(crateId);
        }}
        hasActivePlaylist={Boolean(playlist)}
        likedCount={likedTracks.length}
        crates={crates}
        onCreateCrate={handleCreateCrate}
        onDeleteCrate={handleDeleteCrate}
        activeJobCount={
          activeJob
            ? activeJob.status === 'running'
              ? 1
              : activeJob.completedCount
            : 0
        }
        hasCookies={cookiesTxt.trim().length > 0}
        onOpenCookies={() => setIsCookiesOpen(true)}
        isMobileOpen={isMobileNavOpen}
        onCloseMobile={() => setIsMobileNavOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col pb-28">
        <TopSearchHeader
          queryInput={queryInput}
          onQueryChange={setQueryInput}
          onSubmitQuery={(override) => void handleOmniSubmit(override)}
          isLoading={isLoadingTopBar}
          error={topBarError}
          onOpenMobileNav={() => setIsMobileNavOpen(true)}
          isEqDrawerOpen={isEqDrawerOpen}
          onToggleEqDrawer={() => setIsEqDrawerOpen((o) => !o)}
          hasActiveAudio={Boolean(audioItem)}
          recentSearches={recentSearches}
          onClearRecentSearches={() => setRecentSearches([])}
          onPlaySuggestedTrack={(track, allSuggestions) => {
            setRecentSearches((prev) =>
              normalizeRecentSearches(prev, queryInput),
            );
            void startPlaybackFromTrack(track, null, allSuggestions);
          }}
          onFindSimilarTrack={handleFindSimilarTrack}
        />

        <main className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 space-y-6 flex-1">
          {jobError && (
            <div
              role="alert"
              className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/10 px-4 py-3 text-sm text-[#FCA5A5]"
            >
              {jobError}
            </div>
          )}

          {activeTab === 'discover' && (
            <DiscoverView
              onLoadSpotifyUrl={(url) => void loadSpotifyUrl(url)}
              recentPlaylists={recentPlaylists}
              searchQueryLabel={searchQueryLabel}
              searchResults={searchResults}
              isSearching={isLoadingTopBar}
              selectedIds={selectedIds}
              onToggleTrack={handleToggleTrack}
              onSelectAll={handleSelectAll}
              onClearSelection={() => setSelectedIds(new Set())}
              activeJob={activeJob}
              playingTrackKey={audioItem?.key ?? null}
              isAudioPlaying={isAudioPlaying}
              onPlayTrack={startPlaybackFromTrack}
              likedIds={likedIds}
              onToggleLike={handleToggleLike}
              crates={crates}
              onAddToCrate={handleAddToCrate}
              formatId={formatId}
              onFormatChange={setFormatId}
              sourceMode={sourceMode}
              onSourceModeChange={setSourceMode}
              onDownloadSearchSelection={() => {
                const chosen = searchResults.filter((t) =>
                  selectedIds.has(t.id),
                );
                void startBatchDownload(
                  searchQueryLabel ? `Search - ${searchQueryLabel}` : 'Search Mix',
                  chosen,
                );
              }}
              isStartingJob={isStartingJob}
              onClearSearch={() => {
                setSearchQueryLabel(null);
                setSearchResults([]);
                setQueryInput('');
                setTopBarError(null);
              }}
              recMoodId={recMoodId}
              onSelectRecMood={(moodId) => {
                setRecMoodId(moodId);
                setRecSeedTrack(null);
                setRecSeedQuery(null);
                setRecVariation(0);
                void loadRecommendations({
                  moodId,
                  seedTrack: null,
                  seedQuery: null,
                  variation: 0,
                });
              }}
              recSeedTrack={recSeedTrack}
              recSeedQuery={recSeedQuery}
              onSubmitRecSeedQuery={(q) => {
                setRecSeedQuery(q);
                setRecSeedTrack(null);
                setRecVariation(0);
                setRecentSearches((prev) => normalizeRecentSearches(prev, q));
                void loadRecommendations({
                  seedQuery: q,
                  seedTrack: null,
                  variation: 0,
                });
              }}
              onClearRecSeed={() => {
                setRecSeedTrack(null);
                setRecSeedQuery(null);
                setRecVariation(0);
                void loadRecommendations({
                  seedTrack: null,
                  seedQuery: null,
                  variation: 0,
                });
              }}
              recBasisLabel={recBasisLabel}
              recTracks={recTracks}
              isLoadingRecs={isLoadingRecs}
              recError={recError}
              onRefreshRecs={() => {
                const nextVar = recVariation + 1;
                setRecVariation(nextVar);
                void loadRecommendations({ variation: nextVar });
              }}
              onPlayAllRecs={(tracks) => handlePlayAll(tracks, false)}
              onFindSimilarTrack={handleFindSimilarTrack}
            />
          )}

          {activeTab === 'playlist' && playlist && (
            <div className="space-y-6">
              <PlaylistHeader
                playlist={playlist}
                selectedCount={selectedIds.size}
                formatId={formatId}
                onFormatChange={setFormatId}
                sourceMode={sourceMode}
                onSourceModeChange={setSourceMode}
                embedCover={embedCover}
                onEmbedCoverChange={setEmbedCover}
                onStartDownload={() => {
                  const chosen = playlist.tracks.filter((t) =>
                    selectedIds.has(t.id),
                  );
                  void startBatchDownload(playlist.title, chosen);
                }}
                onPlayAll={() => handlePlayAll(playlist.tracks, false)}
                onShufflePlay={() => handlePlayAll(playlist.tracks, true)}
                isStartingJob={isStartingJob}
                isJobRunning={activeJob?.status === 'running'}
              />

              {activeJob && <QueuePanel job={activeJob} />}

              <TrackTable
                tracks={playlist.tracks}
                selectedIds={selectedIds}
                onToggleTrack={handleToggleTrack}
                onSelectAll={handleSelectAll}
                onClearSelection={() => setSelectedIds(new Set())}
                activeJob={activeJob}
                playingTrackKey={audioItem?.key ?? null}
                isAudioPlaying={isAudioPlaying}
                onPlayTrack={(t, jt) =>
                  startPlaybackFromTrack(t, jt, playlist.tracks)
                }
                likedIds={likedIds}
                onToggleLike={handleToggleLike}
                crates={crates}
                onAddToCrate={handleAddToCrate}
              />
            </div>
          )}

          {activeTab === 'liked' &&
            renderLibraryCollection(
              'Liked Songs',
              'Your personal starred tracks ready to stream or transcode',
              likedTracks,
            )}

          {activeTab === 'crate' &&
            activeCrate &&
            renderLibraryCollection(
              activeCrate.name,
              'Custom local crate',
              activeCrate.tracks,
              (trackId) => handleRemoveFromCrate(activeCrate.id, trackId),
            )}

          {activeTab === 'queue' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-semibold text-white">
                  Download Queue &amp; Archive Exports
                </h1>
                <p className="mt-1 text-xs sm:text-sm text-[#9CA3AF]">
                  Track FFmpeg transcoding progress, verified FFprobe bitrates, and download individual tracks or full ZIP crates.
                </p>
              </div>
              <QueuePanel job={activeJob} />
            </div>
          )}

          {activeTab === 'specs' && <FormatSpecSection />}
        </main>
      </div>

      <NowPlayingDrawer
        isOpen={isEqDrawerOpen}
        onClose={() => setIsEqDrawerOpen(false)}
        queue={playQueue}
        currentIndex={queueIndex}
        onJumpToIndex={(idx) => jumpToQueueIndex(idx)}
        eqGains={eqGains}
        onChangeEqGain={(bandIdx, gainDb) =>
          setEqGains((prev) =>
            prev.map((g, i) => (i === bandIdx ? gainDb : g)),
          )
        }
        onApplyEqPreset={(gains) => setEqGains(gains)}
        analyserNode={analyserNode}
        isPlaying={isAudioPlaying}
        activeMode={audioItem?.mode ?? null}
      />

      <AudioPlayerBar
        item={audioItem}
        isPlaying={isAudioPlaying}
        currentTimeSec={audioTime.current}
        durationSec={audioTime.duration}
        volume={volume}
        isMuted={isMuted}
        shuffle={shuffle}
        repeatMode={repeatMode}
        isLiked={audioItem ? likedIds.has(audioItem.trackId) : false}
        isEqDrawerOpen={isEqDrawerOpen}
        eqGains={eqGains}
        onPlayStateChange={setIsAudioPlaying}
        onTimeUpdate={(current, duration) =>
          setAudioTime({ current, duration })
        }
        onVolumeChange={(v) => {
          setVolume(v);
          if (v > 0 && isMuted) setIsMuted(false);
        }}
        onToggleMute={() => setIsMuted((m) => !m)}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={() =>
          setRepeatMode((m) =>
            m === 'off' ? 'all' : m === 'all' ? 'one' : 'off',
          )
        }
        onPrev={handlePrevTrack}
        onNext={handleNextTrack}
        onEnded={handleNextTrack}
        onFallbackToPreview={() => {
          setAudioItem((prev) => {
            if (!prev) return prev;
            if (prev.fallbackPreviewSrc) {
              return {
                ...prev,
                mode: 'audio',
                src: prev.fallbackPreviewSrc,
                videoId: null,
                sourceNote: '30s Preview',
              };
            }
            return prev;
          });
        }}
        onToggleLikeCurrent={() => {
          if (!audioItem) return;
          const found = playQueue.find((t) => t.id === audioItem.trackId);
          if (found) handleToggleLike(found);
        }}
        onToggleEqDrawer={() => setIsEqDrawerOpen((o) => !o)}
        onAnalyserReady={setAnalyserNode}
        onClose={() => {
          streamAbortRef.current?.abort();
          setIsAudioPlaying(false);
          setAudioItem(null);
        }}
      />

      <CookiesModal
        isOpen={isCookiesOpen}
        cookiesTxt={cookiesTxt}
        onSave={setCookiesTxt}
        onClose={() => setIsCookiesOpen(false)}
      />
    </div>
  );
}
