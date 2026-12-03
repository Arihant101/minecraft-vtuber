// Capes: official ones (via the local server's cache of textures.minecraft.net)
// and your own uploads. Cape textures use Minecraft's cape layout: a 10×16×1 box
// at (0,0), so the outside face is the 10×16 block at (1,1).
import { loadImage } from './skin.js';

const CAPE_KEY = 'mcvt.cape.v1';

/**
 * Accepts the usual cape formats:
 *   64×32 (vanilla) and HD multiples, 46×22 (OptiFine-style) and multiples, 22×17 (cape only).
 * Result: { canvas, data (ImageData), scale (texels per MC pixel), dataURL }
 */
export function prepareCape(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  let scale = 0;
  if (w % 64 === 0 && h * 2 === w) scale = w / 64;
  else if (w % 46 === 0 && h * 46 === w * 22) scale = w / 46;
  else if (w % 22 === 0 && h * 22 === w * 17) scale = w / 22;
  if (!scale) throw new Error(`Not a cape: expected 64×32, 46×22 or 22×17 (or HD multiples), got ${w}×${h}`);
  // Normalise onto a 64×32 (×scale) canvas so the model code sees one layout.
  const canvas = document.createElement('canvas');
  canvas.width = 64 * scale; canvas.height = 32 * scale;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return { canvas, data, scale, dataURL: canvas.toDataURL('image/png') };
}

export async function capeFromFile(file) {
  const url = URL.createObjectURL(file);
  try { return prepareCape(await loadImage(url)); } finally { URL.revokeObjectURL(url); }
}

/** Where an official cape's texture lives: bundled in assets/, or via the local server. */
export const capeUrl = (entry) => (entry.file ? `/assets/capes/${entry.file}` : `/api/cape/${entry.hash}`);

export async function capeFromEntry(entry) {
  return prepareCape(await loadImage(capeUrl(entry)));
}

export async function capeFromDataURL(url) {
  try { return prepareCape(await loadImage(url)); } catch { return null; }
}

const getJson = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);

/**
 * Official cape list: [{ name, group, hash, file? }]. The capes bundled in assets/capes/
 * come first (they work anywhere, even without the local server); the server adds
 * any newer capes it knows about.
 */
export async function fetchCapeCatalog() {
  const [bundled, server] = await Promise.all([getJson('/assets/capes/index.json'), getJson('/api/capes')]);
  const list = [...(bundled?.capes ?? [])];
  const seen = new Set(list.flatMap((c) => [c.hash, c.name.toLowerCase()]));
  for (const c of server?.capes ?? []) if (!seen.has(c.hash) && !seen.has(c.name.toLowerCase())) list.push(c);
  if (!list.length) throw new Error('Could not load the cape list');
  return list;
}

export function storeCape(dataURL) {
  try { if (dataURL) localStorage.setItem(CAPE_KEY, dataURL); else localStorage.removeItem(CAPE_KEY); }
  catch (e) { console.warn('Cape too large to remember', e); }
}
export async function storedCape() {
  const url = localStorage.getItem(CAPE_KEY);
  return url ? capeFromDataURL(url) : null;
}

/** Draws the outside of the cape (what you see from behind) onto a canvas. */
export function drawCapeThumb(source, canvas) {
  const s = (source.naturalWidth || source.width) / 64;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 1 * s, 1 * s, 10 * s, 16 * s, 0, 0, canvas.width, canvas.height);
}
