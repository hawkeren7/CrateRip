import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const publicDir = path.join(rootDir, 'public');
const outDir = path.join(rootDir, 'dist-exe');
const workDir = '/tmp/craterip-apk-build';
const sdkRoot =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  '/tmp/android-toolchain/sdk';
const buildToolsDir = path.join(sdkRoot, 'build-tools', '34.0.0');
const androidJar = path.join(sdkRoot, 'platforms', 'android-34', 'android.jar');

const aapt2 = path.join(buildToolsDir, 'aapt2');
const d8 = path.join(buildToolsDir, 'd8');
const zipalign = path.join(buildToolsDir, 'zipalign');
const apksigner = path.join(buildToolsDir, 'apksigner');

for (const tool of [aapt2, d8, zipalign, apksigner, androidJar]) {
  if (!fs.existsSync(tool)) {
    throw new Error(`Missing Android SDK component: ${tool}`);
  }
}

console.log('1/6 Building Vite production frontend bundle...');
execFileSync('npx', ['vite', 'build'], { cwd: rootDir, stdio: 'inherit' });
if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  throw new Error('dist/index.html missing after vite build');
}

console.log('2/6 Bundling self-contained Android JS bridge and web assets...');
fs.rmSync(workDir, { recursive: true, force: true });
const assetsWwwDir = path.join(workDir, 'assets', 'www');
fs.mkdirSync(assetsWwwDir, { recursive: true });
fs.mkdirSync(path.join(workDir, 'src', 'app', 'craterip', 'player'), {
  recursive: true,
});
fs.mkdirSync(path.join(workDir, 'res', 'values'), { recursive: true });
fs.mkdirSync(path.join(workDir, 'obj'), { recursive: true });
fs.mkdirSync(path.join(workDir, 'gen'), { recursive: true });
fs.mkdirSync(path.join(workDir, 'dex'), { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

// Copy dist/ into APK assets/www/, excluding chat attachments folder
function copyWebAssets(src, dst, relPrefix = '') {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (rel === 'assets/aistudio') continue;
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyWebAssets(srcPath, dstPath, rel);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}
copyWebAssets(distDir, assetsWwwDir);

// Bundle TypeScript Android bridge into synchronous IIFE script
const bridgeSrc = path.join(rootDir, 'scripts', 'android-bridge-src.ts');
const bridgeOut = path.join(assetsWwwDir, 'android-bridge.js');
execFileSync(
  'npx',
  [
    'esbuild',
    bridgeSrc,
    '--bundle',
    '--format=iife',
    '--target=es2020',
    '--minify',
    `--outfile=${bridgeOut}`,
  ],
  { cwd: rootDir, stdio: 'inherit' },
);

// Inject android-bridge.js synchronously before the React module script
const apkIndexPath = path.join(assetsWwwDir, 'index.html');
let indexHtml = fs.readFileSync(apkIndexPath, 'utf8');
if (!indexHtml.includes('/android-bridge.js')) {
  indexHtml = indexHtml.replace(
    '<script type="module"',
    '<script src="/android-bridge.js"></script>\n    <script type="module"',
  );
  fs.writeFileSync(apkIndexPath, indexHtml, 'utf8');
}

// Prepare Android mipmap launcher icons from public/pwa-*.png
const baseIcon = path.join(publicDir, 'pwa-192x192.png');
const roundIcon = path.join(publicDir, 'pwa-maskable-512x512.png');
if (!fs.existsSync(baseIcon) || !fs.existsSync(roundIcon)) {
  throw new Error('Missing public/pwa-192x192.png or public/pwa-maskable-512x512.png');
}
for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
  const dstD = path.join(workDir, 'res', `mipmap-${density}`);
  fs.mkdirSync(dstD, { recursive: true });
  fs.copyFileSync(baseIcon, path.join(dstD, 'ic_launcher.png'));
  fs.copyFileSync(roundIcon, path.join(dstD, 'ic_launcher_round.png'));
}

const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="app.craterip.player"
    android:versionCode="5"
    android:versionName="1.4.0">

    <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="34" />

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission
        android:name="android.permission.WRITE_EXTERNAL_STORAGE"
        android:maxSdkVersion="28" />

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/CrateRipTheme"
        android:usesCleartextTraffic="true">

        <activity
            android:name=".MainActivity"
            android:configChanges="orientation|screenSize|keyboardHidden|smallestScreenSize|screenLayout"
            android:exported="true"
            android:launchMode="singleTask"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".PlaybackService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="mediaPlayback" />
    </application>
</manifest>
`;

const stringsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">CrateRip</string>
</resources>
`;

const stylesXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="CrateRipTheme" parent="android:Theme.DeviceDefault.NoActionBar">
        <item name="android:windowBackground">#0B0E11</item>
        <item name="android:statusBarColor">#0B0E11</item>
        <item name="android:navigationBarColor">#0B0E11</item>
    </style>
</resources>
`;

const mainActivityJava = `package app.craterip.player;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends Activity {
    private static final String VIRTUAL_HOST = "craterip.local";
    private static final String VIRTUAL_ORIGIN = "https://" + VIRTUAL_HOST + "/";
    private static final String USER_AGENT =
        "Mozilla/5.0 (Linux; Android 13; CrateRip) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
    private static final int FILE_CHOOSER_REQ = 1042;
    private static final int NOTIF_PERM_REQ = 1043;
    private static MainActivity activeInstance;

    private WebView webView;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private FrameLayout rootLayout;
    private ValueCallback<Uri[]> fileUploadCallback;
    private boolean isMediaPlaying = false;
    private boolean notifPermAsked = false;

    public static void dispatchMediaAction(String action) {
        final MainActivity inst = activeInstance;
        if (inst == null || inst.webView == null || action == null) return;
        inst.runOnUiThread(() -> {
            String safe = action.replace("'", "");
            inst.webView.evaluateJavascript(
                "window.__crateripMediaAction && window.__crateripMediaAction('" + safe + "');",
                null
            );
        });
    }

    private static boolean isAllowedApiHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase(Locale.US);
        return h.equals("itunes.apple.com")
            || h.equals("open.spotify.com")
            || h.equals("www.jiosaavn.com")
            || h.equals("jiosaavn.com")
            || h.equals("music.youtube.com")
            || h.equals("api.deezer.com")
            || h.equals("cdn-images.dzcdn.net")
            || h.equals("lh3.googleusercontent.com")
            || h.equals("i.ytimg.com")
            || h.equals("api.audius.co")
            || h.equals("aac.saavncdn.com")
            || h.equals("audio-ssl.itunes.apple.com")
            || h.equals("p.scdn.co")
            || h.equals("i.scdn.co")
            || h.endsWith(".saavncdn.com")
            || h.endsWith(".mzstatic.com")
            || h.endsWith(".itunes.apple.com")
            || h.endsWith(".scdn.co")
            || h.endsWith(".spotifycdn.com")
            || h.endsWith(".googleusercontent.com")
            || h.endsWith(".ytimg.com")
            || h.endsWith(".audius.co");
    }

    private static boolean isAllowedHttpsUrl(String rawUrl) {
        try {
            Uri uri = Uri.parse(rawUrl);
            if (uri == null || uri.getScheme() == null) return false;
            if (!uri.getScheme().equalsIgnoreCase("https")) return false;
            if (uri.getUserInfo() != null && !uri.getUserInfo().isEmpty()) return false;
            int port = uri.getPort();
            if (port != -1 && port != 443) return false;
            return isAllowedApiHost(uri.getHost());
        } catch (Exception e) {
            return false;
        }
    }

    private static String guessMimeType(String path) {
        String p = path.toLowerCase(Locale.US);
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json") || p.endsWith(".webmanifest")) return "application/manifest+json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".ico")) return "image/x-icon";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        return "application/octet-stream";
    }

    private static String readStreamToString(InputStream is, int maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int total = 0;
        int n;
        while ((n = is.read(buf)) != -1) {
            total += n;
            if (total > maxBytes) break;
            out.write(buf, 0, n);
        }
        return new String(out.toByteArray(), StandardCharsets.UTF_8);
    }

    public class NativeBridge {
        @JavascriptInterface
        public String httpRequest(String method, String urlStr, String headersJson, String body) {
            JSONObject resObj = new JSONObject();
            HttpURLConnection conn = null;
            try {
                if (!isAllowedHttpsUrl(urlStr)) {
                    resObj.put("ok", false);
                    resObj.put("status", 403);
                    resObj.put("body", "");
                    resObj.put("error", "Blocked disallowed host");
                    return resObj.toString();
                }

                String safeMethod = "POST".equalsIgnoreCase(method) ? "POST" : "GET";
                String currentUrl = urlStr;
                int status = 0;

                for (int hop = 0; hop < 4; hop++) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(12000);
                    conn.setReadTimeout(15000);
                    conn.setRequestMethod(safeMethod);
                    conn.setRequestProperty("User-Agent", USER_AGENT);

                    if (headersJson != null && !headersJson.isEmpty()) {
                        JSONObject hdrs = new JSONObject(headersJson);
                        Iterator<String> keys = hdrs.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            conn.setRequestProperty(k, hdrs.optString(k, ""));
                        }
                    }

                    if ("POST".equals(safeMethod) && body != null && !body.isEmpty()) {
                        conn.setDoOutput(true);
                        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                        OutputStream os = conn.getOutputStream();
                        os.write(bytes);
                        os.flush();
                        os.close();
                    }

                    status = conn.getResponseCode();
                    if (status >= 300 && status < 400) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (loc == null || loc.isEmpty()) break;
                        URL nextUrl = new URL(url, loc);
                        String nextStr = nextUrl.toString();
                        if (!isAllowedHttpsUrl(nextStr)) {
                            resObj.put("ok", false);
                            resObj.put("status", 403);
                            resObj.put("body", "");
                            resObj.put("error", "Blocked redirect");
                            return resObj.toString();
                        }
                        currentUrl = nextStr;
                        continue;
                    }
                    break;
                }

                InputStream stream = (status >= 200 && status < 400)
                    ? conn.getInputStream()
                    : conn.getErrorStream();
                String responseBody = stream != null ? readStreamToString(stream, 4 * 1024 * 1024) : "";
                if (stream != null) stream.close();

                resObj.put("ok", status >= 200 && status < 300);
                resObj.put("status", status);
                resObj.put("body", responseBody);
                return resObj.toString();
            } catch (Exception e) {
                try {
                    resObj.put("ok", false);
                    resObj.put("status", 0);
                    resObj.put("body", "");
                    resObj.put("error", e.getMessage() != null ? e.getMessage() : "Network error");
                } catch (Exception ignored) {
                }
                return resObj.toString();
            } finally {
                if (conn != null) conn.disconnect();
            }
        }

        @JavascriptInterface
        public void downloadFile(String url, String filename, String mimeType) {
            runOnUiThread(() -> enqueueDownload(url, filename, mimeType));
        }

        @JavascriptInterface
        public void updatePlaybackState(String json) {
            runOnUiThread(() -> handlePlaybackStateUpdate(json));
        }
    }

    private void handlePlaybackStateUpdate(String json) {
        try {
            JSONObject obj = new JSONObject(json != null ? json : "{}");
            boolean active = obj.optBoolean("active", false);
            boolean playing = obj.optBoolean("playing", false);
            isMediaPlaying = active && playing;

            if (active && Build.VERSION.SDK_INT >= 33 && !notifPermAsked) {
                notifPermAsked = true;
                if (checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(
                        new String[]{"android.permission.POST_NOTIFICATIONS"},
                        NOTIF_PERM_REQ
                    );
                }
            }

            Intent svc = new Intent(this, PlaybackService.class);
            if (!active) {
                svc.setAction(PlaybackService.ACTION_STOP);
                startService(svc);
                return;
            }
            svc.setAction(PlaybackService.ACTION_UPDATE);
            svc.putExtra("playing", playing);
            svc.putExtra("title", obj.optString("title", "CrateRip"));
            svc.putExtra("artist", obj.optString("artist", "Playing audio"));
            svc.putExtra("durationSec", obj.optInt("durationSec", 0));
            svc.putExtra("positionSec", obj.optInt("positionSec", 0));
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svc);
            } else {
                startService(svc);
            }
        } catch (Exception ignored) {
        }
    }

    private void enqueueDownload(String url, String filename, String mimeType) {
        if (url == null || !isAllowedHttpsUrl(url)) {
            Toast.makeText(this, "Invalid download URL", Toast.LENGTH_SHORT).show();
            return;
        }
        try {
            DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
            req.setMimeType(mimeType != null && !mimeType.isEmpty() ? mimeType : "audio/mp4");
            req.addRequestHeader("User-Agent", USER_AGENT);
            req.setTitle(filename);
            req.setDescription("Downloading with CrateRip");
            req.allowScanningByMediaScanner();
            req.setNotificationVisibility(
                DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
            );
            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm != null) {
                dm.enqueue(req);
                Toast.makeText(
                    this,
                    "Saving " + filename + " to Downloads",
                    Toast.LENGTH_SHORT
                ).show();
            }
        } catch (Exception e) {
            Toast.makeText(this, "Could not start download", Toast.LENGTH_SHORT).show();
        }
    }

    private WebResourceResponse handleLocalAsset(Uri uri) {
        String reqPath = uri.getPath();
        if (reqPath == null || reqPath.isEmpty() || reqPath.equals("/")) {
            reqPath = "/index.html";
        }
        if (reqPath.contains("..")) {
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null, null);
        }
        String assetPath = "www" + reqPath;
        try {
            InputStream is = getAssets().open(assetPath);
            String mime = guessMimeType(reqPath);
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", reqPath.startsWith("/assets/") ? "public, max-age=31536000" : "no-cache");
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, is);
        } catch (IOException e) {
            // SPA fallback for extensionless paths
            int lastSlash = reqPath.lastIndexOf('/');
            String lastSeg = lastSlash >= 0 ? reqPath.substring(lastSlash + 1) : reqPath;
            if (!lastSeg.contains(".")) {
                try {
                    InputStream idx = getAssets().open("www/index.html");
                    return new WebResourceResponse("text/html", "UTF-8", 200, "OK", null, idx);
                } catch (IOException ignored) {
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
        }
    }

    private WebResourceResponse handleStreamProxy(WebResourceRequest request) {
        String targetUrl = request.getUrl().getQueryParameter("url");
        if (targetUrl == null || !isAllowedHttpsUrl(targetUrl)) {
            return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null, null);
        }
        try {
            HttpURLConnection conn = (HttpURLConnection) new URL(targetUrl).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(25000);
            conn.setRequestProperty("User-Agent", USER_AGENT);
            Map<String, String> reqHeaders = request.getRequestHeaders();
            if (reqHeaders != null) {
                String range = reqHeaders.get("Range");
                if (range == null) range = reqHeaders.get("range");
                if (range != null && range.startsWith("bytes=")) {
                    conn.setRequestProperty("Range", range);
                }
            }
            int status = conn.getResponseCode();
            String contentType = conn.getContentType();
            if (contentType == null || contentType.isEmpty()) contentType = "audio/mp4";
            int semi = contentType.indexOf(';');
            if (semi > 0) contentType = contentType.substring(0, semi).trim();

            Map<String, String> respHeaders = new HashMap<>();
            respHeaders.put("Accept-Ranges", "bytes");
            respHeaders.put("Access-Control-Allow-Origin", "*");
            String cl = conn.getHeaderField("Content-Length");
            String cr = conn.getHeaderField("Content-Range");
            if (cl != null) respHeaders.put("Content-Length", cl);
            if (cr != null) respHeaders.put("Content-Range", cr);

            String reason = status == 206 ? "Partial Content" : "OK";
            return new WebResourceResponse(
                contentType,
                null,
                status,
                reason,
                respHeaders,
                conn.getInputStream()
            );
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 502, "Bad Gateway", null, null);
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = this;

        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.parseColor("#0B0E11"));
        window.setNavigationBarColor(Color.parseColor("#0B0E11"));

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.parseColor("#0B0E11"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0B0E11"));
        configureWebView(webView);

        rootLayout.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        setContentView(rootLayout);
        webView.loadUrl(VIRTUAL_ORIGIN);
    }

    private void configureWebView(WebView wv) {
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        }
        s.setUserAgentString(USER_AGENT + " CrateRipAndroid/1.4");

        CookieManager.getInstance().setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true);
        }

        wv.addJavascriptInterface(new NativeBridge(), "CrateRipNative");

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && VIRTUAL_HOST.equalsIgnoreCase(uri.getHost())) {
                    String path = uri.getPath();
                    if (path != null && path.equals("/api/stream/preview")) {
                        return handleStreamProxy(request);
                    }
                    if (path != null && path.startsWith("/api/")) {
                        return null;
                    }
                    return handleLocalAsset(uri);
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.US) : "";
                if (VIRTUAL_HOST.equals(host)
                    || host.endsWith("youtube.com")
                    || host.endsWith("youtube-nocookie.com")
                    || host.endsWith("googlevideo.com")) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }
        });

        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                WebView view,
                ValueCallback<Uri[]> callback,
                FileChooserParams params
            ) {
                if (fileUploadCallback != null) {
                    fileUploadCallback.onReceiveValue(null);
                }
                fileUploadCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), FILE_CHOOSER_REQ);
                    return true;
                } catch (ActivityNotFoundException e) {
                    fileUploadCallback = null;
                    return false;
                }
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (customView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                customView = view;
                customViewCallback = callback;
                webView.setVisibility(View.GONE);
                rootLayout.addView(view, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    Gravity.CENTER
                ));
            }

            @Override
            public void onHideCustomView() {
                if (customView == null) return;
                rootLayout.removeView(customView);
                customView = null;
                webView.setVisibility(View.VISIBLE);
                if (customViewCallback != null) {
                    customViewCallback.onCustomViewHidden();
                    customViewCallback = null;
                }
            }
        });

        wv.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(
                String url,
                String userAgent,
                String contentDisposition,
                String mimeType,
                long contentLength
            ) {
                if (url == null || url.startsWith("blob:") || url.startsWith("data:")) return;
                String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
                enqueueDownload(url, filename, mimeType);
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQ && fileUploadCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                results = new Uri[]{ data.getData() };
            }
            fileUploadCallback.onReceiveValue(results);
            fileUploadCallback = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (customView != null) {
            rootLayout.removeView(customView);
            customView = null;
            webView.setVisibility(View.VISIBLE);
            if (customViewCallback != null) {
                customViewCallback.onCustomViewHidden();
                customViewCallback = null;
            }
            return;
        }
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onPause() {
        // Keep WebView JS/audio alive when backgrounded during playback
        super.onPause();
        if (webView != null && isMediaPlaying) {
            webView.resumeTimers();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        activeInstance = this;
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
        }
    }

    @Override
    protected void onDestroy() {
        isMediaPlaying = false;
        try {
            Intent stopIntent = new Intent(this, PlaybackService.class);
            stopIntent.setAction(PlaybackService.ACTION_STOP);
            startService(stopIntent);
        } catch (Exception ignored) {
        }
        if (activeInstance == this) {
            activeInstance = null;
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
`;

const playbackServiceJava = `package app.craterip.player;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

public class PlaybackService extends Service {
    public static final String ACTION_UPDATE = "app.craterip.player.ACTION_UPDATE";
    public static final String ACTION_PLAY = "app.craterip.player.ACTION_PLAY";
    public static final String ACTION_PAUSE = "app.craterip.player.ACTION_PAUSE";
    public static final String ACTION_NEXT = "app.craterip.player.ACTION_NEXT";
    public static final String ACTION_PREV = "app.craterip.player.ACTION_PREV";
    public static final String ACTION_STOP = "app.craterip.player.ACTION_STOP";

    private static final String CHANNEL_ID = "craterip_playback";
    private static final int NOTIFICATION_ID = 4201;

    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private boolean hasAudioFocus = false;

    private String currentTitle = "CrateRip";
    private String currentArtist = "Ready to play";
    private int currentDurationSec = 0;
    private int currentPositionSec = 0;
    private boolean isPlaying = false;

    private final AudioManager.OnAudioFocusChangeListener focusListener =
        focusChange -> {
            if (focusChange == AudioManager.AUDIOFOCUS_LOSS
                || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                if (isPlaying) {
                    MainActivity.dispatchMediaAction("pause");
                }
            } else if (focusChange == AudioManager.AUDIOFOCUS_GAIN) {
                // User can resume cleanly if desired
            }
        };

    @Override
    public void onCreate() {
        super.onCreate();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        createNotificationChannel();

        mediaSession = new MediaSession(this, "CrateRipPlaybackSession");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                MainActivity.dispatchMediaAction("play");
            }

            @Override
            public void onPause() {
                MainActivity.dispatchMediaAction("pause");
            }

            @Override
            public void onSkipToNext() {
                MainActivity.dispatchMediaAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                MainActivity.dispatchMediaAction("prev");
            }

            @Override
            public void onStop() {
                MainActivity.dispatchMediaAction("close");
                stopSelfClean();
            }
        });
        mediaSession.setActive(true);

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CrateRip::PlaybackWakeLock");
            wakeLock.setReferenceCounted(false);
        }

        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null) {
            wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "CrateRip::PlaybackWifiLock");
            wifiLock.setReferenceCounted(false);
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Music Playback",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Background audio playback controls");
            channel.setShowBadge(false);
            channel.setSound(null, null);
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    private void acquireLocks() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(4 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {
        }
        try {
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Exception ignored) {
        }
        if (audioManager != null && !hasAudioFocus) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build();
                focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                    .setAudioAttributes(attrs)
                    .setOnAudioFocusChangeListener(focusListener)
                    .build();
                hasAudioFocus = audioManager.requestAudioFocus(focusRequest)
                    == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            } else {
                hasAudioFocus = audioManager.requestAudioFocus(
                    focusListener,
                    AudioManager.STREAM_MUSIC,
                    AudioManager.AUDIOFOCUS_GAIN
                ) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
            }
        }
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {
        }
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Exception ignored) {
        }
        try {
            if (audioManager != null && hasAudioFocus) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && focusRequest != null) {
                    audioManager.abandonAudioFocusRequest(focusRequest);
                } else {
                    audioManager.abandonAudioFocus(focusListener);
                }
                hasAudioFocus = false;
            }
        } catch (Exception ignored) {
        }
    }

    private PendingIntent actionIntent(String action, int reqCode) {
        Intent intent = new Intent(this, PlaybackService.class);
        intent.setAction(action);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getService(this, reqCode, intent, flags);
    }

    private void updateMediaSessionAndNotification() {
        long actions = PlaybackState.ACTION_PLAY
            | PlaybackState.ACTION_PAUSE
            | PlaybackState.ACTION_PLAY_PAUSE
            | PlaybackState.ACTION_SKIP_TO_NEXT
            | PlaybackState.ACTION_SKIP_TO_PREVIOUS
            | PlaybackState.ACTION_STOP;

        PlaybackState.Builder psBuilder = new PlaybackState.Builder()
            .setActions(actions)
            .setState(
                isPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                currentPositionSec * 1000L,
                isPlaying ? 1.0f : 0.0f
            );
        mediaSession.setPlaybackState(psBuilder.build());

        MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, "CrateRip");
        if (currentDurationSec > 0) {
            metaBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, currentDurationSec * 1000L);
        }
        mediaSession.setMetadata(metaBuilder.build());

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int launchFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            launchFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, launchIntent, launchFlags);

        Notification.Builder nb = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        nb.setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentIntent(contentIntent)
            .setOngoing(isPlaying)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setStyle(new Notification.MediaStyle()
                .setMediaSession(mediaSession.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));

        nb.addAction(new Notification.Action.Builder(
            android.R.drawable.ic_media_previous,
            "Previous",
            actionIntent(ACTION_PREV, 1)
        ).build());

        if (isPlaying) {
            nb.addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_pause,
                "Pause",
                actionIntent(ACTION_PAUSE, 2)
            ).build());
        } else {
            nb.addAction(new Notification.Action.Builder(
                android.R.drawable.ic_media_play,
                "Play",
                actionIntent(ACTION_PLAY, 2)
            ).build());
        }

        nb.addAction(new Notification.Action.Builder(
            android.R.drawable.ic_media_next,
            "Next",
            actionIntent(ACTION_NEXT, 3)
        ).build());

        Notification notification = nb.build();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception ignored) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, notification);
            }
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) {
            return START_NOT_STICKY;
        }
        String action = intent.getAction();
        if (ACTION_PLAY.equals(action)) {
            isPlaying = true;
            acquireLocks();
            MainActivity.dispatchMediaAction("play");
            updateMediaSessionAndNotification();
        } else if (ACTION_PAUSE.equals(action)) {
            isPlaying = false;
            releaseLocks();
            MainActivity.dispatchMediaAction("pause");
            updateMediaSessionAndNotification();
        } else if (ACTION_NEXT.equals(action)) {
            MainActivity.dispatchMediaAction("next");
        } else if (ACTION_PREV.equals(action)) {
            MainActivity.dispatchMediaAction("prev");
        } else if (ACTION_STOP.equals(action)) {
            stopSelfClean();
        } else if (ACTION_UPDATE.equals(action)) {
            currentTitle = intent.getStringExtra("title") != null
                ? intent.getStringExtra("title") : "CrateRip";
            currentArtist = intent.getStringExtra("artist") != null
                ? intent.getStringExtra("artist") : "Playing audio";
            currentDurationSec = intent.getIntExtra("durationSec", 0);
            currentPositionSec = intent.getIntExtra("positionSec", 0);
            isPlaying = intent.getBooleanExtra("playing", false);
            if (isPlaying) acquireLocks();
            else releaseLocks();
            updateMediaSessionAndNotification();
        }
        return START_NOT_STICKY;
    }

    private void stopSelfClean() {
        releaseLocks();
        try {
            stopForeground(true);
        } catch (Exception ignored) {
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        releaseLocks();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
`;

fs.writeFileSync(path.join(workDir, 'AndroidManifest.xml'), manifestXml, 'utf8');
fs.writeFileSync(
  path.join(workDir, 'res', 'values', 'strings.xml'),
  stringsXml,
  'utf8',
);
fs.writeFileSync(
  path.join(workDir, 'res', 'values', 'styles.xml'),
  stylesXml,
  'utf8',
);
fs.writeFileSync(
  path.join(workDir, 'src', 'app', 'craterip', 'player', 'MainActivity.java'),
  mainActivityJava,
  'utf8',
);
fs.writeFileSync(
  path.join(workDir, 'src', 'app', 'craterip', 'player', 'PlaybackService.java'),
  playbackServiceJava,
  'utf8',
);

console.log('3/6 Compiling Android resources and packaging embedded assets...');
const compiledResZip = path.join(workDir, 'compiled_res.zip');
execFileSync(
  aapt2,
  ['compile', '--dir', path.join(workDir, 'res'), '-o', compiledResZip],
  { stdio: 'inherit' },
);

const unalignedApk = path.join(workDir, 'unaligned.apk');
execFileSync(
  aapt2,
  [
    'link',
    '-I',
    androidJar,
    '--manifest',
    path.join(workDir, 'AndroidManifest.xml'),
    '-A',
    path.join(workDir, 'assets'),
    '--java',
    path.join(workDir, 'gen'),
    '-o',
    unalignedApk,
    '--auto-add-overlay',
    compiledResZip,
  ],
  { stdio: 'inherit' },
);

console.log('4/6 Compiling Java sources and converting to classes.dex (d8)...');
const rJava = path.join(workDir, 'gen', 'app', 'craterip', 'player', 'R.java');
const mainJava = path.join(
  workDir,
  'src',
  'app',
  'craterip',
  'player',
  'MainActivity.java',
);
const serviceJava = path.join(
  workDir,
  'src',
  'app',
  'craterip',
  'player',
  'PlaybackService.java',
);
execFileSync(
  'javac',
  [
    '-source',
    '1.8',
    '-target',
    '1.8',
    '-classpath',
    androidJar,
    '-d',
    path.join(workDir, 'obj'),
    rJava,
    mainJava,
    serviceJava,
  ],
  { stdio: 'inherit' },
);

const classFiles = [];
function collectClasses(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) collectClasses(abs);
    else if (entry.name.endsWith('.class')) classFiles.push(abs);
  }
}
collectClasses(path.join(workDir, 'obj'));

execFileSync(
  d8,
  [
    '--lib',
    androidJar,
    '--min-api',
    '24',
    '--output',
    path.join(workDir, 'dex'),
    ...classFiles,
  ],
  { stdio: 'inherit' },
);

execFileSync('zip', ['-j', unalignedApk, path.join(workDir, 'dex', 'classes.dex')], {
  stdio: 'inherit',
});

console.log('5/6 Aligning and signing CrateRip-android.apk...');
const alignedApk = path.join(workDir, 'aligned.apk');
execFileSync(zipalign, ['-f', '-p', '4', unalignedApk, alignedApk], {
  stdio: 'inherit',
});

const keystorePath = path.join(workDir, 'craterip-release.jks');
execFileSync(
  'keytool',
  [
    '-genkeypair',
    '-v',
    '-keystore',
    keystorePath,
    '-storepass',
    'craterip123',
    '-keypass',
    'craterip123',
    '-alias',
    'craterip',
    '-keyalg',
    'RSA',
    '-keysize',
    '2048',
    '-validity',
    '10000',
    '-dname',
    'CN=CrateRip, OU=Audio Player, O=CrateRip, L=Local, S=CA, C=US',
  ],
  { stdio: 'pipe' },
);

const outApkPath = path.join(outDir, 'CrateRip-android.apk');
execFileSync(
  apksigner,
  [
    'sign',
    '--ks',
    keystorePath,
    '--ks-key-alias',
    'craterip',
    '--ks-pass',
    'pass:craterip123',
    '--key-pass',
    'pass:craterip123',
    '--v1-signing-enabled',
    'true',
    '--v2-signing-enabled',
    'true',
    '--v4-signing-enabled',
    'false',
    '--out',
    outApkPath,
    alignedApk,
  ],
  { stdio: 'inherit' },
);

console.log('6/6 Verifying standalone APK contents and signature...');
execFileSync(apksigner, ['verify', '--verbose', outApkPath], { stdio: 'inherit' });
const badging = execFileSync(aapt2, ['dump', 'badging', outApkPath], {
  encoding: 'utf8',
});
console.log(badging.split('\n').slice(0, 8).join('\n'));
const contents = execFileSync('unzip', ['-l', outApkPath], { encoding: 'utf8' });
console.log(
  contents
    .split('\n')
    .filter((l) => l.includes('assets/www/') || l.includes('classes.dex'))
    .join('\n'),
);

fs.rmSync(workDir, { recursive: true, force: true });
const stat = fs.statSync(outApkPath);
console.log(
  `Built standalone CrateRip-android.apk (${(stat.size / 1024).toFixed(1)} KB) at ${outApkPath}`,
);
