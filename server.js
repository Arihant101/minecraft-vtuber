// Local server: serves the app, stores shared state, and relays live tracking
// from the control page (in your browser) to OBS overlay pages.
//
//   http://localhost:8417/          control page (webcam, mic, settings)
//   http://localhost:8417/overlay   OBS Browser Source (just the model, transparent)
//
// The webcam API only works on https:// or http://localhost, so the page has to be
// served, not opened as a file.
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 8417;
// The app is offline: no Supabase settings, so src/cloud.js never connects.
const CONFIG_JS = `export default ${JSON.stringify({ version: require('./package.json').version })};\n`;
// Libraries the page loads from /vendor/... (served from node_modules).
const VENDOR = ['three/', 'lil-gui/', '@mediapipe/tasks-vision/'];

const ROOT = __dirname;
// The desktop app passes a folder in the user's profile (the app's own folder is read-only).
const DATA = process.env.VTUBER_DATA || path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA, 'state.json');
const BG_FILE = path.join(DATA, 'background.bin');
const BG_META = path.join(DATA, 'background.json');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};
const MAX_BACKGROUND = 200e6;

fs.mkdirSync(DATA, { recursive: true });

function send(res, code, body = '', type = 'text/plain') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

function serveFile(res, file, type) {
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  });
}

// ---- Shared background image/video (raw bytes + content type) -----------------
function handleBackground(req, res) {
  if (req.method === 'GET') {
    let meta;
    try { meta = JSON.parse(fs.readFileSync(BG_META, 'utf8')); } catch { return send(res, 404, 'No background'); }
    return serveFile(res, BG_FILE, meta.type);
  }
  if (req.method === 'PUT') {
    const type = String(req.headers['content-type'] || '');
    if (!/^(image|video)\/[\w.+-]+$/.test(type)) return send(res, 415, 'Only images and videos');
    const tmp = BG_FILE + '.tmp';
    const out = fs.createWriteStream(tmp);
    let size = 0, aborted = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BACKGROUND && !aborted) { aborted = true; req.unpipe(out); out.destroy(); fs.rm(tmp, () => {}); send(res, 413, 'Too large'); req.destroy(); }
    });
    req.pipe(out);
    out.on('finish', () => {
      if (aborted) return;
      fs.renameSync(tmp, BG_FILE);
      fs.writeFileSync(BG_META, JSON.stringify({ type, size, updated: Date.now() }));
      broadcast({ type: 'background' });
      send(res, 204);
    });
    return;
  }
  if (req.method === 'DELETE') {
    fs.rmSync(BG_FILE, { force: true });
    fs.rmSync(BG_META, { force: true });
    broadcast({ type: 'background' });
    return send(res, 204);
  }
  send(res, 405, 'Method not allowed');
}

// ---- Capes ------------------------------------------------------------------------
// Official cape textures live on textures.minecraft.net, which sends no CORS headers,
// so the server fetches them (once) and caches them in data/capes/.
const CAPE_DIR = path.join(DATA, 'capes');
const CAPE_LIST = path.join(ROOT, 'src', 'capes.json');
const CATALOG_CACHE = path.join(CAPE_DIR, 'catalog.json');
const CATALOG_MAX_AGE = 24 * 3600e3;
fs.mkdirSync(CAPE_DIR, { recursive: true });

function httpsGet(url, headers = {}, redirects = 2) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'minecraft-vtuber', ...headers }, timeout: 5000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(httpsGet(new URL(res.headers.location, url).href, headers, redirects - 1));
      }
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size > 2e6) req.destroy(new Error('Response too large')); else chunks.push(c); });
      res.on('end', () => resolve({ status: res.statusCode, type: String(res.headers['content-type'] || ''), body: Buffer.concat(chunks) }));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('Timed out'), { network: true })));
    req.on('error', (e) => { if (e.message !== 'Response too large') e.network = true; reject(e); });
  });
}

const HASH_RE = /^[0-9a-f]{32,64}$/;
const MISSING_TTL = 10 * 60e3;        // remember capes Mojang didn't serve for 10 minutes
const CATALOG_RETRY = 5 * 60e3;       // after a failed MineSkin lookup, wait 5 minutes before trying again
const capeFetches = new Map();        // hash -> in-flight download, so parallel requests share one
const capeMissing = new Map();        // hash -> time until which it isn't retried

// The app runs offline; official capes are the one thing that uses the network. After a
// network error (no connection, DNS failure, timeout) every download fails straight away
// for a while, so an offline cape menu opens without a wave of slow requests.
const OFFLINE_RETRY = 30e3;
let offlineUntil = 0;
const isOffline = () => Date.now() < offlineUntil;
function netGet(url, headers) {
  if (isOffline()) return Promise.reject(new Error('Offline'));
  return httpsGet(url, headers).then(
    (r) => { offlineUntil = 0; return r; },
    (e) => { if (e.network) offlineUntil = Date.now() + OFFLINE_RETRY; throw e; });
}

async function handleCape(res, hash) {
  if (!HASH_RE.test(hash)) return send(res, 400, 'Bad cape id');
  const file = path.join(CAPE_DIR, `${hash}.png`);
  if (!fs.existsSync(file)) {
    // Only capes from the catalog are downloaded, so data/capes/ can't grow past the
    // list of official capes (a few dozen ~1 KB files) however many ids are requested.
    // The built-in list is checked first, so most capes never wait on MineSkin.
    // Checked against the list already in memory or on disk, so this never waits on MineSkin.
    if (!knownCapes().some((c) => c.hash === hash)) return send(res, 404, 'Unknown cape');
    if ((capeMissing.get(hash) || 0) > Date.now()) return send(res, 502, 'Cape unavailable (failed recently)');
    if (isOffline()) return send(res, 503, 'Offline');
    if (!capeFetches.has(hash)) {
      capeFetches.set(hash, netGet(`https://textures.minecraft.net/texture/${hash}`).then((r) => {
        // PNG signature check: never cache anything that isn't an image.
        if (r.status !== 200 || r.body.subarray(0, 4).toString('hex') !== '89504e47') throw new Error(`HTTP ${r.status}`);
        fs.writeFileSync(file, r.body);
        capeMissing.delete(hash);
      }).catch((e) => {
        // Only a real "not served" is remembered per cape; being offline isn't the cape's fault.
        if (!e.network && e.message !== 'Offline') capeMissing.set(hash, Date.now() + MISSING_TTL);
        throw e;
      })
        .finally(() => capeFetches.delete(hash)));
    }
    try { await capeFetches.get(hash); } catch (e) { return send(res, 502, `Cape unavailable: ${e.message}`); }
  }
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' });
  fs.createReadStream(file).pipe(res);
}

const builtinCapes = () => JSON.parse(fs.readFileSync(CAPE_LIST, 'utf8')).capes;

// MineSkin's live list, kept in memory. Parallel callers share one lookup, and a failed
// lookup is remembered for a few minutes (falling back to the last saved copy, if any),
// so an unreachable MineSkin costs one request, not one per cape.
let liveCapes = null;     // { capes, until }
let liveLookup = null;    // in-flight lookup
function mineskinCapes() {
  if (liveCapes && Date.now() < liveCapes.until) return Promise.resolve(liveCapes.capes);
  if (liveLookup) return liveLookup;
  liveLookup = (async () => {
    let saved = null;
    try { saved = JSON.parse(fs.readFileSync(CATALOG_CACHE, 'utf8')); } catch {}
    if (saved && Date.now() - saved.fetched < CATALOG_MAX_AGE) {
      liveCapes = { capes: saved.capes, until: saved.fetched + CATALOG_MAX_AGE };
      return liveCapes.capes;
    }
    try {
      const r = await netGet('https://api.mineskin.org/v2/capes', { Accept: 'application/json' });
      const json = JSON.parse(r.body.toString('utf8'));
      const capes = (json.capes || []).map((c) => ({ name: String(c.alias || ''), hash: String(c.url || '').split('/').pop() }))
        .filter((c) => c.name && HASH_RE.test(c.hash));
      fs.writeFileSync(CATALOG_CACHE, JSON.stringify({ fetched: Date.now(), capes }));
      liveCapes = { capes, until: Date.now() + CATALOG_MAX_AGE };
    } catch {
      // Offline: the built-in list (plus any older saved copy) still works.
      liveCapes = { capes: saved?.capes || [], until: Date.now() + CATALOG_RETRY };
    }
    return liveCapes.capes;
  })().finally(() => { liveLookup = null; });
  return liveLookup;
}

/** MineSkin's list as last seen (memory, else the saved copy), without any network request. */
function savedLiveCapes() {
  if (liveCapes) return liveCapes.capes;
  try { return JSON.parse(fs.readFileSync(CATALOG_CACHE, 'utf8')).capes || []; } catch { return []; }
}
const knownCapes = () => mergeCapes(builtinCapes(), savedLiveCapes());

/**
 * Built-in list + MineSkin's live list of known capes. Waits at most a moment for MineSkin
 * (not at all when offline); a slow lookup keeps going and shows up the next time.
 */
async function capeCatalog() {
  if (!isOffline()) await Promise.race([mineskinCapes(), new Promise((r) => setTimeout(r, 1500))]);
  return mergeCapes(builtinCapes(), savedLiveCapes());
}
function mergeCapes(builtin, live) {
  const seen = new Set(builtin.map((c) => c.hash));
  const names = new Set(builtin.map((c) => c.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const extra = live.filter((c) => !seen.has(c.hash) && !names.has(c.name.toLowerCase().replace(/[^a-z0-9]/g, '')))
    .map((c) => ({ ...c, group: 'More' }));
  return [...builtin, ...extra];
}

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  // Writes only from our own pages (blocks other websites from changing your setup).
  if (req.method !== 'GET' && req.method !== 'HEAD' && !allowedOrigin(req.headers.origin, true)) return send(res, 403, 'Forbidden');
  if (urlPath === '/api/state') {
    if (req.method !== 'GET') return send(res, 405);
    return serveFile(res, STATE_FILE, 'application/json');
  }
  if (urlPath === '/api/background') return handleBackground(req, res);
  if (urlPath === '/config.js') return send(res, 200, CONFIG_JS, TYPES['.js']);
  if (urlPath === '/api/capes') {
    // cached: works offline. offline: the last download failed, so only cached capes will load.
    capeCatalog().then((capes) => send(res, 200, JSON.stringify({
      offline: isOffline(),
      capes: capes.map((c) => ({ ...c, cached: fs.existsSync(path.join(CAPE_DIR, `${c.hash}.png`)) })),
    }), 'application/json'))
      .catch((e) => send(res, 500, e.message));
    return;
  }
  if (urlPath.startsWith('/api/cape/')) return handleCape(res, urlPath.slice('/api/cape/'.length));
  if (urlPath === '/' || urlPath === '/overlay' || urlPath === '/overlay/') urlPath = '/index.html';
  // Never serve stored data or dotfiles (.env holds your keys).
  if (urlPath.startsWith('/data/') || /\/\./.test(urlPath)) return send(res, 404, 'Not found');
  if (urlPath.startsWith('/vendor/')) {
    const rel = urlPath.slice('/vendor/'.length);
    if (!VENDOR.some((v) => rel.startsWith(v))) return send(res, 404, 'Not found');
    urlPath = `/node_modules/${rel}`;
    // electron-builder drops every node_modules/*/examples folder, so the packaged app ships the three.js
    // add-ons it uses in three-addons/ instead (see "files" in package.json).
    const addon = rel.match(/^three\/examples\/jsm\/(.+)$/);
    if (addon && !fs.existsSync(path.join(ROOT, urlPath))) urlPath = `/three-addons/${addon[1]}`;
  }
  const file = path.normalize(path.join(ROOT, urlPath));
  if (!file.startsWith(ROOT + path.sep)) return send(res, 403, 'Forbidden');
  serveFile(res, file, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
});

// ---- Live relay ------------------------------------------------------------------
function allowedOrigin(origin, requirePresent = false) {
  if (!origin) return !requirePresent;   // OBS and same-page requests may omit it
  try {
    const u = new URL(origin);
    return (u.hostname === 'localhost' || u.hostname === '127.0.0.1') && Number(u.port || 80) === PORT;
  } catch { return false; }
}

const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 32e6,
  verifyClient: ({ origin }) => allowedOrigin(origin),
});
// ws re-emits the HTTP server's errors (e.g. EADDRINUSE); `ready` below reports them, so don't crash here.
wss.on('error', () => {});

function broadcast(msg, except, role) {
  const data = typeof msg === 'string' ? msg : JSON.stringify(msg);
  for (const c of wss.clients) {
    if (c !== except && c.readyState === 1 && (!role || c.role === role)) c.send(data);
  }
}
function overlayCount() { let n = 0; for (const c of wss.clients) if (c.role === 'overlay') n++; return n; }
function announceOverlays() { broadcast({ type: 'overlays', count: overlayCount() }, null, 'control'); }

wss.on('connection', (ws) => {
  ws.role = 'unknown';
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    switch (msg.type) {
      case 'hello':
        ws.role = msg.role === 'overlay' ? 'overlay' : 'control';
        announceOverlays();
        break;
      case 'state':           // full settings + skin from the control page: save and pass on
        if (ws.role !== 'control' || !msg.state) return;
        fs.writeFile(STATE_FILE + '.tmp', JSON.stringify(msg.state), (err) => {
          if (!err) fs.rename(STATE_FILE + '.tmp', STATE_FILE, () => {});
        });
        broadcast(raw.toString(), ws, 'overlay');
        break;
      case 'pose':            // live tracking, many times a second: just pass on
      case 'camera':
        if (ws.role === 'control') broadcast(raw.toString(), ws, 'overlay');
        break;
    }
  });
  ws.on('close', () => { if (ws.role === 'overlay') announceOverlays(); });
});

// Resolves once listening; rejects if the port is taken (e.g. another copy is running).
const ready = new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`\n  Minecraft VTuber running`);
    console.log(`    Control page (open in Chrome/Edge):  http://localhost:${PORT}`);
    console.log(`    OBS Browser Source URL:              http://localhost:${PORT}/overlay`);
    console.log(`  (Ctrl+C to stop)\n`);
    resolve(PORT);
  });
});

module.exports = { ready, PORT };
