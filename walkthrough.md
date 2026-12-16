# Security Summary

**Reviewed Files**: 17
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Download Header Crash & Injection | `src/utils/audio.ts` | 87 | Non-ASCII playlist titles (such as curly apostrophes) caused Node HTTP header errors, and raw carriage returns or newlines in filenames could split response headers. | High | Fixed | Added `buildContentDispositionHeader` to strip control characters, generate a safe ASCII fallback filename, and encode the UTF-8 filename using RFC 5987 format. |
| Outbound Redirect & Internal Network Requests | `server/audioPipeline.ts` | 92 | Outbound fetches and the preview audio stream proxy needed strict redirect checks to prevent server requests from reaching localhost, private IPv4/IPv6 ranges, or cloud metadata addresses. | High | Fixed | Replaced automatic redirects with a manual 4-hop redirect loop (`fetchWithTimeout`) and `isSafeRedirectTarget` blocking non-HTTPS schemes, userinfo credentials, non-443 ports, and private/loopback IPv4/IPv6 hosts. |
| Untrusted Stream URL & Content-Type Confusion | `src/utils/spotify.ts` | 26 | Track preview and cover art URLs submitted back from clients during playback or job creation could reference arbitrary external hosts if not re-validated on the server. | High | Fixed | Re-validated every URL server-side via `validateTrustedPreviewAudioUrl` and `validateSpotifyCdnUrl` against allowlisted CDN domains, and restricted `/api/stream/preview` to audio/media MIME types. |
| Path Traversal & Argument Injection | `server/audioPipeline.ts` | 83 | Track IDs, job IDs, and artist/title queries used in filesystem paths and `yt-dlp`/`ffmpeg` subprocess calls required strict containment and option termination. | High | Fixed | Enforced hex/alphanumeric regex checks (`JOB_ID_PATTERN`, `TRACK_ID_PATTERN`), `assertConfinedPath` boundary verification, shell-free `execFile`, and `'--'` option separation before search terms. |
| Unbounded Resource Consumption & Memory Leaks | `server/audioPipeline.ts` | 37 | Uncapped batch jobs, unlimited upstream audio downloads, or abandoned HTTP streams could exhaust server disk space, memory, or file descriptors. | Medium | Fixed | Added sliding-window per-IP rate limiters (`server.ts`), a 6-job concurrency limit, 24-job LRU disk eviction, a 100 MB per-track stream byte limiter, and stream cleanup on client disconnect. |
| Playlist Export Control-Character Injection | `server.ts` | 284 | Control characters or newline sequences inside track metadata could alter generated `.m3u` playlist directives inside ZIP archives. | Low | Fixed | Sanitized all playlist, artist, and track titles with `stripControlChars` before writing `#PLAYLIST` and `#EXTINF` entries. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Subprocess Execution | `server/audioPipeline.ts` | Uses Node's `execFile` without a shell (`ffmpeg`, `ffprobe`, `yt-dlp`) and validates output paths within each job's isolated temporary folder. |
| Ephemeral Cookie Handling | `server/audioPipeline.ts` | Optional `cookies.txt` content is bounded to 256 KB, written to a `0600` file for the duration of a single track fetch, unlinked in a `finally` block, and cleared from memory once the job finishes. |
| HTTP Security Headers & Request Caps | `server.ts` | Sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, disables `X-Powered-By`, and limits JSON request payloads to 512 KB. |
| Cross-Site & DOM Safety | `src/components/TrackTable.tsx` | React's standard JSX escaping renders all playlist, artist, and track text safely without raw HTML injection. |
| Dependency Audit | `package.json` | Ran `bun audit`; only transitive `minimatch` inside `archiver` (`readdir-glob`) was flagged, and `archive.glob` is never called (only explicit verified file paths are added via `archive.file`). |

## PoC Verification

### 1. Non-ASCII & Header-Splitting Download Filenames

#### Summary
| Field | Value |
|---|---|
| Issue Type | HTTP Header Crash & Response Splitting |
| Impact | High |
| Affected File | `src/utils/audio.ts:87` |
| Test Scenario | `GET /api/jobs/:jobId/zip` for playlist titled `"Today’s Top Hits\r\nX-Injected: evil.zip"` |

#### How It Was Fixed
`buildContentDispositionHeader` removes all control characters (`0x00–0x1F`, `0x7F`), normalizes Unicode characters to an ASCII-only `filename="..."` fallback, and appends an RFC 5987 percent-encoded `filename*=UTF-8''...` parameter.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Download request invokes `buildContentDispositionHeader` in `server.ts:266` | Enters header builder |
| 2 | `sanitizeFilename` in `src/utils/audio.ts:74` strips `\r`, `\n`, `/`, and path traversal dots | Control chars removed |
| 3 | `asciiFallback` replaces non-ASCII characters (`’`) while `encodeURIComponent` encodes UTF-8 cleanly | Safe ASCII-only HTTP header emitted |

#### Conclusion
**Fix Verified** - Non-ASCII playlist titles and injected newline characters can neither crash Node's header serializer nor split HTTP headers.

---

### 2. Server-Side Request Forgery (SSRF) via Stream Proxy & Redirects

#### Summary
| Field | Value |
|---|---|
| Issue Type | Internal Network / Metadata URL Access |
| Impact | High |
| Affected File | `server/audioPipeline.ts:92` |
| Test Scenario | `GET /api/stream/preview?url=http://169.254.169.254/latest/meta-data` and `https://[::1]/audio.mp3` |

#### How It Was Fixed
`fetchVerifiedPreviewResponse` first checks the requested URL against `validateTrustedPreviewAudioUrl` (requiring HTTPS, no userinfo, port 443, and an allowlisted Spotify or Apple CDN host), and `fetchWithTimeout` disables automatic redirects so every redirect hop is re-checked by `isSafeRedirectTarget`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client sends `url` query parameter to `GET /api/stream/preview` in `server.ts:104` | Enters stream proxy handler |
| 2 | `fetchVerifiedPreviewResponse` (`server/audioPipeline.ts:901`) calls `validateTrustedPreviewAudioUrl` (`src/utils/spotify.ts:56`) | Rejects non-allowlisted hosts, non-HTTPS URLs, and userinfo strings |
| 3 | Any HTTP 3xx redirect returned upstream is intercepted in `fetchWithTimeout` (`server/audioPipeline.ts:132`) and checked by `isSafeRedirectTarget` (`server/audioPipeline.ts:92`) | Loopback, link-local, `.internal`, and private IPv4/IPv6 targets are blocked |

#### Conclusion
**Fix Verified** - Neither direct requests nor upstream HTTP redirects can pivot the server toward internal or cloud metadata services.

---

### 3. Path Traversal & File Export Confinement

#### Summary
| Field | Value |
|---|---|
| Issue Type | Filesystem Path Traversal |
| Impact | High |
| Affected File | `server/audioPipeline.ts:83` |
| Test Scenario | `GET /api/jobs/../../etc/tracks/..%2fpasswd/file` and track title `../../etc/passwd` |

#### How It Was Fixed
Job IDs must match 32 lowercase hex characters (`JOB_ID_PATTERN`), track IDs must match `TRACK_ID_PATTERN`, filenames pass through `sanitizeFilename`, and every filesystem read or write is verified with `assertConfinedPath`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `GET /api/jobs/:jobId/tracks/:trackId/file` (`server.ts:197`) | Enters `getTrackedFile` |
| 2 | `getJobRecord` (`server/audioPipeline.ts:878`) validates `jobId` against `/^[a-f0-9]{32}$/` and `trackId` against `/^[A-Za-z0-9_-]{4,64}$/` | Traversal IDs rejected immediately with 404 |
| 3 | Resolved file path passes through `assertConfinedPath` (`server/audioPipeline.ts:83`) confirming `path.resolve(target)` starts with `jobDir + path.sep` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Path traversal sequences cannot escape the active job's isolated temporary working directory.
