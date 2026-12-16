import { Archive, CheckCircle2, Loader2 } from 'lucide-react';
import type { DownloadJobState } from '../types/playlist.ts';
import { AUDIO_PRESETS, formatBytes } from '../utils/audio.ts';

interface QueuePanelProps {
  job: DownloadJobState | null;
}

export function QueuePanel({ job }: QueuePanelProps) {
  if (!job) {
    return (
      <section
        id="queue"
        className="rounded-xl border border-white/10 bg-[#12161B] p-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-white">
              Download Queue
            </h3>
            <p className="mt-0.5 text-xs text-[#9CA3AF]">
              Load a playlist above, select tracks, and click Download Selected to transcode and package your audio archive.
            </p>
          </div>
          <span className="font-mono text-xs text-[#6B7280] tabular-nums whitespace-nowrap">
            0 active jobs
          </span>
        </div>
      </section>
    );
  }

  const preset = AUDIO_PRESETS[job.formatId];
  const processedCount = job.completedCount + job.failedCount;
  const pct =
    job.totalCount > 0 ? Math.round((processedCount / job.totalCount) * 100) : 0;
  const totalBytes = job.tracks.reduce(
    (sum, t) => sum + (t.probe?.sizeBytes ?? 0),
    0,
  );

  return (
    <section
      id="queue"
      aria-live="polite"
      className="rounded-xl border border-white/10 bg-[#12161B] p-5"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {job.status === 'running' ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#1DB954] shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-[#1DB954] shrink-0" aria-hidden="true" />
            )}
            <h3 className="font-display text-base font-semibold text-white truncate">
              {job.status === 'running'
                ? `Transcoding ${job.playlistTitle}`
                : `Export Ready · ${job.playlistTitle}`}
            </h3>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#9CA3AF] font-mono tabular-nums">
            <span>
              {job.completedCount}/{job.totalCount} ready
            </span>
            {job.failedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#FCA5A5]">{job.failedCount} failed</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{preset.label}</span>
            {totalBytes > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{formatBytes(totalBytes)}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {job.completedCount > 0 && (
            <a
              href={`/api/jobs/${job.jobId}/zip`}
              download
              className="inline-flex items-center gap-2 rounded-lg bg-[#1DB954] px-4 py-2 text-xs font-semibold text-[#06120A] hover:bg-[#22C55E] transition-colors whitespace-nowrap"
            >
              <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Download Playlist ZIP ({job.completedCount})
              </span>
            </a>
          )}
        </div>
      </div>

      <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[#0B0E11]">
        <div
          className="h-full rounded-full bg-[#1DB954] transition-[width] duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </section>
  );
}
