// Capes: official ones (via the local server's cache of textures.minecraft.net)
// and your own uploads. Cape textures use Minecraft's cape layout: a 10×16×1 box
// at (0,0), so the outside face is the 10×16 block at (1,1).
import { loadImage, MAX_SKIN_SIZE } from './skin.js';

const CAPE_KEY = 'mcvt.cape.v1';

/**
 * Texels per MC pixel for the usual cape formats, or 0 if it isn't one:
 *   64×32 (vanilla) and HD multiples, 46×22 (OptiFine-style) and multiples, 22×17 (cape only).
 * Same size limit as skins (64×32 layout up to MAX_SKIN_SIZE wide), so a big 2:1 photo is never a cape.
 */
export function capeScale(w, h) {
  let scale = 0;
  if (w % 64 === 0 && h * 2 === w) scale = w / 64;
  else if (w % 46 === 0 && h * 46 === w * 22) scale = w / 46;
  else if (w % 22 === 0 && h * 22 === w * 17) scale = w / 22;
  return scale > 0 && 64 * scale <= MAX_SKIN_SIZE ? scale : 0;
}

/** Result: { canvas, data (ImageData), scale (texels per MC pixel), dataURL } */
export function prepareCape(img) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = capeScale(w, h);
  if (!scale) throw new Error(`Not a cape: expected 64×32, 46×22 or 22×17 (or HD multiples up to ${MAX_SKIN_SIZE} wide as 64×32), got ${w}×${h}`);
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

export async function capeFromHash(hash) {
  return prepareCape(await loadImage(`/api/cape/${hash}`));
}

export async function capeFromDataURL(url) {
  try { return prepareCape(await loadImage(url)); } catch { return null; }
}

/** Official cape list from the server: { offline, capes: [{ name, group, hash, cached }] } */
export async function fetchCapeCatalog() {
  const r = await fetch('/api/capes');
  if (!r.ok) throw new Error(`Could not load the cape list (${r.status})`);
  return r.json();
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
