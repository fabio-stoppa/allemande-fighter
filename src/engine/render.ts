// Canvas drawing. If there's no image, draws a placeholder figure
// with the colors from fighter.json, so the game is playable from day one.
import {
  maxShotGrowth,
  maxShotRow,
  pickPose,
  poseFallbacks,
  poseFamily,
  sheetFrame,
  shotCell,
  shotImpactCell,
} from '../core/animation.ts';
import type { Projectile } from '../core/match.ts';
import { SHOT_ANIM } from '../core/config.ts';
import type { Pose } from '../core/types.ts';
import type { LoadedFighter } from '../content/loader.ts';
import { BODY, DISPLAY, IMPACT } from './fonts.ts';
import { drawImpactFrame, glowSprite } from './fx.ts';
import { roundColor } from '../core/light.ts';
import { view } from './view.ts';

type Ctx = CanvasRenderingContext2D;

export type TextFont = 'arcade' | 'body' | 'logo';

export interface TextOptions {
  size?: number;
  color?: string | CanvasGradient;
  align?: CanvasTextAlign;
  /** offset black shadow, as in the arcades (default: yes) */
  shadow?: boolean;
  /** outline (for large banners) */
  outline?: string | null;
  /** arcade: pixel font for banners; body: narrow pixel font, for small text; logo: title lettering */
  font?: TextFont;
}

export function fontFor(font: TextFont, size: number): string {
  if (font === 'logo') return `italic ${size}px ${IMPACT}`;
  if (font === 'body') return `${size}px ${BODY}`;
  return `${size}px ${DISPLAY}`;
}

/** Text width in the given font, in game pixels. */
export function textWidth(ctx: Ctx, text: string, size: number, font: TextFont = 'arcade'): number {
  ctx.save();
  ctx.font = fontFor(font, size);
  const w = ctx.measureText(text).width;
  ctx.restore();
  return w;
}

export function drawText(ctx: Ctx, text: string, x: number, y: number, o: TextOptions = {}): void {
  const { size = 10, color = '#fff', align = 'center', shadow = true, outline = null, font = 'arcade' } = o;
  ctx.save();
  ctx.font = fontFor(font, size);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // Press Start 2P sits a bit above the middle; move it down to line up with the rest
  if (font === 'arcade') y += size * 0.06;
  const d = Math.max(1, Math.round(size / 9));
  const line = Math.max(2, size / 4);
  if (shadow) {
    ctx.fillStyle = '#000';
    if (outline) {
      ctx.lineWidth = line;
      ctx.strokeStyle = '#000';
      ctx.strokeText(text, x + d, y + d);
    }
    ctx.fillText(text, x + d, y + d);
  }
  if (outline) {
    ctx.lineWidth = line;
    ctx.strokeStyle = outline;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

export interface SpriteOptions {
  t?: number;
  progress?: number;
  alpha?: number;
  scale?: number;
  pixelArt?: boolean;
  /** flashes white (just got hit) */
  flash?: boolean;
  /** aura behind the fighter (color), e.g. during the special: their own silhouette, blurred, flaring up */
  glow?: string;
  /** clock for the aura's flicker, if not the pose's (which stops during a freeze) */
  auraT?: number;
  /** brightens the colors (1 = unchanged), e.g. the special-move ghosts */
  brightness?: number;
  /** soft colored halo around the figure (color), e.g. the special-move ghosts */
  halo?: string;
  /** washes the figure in one color (CSS), keeping some of its shading, e.g. the MAX ghosts (sheets only) */
  tint?: string;
  /** light from the stage over the figure (CSS rgba, alpha = strength), so it blends with the room */
  ambient?: string;
  /** rim light: a thin glowing edge on each side of the outline, in that side's color (CSS), seen on screen */
  rim?: Rim;
}

/** brightness of the hit flash and of the block pose */
const FLASH_BRIGHTNESS = 1.8;
const BLOCK_BRIGHTNESS = 1.25;
/** halo blur, in screen-canvas pixels */
const HALO_PX = 3;
/** how much of the figure the tint covers (the rest shows its shading through) */
const TINT_AMOUNT = 0.7;
/** most tinted cells kept (each up to one sheet cell, ~0.6 MB); the least recently used go first */
const CELL_CACHE_MAX = 64;
const cellCache = new Map<string, TintedCell>();
const imageIds = new WeakMap<object, number>();
let nextImageId = 0;

interface TintedCell {
  c: HTMLCanvasElement;
  /** cell pixels per sheet pixel (1 or less: shrunk to what the screen shows) */
  r: number;
  /** transparent border kept for the halo, in sheet pixels */
  pad: number;
}

/**
 * One sheet cell with brightness and/or halo already applied. A canvas filter on the screen canvas is
 * slow (the browser filters a layer as big as the canvas, every frame), so each tinted frame
 * is filtered once into a canvas of its own and reused.
 * `s` is how many screen-canvas pixels one sheet pixel covers.
 */
function tintedCell(
  img: CanvasImageSource & { width: number; height: number },
  sx: number,
  sy: number,
  cw: number,
  ch: number,
  s: number,
  brightness: number,
  halo: string | undefined,
  tint?: string,
): TintedCell {
  const r = Math.min(1, Math.ceil(s * 8) / 8);
  let id = imageIds.get(img);
  if (id === undefined) imageIds.set(img, (id = nextImageId++));
  const key = `${id}|${sx}|${sy}|${r}|${brightness}|${halo ?? ''}|${tint ?? ''}`;
  let cell = cellCache.get(key);
  if (cell) {
    cellCache.delete(key); // move to the end: most recently used
  } else {
    // the halo radius is HALO_PX on screen; in cell pixels that's HALO_PX * r / s
    const radius = halo ? (HALO_PX * r) / s : 0;
    const padPx = Math.ceil(radius * 3);
    const c = document.createElement('canvas');
    c.width = Math.ceil(cw * r) + padPx * 2;
    c.height = Math.ceil(ch * r) + padPx * 2;
    const g = c.getContext('2d')!;
    const parts = [];
    if (brightness !== 1) parts.push(`brightness(${brightness})`);
    if (halo) parts.push(`drop-shadow(0 0 ${radius}px ${halo})`);
    g.filter = parts.join(' ') || 'none';
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, sx, sy, cw, ch, padPx, padPx, cw * r, ch * r);
    if (tint) {
      // paints the color only over what's already drawn (the figure and its halo)
      g.filter = 'none';
      g.globalCompositeOperation = 'source-atop';
      g.globalAlpha = TINT_AMOUNT;
      g.fillStyle = tint;
      g.fillRect(0, 0, c.width, c.height);
    }
    cell = { c, r, pad: padPx / r };
    if (cellCache.size >= CELL_CACHE_MAX) cellCache.delete(cellCache.keys().next().value!);
  }
  cellCache.set(key, cell);
  return cell;
}

/** aura blur, in screen-canvas pixels */
const AURA_PX = 4;

/**
 * The cell as a blurred silhouette in one color (the aura). Blurred first, then recolored with
 * 'source-in', so the blur keeps its soft alpha. Built once per frame and color, like the tinted cells.
 */
function auraCell(
  img: CanvasImageSource & { width: number; height: number },
  sx: number,
  sy: number,
  cw: number,
  ch: number,
  s: number,
  color: string,
): TintedCell {
  const r = Math.min(1, Math.ceil(s * 8) / 8);
  let id = imageIds.get(img);
  if (id === undefined) imageIds.set(img, (id = nextImageId++));
  const key = `aura|${id}|${sx}|${sy}|${r}|${color}`;
  let cell = cellCache.get(key);
  if (cell) {
    cellCache.delete(key);
  } else {
    const radius = (AURA_PX * r) / s;
    const padPx = Math.ceil(radius * 3);
    const c = document.createElement('canvas');
    c.width = Math.ceil(cw * r) + padPx * 2;
    c.height = Math.ceil(ch * r) + padPx * 2;
    const g = c.getContext('2d')!;
    g.filter = `blur(${radius}px)`;
    g.imageSmoothingEnabled = true;
    g.drawImage(img, sx, sy, cw, ch, padPx, padPx, cw * r, ch * r);
    // a second, sharper pass: a solid body under the blur, so it reads as energy and not as fog
    g.filter = `blur(${radius * 0.35}px)`;
    g.drawImage(img, sx, sy, cw, ch, padPx, padPx, cw * r, ch * r);
    g.filter = 'none';
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    cell = { c, r, pad: padPx / r };
    if (cellCache.size >= CELL_CACHE_MAX) cellCache.delete(cellCache.keys().next().value!);
  }
  cellCache.set(key, cell);
  return cell;
}

/**
 * Aura from the fighter's own silhouette, drawn behind them with the origin at the feet: a close
 * glow hugging the outline, a bigger pulsing copy, a tall flickering one (the flame), and a ghost
 * that keeps peeling off and rising away. Four drawImage calls of one cached canvas.
 */
function drawAura(ctx: Ctx, cell: TintedCell, k: number, left: number, top: number, t: number): void {
  const { pad } = cell;
  const w = cell.c.width * (k / cell.r);
  const h = cell.c.height * (k / cell.r);
  const x0 = left - pad * k;
  const y0 = top - pad * k;
  const pulse = Math.sin(t * 0.3);
  const flick = 0.85 + Math.random() * 0.15;
  // the ghost: rises and grows over 24 frames, fading out, then starts again
  const g = (t % 24) / 24;
  const layers: [number, number, number, number][] = [
    // [scale x, scale y, lift (px), alpha]
    [1.02, 1.02, 0, 0.9],
    [1.1 + 0.03 * pulse, 1.12 + 0.04 * pulse, 0, 0.45 * flick],
    [0.92, 1.3 + 0.08 * Math.sin(t * 0.55 + 1), 0, 0.3 * flick],
    [1 + 0.25 * g, 1 + 0.25 * g, -14 * g, 0.5 * (1 - g)],
  ];
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = true;
  const base = ctx.globalAlpha;
  for (const [ax, ay, lift, a] of layers) {
    ctx.save();
    ctx.translate(0, lift);
    ctx.scale(ax, ay);
    ctx.globalAlpha = base * a;
    ctx.drawImage(cell.c, x0, y0, w, h);
    ctx.restore();
  }
  ctx.restore();
}

/** sizes of a shrunk sheet kept per image (fight, select screen, a resize) */
const SCALED_SHEETS_MAX = 3;
const scaledSheets = new WeakMap<object, Map<number, HTMLCanvasElement>>();

let litCanvas: HTMLCanvasElement | null = null;
let rimCanvas: HTMLCanvasElement | null = null;
/**
 * Rim light colors per side. leftPower/rightPower (0 to 1): how much of that side's light comes from
 * a power (a shot, a special, a hit flare) rather than the room: the rim gets wider and glows.
 */
export interface Rim {
  left: string;
  right: string;
  leftPower?: number;
  rightPower?: number;
}
/** A power-lit rim: up to this many times wider, and this strong a bright ('screen') pass on top. */
const RIM_POWER_WIDEN = 1.5;
const RIM_POWER_GLOW = 0.7;
/** rim light: its width in game pixels, how strong it is (overlay: tints the edge, keeps its shading), and how much it also climbs the top edge */
const RIM_PX = 1.5;
const RIM_ALPHA = 1;
const RIM_RISE = 0.6;
/** the rim fades out between its width and this many times its width */
const RIM_FEATHER = 1.6;
/** sideways and up/down shifts of the figure, laid behind it so the outline pixels have color underneath */
const BLEED: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** A canvas at least w×h (kept between calls, only ever grows). */
function scratch(c: HTMLCanvasElement | null, w: number, h: number): HTMLCanvasElement {
  c ??= document.createElement('canvas');
  if (c.width < w || c.height < h) {
    c.width = Math.max(c.width, w);
    c.height = Math.max(c.height, h);
  }
  return c;
}

/**
 * Adds a rim light to `g`: the figure's edge facing one side (and a little the top), `off` pixels
 * wide, in that side's color. Made by cutting the figure, shifted inward, out of a color-filled
 * copy of itself, then overlaying what's left (tints toward the light, never blows out to white).
 */
function addRim(
  g: CanvasRenderingContext2D,
  img: CanvasImageSource,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  dx: number,
  dy: number,
  power = 0,
): void {
  dx *= 1 + power * RIM_POWER_WIDEN;
  dy *= 1 + power * RIM_POWER_WIDEN;
  const cw = Math.ceil(w);
  const ch = Math.ceil(h);
  rimCanvas = scratch(rimCanvas, cw, ch);
  const r = rimCanvas.getContext('2d')!;
  r.globalCompositeOperation = 'source-over';
  r.clearRect(0, 0, cw, ch);
  r.fillStyle = color;
  r.fillRect(0, 0, cw, ch);
  r.globalCompositeOperation = 'destination-in';
  r.drawImage(img, x, y, w, h, 0, 0, w, h);
  // full strength for the rim's width, then a softer half-strength step past it (no hard inner cut)
  r.globalCompositeOperation = 'destination-out';
  r.globalAlpha = 0.5;
  r.drawImage(img, x, y, w, h, dx, dy, w, h);
  r.globalAlpha = 1;
  r.drawImage(img, x, y, w, h, dx * RIM_FEATHER, dy * RIM_FEATHER, w, h);
  g.globalCompositeOperation = 'overlay';
  g.globalAlpha = RIM_ALPHA;
  g.drawImage(rimCanvas, 0, 0, cw, ch, 0, 0, cw, ch);
  if (power > 0) {
    // a power is right there: its light brightens the edge, not only tints it
    g.globalCompositeOperation = 'screen';
    g.globalAlpha = power * RIM_POWER_GLOW;
    g.drawImage(rimCanvas, 0, 0, cw, ch, 0, 0, cw, ch);
  }
  g.globalAlpha = 1;
}

/**
 * Draws the w×h region at (x, y) of `img` into `g` at (dx, dy), lit like the fighters: `light`
 * multiplied in (its alpha is how strong) and, with `rim`, a rim light on each side. `pxPerGame`:
 * how many image pixels one game pixel covers (for the rim width). Used once per cell for things
 * that don't move once spawned (the fight's impacts), so it costs nothing on later frames.
 */
export function drawLit(
  g: CanvasRenderingContext2D,
  dx: number,
  dy: number,
  img: CanvasImageSource,
  x: number,
  y: number,
  w: number,
  h: number,
  light: string,
  rim: Rim | undefined,
  pxPerGame: number,
): void {
  const c = lit(img, x, y, w, h, light, rim && { ...rim, off: RIM_PX * pxPerGame });
  g.drawImage(c, 0, 0, w, h, dx, dy, w, h);
}

/** lit HUD images kept (each the size shown on screen); rebuilt only when their light changes */
const LIT_IMAGES_MAX = 6;
const litImages = new Map<string, HTMLCanvasElement>();
/** images shrunk to the size shown, unlit (the base the lit copies are made from) */
const shrunkImages = new Map<string, HTMLCanvasElement>();

/**
 * A still image (a HUD portrait) at w×h canvas pixels, lit like the fighters: `light` multiplied in
 * and, with `rim`, a rim light on each side. `pxPerGame` is how many canvas pixels one game pixel
 * covers (for the rim width). Kept and reused: it's only rebuilt when the light changes.
 */
export function litImage(
  img: CanvasImageSource,
  w: number,
  h: number,
  light: string,
  rim: Rim | undefined,
  pxPerGame: number,
): HTMLCanvasElement {
  let id = imageIds.get(img);
  if (id === undefined) imageIds.set(img, (id = nextImageId++));
  const key = `${id}|${w}|${h}|${light}|${rim?.left ?? ''}|${rim?.right ?? ''}`;
  let out = litImages.get(key);
  if (out) {
    litImages.delete(key); // move to the end: most recently used
  } else {
    const sizeKey = `${id}|${w}|${h}`;
    let small = shrunkImages.get(sizeKey);
    if (!small) {
      small = document.createElement('canvas');
      small.width = w;
      small.height = h;
      const g = small.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, w, h);
      if (shrunkImages.size >= LIT_IMAGES_MAX) shrunkImages.delete(shrunkImages.keys().next().value!);
      shrunkImages.set(sizeKey, small);
    }
    const c = lit(small, 0, 0, w, h, light, rim && { ...rim, off: RIM_PX * pxPerGame });
    out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    out.getContext('2d')!.drawImage(c, 0, 0, w, h, 0, 0, w, h);
    if (litImages.size >= LIT_IMAGES_MAX) litImages.delete(litImages.keys().next().value!);
  }
  litImages.set(key, out);
  return out;
}

const opaqueLights = new Map<string, string>();
/**
 * `rgba(r,g,b,a)` multiplied in at strength a is the same as multiplying by the opaque color
 * 1 - a + a·rgb (per channel). Cached by string (the light changes a little as the fighter walks).
 */
function opaqueLight(light: string): string {
  let out = opaqueLights.get(light);
  if (out) return out;
  const m = /rgba\(([^)]+)\)/.exec(light);
  const v = m?.[1].split(',').map(Number);
  if (!v || v.length !== 4 || v.some(Number.isNaN)) return light;
  const a = v[3];
  out = `rgb(${v
    .slice(0, 3)
    .map(c => Math.round(255 * (1 - a) + c * a))
    .join(',')})`;
  if (opaqueLights.size > 256) opaqueLights.clear();
  opaqueLights.set(light, out);
  return out;
}

/**
 * One cell copied into a scratch canvas at (0, 0), lit by `light` (CSS rgba; the alpha is how strong):
 * the colors are multiplied by it, like a colored lamp (an orange light keeps the reds, dims the blues).
 * With `rim`, adds a rim light on each side (`off`: its width in cell pixels).
 * The light changes as the fighter walks, so this is redone every frame: seven cell-sized draws (four of them the one-pixel bleed),
 * no canvas filter, cheap. The canvas is reused: draw it before the next call.
 */
function lit(
  img: CanvasImageSource,
  x: number,
  y: number,
  w: number,
  h: number,
  light: string,
  rim?: Rim & { off: number },
): HTMLCanvasElement {
  const cw = Math.ceil(w);
  const ch = Math.ceil(h);
  const c = (litCanvas = scratch(litCanvas, cw, ch));
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, cw, ch);
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  // the figure's own colors spread one pixel out, behind it: the half-transparent outline pixels
  // now sit on their neighbors' colors, so the light and the rim below tint them like the rest of
  // the body instead of leaving a lighter/colored ring around the figure
  g.globalCompositeOperation = 'destination-over';
  for (const [bx, by] of BLEED) g.drawImage(img, x, y, w, h, bx, by, w, h);
  // the light as an opaque color (same tint): multiply then leaves the alpha alone
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = opaqueLight(light);
  g.fillRect(0, 0, cw, ch);
  if (rim) {
    addRim(g, img, x, y, w, h, rim.left, rim.off, rim.off * RIM_RISE, rim.leftPower);
    addRim(g, img, x, y, w, h, rim.right, -rim.off, rim.off * RIM_RISE, rim.rightPower);
  }
  // cut back to the figure's exact outline (its original anti-aliasing)
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  return c;
}

/** lit fighter frames kept (each one cell as shown on screen); the least recently used go first */
const LIT_CELLS_MAX = 48;
const litCells = new Map<string, HTMLCanvasElement>();
/** the light's channels are rounded to this step, so a fighter walking under a changing light reuses frames */
const LIT_STEP = 8;

/** A rim with its colors rounded and its power strength to 1/16 (see LIT_STEP). */
function roundRim(rim: Rim & { off: number }): Rim & { off: number } {
  const p = (v: number | undefined) => (v ? Math.round(v * 16) / 16 : undefined);
  return {
    left: roundColor(rim.left, LIT_STEP),
    right: roundColor(rim.right, LIT_STEP),
    leftPower: p(rim.leftPower),
    rightPower: p(rim.rightPower),
    off: rim.off,
  };
}

/**
 * Like lit(), but each result is kept: a fighter standing still (or coming back to a frame under the
 * same light) costs one drawImage instead of eleven blended draws. `light` and `rim` should already
 * be rounded (roundColor, roundRim). The canvas of the entry dropped from the cache is reused.
 */
function litCached(
  img: CanvasImageSource,
  x: number,
  y: number,
  w: number,
  h: number,
  light: string,
  rim?: Rim & { off: number },
): HTMLCanvasElement {
  let id = imageIds.get(img);
  if (id === undefined) imageIds.set(img, (id = nextImageId++));
  const r = rim ? `${rim.left}|${rim.right}|${rim.leftPower ?? 0}|${rim.rightPower ?? 0}|${rim.off}` : '';
  const key = `${id}|${x}|${y}|${w}|${h}|${light}|${r}`;
  let out = litCells.get(key);
  if (out) {
    litCells.delete(key); // move to the end: most recently used
  } else {
    let reuse: HTMLCanvasElement | undefined;
    if (litCells.size >= LIT_CELLS_MAX) {
      const oldest = litCells.keys().next().value!;
      reuse = litCells.get(oldest);
      litCells.delete(oldest);
    }
    const cw = Math.ceil(w);
    const ch = Math.ceil(h);
    out = reuse ?? document.createElement('canvas');
    if (out.width !== cw || out.height !== ch) {
      out.width = cw;
      out.height = ch;
    }
    const g = out.getContext('2d')!;
    g.clearRect(0, 0, cw, ch);
    g.drawImage(lit(img, x, y, w, h, light, rim), 0, 0, cw, ch, 0, 0, cw, ch);
  }
  litCells.set(key, out);
  return out;
}

/**
 * Where to read a sheet cell from. The sheets are drawn big (cells of ~350×450) but shown at a
 * fraction of that; shrinking the whole image on every draw is slow, so when the screen shows the
 * sheet smaller than 1:1 it's shrunk once (to a multiple of 1/8, at least the shown size) and kept.
 * `s` is how many screen-canvas pixels one sheet pixel covers; rx/ry are the copy's pixels per sheet pixel.
 */
function sheetSource(
  img: HTMLImageElement,
  cols: number,
  rows: number,
  frame: number,
  s: number,
): { img: CanvasImageSource; x: number; y: number; rx: number; ry: number } {
  const cw = img.width / cols;
  const ch = img.height / rows;
  const col = frame % cols;
  const line = Math.floor(frame / cols);
  const r = Math.ceil(s * 8) / 8;
  if (r >= 1) return { img, x: col * cw, y: line * ch, rx: 1, ry: 1 };

  let bySize = scaledSheets.get(img);
  if (!bySize) scaledSheets.set(img, (bySize = new Map<number, HTMLCanvasElement>()));
  let c = bySize.get(r);
  if (c) {
    bySize.delete(r); // move to the end: most recently used
  } else {
    c = shrinkSheet(img, cols, rows, r);
    if (bySize.size >= SCALED_SHEETS_MAX) bySize.delete(bySize.keys().next().value!);
  }
  bySize.set(r, c);
  // cells are cut at exact multiples of the shrunk cell size, so no cell bleeds into the next
  return {
    img: c,
    x: col * (c.width / cols),
    y: line * (c.height / rows),
    rx: c.width / cols / cw,
    ry: c.height / rows / ch,
  };
}

/** The sheet at r of its size, halving first for a clean downscale; each cell in its own slot. */
function shrinkSheet(img: HTMLImageElement, cols: number, rows: number, r: number): HTMLCanvasElement {
  const cw = img.width / cols;
  const ch = img.height / rows;
  let src: CanvasImageSource = img;
  let w = img.width;
  let h = img.height;
  while (w / 2 >= img.width * r && h / 2 >= img.height * r) {
    const half = document.createElement('canvas');
    half.width = Math.round(w / 2);
    half.height = Math.round(h / 2);
    const g = half.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, w, h, 0, 0, half.width, half.height);
    src = half;
    w = half.width;
    h = half.height;
  }
  const scw = Math.max(1, Math.round(cw * r));
  const sch = Math.max(1, Math.round(ch * r));
  const out = document.createElement('canvas');
  out.width = scw * cols;
  out.height = sch * rows;
  const g = out.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  const kx = w / img.width;
  const ky = h / img.height;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      g.drawImage(src, i * cw * kx, j * ch * ky, cw * kx, ch * ky, i * scw, j * sch, scw, sch);
    }
  }
  return out;
}

/** Crouching pose without its own drawing: the standing pose at this fraction of the height. */
const CROUCH_SQUASH = 0.7;
/** Poses the placeholder figure knows how to draw. */
const PLACEHOLDER_POSES: readonly Pose[] = [
  'idle',
  'walk',
  'jump',
  'punch',
  'kick',
  'special',
  'hit',
  'block',
  'ko',
  'win',
];

/** For "missing image" moves (lying down on K.O., leaning when hit): the closest similar pose. */
function motionPose(pose: Pose, used: Pose, missing: boolean): Pose {
  if (!missing) return poseFamily(used);
  const chain = poseFallbacks(pose);
  return poseFamily(chain[Math.max(0, chain.length - 2)]);
}

/** Draws the fighter with the feet at (x, y). */
export function drawFighterSprite(
  ctx: Ctx,
  f: LoadedFighter,
  pose: Pose,
  x: number,
  y: number,
  facing: 1 | -1,
  o: SpriteOptions = {},
): void {
  const t = o.t ?? 0;
  const scale = o.scale ?? 1;
  const progress = o.progress ?? 1;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(scale, scale);
  if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
  // without a sprite sheet there's no silhouette to make the aura from: plain glow
  if (o.glow && !(f.sheet && f.sheetImage)) drawGlow(ctx, o.glow, f.height, o.auraT ?? t);
  ctx.scale(facing, 1);
  ctx.imageSmoothingEnabled = !(o.pixelArt ?? true);
  const brightness = o.brightness ?? (o.flash ? FLASH_BRIGHTNESS : pose === 'block' ? BLOCK_BRIGHTNESS : 1);
  const tinted = brightness !== 1 || !!o.halo || !!o.tint;
  // the cell is drawn mirrored when facing left: its left edge is on the screen's right
  // BAIXA quality: the stage light only, no rim (two more blended passes per fighter)
  const rimSides = view.lite
    ? undefined
    : o.rim &&
      (facing === 1
        ? o.rim
        : { left: o.rim.right, right: o.rim.left, leftPower: o.rim.rightPower, rightPower: o.rim.leftPower });
  /** rim colors and width, for a cell copy with `perSheet` pixels per sheet pixel */
  const rimFor = (perSheet: number, k: number) => rimSides && roundRim({ ...rimSides, off: (RIM_PX / k) * perSheet });
  const ambient = o.ambient && roundColor(o.ambient, LIT_STEP);

  const picked = pickPose(pose, p => !!f.images[p]);
  const imagePick = { ...picked, img: f.images[picked.used] };
  if (f.sheet && f.sheetImage) {
    const { sheet, sheetImage: sheetImg } = f;
    const { frame, used, missing, squash } = sheetFrame(sheet, pose, t, progress);
    const general = motionPose(pose, used, missing);
    if (squash) ctx.scale(1, CROUCH_SQUASH);
    const still = !Array.isArray(sheet.frames[used]);
    const cw = sheetImg.width / sheet.cols;
    const ch = sheetImg.height / sheet.rows;
    const k = f.spriteHeight / ch;
    const sx = (frame % sheet.cols) * cw;
    const sy = Math.floor(frame / sheet.cols) * ch;
    const left = (-cw * k) / 2;
    const top = -(ch - sheet.feet) * k;
    if (o.glow) {
      const m = ctx.getTransform();
      drawAura(ctx, auraCell(sheetImg, sx, sy, cw, ch, Math.hypot(m.a, m.b) * k, o.glow), k, left, top, o.auraT ?? t);
    }
    if (tinted) {
      // pre-filtered copy of this cell (no breathing: flash, block and ghosts are brief)
      poseMotion(ctx, general, t, still, missing);
      const m = ctx.getTransform();
      const cell = tintedCell(sheetImg, sx, sy, cw, ch, Math.hypot(m.a, m.b) * k, brightness, o.halo, o.tint);
      pickSmoothing(ctx, k / cell.r, o.pixelArt ?? true);
      const { pad } = cell;
      const c = ambient ? litCached(cell.c, 0, 0, cell.c.width, cell.c.height, ambient, rimFor(cell.r, k)) : cell.c;
      const { width: w, height: h } = cell.c;
      ctx.drawImage(c, 0, 0, w, h, left - pad * k, top - pad * k, w * (k / cell.r), h * (k / cell.r));
    } else {
      const m = ctx.getTransform();
      let src = sheetSource(sheetImg, sheet.cols, sheet.rows, frame, Math.hypot(m.a, m.b) * k);
      if (ambient) {
        const img = litCached(src.img, src.x, src.y, cw * src.rx, ch * src.ry, ambient, rimFor(src.rx, k));
        src = { ...src, img, x: 0, y: 0 };
      }
      pickSmoothing(ctx, k / src.rx, o.pixelArt ?? true);
      if (still && general === 'idle') {
        // breathing: the body above the teacher's sheet.breath line rises 1 pixel and back, slowly;
        // legs still, nothing stretched
        const lift = breathLift(t);
        const waist = Math.round(ch * sheet.breath);
        const row = 1 / k; // 1 game pixel, in sheet pixels
        ctx.drawImage(
          src.img,
          src.x,
          src.y + (waist - row) * src.ry,
          cw * src.rx,
          (ch - waist + row) * src.ry,
          left,
          top + (waist - row) * k,
          cw * k,
          (ch - waist + row) * k,
        );
        ctx.drawImage(src.img, src.x, src.y, cw * src.rx, waist * src.ry, left, top - lift, cw * k, waist * k);
      } else {
        poseMotion(ctx, general, t, still, missing);
        ctx.drawImage(src.img, src.x, src.y, cw * src.rx, ch * src.ry, left, top, cw * k, ch * k);
      }
    }
  } else if (imagePick.img) {
    // loose images (no sheet): rare, so the plain canvas filter is fine here
    if (tinted) ctx.filter = canvasFilter(brightness, o.halo);
    const { used, missing, squash, img } = imagePick;
    const ref = f.images.idle ?? img;
    const k = f.spriteHeight / ref.height;
    if (squash) ctx.scale(1, CROUCH_SQUASH);
    poseMotion(ctx, motionPose(pose, used, missing), t, true, missing);
    pickSmoothing(ctx, k, o.pixelArt ?? true);
    ctx.drawImage(img, (-img.width * k) / 2, -img.height * k, img.width * k, img.height * k);
  } else {
    if (tinted) ctx.filter = canvasFilter(brightness, o.halo);
    const { used, squash } = pickPose(pose, p => PLACEHOLDER_POSES.includes(p));
    if (squash) ctx.scale(1, CROUCH_SQUASH);
    drawPlaceholder(ctx, f, used, t, progress);
  }
  ctx.restore();
}

function canvasFilter(brightness: number, halo: string | undefined): string {
  return `brightness(${brightness})${halo ? ` drop-shadow(0 0 ${HALO_PX}px ${halo})` : ''}`;
}

export interface ShadowOptions {
  t?: number;
  progress?: number;
  /** fighter's height above the ground (jump), in game pixels */
  air?: number;
}

/** The shadow is built in game pixels, so it looks "blocky" like the sprites. */
const SHADOW_W = 240;
const SHADOW_H = 44;
/** where the feet sit inside the shadow */
const SHADOW_X = 100;
const SHADOW_Y = 36;
/** how much of the body height becomes shadow length on the floor (backward) */
const SHADOW_SQUASH = 0.2;
/** shadow slant: the light comes from the front and a little from the left */
const SHADOW_SKEW = 1.1;
/** opacity of the silhouette (0 to 255) */
const SHADOW_ALPHA = 150;
/** jump shrink is rounded to steps of 1/SHADOW_STEPS, so a jump reuses a few dozen shadows */
const SHADOW_STEPS = 50;
/** most shadows kept (each is a 240×44 canvas, ~42 KB); the least recently used go first */
const SHADOW_CACHE_MAX = 400;
let shadowScratch: CanvasRenderingContext2D | null = null;
const shadowCache = new Map<string, HTMLCanvasElement>();
const fighterIds = new WeakMap<LoadedFighter, number>();
let nextFighterId = 0;

/**
 * Floor shadow: the fighter's own frame laid down backward (follows kicks, cape, falls),
 * with hard edges in game pixels; the soles touch the real feet. No disc around the feet: it made
 * the fighters look like they were floating. Shrinks and fades during a jump. (x, y) is the floor point under the soles.
 * Each shadow is built once (frame, facing, jump size) and then drawn from the cache.
 */
export function drawFighterShadow(
  ctx: Ctx,
  f: LoadedFighter,
  pose: Pose,
  x: number,
  y: number,
  facing: 1 | -1,
  o: ShadowOptions = {},
): void {
  const air = Math.max(0, o.air ?? 0);
  const shrink = Math.round(Math.max(0.45, 1 - air / 130) * SHADOW_STEPS) / SHADOW_STEPS;
  const fade = Math.max(0.35, 1 - air / 110);
  const pick = f.sheet ? sheetFrame(f.sheet, pose, o.t ?? 0, o.progress ?? 1) : null;

  let id = fighterIds.get(f);
  if (id === undefined) fighterIds.set(f, (id = nextFighterId++));
  const key = `${id}|${pick?.frame ?? -1}|${pick?.squash ? 1 : 0}|${facing}|${shrink}`;
  let shadow = shadowCache.get(key);
  if (shadow) {
    shadowCache.delete(key); // move to the end: most recently used
  } else {
    shadow = buildShadow(f, pick, facing, shrink);
    if (shadowCache.size >= SHADOW_CACHE_MAX) shadowCache.delete(shadowCache.keys().next().value!);
  }
  shadowCache.set(key, shadow);

  ctx.save();
  ctx.globalAlpha *= 0.62 * fade;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(shadow, Math.round(x) - SHADOW_X, Math.round(y) - SHADOW_Y);
  ctx.restore();
}

/** Renders one shadow (pixel by pixel, on the CPU) into a canvas of its own. */
function buildShadow(
  f: LoadedFighter,
  pick: { frame: number; squash: boolean } | null,
  facing: 1 | -1,
  shrink: number,
): HTMLCanvasElement {
  if (!shadowScratch) {
    const c = document.createElement('canvas');
    c.width = SHADOW_W;
    c.height = SHADOW_H;
    shadowScratch = c.getContext('2d', { willReadFrequently: true })!;
  }
  const s = shadowScratch;
  s.setTransform(1, 0, 0, 1, 0, 0);
  s.clearRect(0, 0, SHADOW_W, SHADOW_H);

  if (f.sheet && f.sheetImage && pick) {
    const { sheet, sheetImage: img } = f;
    const cw = img.width / sheet.cols;
    const ch = img.height / sheet.rows;
    const k = (f.spriteHeight / ch) * shrink;
    const kv = k * (pick.squash ? CROUCH_SQUASH : 1);
    s.save();
    s.translate(SHADOW_X, SHADOW_Y);
    // height becomes distance on the floor: the head goes back (up on screen) and sideways.
    // The frame has `feet` empty pixels below the soles: the soles go on the floor point, like the sprite
    s.transform(facing * k, 0, -SHADOW_SKEW * SHADOW_SQUASH * kv, SHADOW_SQUASH * kv, 0, 0);
    s.drawImage(
      img,
      (pick.frame % sheet.cols) * cw,
      Math.floor(pick.frame / sheet.cols) * ch,
      cw,
      ch,
      -cw / 2,
      -(ch - sheet.feet),
      cw,
      ch,
    );
    s.restore();
  }

  const data = s.getImageData(0, 0, SHADOW_W, SHADOW_H);
  const px = data.data;
  for (let n = 0; n < px.length; n += 4) {
    const a = px[n + 3] >= 128 ? SHADOW_ALPHA : 0;
    px[n] = px[n + 1] = px[n + 2] = 0;
    px[n + 3] = a;
  }
  // the kept copy has no willReadFrequently, so the browser can keep it on the GPU
  const out = document.createElement('canvas');
  out.width = SHADOW_W;
  out.height = SHADOW_H;
  out.getContext('2d')!.putImageData(data, 0, 0);
  return out;
}

/**
 * Pixel art only looks good "blocky" when each image pixel becomes a whole number
 * of screen pixels (2, 3, 4...). Otherwise, blocky mode duplicates some lines and drops
 * others, and the image looks blurry and "shaky" (especially when breathing).
 * So: blocky only at integer scale; otherwise, high-quality smoothing.
 */
function pickSmoothing(ctx: Ctx, k: number, pixelArt: boolean): void {
  const m = ctx.getTransform();
  const sx = Math.hypot(m.a, m.b) * k;
  const sy = Math.hypot(m.c, m.d) * k;
  const whole = (v: number) => v >= 1.9 && Math.abs(v - Math.round(v)) < 0.04;
  const blocks = pixelArt && whole(sx) && whole(sy);
  ctx.imageSmoothingEnabled = !blocks;
  if (!blocks) ctx.imageSmoothingQuality = 'high';
}

/** One breath every ~1.7 s (the game runs at 60 frames per second). */
const BREATH_SPEED = 0.06;

/** How far the torso rises when breathing, in game pixels: 0 or 1, no in-between. */
function breathLift(t: number): number {
  return Math.sin(t * BREATH_SPEED) > 0 ? 1 : 0;
}

/** Extra motion for still images: breathing, walking sway and missing poses. */
function poseMotion(ctx: Ctx, pose: Pose, t: number, still: boolean, missing: boolean): void {
  if (missing && pose === 'ko') {
    ctx.translate(0, -12);
    ctx.rotate(-Math.PI / 2);
    return;
  }
  if (missing && pose === 'hit') {
    ctx.translate(-3, 0);
    ctx.rotate(-0.15);
    return;
  }
  if (!still) return;
  if (pose === 'idle') {
    // breathing: stretches slightly upward, with the feet planted on the floor
    const breath = Math.sin(t * BREATH_SPEED);
    ctx.scale(1 - breath * 0.004, 1 + breath * 0.008);
  } else if (pose === 'walk') {
    ctx.translate(0, -Math.round(Math.abs(Math.sin(t * 0.25)) * 2));
  }
}

function drawGlow(ctx: Ctx, color: string, height: number, t: number): void {
  ctx.save();
  ctx.globalAlpha *= 0.32;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, -height * 0.55, height * 0.36 + Math.sin(t * 0.4) * 3, height * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPlaceholder(ctx: Ctx, f: LoadedFighter, pose: Pose, t: number, progress: number): void {
  const c = f.colors;
  const k = f.height / 80;
  ctx.scale(k, k);
  const R = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  if (pose === 'ko') {
    ctx.translate(0, -9);
    ctx.rotate(-Math.PI / 2);
  }
  if (pose === 'hit') {
    ctx.translate(-4, 0);
    ctx.rotate(-0.12);
  }

  // legs
  const shoe = '#1a1a1a';
  if (pose === 'kick' && progress >= 1) {
    R(c.pants, -9, -30, 7, 30);
    R(c.pants, 0, -34, 38, 8);
    R(shoe, 36, -35, 6, 10);
  } else if (pose === 'jump') {
    R(c.pants, -9, -30, 7, 16);
    R(c.pants, 2, -30, 7, 12);
  } else if (pose === 'walk') {
    const s = Math.round(Math.sin(t * 0.25) * 4);
    R(c.pants, -9 + s, -30, 7, 30);
    R(c.pants, 2 - s, -30, 7, 30);
  } else {
    R(c.pants, -10, -30, 7, 30);
    R(c.pants, 3, -30, 7, 30);
  }

  const bob =
    pose === 'idle'
      ? Math.round(Math.sin(t * 0.1))
      : pose === 'walk'
        ? -Math.round(Math.abs(Math.sin(t * 0.25)) * 2)
        : 0;
  ctx.translate(0, bob);

  // torso and head
  R(c.shirt, -10, -58, 20, 30);
  R('rgba(0,0,0,0.25)', -10, -34, 20, 4);
  R(c.skin, -7, -74, 14, 16);
  R(c.hair, -8, -78, 16, 6);
  R(c.hair, -8, -74, 4, 7);
  R('#111', 3, -69, 2, 2);

  // arms
  switch (pose) {
    case 'punch':
      if (progress >= 1) {
        R(c.shirt, 4, -57, 10, 7);
        R(c.skin, 14, -56, 18, 5);
        R(c.skin, 30, -58, 6, 8);
      } else R(c.skin, 2, -54, 8, 8);
      break;
    case 'special':
      R(c.skin, 4, -58, 20, 5);
      R(c.skin, 4, -50, 20, 5);
      if (progress >= 1) {
        ctx.globalAlpha *= 0.6;
        R(f.special.color, 22, -62, 10, 16);
        ctx.globalAlpha /= 0.6;
      }
      break;
    case 'block':
      R(c.skin, 8, -72, 6, 22);
      R(c.skin, 12, -66, 6, 16);
      break;
    case 'win':
      R(c.skin, 4, -98, 6, 42);
      R(c.skin, 2, -104, 10, 8);
      break;
    case 'hit':
    case 'ko':
      R(c.skin, -16, -70, 6, 16);
      R(c.skin, 10, -70, 6, 16);
      break;
    default:
      R(c.skin, 6, -56, 6, 10);
      R(c.skin, 10, -64, 7, 8);
  }
}

/** Which part of a special effect to draw: behind the sprite, in front of it, or both. */
export type FxLayer = 'back' | 'front' | 'all';

/** A special-move effect, drawn by the game (lives outside the sprite). */
export interface SpecialFx {
  kind: 'rising' | 'rush';
  /** frames since the attack became active */
  t: number;
  color: string;
  /** body height and attack reach, in game pixels */
  height: number;
  reach: number;
  /** the rush's attack box: where it starts above the feet, and its height (the ring fills it) */
  boxY?: number;
  boxH?: number;
  /** height above the floor (the uppercut rises) */
  air: number;
  /** opacity (the effect fades out at the end) */
  alpha: number;
  /** the MAX version (the rush ring gets bigger, doubled and wilder) */
  max?: boolean;
}

/**
 * Uppercut: a column of fire in the special's color, from the floor to the fist.
 * Spinning rush: a ring spinning around the body, the size of its attack box, with speed streaks behind. Drawn in two
 * layers: `back` (the far half of the ring and the streaks, before the sprite) and `front`
 * (the near half, after it), so the ring wraps around the body.
 * With rising-fx.png in the teacher's folder, the uppercut uses that image instead.
 * (x, y) are the fighter's feet on screen.
 */
export function drawSpecialFx(
  ctx: Ctx,
  f: LoadedFighter,
  fx: SpecialFx,
  x: number,
  y: number,
  facing: 1 | -1,
  pixelArt = true,
  layer: FxLayer = 'all',
): void {
  if (fx.alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= fx.alpha;
  ctx.imageSmoothingEnabled = !pixelArt;
  const B = 3; // size of the effects' "pixel"
  const block = (px: number, py: number, size: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(px - size / 2), Math.round(py - size / 2), size, size);
  };

  if (fx.kind === 'rising') {
    const fistX = x + facing * fx.reach * 0.55;
    const floor = y + fx.air;
    const top = y - fx.height * 1.05;
    const img = f.images['rising-fx'];
    if (img) {
      const h = floor - top;
      const w = (img.width / img.height) * h;
      ctx.translate(fistX, floor);
      ctx.scale(facing, 1);
      ctx.drawImage(img, -w / 2, -h, w, h);
    } else {
      const len = floor - top;
      for (let j = 0; j <= len; j += B) {
        const k = j / len; // 0 at the floor, 1 at the fist
        const wob = Math.sin(j * 0.25 - fx.t * 0.7) * 3 * (1 - k);
        const w = Math.round((3 + k * 7) / B) * B;
        ctx.globalAlpha = fx.alpha * (0.15 + k * 0.7);
        block(fistX + wob, floor - j, w, fx.color);
        if (k > 0.4) block(fistX + wob, floor - j, B, '#ffffff');
      }
      ctx.globalAlpha = fx.alpha;
      for (let i = 0; i < 4; i++) {
        const a = fx.t * 0.9 + i * 1.7;
        block(fistX + Math.cos(a) * 10, top + Math.sin(a) * 6, B, i % 2 ? '#ffffff' : fx.color);
      }
    }
  } else {
    drawRushRing(ctx, fx, x, y, facing, layer, block, B);
  }
  ctx.restore();
}

/** Points sampled around the ring. */
const RING_STEPS = 72;
/**
 * The rush ring is drawn this much bigger than the attack box (x: across, y: up and down), so it
 * reads as a whirlwind around the whole body; the hit area stays the box.
 */
const RING_DRAW = { x: 1.3, y: 1.9 } as const;
/**
 * The ring's look, normal and MAX: bright heads running around it (each dragging a tail `tail`
 * radians long), spin speed (radians a frame), and for MAX a second, wider ring spinning the other way
 * (`outer` times the size), sparks flung off the heads and longer streaks.
 */
const RING_LOOK = {
  normal: { heads: 3, tail: 2.2, spin: 0.5, outer: 0, sparks: 0, streaks: 3, scale: 1 },
  max: { heads: 5, tail: 1.6, spin: 0.75, outer: 1.35, sparks: 10, streaks: 7, scale: 1.2 },
} as const;

/**
 * The rush ring: an ellipse around the rush's attack box (RING_DRAW times it, so the whirlwind wraps
 * the body). Seen from slightly above: its far half (top of the ellipse on screen) passes behind the
 * body and its near half (bottom) in front. Bright heads spin around it in the fighter's turning
 * direction, each with a tail; the near half is thicker and stronger (closer to the camera).
 * The MAX one is bigger and faster, with more heads, a glow, a second wider ring spinning the other
 * way, sparks flung off the heads and longer speed streaks.
 */
function drawRushRing(
  ctx: Ctx,
  fx: SpecialFx,
  x: number,
  y: number,
  facing: 1 | -1,
  layer: FxLayer,
  block: (px: number, py: number, size: number, color: string) => void,
  B: number,
): void {
  const look = fx.max ? RING_LOOK.max : RING_LOOK.normal;
  const boxY = fx.boxY ?? fx.height * 0.36;
  const boxH = fx.boxH ?? fx.height * 0.28;
  const cy = y - boxY - boxH / 2;
  const rx = fx.reach * RING_DRAW.x * look.scale;
  const ry = Math.max(6, (boxH / 2) * RING_DRAW.y * look.scale);
  const spin = fx.t * look.spin * facing;

  if (layer !== 'front') {
    if (fx.max) {
      // a glow in the special's color behind the body, pulsing
      const glow = glowSprite(fx.color);
      const g = rx * 2.6 * (1 + Math.sin(fx.t * 0.6) * 0.08);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fx.alpha * 0.45;
      ctx.drawImage(glow, x - g / 2, cy - g * 0.35, g, g * 0.7);
      ctx.restore();
    }
    // speed streaks behind
    ctx.fillStyle = fx.color;
    for (let i = 0; i < look.streaks; i++) {
      const len = fx.max ? 24 : 14;
      const lx = x - facing * (rx + 6 + ((fx.t * 5 + i * 11) % 22));
      ctx.globalAlpha = fx.alpha * 0.5;
      const ly = cy - ry + ((i + 0.5) / look.streaks) * ry * 2;
      ctx.fillRect(Math.round(Math.min(lx, lx - facing * len)), Math.round(ly), len, 2);
    }
  }

  ringPass(ctx, fx, x, cy, rx, ry, spin, facing, look.heads, look.tail, 1, layer, block, B);
  if (look.outer) {
    // the second ring: wider, a bit lower, fainter, spinning the other way
    const back = -facing as 1 | -1;
    const r2 = look.outer;
    ringPass(ctx, fx, x, cy + ry * 0.25, rx * r2, ry * r2, -spin * 0.8, back, 3, 2.6, 0.6, layer, block, B);
  }
  if (look.sparks && layer !== 'back') {
    // sparks flung off the heads along the spin, a new batch every few frames
    for (let i = 0; i < look.sparks; i++) {
      const life = (fx.t + i * 3) % 12;
      const head = spin + (i / look.sparks) * Math.PI * 2;
      const out = 1 + life * 0.06;
      const px = x + Math.cos(head) * rx * out - facing * Math.sin(head) * life * 1.5;
      const py = cy + Math.sin(head) * ry * out - life * 0.8;
      ctx.globalAlpha = fx.alpha * (1 - life / 12);
      block(px, py, B, i % 3 ? fx.color : '#ffffff');
    }
  }
}

/** One ring around (x, cy): `heads` bright heads spinning with tails, `strength` its opacity. */
function ringPass(
  ctx: Ctx,
  fx: SpecialFx,
  x: number,
  cy: number,
  rx: number,
  ry: number,
  spin: number,
  facing: 1 | -1,
  heads: number,
  tail: number,
  strength: number,
  layer: FxLayer,
  block: (px: number, py: number, size: number, color: string) => void,
  B: number,
): void {
  for (let i = 0; i < RING_STEPS; i++) {
    const a = (i / RING_STEPS) * Math.PI * 2;
    const depth = Math.sin(a); // > 0: the near half (lower on screen)
    const near = depth >= 0;
    if ((layer === 'front' && !near) || (layer === 'back' && near)) continue;
    // how close this point is behind the nearest head (1 at the head, 0 past the tail)
    let streak = 0;
    for (let k = 0; k < heads; k++) {
      const head = spin + (k / heads) * Math.PI * 2;
      let d = (head - a) * facing;
      d = ((d % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      streak = Math.max(streak, 1 - d / tail);
    }
    const px = x + Math.cos(a) * rx;
    const py = cy + depth * ry;
    // dimmer far away, a faint band all around so the ring reads as one piece
    ctx.globalAlpha = fx.alpha * strength * (0.15 + 0.85 * streak) * (near ? 1 : 0.5);
    const size = near && streak > 0.5 ? B * 2 : B;
    block(px, py, size, streak > 0.85 ? '#ffffff' : fx.color);
    if (near && streak > 0.3) block(px, py + B, B, fx.color);
  }
}

/** The shot is drawn this much bigger than its "size" (the hit area stays the same). */
const PROJECTILE_DRAW_SCALE = 1.35;
/** Frames the shot takes to swell from the hand to full size. */
const PROJECTILE_GROW = 5;

/**
 * The shot: a light pool on the floor under it, a pulsing aura in the special's color, a smear
 * of afterimages behind, the sprite itself (breathing a little) and a flickering white-hot head.
 * The MAX one gets a second, bigger aura and crackling arcs around it.
 */
export function drawProjectile(ctx: Ctx, p: Projectile, owner: LoadedFighter, screenY: number, pixelArt = true): void {
  if (owner.images['projectile-anim'] || (p.max && owner.images['projectile-max'])) {
    drawAnimatedShot(ctx, p, owner, screenY, pixelArt);
    return;
  }
  const wobble = Math.sin(p.t * 0.4) * 2;
  const img = owner.images.projectile;
  const dir = Math.sign(p.vx) || 1;
  const color = p.special.color;
  const grow = Math.min(1, 0.45 + (0.55 * p.t) / PROJECTILE_GROW);
  const size = p.special.size * PROJECTILE_DRAW_SCALE * grow;
  const pulse = 1 + Math.sin(p.t * 0.9) * 0.08;
  const glow = glowSprite(color);
  const floor = screenY + p.y;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = 'lighter';
  // light cast on the floor, weaker the higher the shot flies
  const lift = Math.max(0.15, 1 - p.y / 140);
  ctx.globalAlpha = 0.45 * lift;
  ctx.drawImage(glow, p.x - size * 0.9, floor - size * 0.12, size * 1.8, size * 0.24);

  ctx.translate(p.x, screenY + wobble);
  // aura: a wide soft halo and a tighter, brighter one, both breathing
  const halo = size * (p.max ? 2.6 : 1.9) * pulse;
  ctx.globalAlpha = p.max ? 0.55 : 0.4;
  ctx.drawImage(glow, -halo / 2, -halo / 2, halo, halo);
  const inner = size * 1.1 * (2 - pulse);
  ctx.globalAlpha = 0.5;
  ctx.drawImage(glow, -inner / 2 + dir * size * 0.15, -inner / 2, inner, inner);

  ctx.scale(dir, 1);
  // afterimages: fainter copies trailing behind
  if (img) {
    ctx.imageSmoothingEnabled = !pixelArt;
    const s = size / Math.max(img.width, img.height);
    const w = img.width * s;
    const h = img.height * s;
    const speed = Math.abs(p.vx);
    for (let i = 3; i >= 1; i--) {
      ctx.globalAlpha = 0.28 / i;
      const k = 1 - i * 0.06;
      ctx.drawImage(img, -w / 2 - i * speed * 2.2, (-h * k) / 2, w * k, h * k);
    }
    // the shot itself, in normal blending so it keeps its colors; it stretches a little as it pulses
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.drawImage(img, (-w * pulse) / 2, (-h * (2 - pulse)) / 2, w * pulse, h * (2 - pulse));
    ctx.globalCompositeOperation = 'lighter';
  } else {
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, 11 + Math.sin(p.t * 0.6) * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    drawText(ctx, p.special.symbol, 0, 0, { size: 20, color, outline: '#000', shadow: false });
  }

  // white-hot head, flickering
  ctx.imageSmoothingEnabled = true;
  const head = size * (0.45 + ((p.t * 7) % 5) * 0.04);
  ctx.globalAlpha = 0.75;
  ctx.drawImage(glowSprite('#ffffff'), size * 0.22 - head / 2, -head / 2, head, head);

  if (p.max) {
    // crackling arcs around the shot, a new frame every three game frames
    ctx.imageSmoothingEnabled = !pixelArt;
    ctx.globalAlpha = 0.9;
    drawImpactFrame(ctx, 'arcs', Math.floor(p.t / 3), size * 0.1, 0, size * 1.9, color);
  }
  ctx.restore();
}

/**
 * The animated shot (projectile-anim.png, and projectile-max.png for the MAX one, see SHOT_ANIM):
 * the drawn frames carry their own lightning and glow, so the game only adds the light on the floor
 * and a soft halo. The white-hot core sits on the shot's position, which is the middle of its hit area.
 */
function drawAnimatedShot(ctx: Ctx, p: Projectile, owner: LoadedFighter, screenY: number, pixelArt: boolean): void {
  const maxImg = p.max ? owner.images['projectile-max'] : undefined;
  const img = (maxImg ?? owner.images['projectile-anim'])!;
  const dir = Math.sign(p.vx) || 1;
  let cellW: number;
  let cellH: number;
  let sx: number;
  let sy: number;
  let coreX: number;
  let height: number;
  if (maxImg) {
    cellW = img.width;
    cellH = cellW / SHOT_ANIM.maxWide;
    const frames = Math.round(img.height / cellH);
    sx = 0;
    sy = maxShotRow(p.t, frames) * cellH;
    coreX = SHOT_ANIM.maxCore;
    // it swells from the hand to full size over its first pass through the frames
    height = p.special.size * SHOT_ANIM.maxHeight * maxShotGrowth(p.t, frames);
  } else {
    cellW = img.width / SHOT_ANIM.cols;
    cellH = cellW / 2;
    const { col, row } = shotCell(p.t, Math.max(1, Math.floor(img.height / cellH / 2)));
    sx = col * cellW;
    sy = row * cellH;
    coreX = SHOT_ANIM.core;
    // the ball forms in the hand, already at its size; the MAX one without its own image is just bigger
    height = p.special.size * (p.max ? SHOT_ANIM.maxHeight * 1.4 : SHOT_ANIM.height);
  }
  const k = height / cellH;
  const glow = glowSprite(p.special.color);
  const size = p.special.size;
  const y = screenY;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = 'lighter';
  // light cast on the floor, weaker the higher the shot flies
  const lift = Math.max(0.15, 1 - p.y / 140);
  ctx.globalAlpha = 0.45 * lift;
  ctx.drawImage(glow, p.x - size * 0.9, screenY + p.y - size * 0.12, size * 1.8, size * 0.24);
  // a soft halo around the head
  const halo = size * (p.max ? 2.4 : 1.6) * (1 + Math.sin(p.t * 0.9) * 0.08);
  ctx.globalAlpha = p.max ? 0.45 : 0.3;
  ctx.drawImage(glow, p.x - halo / 2, y - halo / 2, halo, halo);

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = !pixelArt;
  ctx.translate(p.x, y);
  ctx.scale(dir * k, k);
  ctx.drawImage(img, sx, sy, cellW, cellH, -coreX * cellW, -cellH / 2, cellW, cellH);
  ctx.restore();
}

/**
 * The impact of an animated shot `t` frames after it landed (from projectile-anim.png), its middle on
 * (x, y), facing `dir`. False once it's over (or the teacher has no animated shot).
 */
export function drawShotImpact(
  ctx: Ctx,
  owner: LoadedFighter,
  variation: number,
  t: number,
  x: number,
  y: number,
  size: number,
  dir: number,
  pixelArt = true,
): boolean {
  const img = owner.images['projectile-anim'];
  if (!img) return false;
  const cellW = img.width / SHOT_ANIM.cols;
  const cellH = cellW / 2;
  const cell = shotImpactCell(t, variation % Math.max(1, Math.floor(img.height / cellH / 2)));
  if (!cell) return false;
  const k = (size * SHOT_ANIM.height) / cellH;
  ctx.save();
  ctx.imageSmoothingEnabled = !pixelArt;
  ctx.translate(x, y);
  ctx.scale(dir * k, k);
  ctx.drawImage(img, cell.col * cellW, cell.row * cellH, cellW, cellH, -cellW / 2, -cellH / 2, cellW, cellH);
  ctx.restore();
  return true;
}
