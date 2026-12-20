import { memo, useEffect, useRef, useState } from 'react';
import { ListMusic, Play, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { PlaybackEngineMode, TrackItem } from '../types/playlist.ts';
import { EQ_BANDS_HZ, EQ_PRESETS } from '../utils/audio.ts';
import { formatDuration } from '../utils/spotify.ts';

interface NowPlayingDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  queue: TrackItem[];
  currentIndex: number;
  onJumpToIndex: (index: number) => void;
  eqGains: number[];
  onChangeEqGain: (bandIdx: number, gainDb: number) => void;
  onApplyEqPreset: (gains: number[]) => void;
  analyserNode: AnalyserNode | null;
  isPlaying: boolean;
  activeMode?: PlaybackEngineMode | null;
}

export const NowPlayingDrawer = memo(function NowPlayingDrawer({
  isOpen,
  onClose,
  queue,
  currentIndex,
  onJumpToIndex,
  eqGains,
  onChangeEqGain,
  onApplyEqPreset,
  analyserNode,
  isPlaying,
  activeMode,
}: NowPlayingDrawerProps) {
  const [tab, setTab] = useState<'queue' | 'eq'>('queue');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const freqBufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);

  useEffect(() => {
    if (!isOpen || tab !== 'eq') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;

    let animId = 0;
    const draw = () => {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const barCount = 32;
      const gap = 3;
      const barWidth = (width - gap * (barCount - 1)) / barCount;

      if (analyserNode && isPlaying && !prefersReducedMotion) {
        if (
          !freqBufferRef.current ||
          freqBufferRef.current.length !== analyserNode.frequencyBinCount
        ) {
          freqBufferRef.current = new Uint8Array(
            analyserNode.frequencyBinCount,
          );
        }
        const data = freqBufferRef.current;
        analyserNode.getByteFrequencyData(data);
        const step = Math.max(1, Math.floor(data.length / barCount));

        for (let i = 0; i < barCount; i++) {
          const val = data[i * step] ?? 0;
          const barHeight = Math.max(4, (val / 255) * (height - 8));
          const x = i * (barWidth + gap);
          const y = height - barHeight;
          ctx.fillStyle = val > 165 ? '#4ADE80' : '#1DB954';
          ctx.fillRect(x, y, barWidth, barHeight);
        }
        animId = requestAnimationFrame(draw);
      } else {
        // Static EQ curve bars when paused or reduced motion
        for (let i = 0; i < barCount; i++) {
          const bandIdx = Math.min(
            4,
            Math.floor((i / barCount) * EQ_BANDS_HZ.length),
          );
          const gainNorm = ((eqGains[bandIdx] ?? 0) + 12) / 24;
          const barHeight = Math.max(6, gainNorm * (height * 0.65));
          const x = i * (barWidth + gap);
          const y = height - barHeight;
          ctx.fillStyle = 'rgba(29, 185, 84, 0.35)';
          ctx.fillRect(x, y, barWidth, barHeight);
        }
      }
    };

    draw();
    return () => {
      if (animId) cancelAnimationFrame(animId);
    };
  }, [isOpen, tab, analyserNode, isPlaying, eqGains]);

  if (!isOpen) return null;

  return (
    <aside
      aria-label="Queue and Equalizer panel"
      className="fixed right-0 top-0 bottom-[76px] z-40 w-full sm:w-[360px] xl:static xl:z-auto xl:w-[340px] xl:shrink-0 xl:sticky xl:top-0 xl:h-[calc(100vh-72px)] border-l border-white/12 bg-[#0E1217] flex flex-col shadow-2xl xl:shadow-none"
    >
      <div className="flex items-center justify-between border-b border-white/8 px-4 py-3">
        <div role="tablist" className="flex items-center gap-1 rounded-lg bg-[#0B0E11] p-1 border border-white/8">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'queue'}
            onClick={() => setTab('queue')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'queue'
                ? 'bg-[#1B232D] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <ListMusic className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Up Next ({queue.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === 'eq'}
            onClick={() => setTab('eq')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'eq'
                ? 'bg-[#1B232D] text-white'
                : 'text-[#9CA3AF] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>5-Band EQ</span>
          </button>
        </div>

        <button
          type="button"
          aria-label="Close queue and equalizer panel"
          onClick={onClose}
          className="rounded-lg p-1.5 text-[#9CA3AF] hover:bg-white/8 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      {tab === 'queue' ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {queue.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#9CA3AF]">
              Press Play on any track or playlist to build your playback queue.
            </div>
          ) : (
            queue.map((track, idx) => {
              const isCurrent = idx === currentIndex;
              return (
                <button
                  key={`${track.id}-${idx}`}
                  type="button"
                  onClick={() => onJumpToIndex(idx)}
                  className={`flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#1DB954]/12 border border-[#1DB954]/30'
                      : 'hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <img
                    src={
                      track.coverArtUrl ||
                      '/src/assets/images/default_album_cover_1797432144430.jpg'
                    }
                    alt={track.title}
                    referrerPolicy="no-referrer"
                    className="h-9 w-9 shrink-0 rounded object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-semibold truncate ${
                        isCurrent ? 'text-[#4ADE80]' : 'text-white'
                      }`}
                    >
                      {track.title}
                    </div>
                    <div className="text-[11px] text-[#9CA3AF] truncate">
                      {track.artist}
                    </div>
                  </div>
                  <span className="font-mono text-[11px] text-[#6B7280] tabular-nums shrink-0">
                    {isCurrent ? (
                      <Play className="h-3.5 w-3.5 fill-current text-[#4ADE80]" aria-hidden="true" />
                    ) : (
                      formatDuration(track.durationMs)
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {activeMode === 'youtube' && (
            <div className="rounded-lg border border-white/10 bg-[#141A21] px-3 py-2 text-[11px] leading-relaxed text-[#9CA3AF]">
              Playing full song via YouTube Music. Live 5-band Web Audio EQ engages automatically on direct AAC streams and downloaded tracks.
            </div>
          )}
          <div className="rounded-lg border border-white/10 bg-[#0B0E11] p-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#9CA3AF]">
                Frequency Spectrum
              </span>
              <span className="font-mono text-[11px] text-[#4ADE80]">
                {activeMode === 'youtube'
                  ? 'Full-Song Stream'
                  : isPlaying
                  ? 'Live Web Audio'
                  : 'Idle'}
              </span>
            </div>
            <canvas
              ref={canvasRef}
              width={320}
              height={96}
              data-testid="eq-spectrum-canvas"
              className="w-full h-24 rounded"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#9CA3AF]">Presets</span>
              <button
                type="button"
                onClick={() => onApplyEqPreset([0, 0, 0, 0, 0])}
                className="inline-flex items-center gap-1 text-xs text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EQ_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onApplyEqPreset([...preset.gains])}
                  className="rounded-md border border-white/12 bg-[#161C24] px-2.5 py-1 text-xs font-medium text-[#D1D5DB] hover:border-[#1DB954]/50 hover:text-white cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 border-t border-white/8 pt-4">
            {EQ_BANDS_HZ.map((hz, i) => {
              const gain = eqGains[i] ?? 0;
              const freqLabel = hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`;
              return (
                <div key={hz} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor={`eq-band-${hz}`}
                      className="font-mono text-[#D1D5DB]"
                    >
                      {freqLabel}
                    </label>
                    <span className="font-mono text-[#4ADE80] tabular-nums">
                      {gain > 0 ? `+${gain}` : gain} dB
                    </span>
                  </div>
                  <input
                    id={`eq-band-${hz}`}
                    type="range"
                    min={-12}
                    max={12}
                    step={1}
                    value={gain}
                    onChange={(e) => onChangeEqGain(i, Number(e.target.value))}
                    className="w-full accent-[#1DB954] cursor-pointer"
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </aside>
  );
});
