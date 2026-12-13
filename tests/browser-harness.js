// The Beekeeper's Round v0.3.0 — shared headless-browser harness for
// render-check / tail-check / screenshots. Serves the game dir over
// local HTTP. The headless browser cannot reach the CDN through this
// VM's proxy, so the pinned Three.js module is fetched via curl
// (which honours the proxy env) and the import-map URL is fulfilled
// locally — the tidebound-foundry/galehouse pattern. The shipped game
// still loads Three.js 0.160.0 from jsdelivr.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';

export const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
const THREE_CACHE = path.join(os.tmpdir(), 'beekeepers-round-three-0.160.0.module.js');
const THREE_CACHE_FALLBACKS = [
  path.join(os.tmpdir(), 'signal-box-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'amber-dig-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'galehouse-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'carillon-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'lantern-ferry-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'starwheel-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'tidebound-foundry-three-0.160.0.module.js'),
];

async function fetchThreeModule() {
  for (const candidate of [THREE_CACHE, ...THREE_CACHE_FALLBACKS]) {
    try {
      if (fs.statSync(candidate).size > 100000) return candidate;
    } catch { /* not cached yet */ }
  }
  await new Promise((resolve, reject) => {
    execFile('curl', ['-s', '-o', THREE_CACHE, THREE_URL],
      (err) => (err ? reject(err) : resolve()));
  });
  if (fs.statSync(THREE_CACHE).size < 100000) {
    throw new Error('downloaded Three.js module is unexpectedly small');
  }
  return THREE_CACHE;
}

function findHeadlessShell() {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of fs.readdirSync(base)) {
      const candidate = path.join(base, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch { /* cache dir missing */ }
  return null;
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [
    '../node_modules/playwright-core',
    '../../signal-box/node_modules/playwright-core',
    '../../galehouse/node_modules/playwright-core',
    '../../carillon/node_modules/playwright-core',
    '../../lantern-ferry/node_modules/playwright-core',
  ];
  for (const c of candidates) {
    try { return require(fileURLToPath(new URL(c, import.meta.url))); } catch { /* try next */ }
  }
  throw new Error('playwright-core not found (looked in signal-box, galehouse, carillon node_modules)');
}

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.md': 'text/plain',
};

export async function launchGame({ width = 1280, height = 720 } = {}) {
  const threePath = await fetchThreeModule();
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\//, '');
    const file = path.join(GAME_DIR, rel);
    if (!file.startsWith(GAME_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const { chromium } = loadPlaywright();
  const executablePath = findHeadlessShell();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.route(THREE_URL, (route) =>
    route.fulfill({ path: threePath, contentType: 'text/javascript' }));
  const base = `http://127.0.0.1:${port}/`;
  async function goto(query = '') {
    await page.goto(base + query, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__beekeepers, null, { timeout: 30000 });
    await page.waitForTimeout(900);
  }
  async function shot(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
      const cdp = await page.context().newCDPSession(page);
      const { data } = await Promise.race([
        cdp.send('Page.captureScreenshot', { format: 'png' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('CDP screenshot timed out')), 25000)),
      ]);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      return true;
    } catch {
      try { await page.screenshot({ timeout: 30000, path: file }); return true; }
      catch (err) { console.log(`  (screenshot ${path.basename(file)} unavailable: ${err.message.split('\n')[0]})`); return false; }
    }
  }
  async function close() {
    await browser.close().catch(() => {});
    server.close();
  }
  return { page, browser, server, base, errors, goto, shot, close };
}

export function makeChecker(label) {
  let passed = 0; let failed = 0;
  return {
    check(name, cond, extra) {
      if (cond) { passed++; console.log('  PASS ' + name); }
      else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
    },
    summary() {
      console.log(`${label}: ${passed} passed, ${failed} failed`);
      return failed;
    },
  };
}
