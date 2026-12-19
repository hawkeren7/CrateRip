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

## Prerequisites

- **Node.js 22+** and **npm**
- **FFmpeg & FFprobe** on your `PATH` (required for audio transcoding and verification)
  - Windows: `winget install Gyan.FFmpeg`
  - macOS: `brew install ffmpeg`
  - Debian/Ubuntu: `sudo apt install ffmpeg`
- **Optional (for building installers):**
  - **Bun** (`>= 1.1`) for `npm run build:exe`
  - **OpenJDK 17** and **Android SDK Build-Tools 34.0.0 / Platform API 34** for `npm run build:apk`

---

## Getting Started

1. **Clone the repository**
   ```bash
   git clone https://github.com/<your-username>/<your-repo>.git
   cd <your-repo>
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Run in development mode**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

4. **Build and run for production**
   ```bash
   npm run build
   npm start
   ```

---

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Express API + Vite dev server on port `3000` |
| `npm run build` | Builds the production React bundle into `dist/` |
| `npm start` | Starts the production Node.js server (`node server.ts`) |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |
| `npm run build:exe` | Compiles standalone Windows x64 executable to `dist-exe/CrateRip-win-x64.exe` |
| `npm run build:apk` | Compiles and signs Android APK to `dist-exe/CrateRip-android.apk` |
| `npx tsx --test src/utils/spotify.test.ts` | Runs unit tests for URL validation, FFmpeg args, queue math, and recommendations |

---

## Packaging Desktop & Mobile Builds

### Windows `.exe`
```bash
npm run build:exe
```
Outputs `dist-exe/CrateRip-win-x64.exe`. Double-clicking it on Windows launches a local server on `127.0.0.1` (auto-falling back to a free port if `3000` is busy) and opens CrateRip in your default browser. `yt-dlp.exe` is downloaded automatically when needed; install FFmpeg (`winget install Gyan.FFmpeg`) if you want to transcode files.

### Android `.apk`
Set `ANDROID_HOME` (or `ANDROID_SDK_ROOT`) to your Android SDK path and optionally override the default server URL with `CRATERIP_APP_URL`:
```bash
CRATERIP_APP_URL="https://your-craterip-host.example" npm run build:apk
```
Outputs a v2/v3-signed APK at `dist-exe/CrateRip-android.apk`. Users can also change the server URL at runtime inside the app's connection error screen to point to a self-hosted PC or LAN instance.

> **Note:** `dist-exe/` is ignored by Git (`.gitignore`). Host built binaries on GitHub Releases or let the server serve them directly from `dist-exe/`.

---

## API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check |
| `GET` | `/api/search?q=<query>&limit=<1..25>` | Search music catalog |
| `POST` | `/api/recommendations` | Fetch deduplicated multi-seed recommendations (`{ queries, excludeIds, limit }`) |
| `POST` | `/api/playlist/fetch` | Parse public Spotify playlist, album, or track URL |
| `POST` | `/api/tracks/resolve-stream` | Resolve best available full-song stream (320 kbps AAC, YouTube Music, or preview) |
| `GET` | `/api/stream/preview?url=<encoded>` | Range-aware proxy for verified audio stream hosts |
| `POST` | `/api/jobs` | Create a background download & FFmpeg transcode job |
| `GET` | `/api/jobs/:jobId` | Poll transcode job progress and FFprobe summaries |
| `GET` | `/api/jobs/:jobId/tracks/:trackId/file` | Stream or download a single transcoded track |
| `GET` | `/api/jobs/:jobId/zip` | Stream a ZIP archive of ready tracks plus `playlist.m3u` |
| `GET` | `/api/desktop/status` | Availability and file sizes for Windows `.exe` and Android `.apk` |
| `GET` | `/api/desktop/win-exe` | Download Windows `.exe` (supports `?offset=&length=` chunking + `X-Chunk-Sha256` & `Range`) |
| `GET` | `/api/desktop/android-apk` | Download signed Android `.apk` (includes `X-File-Sha256`) |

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
