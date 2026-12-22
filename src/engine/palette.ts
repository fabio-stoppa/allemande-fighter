// Second color for a mirror match: when both sides pick the same teacher, player 2 gets copies of
// every image (sheet, loose poses, art, portrait) with the hues turned, skin kept.
import type { LoadedFighter, Picture } from '../content/loader.ts';

/** rows recolored per getImageData call: keeps the big sheets from needing one ~200 MB buffer */
const STRIP = 256;

const alternates = new WeakMap<LoadedFighter, LoadedFighter>();
const recolored = new WeakSet<LoadedFighter>();

/** The teacher in their second color (built once per teacher; an already recolored one comes back as is). */
export function altColors(f: LoadedFighter): LoadedFighter {
  if (recolored.has(f)) return f;
  let alt = alternates.get(f);
  if (alt) return alt;
  const copies = new Map<Picture, HTMLCanvasElement>();
  const swap = (img: Picture): HTMLCanvasElement => {
    let c = copies.get(img);
    if (!c) copies.set(img, (c = recolor(img)));
    return c;
  };
  const images: LoadedFighter['images'] = {};
  for (const [name, img] of Object.entries(f.images) as [keyof LoadedFighter['images'], Picture][]) {
    images[name] = swap(img);
  }
  alt = {
    ...f,
    images,
    sheetImage: f.sheetImage && swap(f.sheetImage),
    portrait: f.portrait && { ...f.portrait, img: swap(f.portrait.img) },
  };
  alternates.set(f, alt);
  recolored.add(alt);
  return alt;
}

/** smoothstep */
function ramp(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** How much a color looks like skin (0..1): warm hues, moderate saturation, not too dark. */
function skin(r: number, g: number, b: number): number {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx === mn) return 0;
  const d = mx - mn;
  let h = mx === r ? 60 * (((g - b) / d + 6) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  if (h > 300) h -= 360;
  const s = d / mx;
  return ramp(-15, 0, h) * (1 - ramp(45, 60, h)) * ramp(0.08, 0.18, s) * (1 - ramp(0.7, 0.85, s)) * ramp(38, 77, mx);
}

/**
 * The image with its hues turned 240° (red → blue, green → red): the channels rotate (r,g,b) → (g,b,r),
 * which keeps grays, whites and blacks; skin-like colors stay as they are.
 */
function recolor(img: Picture): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  for (let y0 = 0; y0 < c.height; y0 += STRIP) {
    const h = Math.min(STRIP, c.height - y0);
    const data = g.getImageData(0, y0, c.width, h);
    const px = data.data;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] === 0) continue;
      const r = px[i];
      const gr = px[i + 1];
      const b = px[i + 2];
      const w = 1 - skin(r, gr, b);
      if (w === 0) continue;
      px[i] = r + (gr - r) * w;
      px[i + 1] = gr + (b - gr) * w;
      px[i + 2] = b + (r - b) * w;
    }
    g.putImageData(data, 0, y0);
  }
  return c;
}
