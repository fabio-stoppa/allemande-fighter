// The mirror match's second color, pixel by pixel (no DOM: runs in the page or in recolor-worker.ts).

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
 * Turns the hues 240° (red → blue, green → red) in RGBA pixels, in place: the channels rotate
 * (r,g,b) → (g,b,r), which keeps grays, whites and blacks; skin-like colors stay as they are.
 */
export function recolorPixels(px: Uint8ClampedArray): void {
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
}

/** rows recolored per getImageData call: keeps the big sheets from needing one ~200 MB buffer */
const STRIP = 256;

/** Recolors everything drawn on `g` (a canvas the size of the image), a strip of rows at a time. */
export function recolorCanvas(
  g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  for (let y0 = 0; y0 < height; y0 += STRIP) {
    const h = Math.min(STRIP, height - y0);
    const data = g.getImageData(0, y0, width, h);
    recolorPixels(data.data);
    g.putImageData(data, 0, y0);
  }
}
