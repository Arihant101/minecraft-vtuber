#!/usr/bin/env node
// Downloads every official cape into assets/capes/ and writes assets/capes/index.json.
// Sources: src/capes.json (built-in list) + MineSkin's public catalog of known capes.
//   npm run fetch-capes
const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'assets', 'capes');
const HASH_RE = /^[0-9a-f]{32,64}$/;

function get(url, redirects = 3) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'minecraft-vtuber', Accept: '*/*' }, timeout: 15000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(get(new URL(res.headers.location, url).href, redirects - 1));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout')); });
  });
}

const slug = (name) => name.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const key = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const builtin = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'capes.json'), 'utf8')).capes;
  let live = [];
  try {
    const r = await get('https://api.mineskin.org/v2/capes');
    live = (JSON.parse(r.body.toString('utf8')).capes || [])
      .map((c) => ({ name: String(c.alias || ''), hash: String(c.url || '').split('/').pop(), group: 'More' }))
      .filter((c) => c.name && HASH_RE.test(c.hash));
    console.log(`MineSkin catalog: ${live.length} capes`);
  } catch (e) { console.warn(`MineSkin catalog unavailable: ${e.message}`); }

  // Built-in first; MineSkin fills in capes the built-in list doesn't have.
  // If a built-in hash is wrong but MineSkin knows the same cape, MineSkin's hash is tried as a fallback.
  const liveByName = new Map(live.map((c) => [key(c.name), c]));
  const list = builtin.map((c) => ({ ...c, alt: liveByName.get(key(c.name))?.hash }));
  const known = new Set(builtin.flatMap((c) => [c.hash, key(c.name)]));
  for (const c of live) if (!known.has(c.hash) && !known.has(key(c.name))) list.push(c);

  const index = [], failed = [];
  for (const c of list) {
    let ok = null;
    for (const hash of [c.hash, c.alt].filter((h, i, a) => h && a.indexOf(h) === i)) {
      try {
        const r = await get(`https://textures.minecraft.net/texture/${hash}`);
        if (r.status === 200 && r.body.subarray(0, 4).toString('hex') === '89504e47') { ok = { hash, body: r.body }; break; }
      } catch {}
    }
    if (!ok) { failed.push(c.name); console.warn(`✗ ${c.name}`); continue; }
    const file = `${slug(c.name)}.png`;
    fs.writeFileSync(path.join(OUT, file), ok.body);
    index.push({ name: c.name, group: c.group || 'More', hash: ok.hash, file });
    console.log(`✓ ${c.name}${ok.hash !== c.hash ? ' (fixed hash)' : ''}`);
  }
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ updated: new Date().toISOString(), capes: index, failed }, null, 2) + '\n');
  console.log(`\n${index.length} capes saved to assets/capes/, ${failed.length} failed${failed.length ? `: ${failed.join(', ')}` : ''}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
