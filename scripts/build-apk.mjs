import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-exe');
const workDir = '/tmp/craterip-apk-build';
const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '/tmp/android-toolchain/sdk';
const buildToolsDir = path.join(sdkRoot, 'build-tools', '34.0.0');
const androidJar = path.join(sdkRoot, 'platforms', 'android-34', 'android.jar');

const DEFAULT_APP_URL =
  process.env.CRATERIP_APP_URL ||
  'https://ais-pre-pp5iafmmnsfrtoarju26gl-443742578158.asia-east1.run.app';

const aapt2 = path.join(buildToolsDir, 'aapt2');
const d8 = path.join(buildToolsDir, 'd8');
const zipalign = path.join(buildToolsDir, 'zipalign');
const apksigner = path.join(buildToolsDir, 'apksigner');

for (const tool of [aapt2, d8, zipalign, apksigner, androidJar]) {
  if (!fs.existsSync(tool)) {
    throw new Error(`Missing Android SDK component: ${tool}`);
  }
}

console.log('1/5 Preparing Android project sources and launcher icons...');
fs.rmSync(workDir, { recursive: true, force: true });
fs.mkdirSync(path.join(workDir, 'src', 'app', 'craterip', 'player'), { recursive: true });
fs.mkdirSync(path.join(workDir, 'res', 'values'), { recursive: true });
fs.mkdirSync(path.join(workDir, 'obj'), { recursive: true });
fs.mkdirSync(path.join(workDir, 'gen'), { recursive: true });
fs.mkdirSync(path.join(workDir, 'dex'), { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

// Copy generated mipmap icons into build workspace
const iconSrcRoot = '/tmp/android-build/res';
for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
  const srcD = path.join(iconSrcRoot, `mipmap-${density}`);
  const dstD = path.join(workDir, 'res', `mipmap-${density}`);
  if (fs.existsSync(srcD)) {
    fs.cpSync(srcD, dstD, { recursive: true });
  } else {
    throw new Error(`Missing icon density directory: ${srcD}`);
  }
}

const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="app.craterip.player"
    android:versionCode="2"
    android:versionName="1.1.0">

    <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="34" />

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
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
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "craterip_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String DEFAULT_URL = "${DEFAULT_APP_URL}";
    private static final int FILE_CHOOSER_REQ = 1042;

    private WebView webView;
    private ProgressBar progressBar;
    private LinearLayout errorOverlay;
    private TextView errorSubtext;
    private View customView;
    private WebChromeClient.CustomViewCallback customViewCallback;
    private FrameLayout rootLayout;
    private ValueCallback<Uri[]> fileUploadCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.parseColor("#0B0E11"));
        window.setNavigationBarColor(Color.parseColor("#0B0E11"));

        rootLayout = new FrameLayout(this);
        rootLayout.setBackgroundColor(Color.parseColor("#0B0E11"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0B0E11"));
        configureWebView(webView);

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setVisibility(View.GONE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            progressBar.setProgressTintList(
                android.content.res.ColorStateList.valueOf(Color.parseColor("#1DB954"))
            );
        }
        FrameLayout.LayoutParams pbParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(3),
            Gravity.TOP
        );

        errorOverlay = buildErrorOverlay();
        errorOverlay.setVisibility(View.GONE);

        rootLayout.addView(webView, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));
        rootLayout.addView(progressBar, pbParams);
        rootLayout.addView(errorOverlay, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        setContentView(rootLayout);
        loadCurrentServerUrl();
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
        String ua = s.getUserAgentString();
        s.setUserAgentString(ua + " CrateRipAndroid/1.1");

        CookieManager.getInstance().setAcceptCookie(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true);
        }

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                if (!scheme.equals("http") && !scheme.equals("https")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (ActivityNotFoundException ignored) {
                    }
                    return true;
                }
                String host = uri.getHost() != null ? uri.getHost().toLowerCase() : "";
                Uri serverUri = Uri.parse(getServerUrl());
                String serverHost = serverUri.getHost() != null ? serverUri.getHost().toLowerCase() : "";
                if (host.equals(serverHost)
                    || host.endsWith(".run.app")
                    || host.endsWith("youtube.com")
                    || host.endsWith("youtube-nocookie.com")
                    || host.endsWith("googlevideo.com")
                    || host.endsWith("google.com")) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                progressBar.setVisibility(View.GONE);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame()) {
                    showErrorState("Could not reach " + getServerUrl());
                }
            }
        });

        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress >= 100) {
                    progressBar.setVisibility(View.GONE);
                } else {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                }
            }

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
                    Intent intent = params.createIntent();
                    startActivityForResult(intent, FILE_CHOOSER_REQ);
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
                    ViewGroup.LayoutParams.MATCH_PARENT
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
                if (url == null) return;
                if (url.startsWith("blob:") || url.startsWith("data:")) {
                    Toast.makeText(
                        MainActivity.this,
                        "Open CrateRip in Chrome to save bundled files directly.",
                        Toast.LENGTH_LONG
                    ).show();
                    return;
                }
                try {
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                    req.setMimeType(mimeType);
                    req.addRequestHeader("User-Agent", userAgent);
                    String cookies = CookieManager.getInstance().getCookie(url);
                    if (cookies != null) {
                        req.addRequestHeader("Cookie", cookies);
                    }
                    String filename = URLUtil.guessFileName(url, contentDisposition, mimeType);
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
                            MainActivity.this,
                            "Downloading " + filename + " to Downloads",
                            Toast.LENGTH_SHORT
                        ).show();
                    }
                } catch (Exception e) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    } catch (ActivityNotFoundException ignored) {
                    }
                }
            }
        });
    }

    private LinearLayout buildErrorOverlay() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#0B0E11"));
        layout.setPadding(dp(28), dp(28), dp(28), dp(28));

        TextView title = new TextView(this);
        title.setText("Connection Unavailable");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);

        errorSubtext = new TextView(this);
        errorSubtext.setText("Check your internet connection or update the CrateRip server URL.");
        errorSubtext.setTextColor(Color.parseColor("#9CA3AF"));
        errorSubtext.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        errorSubtext.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        subParams.topMargin = dp(10);
        subParams.bottomMargin = dp(24);

        Button retryBtn = new Button(this);
        retryBtn.setText("Retry Connection");
        retryBtn.setTextColor(Color.parseColor("#06120A"));
        retryBtn.setBackgroundColor(Color.parseColor("#1DB954"));
        retryBtn.setAllCaps(false);
        retryBtn.setPadding(dp(24), dp(12), dp(24), dp(12));
        retryBtn.setOnClickListener(v -> loadCurrentServerUrl());

        Button changeUrlBtn = new Button(this);
        changeUrlBtn.setText("Change Server URL");
        changeUrlBtn.setTextColor(Color.parseColor("#E6E9EE"));
        changeUrlBtn.setBackgroundColor(Color.parseColor("#171C23"));
        changeUrlBtn.setAllCaps(false);
        changeUrlBtn.setPadding(dp(24), dp(12), dp(24), dp(12));
        LinearLayout.LayoutParams chParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        chParams.topMargin = dp(12);
        changeUrlBtn.setOnClickListener(v -> showServerUrlDialog());

        layout.addView(title);
        layout.addView(errorSubtext, subParams);
        layout.addView(retryBtn);
        layout.addView(changeUrlBtn, chParams);
        return layout;
    }

    private void showErrorState(String message) {
        errorSubtext.setText(message);
        errorOverlay.setVisibility(View.VISIBLE);
    }

    private void loadCurrentServerUrl() {
        errorOverlay.setVisibility(View.GONE);
        webView.loadUrl(getServerUrl());
    }

    private String getServerUrl() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String saved = prefs.getString(KEY_SERVER_URL, DEFAULT_URL);
        if (saved == null || saved.trim().isEmpty()) return DEFAULT_URL;
        return saved.trim();
    }

    private void showServerUrlDialog() {
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(getServerUrl());
        input.setPadding(dp(18), dp(14), dp(18), dp(14));

        new AlertDialog.Builder(this)
            .setTitle("CrateRip Server URL")
            .setMessage("Point CrateRip to the hosted app or your own PC running CrateRip on LAN.")
            .setView(input)
            .setPositiveButton("Save & Open", (dialog, which) -> {
                String next = input.getText().toString().trim();
                if (!next.startsWith("http://") && !next.startsWith("https://")) {
                    Toast.makeText(this, "Enter a valid http:// or https:// URL", Toast.LENGTH_SHORT).show();
                    return;
                }
                getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .putString(KEY_SERVER_URL, next)
                    .apply();
                loadCurrentServerUrl();
            })
            .setNeutralButton("Reset Default", (dialog, which) -> {
                getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                    .edit()
                    .remove(KEY_SERVER_URL)
                    .apply();
                loadCurrentServerUrl();
            })
            .setNegativeButton("Cancel", null)
            .show();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_CHOOSER_REQ && fileUploadCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                Uri dataUri = data.getData();
                if (dataUri != null) {
                    results = new Uri[]{ dataUri };
                }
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
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        ));
    }
}
`;

fs.writeFileSync(path.join(workDir, 'AndroidManifest.xml'), manifestXml, 'utf8');
fs.writeFileSync(path.join(workDir, 'res', 'values', 'strings.xml'), stringsXml, 'utf8');
fs.writeFileSync(path.join(workDir, 'res', 'values', 'styles.xml'), stylesXml, 'utf8');
fs.writeFileSync(
  path.join(workDir, 'src', 'app', 'craterip', 'player', 'MainActivity.java'),
  mainActivityJava,
  'utf8',
);

console.log('2/5 Compiling Android resources with aapt2...');
const compiledResZip = path.join(workDir, 'compiled_res.zip');
execFileSync(aapt2, ['compile', '--dir', path.join(workDir, 'res'), '-o', compiledResZip], {
  stdio: 'inherit',
});

const unalignedApk = path.join(workDir, 'unaligned.apk');
execFileSync(
  aapt2,
  [
    'link',
    '-I',
    androidJar,
    '--manifest',
    path.join(workDir, 'AndroidManifest.xml'),
    '--java',
    path.join(workDir, 'gen'),
    '-o',
    unalignedApk,
    '--auto-add-overlay',
    compiledResZip,
  ],
  { stdio: 'inherit' },
);

console.log('3/5 Compiling Java sources and converting bytecode to classes.dex (d8)...');
const rJava = path.join(workDir, 'gen', 'app', 'craterip', 'player', 'R.java');
const mainJava = path.join(workDir, 'src', 'app', 'craterip', 'player', 'MainActivity.java');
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
  ['--lib', androidJar, '--min-api', '24', '--output', path.join(workDir, 'dex'), ...classFiles],
  { stdio: 'inherit' },
);

execFileSync('zip', ['-j', unalignedApk, path.join(workDir, 'dex', 'classes.dex')], {
  stdio: 'inherit',
});

console.log('4/5 Aligning and signing CrateRip-android.apk...');
const alignedApk = path.join(workDir, 'aligned.apk');
execFileSync(zipalign, ['-f', '-p', '4', unalignedApk, alignedApk], { stdio: 'inherit' });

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
    '--out',
    outApkPath,
    alignedApk,
  ],
  { stdio: 'inherit' },
);

console.log('5/5 Verifying APK signature and metadata...');
execFileSync(apksigner, ['verify', '--verbose', outApkPath], { stdio: 'inherit' });
const badging = execFileSync(aapt2, ['dump', 'badging', outApkPath], { encoding: 'utf8' });
console.log(badging.split('\n').slice(0, 8).join('\n'));

fs.rmSync(workDir, { recursive: true, force: true });
const stat = fs.statSync(outApkPath);
console.log(`Built CrateRip-android.apk (${(stat.size / 1024).toFixed(1)} KB) at ${outApkPath}`);
