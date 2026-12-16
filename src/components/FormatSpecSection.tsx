import { AUDIO_PRESET_LIST } from '../utils/audio.ts';

export function FormatSpecSection() {
  return (
    <div className="space-y-8 pt-4">
      <section
        id="formats"
        className="rounded-xl border border-white/10 bg-[#12161B] p-6"
      >
        <h2 className="font-display text-lg font-semibold text-white">
          Audio Format &amp; Transcoding Specifications
        </h2>
        <p className="mt-1 text-xs sm:text-sm text-[#9CA3AF]">
          All exports are processed server-side with FFmpeg, verified with FFprobe, and tagged with track title, artist, album, track number, and embedded artwork.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/8 text-[11px] font-medium text-[#9CA3AF]">
                <th scope="col" className="py-2.5 pr-4">Preset</th>
                <th scope="col" className="py-2.5 px-4">Codec</th>
                <th scope="col" className="py-2.5 px-4">Target Quality</th>
                <th scope="col" className="py-2.5 px-4">Cover Art</th>
                <th scope="col" className="py-2.5 pl-4">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/6 text-xs sm:text-sm">
              {AUDIO_PRESET_LIST.map((preset) => (
                <tr key={preset.id}>
                  <td className="py-3 pr-4 font-medium text-white whitespace-nowrap">
                    {preset.label}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-[#D1D5DB] whitespace-nowrap">
                    {preset.codecLabel}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-[#4ADE80] whitespace-nowrap">
                    {preset.bitrateLabel}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#9CA3AF] whitespace-nowrap">
                    {preset.supportsEmbeddedCover ? 'Embedded MJPEG' : 'Audio tags only'}
                  </td>
                  <td className="py-3 pl-4 text-xs text-[#9CA3AF]">
                    {preset.description}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section
        id="source-guide"
        className="rounded-xl border border-white/10 bg-[#12161B] p-6"
      >
        <h2 className="font-display text-lg font-semibold text-white">
          Audio Sourcing &amp; Full-Track Guide
        </h2>
        <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-6 text-xs sm:text-sm text-[#9CA3AF] leading-relaxed">
          <div>
            <h3 className="text-sm font-semibold text-white">
              1. Public Spotify Metadata
            </h3>
            <p className="mt-1.5">
              Spotify playlist, album, and track links are resolved directly from public embed metadata without requiring a Spotify developer key or OAuth login. Private playlists must be set to public first.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">
              2. Full-Length Matching
            </h3>
            <p className="mt-1.5">
              In Auto mode, CrateRip checks full-length YouTube Audio (when session cookies are attached) and exact Audius public matches first. Attach a Netscape <code className="font-mono text-[#D1D5DB]">cookies.txt</code> via Full-Track Cookies if cloud server IPs encounter YouTube bot checks.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">
              3. Official CDN Preview Fallback
            </h3>
            <p className="mt-1.5">
              When full-length matching is unavailable without cookies, Auto mode safely falls back to Spotify&apos;s official CDN preview stream and clearly marks every track&apos;s exact source and FFprobe-verified bitrate.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
