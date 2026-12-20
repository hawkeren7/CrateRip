import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Film,
  Heart,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { PlaybackEngineMode, RepeatMode } from '../types/playlist.ts';
import { EQ_BANDS_HZ } from '../utils/audio.ts';
import { formatDuration } from '../utils/spotify.ts';

export interface ActiveAudioItem {
  key: string;
  trackId: string;
  mode: PlaybackEngineMode;
  src: string | null;
  videoId: string | null;
  videoIds?: string[];
  fallbackPreviewSrc: string | null;
  title: string;
  artist: string;
  coverArtUrl: string | null;
  sourceNote: string;
  isResolving?: boolean;
  initialDurationSec?: number;
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  loadVideoById: (videoId: string) => void;
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    el: HTMLElement | string,
    opts: {
      height?: string | number;
      width?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (e: { target: YTPlayerInstance }) => void;
        onStateChange?: (e: { data: number; target: YTPlayerInstance }) => void;
        onError?: () => void;
      };
    },
  ) => YTPlayerInstance;
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window unavailable'));
  }
  const win = window as unknown as {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  };
  if (win.YT?.Player) {
    return Promise.resolve(win.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prevCallback = win.onYouTubeIframeAPIReady;
    win.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      if (win.YT?.Player) resolve(win.YT);
    };

    const existing = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => reject(new Error('Failed to load YouTube player API'));
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

interface AudioPlayerBarProps {
  item: ActiveAudioItem | null;
  isPlaying: boolean;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: RepeatMode;
  isLiked: boolean;
  isEqDrawerOpen: boolean;
  eqGains: number[];
  onPlayStateChange: (playing: boolean) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onPrev: () => void;
  onNext: () => void;
  onEnded: () => void;
  onFallbackToPreview: () => void;
  onToggleLikeCurrent: () => void;
  onStartRadioCurrent?: (durationSec: number) => void;
  onToggleEqDrawer: () => void;
  onAnalyserReady: (node: AnalyserNode | null) => void;
  onClose: () => void;
}

export const AudioPlayerBar = memo(function AudioPlayerBar({
  item,
  isPlaying,
  volume,
  isMuted,
  shuffle,
  repeatMode,
  isLiked,
  isEqDrawerOpen,
  eqGains,
  onPlayStateChange,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onPrev,
  onNext,
  onEnded,
  onFallbackToPreview,
  onToggleLikeCurrent,
  onStartRadioCurrent,
  onToggleEqDrawer,
  onAnalyserReady,
  onClose,
}: AudioPlayerBarProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const graphConnectedRef = useRef(false);

  const ytHostRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const ytLoadedVideoIdRef = useRef<string | null>(null);
  const ytCandidateIndexRef = useRef(0);
  const [showVideoStage, setShowVideoStage] = useState(false);

  // Playback progress lives locally so high-frequency time updates never re-render App or track lists
  const [timeState, setTimeState] = useState<{ current: number; duration: number }>({
    current: 0,
    duration: 0,
  });
  const currentTimeSec = timeState.current;
  const durationSec = timeState.duration;

  const updateTime = useCallback((nextCur: number, nextDur: number, force = false) => {
    setTimeState((prev) => {
      const safeCur = Number.isFinite(nextCur) ? Math.max(0, nextCur) : prev.current;
      const safeDur = Number.isFinite(nextDur) && nextDur > 0 ? nextDur : prev.duration;
      if (
        !force &&
        Math.abs(safeCur - prev.current) < 0.45 &&
        Math.abs(safeDur - prev.duration) < 0.5
      ) {
        return prev;
      }
      return { current: safeCur, duration: safeDur };
    });
  }, []);

  useEffect(() => {
    setTimeState({
      current: 0,
      duration: item?.initialDurationSec ?? 0,
    });
  }, [item?.key]);

  useEffect(() => {
    if (item?.initialDurationSec && item.initialDurationSec > 0) {
      setTimeState((prev) =>
        prev.duration === 0
          ? { current: prev.current, duration: item.initialDurationSec! }
          : prev,
      );
    }
  }, [item?.initialDurationSec]);

  const latestRef = useRef({
    item,
    isPlaying,
    volume,
    isMuted,
    durationSec,
    currentTimeSec,
    onPlayStateChange,
    onTimeUpdate: updateTime,
    onPrev,
    onNext,
    onEnded,
    onClose,
    onFallbackToPreview,
  });
  latestRef.current = {
    item,
    isPlaying,
    volume,
    isMuted,
    durationSec,
    currentTimeSec,
    onPlayStateChange,
    onTimeUpdate: updateTime,
    onPrev,
    onNext,
    onEnded,
    onClose,
    onFallbackToPreview,
  };

  const ensureWebAudioGraph = () => {
    const el = audioRef.current;
    if (!el || graphConnectedRef.current) return;
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const source = ctx.createMediaElementSource(el);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;

      const filters = EQ_BANDS_HZ.map((freq, idx) => {
        const filter = ctx.createBiquadFilter();
        filter.type = 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.1;
        filter.gain.value = eqGains[idx] ?? 0;
        return filter;
      });

      let head: AudioNode = source;
      for (const f of filters) {
        head.connect(f);
        head = f;
      }
      head.connect(analyser);
      analyser.connect(ctx.destination);

      audioCtxRef.current = ctx;
      filtersRef.current = filters;
      graphConnectedRef.current = true;
      onAnalyserReady(analyser);
    } catch {
      // Fallback cleanly to native <audio> playback if Web Audio is unavailable
    }
  };

  useEffect(() => {
    filtersRef.current.forEach((f, idx) => {
      f.gain.value = eqGains[idx] ?? 0;
    });
  }, [eqGains]);

  // Native <audio> engine sync
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = isMuted ? 0 : volume;
  }, [volume, isMuted, item?.src]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (!item || item.mode !== 'audio' || !item.src || item.isResolving) {
      el.pause();
      return;
    }
    if (isPlaying) {
      ensureWebAudioGraph();
      if (audioCtxRef.current?.state === 'suspended') {
        void audioCtxRef.current.resume().catch(() => {});
      }
      void el.play().catch(() => onPlayStateChange(false));
    } else {
      el.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.mode, item?.src, item?.isResolving, isPlaying]);

  // YouTube Full-Song IFrame Player engine (imperative inner slot so React never touches YT's replaced iframe)
  useEffect(() => {
    let cancelled = false;
    const isYtActive = Boolean(
      item && item.mode === 'youtube' && item.videoId && !item.isResolving,
    );

    if (!isYtActive || !item?.videoId) {
      if (ytReadyRef.current && ytPlayerRef.current) {
        try {
          ytPlayerRef.current.pauseVideo();
        } catch {
          // Ignore
        }
      }
      return;
    }

    const videoId = item.videoId;
    ytCandidateIndexRef.current = 0;

    const initOrLoad = async () => {
      try {
        const YT = await loadYouTubeIframeApi();
        if (cancelled || !ytHostRef.current) return;

        if (!ytPlayerRef.current) {
          ytReadyRef.current = false;
          ytLoadedVideoIdRef.current = videoId;
          const slot = document.createElement('div');
          slot.className = 'h-full w-full';
          ytHostRef.current.replaceChildren(slot);

          ytPlayerRef.current = new YT.Player(slot, {
            width: '100%',
            height: '100%',
            videoId,
            playerVars: {
              autoplay: 1,
              controls: 0,
              disablekb: 1,
              fs: 0,
              modestbranding: 1,
              playsinline: 1,
              rel: 0,
              origin: window.location.origin,
            },
            events: {
              onReady: (ev) => {
                ytReadyRef.current = true;
                const { isMuted: mutedNow, volume: volNow, isPlaying: playingNow } =
                  latestRef.current;
                if (mutedNow) ev.target.mute();
                else {
                  ev.target.unMute();
                  ev.target.setVolume(Math.round(volNow * 100));
                }
                if (playingNow) ev.target.playVideo();
                else ev.target.pauseVideo();
              },
              onStateChange: (ev) => {
                if (ev.data === 0) {
                  latestRef.current.onEnded();
                } else if (ev.data === 1) {
                  latestRef.current.onPlayStateChange(true);
                  const dur = ev.target.getDuration?.() || 0;
                  const cur = ev.target.getCurrentTime?.() || 0;
                  if (dur > 0) latestRef.current.onTimeUpdate(cur, dur);
                } else if (ev.data === 2) {
                  latestRef.current.onPlayStateChange(false);
                }
              },
              onError: () => {
                const candidates = latestRef.current.item?.videoIds ?? [];
                const nextCandIdx = ytCandidateIndexRef.current + 1;
                if (nextCandIdx < candidates.length && ytPlayerRef.current) {
                  ytCandidateIndexRef.current = nextCandIdx;
                  const nextId = candidates[nextCandIdx];
                  ytLoadedVideoIdRef.current = nextId;
                  ytPlayerRef.current.loadVideoById(nextId);
                  return;
                }
                latestRef.current.onFallbackToPreview();
              },
            },
          });
        } else if (ytReadyRef.current) {
          if (ytLoadedVideoIdRef.current !== videoId) {
            ytLoadedVideoIdRef.current = videoId;
            ytPlayerRef.current.loadVideoById(videoId);
          }
          if (latestRef.current.isPlaying) ytPlayerRef.current.playVideo();
          else ytPlayerRef.current.pauseVideo();
        }
      } catch {
        if (!cancelled) {
          latestRef.current.onFallbackToPreview();
        }
      }
    };

    void initOrLoad();
    return () => {
      cancelled = true;
    };
  }, [item?.mode, item?.videoId, item?.isResolving]);

  // Destroy YT player cleanly when switching back to audio or closing player bar
  useEffect(() => {
    if (!item && ytPlayerRef.current) {
      try {
        ytPlayerRef.current.destroy();
      } catch {
        // Ignore
      }
      ytPlayerRef.current = null;
      ytReadyRef.current = false;
      ytLoadedVideoIdRef.current = null;
      if (ytHostRef.current) ytHostRef.current.replaceChildren();
    }
  }, [item]);

  // Sync play/pause & volume on active YouTube player (only once onReady has fired)
  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !ytReadyRef.current || !item || item.mode !== 'youtube' || item.isResolving) {
      return;
    }
    try {
      if (isPlaying) p.playVideo();
      else p.pauseVideo();
    } catch {
      // Ignore
    }
  }, [isPlaying, item?.mode, item?.isResolving]);

  useEffect(() => {
    const p = ytPlayerRef.current;
    if (!p || !ytReadyRef.current) return;
    try {
      if (isMuted || volume === 0) {
        p.mute();
      } else {
        p.unMute();
        p.setVolume(Math.round(volume * 100));
      }
    } catch {
      // Ignore
    }
  }, [volume, isMuted]);

  // Poll YouTube progress while playing
  useEffect(() => {
    if (!item || item.mode !== 'youtube' || !isPlaying || item.isResolving) {
      return;
    }
    const timer = setInterval(() => {
      const p = ytPlayerRef.current;
      if (!p || !ytReadyRef.current) return;
      try {
        const cur = p.getCurrentTime?.() || 0;
        const dur = p.getDuration?.() || 0;
        if (dur > 0) {
          latestRef.current.onTimeUpdate(cur, dur);
        }
      } catch {
        // Ignore
      }
    }, 500);
    return () => clearInterval(timer);
  }, [item, isPlaying]);

  useEffect(() => {
    return () => {
      try {
        ytPlayerRef.current?.destroy?.();
      } catch {
        // Ignore
      }
      ytPlayerRef.current = null;
      ytReadyRef.current = false;
      ytLoadedVideoIdRef.current = null;
    };
  }, []);

  // Web Media Session API (lock-screen controls, Windows SMTC media keys, mobile browsers)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    const ms = navigator.mediaSession;
    if (!item) {
      ms.metadata = null;
      ms.playbackState = 'none';
      return;
    }
    if (typeof MediaMetadata !== 'undefined') {
      ms.metadata = new MediaMetadata({
        title: item.title,
        artist: item.artist,
        album: item.sourceNote || 'CrateRip',
        artwork: item.coverArtUrl
          ? [{ src: item.coverArtUrl, sizes: '512x512' }]
          : [],
      });
    }
    ms.playbackState = isPlaying ? 'playing' : 'paused';
  }, [item?.trackId, item?.title, item?.artist, item?.coverArtUrl, item?.sourceNote, isPlaying]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }
    const ms = navigator.mediaSession;
    const safeSet = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null,
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported action on this browser
      }
    };
    safeSet('play', () => latestRef.current.onPlayStateChange(true));
    safeSet('pause', () => latestRef.current.onPlayStateChange(false));
    safeSet('previoustrack', () => latestRef.current.onPrev());
    safeSet('nexttrack', () => latestRef.current.onNext());
    safeSet('seekto', (details) => {
      if (typeof details.seekTime !== 'number') return;
      const cur = latestRef.current;
      if (cur.item?.mode === 'youtube' && ytPlayerRef.current && ytReadyRef.current) {
        ytPlayerRef.current.seekTo(details.seekTime, true);
        cur.onTimeUpdate(details.seekTime, cur.durationSec);
      } else if (audioRef.current) {
        audioRef.current.currentTime = details.seekTime;
      }
    });
    return () => {
      safeSet('play', null);
      safeSet('pause', null);
      safeSet('previoustrack', null);
      safeSet('nexttrack', null);
      safeSet('seekto', null);
    };
  }, []);

  // Android native background playback service bridge (foreground notification + WakeLock + MediaSession)
  useEffect(() => {
    const win = window as unknown as {
      CrateRipNative?: { updatePlaybackState?: (json: string) => void };
      __crateripMediaAction?: (action: string) => void;
    };
    win.__crateripMediaAction = (action: string) => {
      const cur = latestRef.current;
      if (action === 'play') cur.onPlayStateChange(true);
      else if (action === 'pause') cur.onPlayStateChange(false);
      else if (action === 'toggle') cur.onPlayStateChange(!cur.isPlaying);
      else if (action === 'next') cur.onNext();
      else if (action === 'prev') cur.onPrev();
      else if (action === 'close') cur.onClose();
    };
    return () => {
      delete win.__crateripMediaAction;
    };
  }, []);

  useEffect(() => {
    const win = window as unknown as {
      CrateRipNative?: { updatePlaybackState?: (json: string) => void };
    };
    const bridge = win.CrateRipNative?.updatePlaybackState;
    if (!bridge) return;
    try {
      bridge(
        JSON.stringify(
          item
            ? {
                active: true,
                playing: isPlaying,
                title: item.title,
                artist: item.artist,
                sourceNote: item.sourceNote,
                coverArtUrl: item.coverArtUrl || '',
                durationSec: Math.round(latestRef.current.durationSec || 0),
                positionSec: Math.round(latestRef.current.currentTimeSec || 0),
              }
            : { active: false, playing: false },
        ),
      );
    } catch {
      // Ignore bridge errors outside Android
    }
  }, [item?.trackId, item?.title, item?.artist, item?.coverArtUrl, item?.sourceNote, isPlaying]);

  if (!item) return null;

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextSec = Number(e.target.value);
    if (!Number.isFinite(nextSec)) return;
    if (item.mode === 'youtube' && ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.seekTo(nextSec, true);
      updateTime(nextSec, durationSec, true);
    } else if (audioRef.current) {
      audioRef.current.currentTime = nextSec;
      updateTime(nextSec, audioRef.current.duration || durationSec, true);
    }
  };

  return (
    <>
      {/* Persistent YT host wrapper so React never detaches the YT iframe across track changes */}
      <div
        aria-hidden={!showVideoStage || item.mode !== 'youtube'}
        className={
          item.mode === 'youtube' && showVideoStage
            ? 'fixed bottom-[86px] right-4 z-50 w-72 overflow-hidden rounded-xl border border-white/15 bg-black shadow-2xl'
            : 'fixed bottom-[86px] right-4 z-0 h-[135px] w-[240px] opacity-[0.001] pointer-events-none overflow-hidden'
        }
      >
        {item.mode === 'youtube' && showVideoStage && (
          <div className="flex items-center justify-between border-b border-white/10 bg-[#0D1117] px-3 py-1.5 text-xs">
            <span className="truncate font-medium text-white">{item.title}</span>
            <button
              type="button"
              aria-label="Minimize video stage"
              onClick={() => setShowVideoStage(false)}
              className="text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="aspect-video w-full bg-black">
          <div ref={ytHostRef} className="h-full w-full" />
        </div>
      </div>

      <aside
        aria-label="Audio playback bar"
        className="fixed bottom-0 inset-x-0 z-50 border-t border-white/12 bg-[#0D1117]"
      >
        <audio
          ref={audioRef}
          src={item.mode === 'audio' ? (item.src ?? undefined) : undefined}
          crossOrigin="anonymous"
          onPlay={() => onPlayStateChange(true)}
          onPause={() => onPlayStateChange(false)}
          onEnded={onEnded}
          onError={() => {
            if (
              item.mode === 'audio' &&
              item.src &&
              item.fallbackPreviewSrc &&
              item.src !== item.fallbackPreviewSrc
            ) {
              onFallbackToPreview();
            }
          }}
          onTimeUpdate={(e) => {
            if (item.mode !== 'audio') return;
            const el = e.currentTarget;
            updateTime(el.currentTime, el.duration || 0);
          }}
          onLoadedMetadata={(e) => {
            if (item.mode !== 'audio') return;
            const el = e.currentTarget;
            updateTime(el.currentTime, el.duration || 0, true);
          }}
        />

        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          {/* Left: Track identity */}
          <div className="flex items-center gap-3 min-w-0 flex-1 lg:max-w-[330px]">
            <img
              src={
                item.coverArtUrl ||
                '/src/assets/images/default_album_cover_1797432144430.jpg'
              }
              alt={item.title}
              referrerPolicy="no-referrer"
              className="h-11 w-11 shrink-0 rounded object-cover border border-white/10"
            />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate">
                {item.title}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-[#9CA3AF] truncate">
                {item.isResolving && (
                  <Loader2
                    className="h-3 w-3 animate-spin text-[#4ADE80] shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">
                  {item.artist} · {item.sourceNote}
                </span>
              </div>
            </div>
            <button
              type="button"
              aria-label={isLiked ? 'Unlike current track' : 'Like current track'}
              aria-pressed={isLiked}
              onClick={onToggleLikeCurrent}
              className={`hidden sm:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors cursor-pointer ${
                isLiked
                  ? 'text-[#4ADE80]'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <Heart
                className={`h-4 w-4 ${isLiked ? 'fill-current' : ''}`}
                aria-hidden="true"
              />
            </button>
            {onStartRadioCurrent && (
              <button
                type="button"
                aria-label="Start Song Radio for current track"
                title="Go to Song Radio"
                onClick={() => onStartRadioCurrent(durationSec)}
                className="hidden sm:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#9CA3AF] hover:text-[#4ADE80] transition-colors cursor-pointer"
              >
                <Radio className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Center: Transport & Seek */}
          <div className="flex flex-col items-center gap-1 flex-1 max-w-[460px]">
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                aria-label="Toggle shuffle"
                aria-pressed={shuffle}
                onClick={onToggleShuffle}
                className={`hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  shuffle ? 'text-[#4ADE80]' : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-label="Previous track"
                onClick={onPrev}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#D1D5DB] hover:text-white cursor-pointer"
              >
                <SkipBack className="h-4 w-4 fill-current" aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
                onClick={() => onPlayStateChange(!isPlaying)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#1DB954] text-[#06120A] hover:bg-[#22C55E] transition-colors cursor-pointer"
              >
                {item.isResolving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : isPlaying ? (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4 ml-0.5 fill-current" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                aria-label="Next track"
                onClick={onNext}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#D1D5DB] hover:text-white cursor-pointer"
              >
                <SkipForward className="h-4 w-4 fill-current" aria-hidden="true" />
              </button>

              <button
                type="button"
                aria-label={`Repeat mode: ${repeatMode}`}
                onClick={onCycleRepeat}
                className={`hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  repeatMode !== 'off'
                    ? 'text-[#4ADE80]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                {repeatMode === 'one' ? (
                  <Repeat1 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            <div className="hidden sm:flex w-full items-center gap-2">
              <span className="font-mono text-[11px] text-[#9CA3AF] tabular-nums w-10 text-right">
                {formatDuration(currentTimeSec * 1000)}
              </span>
              <input
                type="range"
                aria-label="Seek audio position"
                min={0}
                max={durationSec > 0 ? durationSec : 180}
                step={0.5}
                value={Math.min(currentTimeSec, durationSec || 180)}
                onChange={handleSeek}
                className="flex-1 h-1 accent-[#1DB954] cursor-pointer"
              />
              <span className="font-mono text-[11px] text-[#9CA3AF] tabular-nums w-10">
                {formatDuration(durationSec * 1000)}
              </span>
            </div>
          </div>

          {/* Right: Volume, Video Stage, Queue & Close */}
          <div className="flex items-center justify-end gap-2 shrink-0 lg:min-w-[240px]">
            <div className="hidden md:flex items-center gap-1.5">
              <button
                type="button"
                aria-label={isMuted ? 'Unmute volume' : 'Mute volume'}
                onClick={onToggleMute}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <input
                type="range"
                aria-label="Volume"
                min={0}
                max={1}
                step={0.02}
                value={isMuted ? 0 : volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="w-20 h-1 accent-[#1DB954] cursor-pointer"
              />
            </div>

            {item.mode === 'youtube' && (
              <button
                type="button"
                aria-label="Toggle video player stage"
                aria-pressed={showVideoStage}
                onClick={() => setShowVideoStage((s) => !s)}
                className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                  showVideoStage
                    ? 'border-[#1DB954]/50 bg-[#1DB954]/15 text-[#4ADE80]'
                    : 'border-white/10 text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Film className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              aria-label="Toggle Up Next queue and equalizer"
              aria-pressed={isEqDrawerOpen}
              onClick={onToggleEqDrawer}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                isEqDrawerOpen
                  ? 'border-[#1DB954]/50 bg-[#1DB954]/15 text-[#4ADE80]'
                  : 'border-white/10 text-[#9CA3AF] hover:text-white'
              }`}
            >
              <ListMusic className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              aria-label="Close audio player"
              onClick={() => {
                setShowVideoStage(false);
                onClose();
              }}
              className="rounded-md p-1.5 text-[#9CA3AF] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
});
