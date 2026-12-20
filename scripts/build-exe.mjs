import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const exeOutDir = path.join(rootDir, 'dist-exe');
const buildTmpDir = '/tmp/craterip-exe-build';

const targetArg = process.argv.includes('--linux')
  ? 'bun-linux-x64'
  : 'bun-windows-x64';
const outFileName =
  targetArg === 'bun-linux-x64' ? 'CrateRip-linux-x64' : 'CrateRip-win-x64.exe';

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

function collectFiles(dir, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : `/${entry.name}`;
    if (rel === '/assets/aistudio') continue;
    if (entry.isDirectory()) {
      out.push(...collectFiles(abs, rel));
    } else {
      out.push({ abs, rel });
    }
  }
  return out;
}

console.log('1/3 Building Vite production frontend bundle...');
execFileSync('npx', ['vite', 'build'], { cwd: rootDir, stdio: 'inherit' });

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  throw new Error('dist/index.html missing after vite build');
}

console.log('2/3 Generating self-contained desktop entry with embedded UI assets...');
fs.rmSync(buildTmpDir, { recursive: true, force: true });
fs.mkdirSync(buildTmpDir, { recursive: true });
fs.mkdirSync(exeOutDir, { recursive: true });

const files = collectFiles(distDir);
const assetMap = {};
for (const f of files) {
  const ext = path.extname(f.abs).toLowerCase();
  const mime = MIME_MAP[ext] || 'application/octet-stream';
  const base64 = fs.readFileSync(f.abs).toString('base64');
  assetMap[f.rel] = { mime, base64 };
}

const createApiAppPath = path
  .join(rootDir, 'server', 'createApiApp.ts')
  .replace(/\\/g, '/');

const desktopMainCode = `import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createApiApp } from ${JSON.stringify(createApiAppPath)};

const EMBEDDED_ASSETS: Record<string, { mime: string; base64: string }> = ${JSON.stringify(
  assetMap,
)};

const decodedCache = new Map<string, { mime: string; buf: Buffer }>();
function getAsset(reqPath: string) {
  const normalized = reqPath === '/' ? '/index.html' : reqPath;
  const cached = decodedCache.get(normalized);
  if (cached) return cached;
  const entry = EMBEDDED_ASSETS[normalized];
  if (!entry) return null;
  const val = { mime: entry.mime, buf: Buffer.from(entry.base64, 'base64') };
  decodedCache.set(normalized, val);
  return val;
}

function findDesktopAppBrowser(): string | null {
  if (process.platform !== 'win32') return null;
  const pf = process.env.PROGRAMFILES || 'C:\\\\Program Files';
  const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\\\Program Files (x86)';
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');

  const candidates = [
    path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    path.join(pf, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    path.join(localAppData, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // Ignore permission errors
    }
  }
  return null;
}

function launchStandaloneAppWindow(url: string, onWindowClosed: () => void) {
  if (process.platform !== 'win32') return;
  const browserPath = findDesktopAppBrowser();
  if (!browserPath) {
    execFile('cmd.exe', ['/c', 'start', '', url], { windowsHide: true }, () => {});
    return;
  }

  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  let profileDir = path.join(localAppData, 'CrateRip', 'WindowProfile');
  let hasProfileDir = false;
  try {
    fs.mkdirSync(profileDir, { recursive: true });
    hasProfileDir = true;
  } catch {
    try {
      profileDir = path.join(os.tmpdir(), 'CrateRip-WindowProfile');
      fs.mkdirSync(profileDir, { recursive: true });
      hasProfileDir = true;
    } catch {
      hasProfileDir = false;
    }
  }

  const launchArgs = [
    \`--app=\${url}\`,
    '--new-window',
    '--window-size=1280,820',
    ...(hasProfileDir ? [\`--user-data-dir=\${profileDir}\`] : []),
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate',
    '--disable-extensions',
  ];

  const startedAt = Date.now();
  try {
    const child = spawn(
      browserPath,
      launchArgs,
      {
        stdio: 'ignore',
        windowsHide: false,
        detached: false,
      },
    );

    child.on('error', () => {
      execFile('cmd.exe', ['/c', 'start', '', url], { windowsHide: true }, () => {});
    });

    child.on('exit', () => {
      // Only shut down the background server if the app window stayed open
      // (avoids premature exit if Windows delegated launch to another process).
      if (Date.now() - startedAt > 2500) {
        onWindowClosed();
      }
    });
  } catch {
    execFile('cmd.exe', ['/c', 'start', '', url], { windowsHide: true }, () => {});
  }
}

async function main() {
  const app = createApiApp();

  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    const asset = getAsset(req.path);
    if (asset) {
      res.setHeader('Content-Type', asset.mime);
      if (req.path.startsWith('/assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
      res.send(asset.buf);
      return;
    }
    const indexHtml = getAsset('/index.html');
    if (indexHtml) {
      res.setHeader('Content-Type', indexHtml.mime);
      res.send(indexHtml.buf);
      return;
    }
    res.status(404).send('Not found');
  });

  const preferredPort = Number(process.env.PORT || 3000);
  let activeServer: ReturnType<typeof app.listen> | null = null;
  const startOnPort = (port: number) =>
    new Promise<number>((resolve, reject) => {
      const server = app.listen(port, '127.0.0.1', () => {
        activeServer = server;
        const addr = server.address() as AddressInfo;
        resolve(addr.port);
      });
      server.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && port !== 0) {
          resolve(startOnPort(0));
        } else {
          reject(err);
        }
      });
    });

  const boundPort = await startOnPort(preferredPort);
  const localUrl = \`http://127.0.0.1:\${boundPort}\`;
  console.log(\`CrateRip Desktop running at \${localUrl}\`);

  const shutdown = () => {
    try {
      activeServer?.close();
    } catch {
      // Ignore
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  if (process.env.CRATERIP_NO_BROWSER !== '1') {
    launchStandaloneAppWindow(localUrl, shutdown);
  }
}

void main();
`;

const entryFile = path.join(buildTmpDir, 'desktopMain.ts');
fs.writeFileSync(entryFile, desktopMainCode, 'utf8');

const outPath = path.join(exeOutDir, outFileName);
console.log(`3/3 Compiling standalone executable (${targetArg}) -> ${outPath}...`);
const bunArgs = [
  'build',
  '--compile',
  `--target=${targetArg}`,
];
if (targetArg === 'bun-windows-x64') {
  bunArgs.push('--windows-hide-console');
  if (process.platform === 'win32') {
    bunArgs.push(
      '--windows-title=CrateRip',
      '--windows-description=CrateRip Music Player and Archiver',
      '--windows-version=1.3.0.0',
    );
  }
}
bunArgs.push(entryFile, '--outfile', outPath);

execFileSync('bun', bunArgs, { cwd: rootDir, stdio: 'inherit' });

fs.rmSync(buildTmpDir, { recursive: true, force: true });
const stat = fs.statSync(outPath);
console.log(
  `Built ${outFileName} (${(stat.size / (1024 * 1024)).toFixed(1)} MB) at ${outPath}`,
);
