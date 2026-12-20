# CrateRip

A modern music player, discovery hub, and Spotify playlist downloader/transcoder built with **React**, **TypeScript**, **Vite**, **Tailwind CSS**, and **Express**.

Stream full-length songs, explore personalized song recommendations, search with live autocomplete, sculpt audio with a 5-band Equalizer, organize tracks into custom crates, and export verified audio archives — all from the web app, a standalone **Windows `.exe`**, or a signed **Android `.apk`**.

---

## Features

- **Full-Length Playback & Audio Pipeline**
  - Resolves full-length streams automatically across **320 kbps AAC** (supports live Web Audio EQ & visualizer) and **YouTube Music**, falling back to official 30-second CDN previews only when needed.
  - Persistent bottom player bar with shuffle, repeat (`off` / `all` / `one`), scrub bar, volume/mute, and keyboard shortcuts (`Space` play/pause, `N` next, `P` previous, `M` mute, `/` focus search).
- **Live Search Bar & Spotify URL Loader**
  - Instant debounced autocomplete dropdown showing cover art, duration, one-click play, and a **Similar** button to seed recommendations from any match.
  - Supports searching songs/artists, browsing **Recent Searches**, or pasting public **Spotify playlist, album, or track URLs / URIs**.
- **Recommended Songs**
  - Mood & genre tabs (**For You**, **Trending**, **Chill**, **Hip-Hop**, **Electronic**, **Indie & Alt**, **Rock**, **R&B**, **Acoustic**, **Workout**).
  - **For You** personalizes automatically from your Liked Songs and recently played tracks (`localStorage`).
  - Dedicated inline recommendation search bar (`Recommend by artist or song...`), **Play All**, **Refresh**, **Like**, **More Like This**, and **Add to Crate** controls.
- **5-Band Studio Equalizer & Queue Drawer**
  - Live Web Audio EQ with presets and persistent band gains (`localStorage`).
  - Interactive up-next queue panel with instant track jumping.
- **Batch Playlist Downloading & Transcoding**
  - Export selected tracks as **MP3 320 kbps**, **MP3 192 kbps**, **FLAC**, **AAC 256 kbps**, or **OPUS 192 kbps** with embedded artwork and metadata tags via **FFmpeg** / **FFprobe**.
  - Verified bitrate, sample rate, channel count, and file size summaries per track.
  - Single-track downloads or full **ZIP archive** export including a generated `playlist.m3u`.
  - Optional Netscape-format `cookies.txt` attachment for full-track YouTube resolution (kept in memory for the active batch only and wiped immediately afterward).
- **Library & Crates**
  - **Liked Songs**, custom **My Crates**, and **Recently Loaded** playlists persisted locally in the browser.
- **Desktop & Mobile Builds**
  - **Windows x64 `.exe`** (`CrateRip-win-x64.exe`): Self-contained single-file binary compiled with Bun embedding both the Express server and production React frontend. Automatically binds locally on `127.0.0.1` and opens your default browser.
  - **Android `.apk`** (`CrateRip-android.apk`): Signed APK (`minSdk 24`, `targetSdk 34`) with custom launcher icons, media playback support, native `DownloadManager` integration, file chooser for `cookies.txt`, and an offline retry screen with configurable server URL.
  - **PWA Manifest & Icons**: Includes `manifest.webmanifest`, `icon.svg`, `apple-touch-icon.png`, and separate `any` / `maskable` 192px & 512px PNG icons.
  - Built-in **SHA-256** and file-signature verification on desktop/mobile binary downloads (with chunked 4 MB transfers for the Windows `.exe` to bypass reverse-proxy size caps).

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, Lucide Icons, Web Audio API
- **Backend:** Express 4, Node.js, `archiver`, `yt-dlp` (auto-downloaded on demand), `ffmpeg` / `ffprobe`
- **Packaging:** Bun (`--compile --target=bun-windows-x64`) for Windows `.exe`; Android SDK (`aapt2`, `javac`, `d8`, `zipalign`, `apksigner`) for Android `.apk`
- **Testing:** `node:test` + `tsx`

---

## Security Measures

- **SSRF & URL validation:** Strict allowlists and HTTPS enforcement on Spotify URLs, artwork CDN URLs, audio stream hosts, and redirect hops (blocking loopback, link-local, private RFC1918 ranges, and non-443 ports).
- **Path confinement & sanitization:** Strict regex validation for job/track IDs, filesystem confinement checks, and filename sanitization to prevent path traversal and CRLF header injection.
- **Resource & rate limits:** Per-IP rate limiters across search, playlist fetching, stream resolution, and transcoding jobs; max tracks per batch, max raw file size cap, and automatic TTL cleanup for temporary job directories.
- **Ephemeral cookies:** Uploaded `cookies.txt` contents are never persisted to disk long-term and are deleted immediately after each track finishes and cleared from memory when the batch completes.
- **Security headers:** `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, and `x-powered-by` disabled.

---

## Project Structure

```text
├── public/
│   ├── icon.svg                  # Brand vector icon
│   ├── manifest.webmanifest      # PWA manifest
│   └── pwa-*.png                 # Launcher & Apple touch icons
├── scripts/
│   ├── build-apk.mjs             # Android APK compiler & signer
│   └── build-exe.mjs             # Standalone Windows .exe builder
├── server/
│   ├── audioPipeline.ts          # Metadata, catalog search, recommendations, resolver & FFmpeg queue
│   └── createApiApp.ts           # Express API routes, security headers, rate limiters & binary downloads
├── server.ts                     # Server entrypoint (dev Vite middleware / prod static dist)
└── src/
    ├── components/               # Sidebar, TopSearchHeader, DiscoverView, RecommendationsSection, Player, EQ, etc.
    ├── data/curatedPlaylists.ts  # Curated Spotify playlist shortcuts
    ├── types/playlist.ts         # Shared TypeScript interfaces
    ├── utils/                    # URL/security validators, FFmpeg args, queue math, recommendations & tests
    └── App.tsx                   # App shell, localStorage state, playback & batch job orchestration
```

---

## Disclaimer

This project is intended for personal archiving, format conversion, and educational use. Ensure you comply with applicable copyright laws and third-party terms of service in your jurisdiction before downloading or redistributing audio content.
