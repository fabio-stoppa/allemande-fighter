// Canvas drawing. If there's no image, draws a placeholder figure
// with the colors from fighter.json, so the game is playable from day one.
import { pickPose, poseFallbacks, poseFamily, sheetFrame } from '../core/animation.ts';
import type { Projectile } from '../core/match.ts';
import type { Pose, VfxStyle } from '../core/types.ts';
import type { LimbTip, LoadedFighter, Picture } from '../content/loader.ts';
import { BODY, DISPLAY, IMPACT } from './fonts.ts';
import { closeLight, colorChannels, roundColor } from '../core/light.ts';
import {
  drawRising,
  drawRushFloor,
  drawRushGlow,
  drawRushRing,
  drawRushSparks,
  drawRushStreaks,
  drawShot,
} from './vfx.ts';
import { view } from './view.ts';
import { sheetCell, shadowCopy, sheetStep } from './sheets.ts';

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
/**
 * Where a cell copy at `r` of the sheet's size is cut from: the sheet already shrunk to that size
 * (or a bigger copy until that one is made; sheets.ts), not the full sheet.
 */
function cellFrom(
  img: Picture,
  cols: number,
  rows: number,
  frame: number,
  r: number,
): { cw: number; ch: number; src: { img: CanvasImageSource; x: number; y: number; w: number; h: number } } {
  const cw = img.width / cols;
  const ch = img.height / rows;
  const at = sheetSource(img, cols, rows, frame, r);
  return { cw, ch, src: { img: at.img, x: at.x, y: at.y, w: cw * at.rx, h: ch * at.ry } };
}

function tintedCell(
  img: Picture,
  cols: number,
  rows: number,
  frame: number,
  s: number,
  brightness: number,
  halo: string | undefined,
  tint?: string,
): TintedCell {
  const r = sheetStep(s);
  const { cw, ch, src } = cellFrom(img, cols, rows, frame, r);
  let id = imageIds.get(img);
  if (id === undefined) imageIds.set(img, (id = nextImageId++));
  const key = `${id}|${frame}|${r}|${brightness}|${halo ?? ''}|${tint ?? ''}`;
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
    g.drawImage(src.img, src.x, src.y, src.w, src.h, padPx, padPx, cw * r, ch * r);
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
function auraCell(img: Picture, cols: number, rows: number, frame: number, s: number, color: string): TintedCell {
  const r = sheetStep(s);
  const { cw, ch, src } = cellFrom(img, cols, rows, frame, r);
  let id = imageIds.get(img);
  if (id === undefined) imageIds.set(img, (id = nextImageId++));
  const key = `aura|${id}|${frame}|${r}|${color}`;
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
    g.drawImage(src.img, src.x, src.y, src.w, src.h, padPx, padPx, cw * r, ch * r);
    // a second, sharper pass: a solid body under the blur, so it reads as energy and not as fog
    g.filter = `blur(${radius * 0.35}px)`;
    g.drawImage(src.img, src.x, src.y, src.w, src.h, padPx, padPx, cw * r, ch * r);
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

/** lit HUD images kept (each the size shown on screen); rebuilt only when their light changes */
const LIT_IMAGES_MAX = 6;
const litImages = new Map<string, HTMLCanvasElement>();
/** images shrunk to the size shown, unlit (the base the lit copies are made from) */
const shrunkImages = new Map<string, HTMLCanvasElement>();

/**
 * The `crop` of a still image (a HUD portrait, in image pixels) at w×h canvas pixels, lit like the
 * fighters: `light` multiplied in and, with `rim`, a rim light on each side. `pxPerGame` is how many
 * canvas pixels one game pixel covers (for the rim width). Kept and reused: it's only rebuilt when
 * the light changes.
 */
export function litImage(
  img: CanvasImageSource,
  crop: { x: number; y: number; w: number; h: number },
  w: number,
  h: number,
  light: string,
  rim: Rim | undefined,
  pxPerGame: number,
): HTMLCanvasElement {
  let id = imageIds.get(img);
  if (id === undefined) imageIds.set(img, (id = nextImageId++));
  const area = `${id}|${Math.round(crop.x)}|${Math.round(crop.y)}|${Math.round(crop.w)}|${Math.round(crop.h)}|${w}|${h}`;
  const key = `${area}|${light}|${rim?.left ?? ''}|${rim?.right ?? ''}`;
  let out = litImages.get(key);
  if (out) {
    litImages.delete(key); // move to the end: most recently used
  } else {
    const sizeKey = area;
    let small = shrunkImages.get(sizeKey);
    if (!small) {
      small = document.createElement('canvas');
      small.width = w;
      small.height = h;
      const g = small.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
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
/** the light's channels are rounded to this step, so a fighter walking under a changing light reuses frames */
const LIT_STEP = 8;
/**
 * How far the light may drift (0-255 per channel; a power's strength ×255) before a kept frame is
 * lit again: the stage light, and the rim, which shifts with every step a fighter takes between
 * the stage lights and with every power flaring nearby. Without it, a light hovering at a rounding
 * step relit the same frame over and over (3 of every 4 lit frames were a rim color change).
 */
const LIT_TOLERANCE = 12;
const RIM_TOLERANCE = 40;

interface LitCell {
  c: HTMLCanvasElement;
  /** the image region it was lit from */
  cell: string;
  /** the light and rim it was lit under, as channels */
  light: number[];
  rim: number[];
}
const litCells = new Map<string, LitCell>();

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

/** The rim as channels: both colors, then both powers (×255). */
function rimChannels(rim: Rim | undefined): number[] {
  if (!rim) return [];
  return [
    ...colorChannels(rim.left),
    ...colorChannels(rim.right),
    (rim.leftPower ?? 0) * 255,
    (rim.rightPower ?? 0) * 255,
  ];
}

/**
 * Like lit(), but each result is kept: a fighter standing still (or coming back to a frame under
 * about the same light, see LIT_TOLERANCE) costs one drawImage instead of eleven blended draws.
 * `light` and `rim` should already be rounded (roundColor, roundRim). The canvas of the entry
 * dropped from the cache is reused.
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
  const cell = `${id}|${x}|${y}|${w}|${h}|${rim?.off ?? ''}`;
  const r = rim ? `${rim.left}|${rim.right}|${rim.leftPower ?? 0}|${rim.rightPower ?? 0}` : '';
  const key = `${cell}|${light}|${r}`;
  let entry = litCells.get(key);
  if (!entry) {
    // this frame lit under a close enough light
    const want = colorChannels(light);
    const wantRim = rimChannels(rim);
    for (const [k, e] of litCells) {
      if (e.cell === cell && closeLight(e.light, want, LIT_TOLERANCE) && closeLight(e.rim, wantRim, RIM_TOLERANCE)) {
        entry = e;
        litCells.delete(k);
        break;
      }
    }
  } else litCells.delete(key);
  if (!entry) {
    let reuse: HTMLCanvasElement | undefined;
    if (litCells.size >= LIT_CELLS_MAX) {
      const oldest = litCells.keys().next().value!;
      reuse = litCells.get(oldest)!.c;
      litCells.delete(oldest);
    }
    const cw = Math.ceil(w);
    const ch = Math.ceil(h);
    const out = reuse ?? document.createElement('canvas');
    if (out.width !== cw || out.height !== ch) {
      out.width = cw;
      out.height = ch;
    }
    const g = out.getContext('2d')!;
    g.clearRect(0, 0, cw, ch);
    g.drawImage(lit(img, x, y, w, h, light, rim), 0, 0, cw, ch, 0, 0, cw, ch);
    entry = { c: out, cell, light: colorChannels(light), rim: rimChannels(rim) };
  }
  // kept under the key asked for now (most recently used), so the next frame finds it at once
  litCells.set(key, entry);
  return entry.c;
}

/**
 * Canvas pixels per sheet pixel for a sheet drawn at `k` game pixels per sheet pixel, leaving out a hit's
 * zoom punch: those few frames stretch the copy in use a little instead of switching to a bigger one
 * (over 150 MB to send to the graphics card, right as the hit lands: a visible stutter).
 */
function sheetScale(ctx: CanvasRenderingContext2D, k: number): number {
  const m = ctx.getTransform();
  return (Math.hypot(m.a, m.b) * k) / view.hitZoom;
}

/**
 * Where to read a sheet cell from: the sheet shrunk to the size shown (sheets.ts), so the whole big
 * sheet isn't shrunk on every draw. `s` is how many screen-canvas pixels one sheet pixel covers;
 * rx/ry are the copy's pixels per sheet pixel.
 */
function sheetSource(
  img: Picture,
  cols: number,
  rows: number,
  frame: number,
  s: number,
): { img: CanvasImageSource; x: number; y: number; rx: number; ry: number } {
  const c = sheetCell(img, cols, rows, frame, sheetStep(s));
  return { img: c.img, x: c.x, y: c.y, rx: c.width / img.width, ry: c.height / img.height };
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
    const left = (-cw * k) / 2;
    const top = -(ch - sheet.feet) * k;
    if (o.glow) {
      drawAura(
        ctx,
        auraCell(sheetImg, sheet.cols, sheet.rows, frame, sheetScale(ctx, k), o.glow),
        k,
        left,
        top,
        o.auraT ?? t,
      );
    }
    if (tinted) {
      // pre-filtered copy of this cell (no breathing: flash, block and ghosts are brief)
      poseMotion(ctx, general, t, still, missing);
      const cell = tintedCell(sheetImg, sheet.cols, sheet.rows, frame, sheetScale(ctx, k), brightness, o.halo, o.tint);
      pickSmoothing(ctx, k / cell.r, o.pixelArt ?? true);
      const { pad } = cell;
      const c = ambient ? litCached(cell.c, 0, 0, cell.c.width, cell.c.height, ambient, rimFor(cell.r, k)) : cell.c;
      const { width: w, height: h } = cell.c;
      ctx.drawImage(c, 0, 0, w, h, left - pad * k, top - pad * k, w * (k / cell.r), h * (k / cell.r));
    } else {
      let src = sheetSource(sheetImg, sheet.cols, sheet.rows, frame, sheetScale(ctx, k));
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
export const SHADOW_SQUASH = 0.2;
/** shadow slant: the light comes from the front and a little from the left */
export const SHADOW_SKEW = 1.1;
/** opacity of the silhouette (0 to 255) */
const SHADOW_ALPHA = 150;
/** how strong a shadow is drawn on the floor (on top of its own opacity) */
export const SHADOW_STRENGTH = 0.62;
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
  ctx.globalAlpha *= SHADOW_STRENGTH * fade;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(shadow, Math.round(x) - SHADOW_X, Math.round(y) - SHADOW_Y);
  ctx.restore();
}

/** What `paint` draws, as a flat floor shadow with hard edges (pixel by pixel, on the CPU), in a w×h canvas of its own. */
export function bakeShadow(w: number, h: number, paint: (s: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  shadowScratch ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const s = shadowScratch;
  // grows to the largest shadow asked for, and stays
  if (s.canvas.width < w) s.canvas.width = w;
  if (s.canvas.height < h) s.canvas.height = h;
  s.setTransform(1, 0, 0, 1, 0, 0);
  s.clearRect(0, 0, w, h);
  s.save();
  paint(s);
  s.restore();

  const data = s.getImageData(0, 0, w, h);
  const px = data.data;
  for (let n = 0; n < px.length; n += 4) {
    const a = px[n + 3] >= 128 ? SHADOW_ALPHA : 0;
    px[n] = px[n + 1] = px[n + 2] = 0;
    px[n + 3] = a;
  }
  // the kept copy has no willReadFrequently, so the browser can keep it on the GPU
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.putImageData(data, 0, 0);
  return out;
}

/** One fighter's shadow. */
function buildShadow(
  f: LoadedFighter,
  pick: { frame: number; squash: boolean } | null,
  facing: 1 | -1,
  shrink: number,
): HTMLCanvasElement {
  return bakeShadow(SHADOW_W, SHADOW_H, s => {
    if (!f.sheet || !f.sheetImage || !pick) return;
    const { sheet } = f;
    // a copy at about the shadow's size: reading the full sheet would be slow
    const img = shadowCopy(f.sheetImage, sheet.cols, sheet.rows, f.spriteHeight);
    const cw = img.width / sheet.cols;
    const ch = img.height / sheet.rows;
    // `feet` is counted in pixels of the full sheet
    const feet = sheet.feet * (ch / (f.sheetImage.height / sheet.rows));
    const k = (f.spriteHeight / ch) * shrink;
    const kv = k * (pick.squash ? CROUCH_SQUASH : 1);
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
      -(ch - feet),
      cw,
      ch,
    );
  });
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
  /** the rush's spinning leg or weapon as drawn: its tip in front and behind, and how far around it is now (radians, 0 = front) */
  limb?: { front: LimbTip; back: LimbTip; angle: number } | null;
  /** height above the floor (the uppercut rises) */
  air: number;
  /** opacity (the effect fades out at the end) */
  alpha: number;
  /** the MAX version (the rush ring gets bigger, doubled and wilder) */
  max?: boolean;
  /** the teacher's style ("vfx") */
  style?: VfxStyle;
}

/**
 * Uppercut: a pillar of light in the special's color, from the floor to the fist (vfx.drawRising).
 * Spinning rush: a ring spinning around the body, around its attack box, with speed streaks behind. Drawn in two
 * layers: `back` (the far half of the ring and the streaks, before the sprite) and `front`
 * (the near half, after it), so the ring wraps around the body.
 * (x, y) are the fighter's feet on screen.
 */
export function drawSpecialFx(
  ctx: Ctx,
  fx: SpecialFx,
  x: number,
  y: number,
  facing: 1 | -1,
  layer: FxLayer = 'all',
): void {
  if (fx.alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= fx.alpha;

  if (fx.kind === 'rising') {
    const fistX = x + facing * fx.reach * 0.55;
    const floor = y + fx.air;
    const top = y - fx.height * 1.05;
    drawRising(ctx, fistX, floor, top, fx.t, fx.color, facing, !!fx.max, fx.alpha, fx.style);
  } else {
    drawRushFx(ctx, fx, x, y, facing, layer);
  }
  ctx.restore();
}

/**
 * The rush ring lies flat like a belt around the waist (the middle of the attack box): seen almost
 * edge-on, it's this many times as tall as it is wide. It follows the drawn leg or weapon: it goes
 * through its tip in front and behind, tilted to match, its bright head on the tip. Without spin
 * frames in the sheet it's as wide as the attack box.
 */
const RING_FLAT = 0.2;
/**
 * The ring's look, normal and MAX: bright heads racing around it (each with a tail `tail` radians
 * long), spin speed (radians a frame), and for MAX a second, smaller ring inside it trailing
 * behind (`inner` times the size), sparks flung off the heads, a glow and longer streaks.
 */
const RING_LOOK = {
  normal: { heads: 3, tail: 2.2, spin: 0.5, inner: 0, sparks: 0, streaks: 3 },
  max: { heads: 5, tail: 1.6, spin: 0.75, inner: 0.74, sparks: 10, streaks: 7 },
} as const;

/** Following a drawn limb, the ring has one head, on its tip, with a tail this long (radians). */
const LIMB_TAIL = 4.6;
/** The MAX one's inner ring trails this far behind (radians). */
const INNER_LAG = 0.7;

/**
 * The rush ring (see vfx.drawRushRing): a flat ellipse around the waist like a belt (see RING_FLAT),
 * its far half behind the body and its near half in front.
 * The MAX one has a glow, a second ring inside it, sparks flung off and longer speed streaks.
 */
function drawRushFx(ctx: Ctx, fx: SpecialFx, x: number, y: number, facing: 1 | -1, layer: FxLayer): void {
  const look = fx.max ? RING_LOOK.max : RING_LOOK.normal;
  const { limb } = fx;
  let rx = fx.reach;
  let spin = fx.t * look.spin * facing;
  let { heads, tail }: { heads: number; tail: number } = look;
  if (layer !== 'front') {
    const wide = limb ? (limb.front.ahead - limb.back.ahead) / 2 : rx;
    drawRushFloor(ctx, x, y + fx.air, wide, fx.t, fx.color, fx.alpha);
  }
  ctx.save();
  if (limb) {
    const { front, back } = limb;
    const across = front.ahead - back.ahead;
    ctx.translate(x + (facing * (front.ahead + back.ahead)) / 2, y - (front.up + back.up) / 2);
    ctx.rotate(-facing * Math.atan2(front.up - back.up, across));
    rx = Math.hypot(across, front.up - back.up) / 2;
    // facing left, the front is the ring's left side and it turns the other way
    spin = facing > 0 ? limb.angle : Math.PI - limb.angle;
    heads = 1;
    tail = LIMB_TAIL;
  } else {
    ctx.translate(x, y - (fx.boxY ?? fx.height * 0.36) - (fx.boxH ?? fx.height * 0.28) / 2);
  }
  const ry = rx * RING_FLAT;
  if (layer !== 'front') {
    if (fx.max) drawRushGlow(ctx, 0, 0, rx, fx.t, fx.color, fx.alpha);
    drawRushStreaks(ctx, 0, 0, rx, ry, fx.t, facing, look.streaks, fx.max ? 26 : 16, fx.color, fx.alpha);
  }
  const style = { t: fx.t, style: fx.style ?? 'glow' };
  drawRushRing(ctx, 0, 0, rx, ry, spin, facing, heads, tail, fx.color, fx.alpha, layer, { ...style, blade: true });
  if (look.inner) {
    const [rx2, ry2] = [rx * look.inner, ry * look.inner];
    const lag = spin - facing * INNER_LAG;
    drawRushRing(ctx, 0, 0, rx2, ry2, lag, facing, heads, tail, fx.color, fx.alpha * 0.6, layer, style);
  }
  if (look.sparks && layer !== 'back') {
    drawRushSparks(ctx, 0, 0, rx, ry, spin, fx.t, facing, look.sparks, fx.color, fx.alpha);
  }
  ctx.restore();
}

/**
 * The shot (see vfx.drawShot) in the teacher's style, its head on the shot's position (the middle
 * of the hit area), at full size from the start.
 */
export function drawProjectile(ctx: Ctx, p: Projectile, owner: LoadedFighter, screenY: number): void {
  const size = p.special.size * (p.max ? 1.25 : 1);
  const y = screenY + Math.sin(p.t * 0.4) * 1.5;
  const dir = Math.sign(p.vx) || 1;
  drawShot(ctx, p.x, y, screenY + p.y, size, dir, p.t, p.special.color, p.max, owner.vfx ?? 'glow');
}
