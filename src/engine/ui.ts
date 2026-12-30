// Arcade-style interface pieces: portraits, notice boxes, buttons and keys.
import { inRect, type Point } from '../core/tap.ts';
import { sheetFrame } from '../core/animation.ts';
import { H, W } from '../core/config.ts';
import type { LoadedFighter, Picture, Portrayed } from '../content/loader.ts';
import kickUrl from '../assets/kick.png?url';
import punchUrl from '../assets/punch.png?url';
import { drawFighterSprite, drawText, litImage, textWidth, type TextFont, type TextOptions } from './render.ts';
import { keepPlaying, videoReady } from './video.ts';
import { fillScreen, sideRoom, view } from './view.ts';

type Ctx = CanvasRenderingContext2D;

interface Region {
  img: CanvasImageSource;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

// ---------- portraits ----------

const faces = new WeakMap<LoadedFighter, Region | null>();

/** The idle pose image: the idle frame in sheet.webp, or idle.png. */
function idleRegion(f: LoadedFighter): Region | null {
  if (f.sheet && f.sheetImage) {
    const img = f.sheetImage;
    const cw = img.width / f.sheet.cols;
    const ch = img.height / f.sheet.rows;
    const frame = sheetFrame(f.sheet, 'idle', 0).frame;
    return { img, sx: (frame % f.sheet.cols) * cw, sy: Math.floor(frame / f.sheet.cols) * ch, sw: cw, sh: ch };
  }
  const img = f.images.idle;
  return img ? { img, sx: 0, sy: 0, sw: img.width, sh: img.height } : null;
}

/** Square crop around the head, found from the non-transparent pixels of the idle pose. */
function faceRegion(f: LoadedFighter): Region | null {
  if (faces.has(f)) return faces.get(f)!;
  const r = idleRegion(f);
  let face: Region | null = null;
  if (r) {
    const w = Math.round(r.sw);
    const h = Math.round(r.sh);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    c.drawImage(r.img, r.sx, r.sy, r.sw, r.sh, 0, 0, w, h);
    const data = c.getImageData(0, 0, w, h).data;
    const solid = (x: number, y: number) => data[(y * w + x) * 4 + 3] > 40;
    let top = -1,
      bottom = -1;
    for (let y = 0; y < h && top < 0; y++)
      for (let x = 0; x < w; x++)
        if (solid(x, y)) {
          top = y;
          break;
        }
    for (let y = h - 1; y >= 0 && bottom < 0; y--)
      for (let x = 0; x < w; x++)
        if (solid(x, y)) {
          bottom = y;
          break;
        }
    if (top >= 0) {
      const side = (bottom - top) * 0.3;
      // the head's center: average of the columns with pixels in the top band
      let sum = 0,
        count = 0;
      for (let y = top; y < top + side * 0.6; y++)
        for (let x = 0; x < w; x++)
          if (solid(x, y)) {
            sum += x;
            count++;
          }
      const cx = count ? sum / count : w / 2;
      face = { img: r.img, sx: r.sx + cx - side / 2, sy: r.sy + top - side * 0.08, sw: side, sh: side };
    }
  }
  faces.set(f, face);
  return face;
}

export interface PortraitOptions {
  /** flips the portrait (the right one faces the center) */
  mirror?: boolean;
  pixelArt?: boolean;
  /** width of the gold frame; 0 = no frame */
  border?: number;
  borderColor?: string;
  /** only the image, without the colored background (for the part that pokes out of the frame) */
  imageOnly?: boolean;
  /** stage light over the art, like the fighters get (CSS rgba), and rim colors for each side of the screen */
  light?: { ambient: string; rim?: { left: string; right: string } };
}

/** Portrait: the full-body art (art.webp) cropped at hudFace; without it, the face cropped from the idle pose; without images, the placeholder figure. */
export function drawPortrait(
  ctx: Ctx,
  f: LoadedFighter | Portrayed,
  x: number,
  y: number,
  w: number,
  h: number,
  o: PortraitOptions = {},
): void {
  const { mirror = false, pixelArt = true, border = 2, borderColor = '#facc15', imageOnly = false } = o;
  ctx.save();
  if (!imageOnly) {
    ctx.fillStyle = f.colors.shirt;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x, y + h / 2, w, h / 2);
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }
  if (mirror) {
    ctx.translate(x * 2 + w, 0);
    ctx.scale(-1, 1);
  }
  ctx.imageSmoothingEnabled = !pixelArt;
  const art = f.hudFace ? f.portrait?.img : undefined;
  const teacher = 'id' in f ? f : null; // the car has only the art
  const face = art || !teacher ? null : faceRegion(teacher);
  if (art && f.hudFace) {
    // the face square fills the box width; the rest of the body continues around it
    // (the caller decides what to clip). hudFace is in art.webp pixels; the portrait may be art-sd.webp
    const k = f.portrait!.scale;
    const fx = f.hudFace.x * k;
    const fy = f.hudFace.y * k;
    const size = f.hudFace.size * k;
    const s = w / size;
    if (s * ctx.getTransform().a < 1) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    }
    const dw = art.width * s;
    const dh = art.height * s;
    const ax = x - fx * s;
    const ay = y + (h - w) * 0.2 - fy * s;
    if (o.light) {
      // a lit copy at the size shown on screen (rebuilt only when the light changes), of only the part
      // that can show: the box, a box width to each side and a box height above (drawSlantPortrait
      // shows the head over the frame and the body beside it). Lighting the whole art cost ~8× more.
      const vx0 = Math.max(ax, x - w);
      const vx1 = Math.min(ax + dw, x + 2 * w);
      const vy0 = Math.max(ay, y - h);
      const vy1 = Math.min(ay + dh, y + h);
      if (vx1 > vx0 && vy1 > vy0) {
        const m = ctx.getTransform();
        const px = Math.hypot(m.a, m.b);
        // mirrored: the image's left edge is on the screen's right
        const rim = o.light.rim && (mirror ? { left: o.light.rim.right, right: o.light.rim.left } : o.light.rim);
        const crop = { x: (vx0 - ax) / s, y: (vy0 - ay) / s, w: (vx1 - vx0) / s, h: (vy1 - vy0) / s };
        const cw = Math.max(1, Math.round((vx1 - vx0) * px));
        const ch = Math.max(1, Math.round((vy1 - vy0) * px));
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(litImage(art, crop, cw, ch, o.light.ambient, rim, px), vx0, vy0, vx1 - vx0, vy1 - vy0);
      }
    } else ctx.drawImage(art, ax, ay, dw, dh);
  } else if (face) {
    // crops the square to the box's aspect ratio, without stretching
    const sw = w >= h ? face.sw : face.sw * (w / h);
    const sh = w >= h ? face.sh * (h / w) : face.sh;
    ctx.drawImage(face.img, face.sx + (face.sw - sw) / 2, face.sy + (face.sh - sh) * 0.4, sw, sh, x, y, w, h);
  } else if (teacher) {
    // placeholder figure: shows from the chest up
    const k = (h / 30) * (80 / teacher.height);
    drawFighterSprite(ctx, teacher, 'idle', x + w / 2, y + 2 + 78 * (teacher.height / 80) * k, 1, { scale: k });
  }
  ctx.restore();
  if (border > 0) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = border;
    ctx.strokeRect(x, y, w, h);
  }
}

// ---------- slanted shapes (the "modern" look) ----------

/** Parallelogram: the box (x, y, w, h) with the top shifted `skew` to the right (negative: left). */
export function slantPath(ctx: Ctx, x: number, y: number, w: number, h: number, skew: number): void {
  ctx.beginPath();
  ctx.moveTo(x + Math.max(0, skew), y);
  ctx.lineTo(x + w + Math.min(0, skew), y);
  ctx.lineTo(x + w - Math.max(0, skew), y + h);
  ctx.lineTo(x - Math.min(0, skew), y + h);
  ctx.closePath();
}

/** how much the black shadows of the bars and plates turn */
const SHADOW_TILT = (1.5 * Math.PI) / 180;

/** The slanted shape slantPath traces, `g` bigger on every side (its slanted ends stay parallel). */
export function grownSlant(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  skew: number,
  g: number,
): void {
  slantPath(ctx, x - g, y - g, w + 2 * g, h + 2 * g, (skew * (h + 2 * g)) / h);
}

/** A black copy of the shape `path` traces, turned `tilt` around (cx, cy): a sleek shadow peeking out at the ends. */
export function tiltedShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  left: boolean,
  path: () => void,
  tilt = SHADOW_TILT,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(left ? tilt : -tilt);
  ctx.translate(-cx, -cy);
  path();
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();
}

/**
 * A shine sweeping across a plate: a slanted white strip, clipped to the plate's path (the current
 * path), for a w×h plate centered at the origin. `at`: frames since the first pass started.
 */
export function plateShine(ctx: Ctx, w: number, h: number, at: number): void {
  const pass = ((at % 150) / 40) * (w + 40) - w / 2 - 20;
  if (pass > w / 2 + 20) return;
  ctx.save();
  ctx.clip();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(pass, -h);
  ctx.lineTo(pass + 10, -h);
  ctx.lineTo(pass + 10 - h / 2, h);
  ctx.lineTo(pass - h / 2, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export interface SlantOptions {
  skew?: number;
  fill?: string | CanvasGradient;
  stroke?: string | null;
  lineWidth?: number;
  /** hard shadow offset downward, in pixels */
  drop?: number;
}

/** Filled parallelogram, with optional outline and hard shadow. */
export function drawSlant(ctx: Ctx, x: number, y: number, w: number, h: number, o: SlantOptions = {}): void {
  const { skew = h * 0.5, fill = 'rgba(10,10,14,0.88)', stroke = null, lineWidth = 1, drop = 0 } = o;
  ctx.save();
  if (drop) {
    slantPath(ctx, x + drop, y + drop, w, h, skew);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fill();
  }
  slantPath(ctx, x, y, w, h, skew);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Portrait clipped to a parallelogram, with outline.
 * popOut: the frame starts `popOut` pixels below the top of the box, and the head (art.webp with a
 * transparent background) pokes out over it; above the frame nothing clips (only the screen edge).
 * image: where to draw the portrait, if not in the box itself (larger, so the head leaves the screen
 * and the file's crop edge stays outside it).
 * fade: what pokes out of the frame melts away toward the screen's side and the bottom. For when the screen
 * edge isn't right there to cut it (TELA LARGA); `layer`: its auxiliary layer, one per portrait on screen.
 */
export function drawSlantPortrait(
  ctx: Ctx,
  f: LoadedFighter | Portrayed,
  x: number,
  y: number,
  w: number,
  h: number,
  skew: number,
  o: PortraitOptions & {
    stroke?: string;
    popOut?: number;
    image?: { x: number; y: number; w: number; h: number };
    fade?: { layer: number };
  } = {},
): void {
  const pop = o.popOut ?? 0;
  const img = o.image ?? { x, y, w, h };
  const lw = o.border ?? 1.5;
  const k = skew / h; // how far the side moves per pixel upward
  // the parallelogram's left edge at height yy (also valid extended upward)
  const leftAt = (yy: number) => x + Math.max(0, -skew) + (y + h - yy) * k;
  /** the frame shortened at the top: same box of width w, equal on both sides (one mirrors the other) */
  const band = (top: number, bottom: number) => slantPath(ctx, x, top, w, bottom - top, (bottom - top) * k);

  ctx.save();
  band(y + pop, y + h);
  ctx.clip();
  // the background covers the whole frame (the portrait may be offset from it)
  ctx.fillStyle = f.colors.shirt;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x, y + h / 2, w, h / 2);
  drawPortrait(ctx, f, img.x, img.y, img.w, img.h, { ...o, border: 0, imageOnly: true });
  ctx.restore();
  ctx.save();
  band(y + pop, y + h);
  ctx.strokeStyle = o.stroke ?? '#fff';
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.restore();
  if (pop <= 0) return;
  if (!o.fade) return drawPopOut(ctx);

  // on a layer of its own, aligned to the canvas's pixels, so the fade erases only the portrait
  const m = ctx.getTransform();
  const left = Math.floor(m.e + (Math.min(x, img.x) - img.w) * m.a);
  const topPx = Math.floor(m.f + (y - h) * m.d);
  const cw = Math.ceil((w + img.w * 2 + Math.abs(img.x - x)) * m.a) + 2;
  const ch = Math.ceil(h * 2 * m.d) + 2;
  const g = layerCanvas(portraitLayers, o.fade.layer, cw, ch);
  g.setTransform(m.a, 0, 0, m.d, m.e - left, m.f - topPx);
  g.save();
  drawPopOut(g);
  g.restore();
  g.globalCompositeOperation = 'destination-out';
  // sideways: whole at the frame, gone where the art is cut
  const outer = skew > 0 ? x + FADE_INSET : x + w - FADE_INSET;
  const cut = skew > 0 ? img.x - img.w : img.x + img.w * 2;
  const side = g.createLinearGradient(outer, 0, cut, 0);
  side.addColorStop(0, 'rgba(0,0,0,0)');
  side.addColorStop(0.5, 'rgba(0,0,0,0.45)');
  side.addColorStop(0.95, '#000');
  // and down, where the bottom of the frame cuts it
  const down = g.createLinearGradient(0, y + h - FADE_DOWN, 0, y + h - lw / 2);
  down.addColorStop(0, 'rgba(0,0,0,0)');
  down.addColorStop(1, '#000');
  for (const fill of [side, down]) {
    g.fillStyle = fill;
    g.fillRect(Math.min(x, img.x) - img.w, y - h, w + img.w * 2 + Math.abs(img.x - x), h * 2);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(g.canvas, 0, 0, cw, ch, left, topPx, cw, ch);
  ctx.restore();

  /** What pokes out of the frame: the head over its top and the art beside its outer side. */
  function drawPopOut(g: Ctx): void {
    // the head over the frame's top trim: on the screen-edge side nothing clips; on the inner
    // side, it goes only a little past the frame's corner (the rest of the art, like an instrument, doesn't invade the bar)
    const innerTop = skew > 0 ? leftAt(y + pop) + w - Math.abs(skew) + POP_INNER : leftAt(y + pop) - POP_INNER;
    g.save();
    g.beginPath();
    if (skew > 0) g.rect(img.x - img.w, y - 200, innerTop - (img.x - img.w), 200 + pop + lw);
    else g.rect(innerTop, y - 200, img.x + img.w * 2 - innerTop, 200 + pop + lw);
    g.clip();
    drawPortrait(g, f, img.x, img.y, img.w, img.h, { ...o, border: 0, imageOnly: true });
    g.restore();

    // on the outer side (between the frame's slanted side and the screen edge) nothing clips: the whole
    // portrait shows there, down to the bottom of the frame. The frame slants away from the screen edge:
    // top to the right = against the left edge.
    const outerLeft = skew > 0;
    const rightAt = (yy: number) => leftAt(yy) + w - Math.abs(skew);
    const top = y + pop + lw;
    // stops where the bottom trim starts: below that, the art would stick out beside the trim's end
    const bottom = y + h - lw / 2;
    const far = outerLeft ? img.x - img.w : img.x + img.w * 2;
    g.save();
    g.beginPath();
    // starts a little inward, over the side trim: the portrait covers the whole line
    // (otherwise the inner half of the trim shows over the face)
    const side = outerLeft ? (yy: number) => leftAt(yy) + lw : (yy: number) => rightAt(yy) - lw;
    g.moveTo(far, top);
    g.lineTo(side(top), top);
    g.lineTo(side(bottom), bottom);
    g.lineTo(far, bottom);
    g.closePath();
    g.clip();
    drawPortrait(g, f, img.x, img.y, img.w, img.h, { ...o, border: 0, imageOnly: true });
    g.restore();
  }
}

/** The fade of what pokes out: how far inside the frame's outer corner it starts, and its height at the bottom. */
const FADE_INSET = 6;
const FADE_DOWN = 14;
const portraitLayers: HTMLCanvasElement[] = [];

/** How far the head can go past the frame's inner corner, above it (game pixels). */
const POP_INNER = 10;

// ---------- full-body art (select screen) ----------

const silhouettes = new WeakMap<CanvasImageSource, Map<string, HTMLCanvasElement>>();

/** The art painted in a single color (for the colored shadow and the flash). Cached per image and color. */
function silhouette(img: Picture, color: string): HTMLCanvasElement {
  let byColor = silhouettes.get(img);
  if (!byColor) silhouettes.set(img, (byColor = new Map<string, HTMLCanvasElement>()));
  let c = byColor.get(color);
  if (!c) {
    c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    byColor.set(color, c);
  }
  return c;
}

const glows = new WeakMap<CanvasImageSource, Map<string, { c: HTMLCanvasElement; pad: number }>>();

/** The blurred silhouette (glow around the figure), built once per image and color. */
function glowOf(img: Picture, color: string): { c: HTMLCanvasElement; pad: number } {
  let byColor = glows.get(img);
  if (!byColor) glows.set(img, (byColor = new Map<string, { c: HTMLCanvasElement; pad: number }>()));
  let out = byColor.get(color);
  if (!out) {
    const pad = Math.round(img.height * 0.05);
    const c = document.createElement('canvas');
    c.width = img.width + pad * 2;
    c.height = img.height + pad * 2;
    const g = c.getContext('2d')!;
    const sil = silhouette(img, color);
    g.filter = `blur(${pad / 2}px)`;
    if (g.filter && g.filter !== 'none') {
      g.drawImage(sil, pad, pad);
    } else {
      // browser without filter: spreads copies around
      g.globalAlpha = 0.14;
      for (let r = pad / 3; r <= pad; r += pad / 3) {
        for (let a = 0; a < 12; a++) g.drawImage(sil, pad + Math.cos(a * 0.52) * r, pad + Math.sin(a * 0.52) * r);
      }
    }
    byColor.set(color, (out = { c, pad }));
  }
  return out;
}

const artLayers: HTMLCanvasElement[] = [];
const echoLayers: HTMLCanvasElement[] = [];

function layerCanvas(list: HTMLCanvasElement[], i: number, w: number, h: number): CanvasRenderingContext2D {
  const c = (list[i] ??= document.createElement('canvas'));
  if (c.width < w || c.height < h) {
    c.width = Math.max(c.width, w);
    c.height = Math.max(c.height, h);
  }
  const g = c.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.filter = 'none';
  g.clearRect(0, 0, c.width, c.height);
  return g;
}

export interface ArtOptions {
  /** flips the art (the right one faces the center) */
  mirror?: boolean;
  /** 0..1, transparency of the figure only (the shadow stays) */
  alpha?: number;
  /** color of the shadow behind the figure */
  echo?: string;
  /** shadow offset, in game pixels, behind the figure */
  echoOffset?: number;
  /** 0..1, strength of the blurred glow around the shadow */
  glow?: number;
  /** 0..1, position of the light band crossing the shadow; outside that, no band */
  sweep?: number;
  /** 0..1, white flash on top (on confirm) */
  flash?: number;
  /** optional: from which y the art fades out to the bottom edge (without it, no fade) */
  fadeFrom?: number;
  /** clock (frames) for the tube-TV shake; without it, the art stays steady */
  shake?: number;
  /** index of the auxiliary layer (one per side of the screen) */
  layer?: number;
}

const feet = new WeakMap<CanvasImageSource, number>();

/** How far down the image the figure's feet are, in its pixels: its lowest row that isn't empty (measured once). */
function feetOf(img: CanvasImageSource & { width: number; height: number }): number {
  const known = feet.get(img);
  if (known !== undefined) return known;
  // squeezed sideways: only which rows have something matters
  const w = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = img.height;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.drawImage(img, 0, 0, w, img.height);
  const { data } = c.getImageData(0, 0, w, img.height);
  let i = data.length - 1; // the last pixel's alpha
  while (i > 0 && data[i] <= 40) i -= 4;
  const rows = i > 0 ? Math.floor(i / (w * 4)) + 1 : img.height;
  feet.set(img, rows);
  return rows;
}

/**
 * art.webp: the teacher's large art, with the feet at `bottom` and `height` from the
 * top of the image down to them (empty space below the feet in the file doesn't lift the figure).
 * The figure stays still; the motion is in the colored shadow behind it.
 * With `shake`, it wobbles like a tube-TV picture. Returns false if the teacher has no art.
 */
export function drawArt(
  ctx: Ctx,
  f: Pick<Portrayed, 'images'>,
  cx: number,
  bottom: number,
  height: number,
  o: ArtOptions = {},
): boolean {
  const img = f.images.art;
  if (!img) return false;
  const {
    mirror = false,
    alpha = 1,
    echo,
    echoOffset = 6,
    glow = 0,
    sweep = -1,
    flash = 0,
    fadeFrom,
    shake,
    layer = 0,
  } = o;
  const h = height;
  const s = h / feetOf(img);
  const drawnH = img.height * s;
  const w = img.width * s;
  const glowPad = echo && glow > 0 ? glowOf(img, echo).pad * s : 0;
  const pad = Math.abs(echoOffset) + glowPad + 2;
  const left = Math.floor(cx - w / 2 - pad);
  const top = Math.floor(bottom - h - pad);
  const bw = Math.ceil(w + pad * 2);
  const bh = Math.ceil(h + pad * 2);

  // draws on separate layers, so the effects and gradient affect only the art. The layers are no
  // sharper than the art itself (its own pixels per game pixel): past that, they'd only cost time
  const full = ctx.getTransform().a;
  const k = Math.min(full, Math.max(1, 1 / s));
  const cw = Math.ceil(bw * k);
  const ch = Math.ceil(bh * k);
  const place = (g: CanvasRenderingContext2D): void => {
    g.setTransform(k, 0, 0, k, -left * k, -top * k);
    if (mirror) {
      g.translate(cx * 2, 0);
      g.scale(-1, 1);
    }
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
  };
  const x = cx - w / 2;
  const y = bottom - h;

  const g = layerCanvas(artLayers, layer, cw, ch);
  if (echo) {
    // shadow: blurred glow + offset silhouette + light band passing through it
    const e = layerCanvas(echoLayers, layer, cw, ch);
    place(e);
    if (glow > 0) {
      const gl = glowOf(img, echo);
      e.globalAlpha = Math.min(1, glow);
      e.drawImage(gl.c, x - echoOffset - gl.pad * s, y - 2 - gl.pad * s, gl.c.width * s, gl.c.height * s);
    }
    e.globalAlpha = 0.6;
    e.drawImage(silhouette(img, echo), x - echoOffset, y - 2, w, drawnH);
    e.globalAlpha = 1;
    if (sweep >= 0 && sweep <= 1) {
      const sx = x - w * 0.6 + sweep * w * 2.2;
      const band = e.createLinearGradient(sx - 30, y, sx + 30, y + 60);
      band.addColorStop(0, 'rgba(255,255,255,0)');
      band.addColorStop(0.5, 'rgba(255,255,255,0.55)');
      band.addColorStop(1, 'rgba(255,255,255,0)');
      e.globalCompositeOperation = 'source-atop';
      e.fillStyle = band;
      e.fillRect(x - w, y - h, w * 3, h * 3);
    }
    g.drawImage(e.canvas, 0, 0, cw, ch, 0, 0, cw, ch);
  }
  place(g);
  g.globalAlpha = alpha;
  g.drawImage(img, x, y, w, drawnH);
  g.globalAlpha = 1;
  if (flash > 0) {
    g.globalAlpha = Math.min(1, flash) * alpha;
    g.drawImage(silhouette(img, '#ffffff'), x, y, w, drawnH);
    g.globalAlpha = 1;
  }
  if (fadeFrom !== undefined) {
    g.setTransform(k, 0, 0, k, -left * k, -top * k);
    g.globalCompositeOperation = 'destination-in';
    const fade = g.createLinearGradient(0, fadeFrom, 0, bottom);
    fade.addColorStop(0, 'rgba(0,0,0,1)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fade;
    g.fillRect(left, top, bw, bh);
  }

  ctx.save();
  ctx.imageSmoothingEnabled = k < full;
  if (shake === undefined) ctx.drawImage(g.canvas, 0, 0, cw, ch, left, top, cw / k, ch / k);
  else drawShaken(ctx, g.canvas, cw, ch, left, top, k, shake, layer);
  ctx.restore();
  return true;
}

/** Fixed random: the same n always gives the same value between 0 and 1. */
function hash(n: number): number {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Tube-TV shake: the image is pasted in thin horizontal slices. They all wobble slightly
 * sideways, nonstop; every so often a sync "jolt" comes, which jerks the whole
 * image and drags a band of lines sideways.
 */
function drawShaken(
  ctx: Ctx,
  src: HTMLCanvasElement,
  cw: number,
  ch: number,
  left: number,
  top: number,
  k: number,
  t: number,
  seed: number,
): void {
  const PERIOD = 260; // ~4 s between jolts
  const local = t + seed * 130; // the two sides don't shake together
  const cycle = Math.floor(local / PERIOD);
  const burst = local % PERIOD < 6;
  const step = Math.floor(t / 2) + seed * 13;
  const bh = ch / k;
  const bandY = top + hash(cycle * 7 + step) * bh;
  const bandH = 4 + hash(step + 3) * 14;
  const amp = (hash(step + 9) - 0.5) * 4;
  const jolt = burst ? (hash(step + 5) - 0.5) * 1 : 0;
  const sl = Math.max(1, Math.round(k * 1.5)); // slice of ~1.5 game pixels
  for (let sy = 0; sy < ch; sy += sl) {
    const h = Math.min(sl, ch - sy);
    const gy = top + sy / k;
    let dx = Math.sin(t * 0.05 + gy * 0.03) * 0.12 + jolt;
    if (burst && gy > bandY && gy < bandY + bandH) dx += amp;
    ctx.drawImage(src, 0, sy, cw, h, left + dx, gy, cw / k, h / k);
  }
}

const sceneLayers: HTMLCanvasElement[] = [];

/**
 * Draws the whole screen (whatever `draw` paints) on a separate layer and pastes it with the tube-TV shake,
 * the same as the teachers' art. `seed` separates the rhythms of different layers.
 */
/**
 * `maxScale`: most canvas pixels per game pixel for the layer. A background has no more detail than
 * its picture (the stage videos are ~2-3.3 per game pixel), so drawing it at 4K only costs time;
 * below the screen's scale, the layer is scaled up smoothly. Text and UI keep the default (full).
 */
export function drawShakenScene(
  ctx: Ctx,
  t: number,
  seed: number,
  draw: (g: CanvasRenderingContext2D) => void,
  maxScale = Infinity,
): void {
  const full = ctx.getTransform().a;
  const k = Math.min(full, maxScale);
  const cw = Math.ceil(view.w * k);
  const ch = Math.ceil(H * k);
  const g = layerCanvas(sceneLayers, seed, cw, ch);
  // `draw` works in the centered area's coordinates, like the rest of the menus
  g.setTransform(k, 0, 0, k, sideRoom() * k, 0);
  draw(g);
  ctx.save();
  ctx.imageSmoothingEnabled = k < full;
  drawShaken(ctx, g.canvas, cw, ch, -sideRoom(), 0, k, t, seed + 2);
  ctx.restore();
}

/** most canvas pixels per game pixel for drawBlurredShadow: a blur has no detail to lose */
const BLUR_RES = 2;
let blurScratch: CanvasRenderingContext2D | null = null;

/**
 * The blurred shadow of a shape alone (like shadowBlur), drawn at no more than BLUR_RES canvas
 * pixels per game pixel and scaled up. shadowBlur at full resolution costs more the bigger the
 * screen (at 4K, the blur radius and the area both grow 8×); a blur looks the same either way.
 * `rect` bounds the shape in the current coordinates of `ctx`; `blur` is the shadowBlur value (canvas
 * pixels of `ctx`); `draw` paints the shape on `g`, in those same coordinates.
 * The current globalAlpha of `ctx` applies; the shape itself is not drawn.
 */
export function drawBlurredShadow(
  ctx: Ctx,
  rect: { x: number; y: number; w: number; h: number },
  color: string,
  blur: number,
  draw: (g: CanvasRenderingContext2D) => void,
): void {
  if (blur <= 0) return;
  const m = ctx.getTransform();
  // the rectangle's box in canvas pixels, grown by how far the blur reaches
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [px, py] of [
    [rect.x, rect.y],
    [rect.x + rect.w, rect.y],
    [rect.x, rect.y + rect.h],
    [rect.x + rect.w, rect.y + rect.h],
  ]) {
    xs.push(m.a * px + m.c * py + m.e);
    ys.push(m.b * px + m.d * py + m.f);
  }
  const reach = blur * 1.5 + 2;
  const bx = Math.floor(Math.min(...xs) - reach);
  const by = Math.floor(Math.min(...ys) - reach);
  const bw = Math.ceil(Math.max(...xs) + reach) - bx;
  const bh = Math.ceil(Math.max(...ys) + reach) - by;
  // the screen and the shaken layers have view.scale canvas pixels per game pixel
  const q = Math.min(1, BLUR_RES / view.scale);
  const cw = Math.max(1, Math.ceil(bw * q));
  const ch = Math.max(1, Math.ceil(bh * q));
  if (!blurScratch) blurScratch = document.createElement('canvas').getContext('2d')!;
  const g = blurScratch;
  if (g.canvas.width < cw || g.canvas.height < ch) {
    g.canvas.width = Math.max(g.canvas.width, cw);
    g.canvas.height = Math.max(g.canvas.height, ch);
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.clearRect(0, 0, cw, ch);
  // the shape lands OFF to the left of the canvas; only its shadow (shifted back by OFF) shows
  const OFF = cw + 50;
  g.setTransform(q, 0, 0, q, -bx * q - OFF, -by * q);
  g.transform(m.a, m.b, m.c, m.d, m.e, m.f);
  g.shadowColor = color;
  g.shadowBlur = blur * q;
  g.shadowOffsetX = OFF;
  g.shadowOffsetY = 0;
  g.save();
  draw(g);
  g.restore();
  g.shadowColor = 'transparent';
  g.shadowBlur = 0;
  g.shadowOffsetX = 0;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(g.canvas, 0, 0, cw, ch, bx, by, bw, bh);
  ctx.restore();
}

/** Full-width horizontal band with colored trims above and below (announcer banners), `width` game pixels across from `x`. */
export function drawBand(
  ctx: Ctx,
  y: number,
  h: number,
  o: { color?: string; alpha?: number; reveal?: number; x?: number; width?: number } = {},
): void {
  const { color = '#facc15', alpha = 0.72, reveal = 1, x = 0, width = W } = o;
  const hh = (h / 2) * reveal;
  ctx.save();
  const g = ctx.createLinearGradient(x, 0, x + width, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.18, `rgba(0,0,0,${alpha})`);
  g.addColorStop(0.82, `rgba(0,0,0,${alpha})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y - hh, width, hh * 2);
  const line = ctx.createLinearGradient(x, 0, x + width, 0);
  line.addColorStop(0, 'rgba(0,0,0,0)');
  line.addColorStop(0.25, color);
  line.addColorStop(0.75, color);
  line.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = line;
  ctx.fillRect(x, y - hh - 1.5, width, 1.5);
  ctx.fillRect(x, y + hh, width, 1.5);
  ctx.restore();
}

/**
 * Menu background video, covering the whole screen, with a dark veil on top so text reads well,
 * plus effects: neon color, rising particles, a light band every so often and dark edges.
 * Plays while some screen draws it; when nobody draws it for a moment (the fight), it pauses itself.
 * t: clock in frames, to drive the effects.
 */
export function drawMenuVideo(
  ctx: Ctx,
  video: HTMLVideoElement | null,
  o: { alpha?: number; veil?: number; t?: number; zoom?: number; particles?: number } = {},
): void {
  if (!video) return;
  // zoom > 1 magnifies the image around the top center (the sky); the veil and tint still cover the whole screen
  const { alpha = 1, veil = 0.5, t = 0, zoom = 1, particles = 36 } = o;
  keepPlaying(video);
  if (!videoReady(video) || alpha <= 0) return;
  const cover = Math.max(view.w / video.videoWidth, H / video.videoHeight);
  const s = cover * zoom;
  const w = video.videoWidth * s;
  const h = video.videoHeight * s;
  // the unzoomed top edge, scaled about y = 0 so the top of the image stays pinned
  const top = ((H - video.videoHeight * cover) / 2) * zoom;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(video, (W - w) / 2, top, w, h);
  ctx.fillStyle = `rgba(7,4,10,${veil})`;
  fillScreen(ctx);

  // color: pink on top, blue at the bottom, blended over the image
  ctx.globalCompositeOperation = 'soft-light';
  const tint = ctx.createLinearGradient(0, 0, 0, H);
  tint.addColorStop(0, 'rgba(236,72,153,0.55)');
  tint.addColorStop(1, 'rgba(56,189,248,0.45)');
  ctx.fillStyle = tint;
  fillScreen(ctx);

  // additive light: slowly rising particles and a band crossing the screen every ~7 s
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < particles; i++) {
    const speed = 0.12 + hash(i * 3.1) * 0.25;
    const y = H + 10 - ((t * speed + hash(i * 7.7) * (H + 20)) % (H + 20));
    const x = hash(i * 1.3) * view.w - sideRoom() + Math.sin(t * 0.01 + i) * 8;
    const r = 0.6 + hash(i * 5.9) * 1.2;
    const twinkle = 0.5 + 0.5 * Math.sin(t * 0.05 + i * 2);
    ctx.fillStyle = i % 3 === 0 ? `rgba(56,189,248,${0.5 * twinkle})` : `rgba(244,114,182,${0.5 * twinkle})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const sweep = (t % 420) / 140; // 0..1 passing; then rests
  if (sweep < 1) {
    const sx = -sideRoom() - 120 + sweep * (view.w + 240);
    const band = ctx.createLinearGradient(sx - 60, 0, sx + 60, 0);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.5, 'rgba(255,240,250,0.07)');
    band.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = band;
    ctx.setTransform(ctx.getTransform().skewXSelf(-20));
    ctx.fillRect(sx - 60 + H * 0.18, 0, 120, H);
  }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha;
  // dark edges
  const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, view.w * 0.62);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.65)');
  ctx.fillStyle = vig;
  fillScreen(ctx);
  // darker at the bottom, where the control hints sit
  const g = ctx.createLinearGradient(0, H - 80, 0, H);
  g.addColorStop(0, 'rgba(7,4,10,0)');
  g.addColorStop(1, 'rgba(7,4,10,0.7)');
  ctx.fillStyle = g;
  ctx.fillRect(-sideRoom(), H - 80, view.w, 80);
  ctx.restore();
}

/** Thin diagonal stripes scrolling slowly (menu background). */
export function drawSpeedLines(ctx: Ctx, t: number, color = 'rgba(255,255,255,0.035)', gap = 14): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = gap * 0.35;
  const off = (t * 0.4) % gap;
  ctx.beginPath();
  for (let x = -H - gap; x < W + gap; x += gap) {
    ctx.moveTo(x + off, H);
    ctx.lineTo(x + off + H, 0);
  }
  ctx.stroke();
  ctx.restore();
}

// ---------- boxes, buttons and keys ----------

/** Dark panel, with the top-left corner cut and an optional title on a tab. */
export function drawPanel(ctx: Ctx, x: number, y: number, w: number, h: number, alpha = 0.85, title?: string): void {
  const cut = Math.min(8, h / 3);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
  ctx.fillStyle = `rgba(8,8,12,${alpha})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  if (title) {
    const tw = textWidth(ctx, title, 6) + 16;
    drawSlant(ctx, x + 10, y - 5, tw, 10, { skew: 4, fill: '#facc15' });
    drawText(ctx, title, x + 10 + tw / 2, y + 0.5, { size: 6, color: '#111', shadow: false });
  }
}

// ---------- punch and kick icons ----------

/**
 * The game talks about buttons with two pixel-art icons (a fist and a boot, each on a purple tile)
 * instead of key or gamepad names: the same on keyboard, gamepad and touch.
 */
export type ButtonIcon = 'punch' | 'kick';
const ICON_URLS: Record<ButtonIcon, string> = { punch: punchUrl, kick: kickUrl };
const iconImages: Partial<Record<ButtonIcon, HTMLImageElement>> = {};

/** The icon, loaded on first use (the screen redraws every frame, so it appears as soon as it arrives). */
function iconImage(kind: ButtonIcon): HTMLImageElement | null {
  let img = iconImages[kind];
  if (!img) {
    img = new Image();
    img.src = ICON_URLS[kind];
    iconImages[kind] = img;
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/** Starts loading the icons (main.ts calls it at startup, so the first hint already has them). */
export function preloadButtonIcons(): void {
  iconImage('punch');
  iconImage('kick');
}

/** The icon with its left edge at x, centered on y. Returns the width. */
export function drawButtonIcon(ctx: Ctx, kind: ButtonIcon, x: number, y: number, size = 9): number {
  const img = iconImage(kind);
  if (img) {
    // The 64px art shrinks to a few dozen screen pixels: smoothing keeps it from breaking up.
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, x, y - size / 2, size, size);
    ctx.restore();
  }
  return size;
}

/** Icon size in rich text, relative to the text size: the tiles are detailed, so they sit well above the letters. */
const ICON_SCALE = 2.2;
const ICON_TOKENS: Record<string, ButtonIcon> = { '{P}': 'punch', '{K}': 'kick' };
/** Arrow characters, drawn as shapes (the pixel fonts don't have them): the angle of each, in eighths of a turn. */
const ARROWS: Record<string, number> = { '→': 0, '↘': 1, '↓': 2, '↙': 3, '←': 4, '↖': 5, '↑': 6, '↗': 7 };
const TRIANGLES: Record<string, number> = { '▶': 0, '▼': 2, '◀': 4, '▲': 6 };
/** PlayStation face buttons, drawn as outlines in their usual colors. */
const PS_SHAPES: Record<string, string> = { '✕': '#7dd3fc', '○': '#fca5a5', '□': '#f9a8d4', '△': '#86efac' };
const TOKEN = /(\{[PK]\}|[→↘↓↙←↖↑↗▶▼◀▲✕○□△])/;

/** ✕ ○ □ △ centered at (x, y). */
function drawPsShape(ctx: Ctx, shape: string, x: number, y: number, size: number): void {
  const r = size / 2;
  ctx.save();
  ctx.strokeStyle = PS_SHAPES[shape];
  ctx.lineWidth = Math.max(1, size * 0.16);
  ctx.beginPath();
  if (shape === '✕') {
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
  } else if (shape === '○') ctx.arc(x, y, r, 0, Math.PI * 2);
  else if (shape === '□') ctx.rect(x - r, y - r, size, size);
  else {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y + r * 0.8);
    ctx.lineTo(x - r, y + r * 0.8);
    ctx.closePath();
  }
  ctx.stroke();
  ctx.restore();
}

/** An arrow (or a triangle) pointing at `eighths` × 45°, centered at (x, y). */
function drawArrow(ctx: Ctx, x: number, y: number, size: number, eighths: number, color: string, head: boolean): void {
  const r = size / 2;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((eighths * Math.PI) / 4);
  ctx.beginPath();
  if (head) {
    // a plain triangle (◀ ▶ ▲ ▼)
    ctx.moveTo(r * 0.8, 0);
    ctx.lineTo(-r * 0.6, -r * 0.75);
    ctx.lineTo(-r * 0.6, r * 0.75);
  } else {
    // shaft and head
    const t = Math.max(0.9, size * 0.14);
    ctx.moveTo(r, 0);
    ctx.lineTo(r * 0.1, -r * 0.8);
    ctx.lineTo(r * 0.1, -t);
    ctx.lineTo(-r, -t);
    ctx.lineTo(-r, t);
    ctx.lineTo(r * 0.1, t);
    ctx.lineTo(r * 0.1, r * 0.8);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

/** The pieces of a drawRichText line (text, icons, arrows) and the width of each. */
function richParts(ctx: Ctx, text: string, size: number, font: TextFont): { p: string; w: number }[] {
  const icon = Math.round(size * ICON_SCALE);
  const arrow = Math.round(size * 1.15);
  return text
    .split(TOKEN)
    .filter(Boolean)
    .map(p => ({
      p,
      w: ICON_TOKENS[p]
        ? icon
        : p in ARROWS || p in TRIANGLES || p in PS_SHAPES
          ? arrow
          : textWidth(ctx, p, size, font),
    }));
}

/** The width drawRichText would take. */
export function richTextWidth(ctx: Ctx, text: string, size = 7, font: TextFont = 'body'): number {
  return richParts(ctx, text, size, font).reduce((sum, p) => sum + p.w, 0);
}

/**
 * A line of text with button icons and arrows in it: "{P}" is the punch icon, "{K}" the kick one,
 * and the arrows (← ↘ ▲ ◀...) and the PlayStation buttons (✕ ○ □ △) are drawn as shapes, e.g. "↑ ↓ escolhe · {P} confirma · {K} volta".
 * Defaults to the small body font. Returns the width.
 */
export function drawRichText(ctx: Ctx, text: string, x: number, y: number, o: TextOptions = {}): number {
  const size = o.size ?? 7;
  const font = o.font ?? 'body';
  const icon = Math.round(size * ICON_SCALE);
  const arrow = Math.round(size * 1.15);
  const color = typeof o.color === 'string' ? o.color : '#fff';
  const parts = richParts(ctx, text, size, font);
  const total = parts.reduce((sum, p) => sum + p.w, 0);
  let cx = o.align === 'left' ? x : o.align === 'right' ? x - total : x - total / 2;
  for (const { p, w } of parts) {
    if (ICON_TOKENS[p]) drawButtonIcon(ctx, ICON_TOKENS[p], cx, y, icon);
    else if (p in ARROWS) drawArrow(ctx, cx + w / 2, y, arrow * 0.85, ARROWS[p], color, false);
    else if (p in TRIANGLES) drawArrow(ctx, cx + w / 2, y, arrow * 0.7, TRIANGLES[p], color, true);
    else if (p in PS_SHAPES) drawPsShape(ctx, p, cx + w / 2, y - 0.5, arrow * 0.6);
    else drawText(ctx, p, cx, y, { ...o, size, font, align: 'left' });
    cx += w;
  }
  return total;
}

/** Width drawKey takes for the label. */
export function keyWidth(ctx: Ctx, label: string, font: TextFont = 'body'): number {
  return Math.max(9, richTextWidth(ctx, label, font === 'body' ? 7 : 5, font) + 6);
}

/** Key (e.g. [WASD]). Returns the width, to place the text beside it. */
export function drawKey(ctx: Ctx, label: string, x: number, y: number, font: TextFont = 'body'): number {
  const size = font === 'body' ? 7 : 5;
  const w = keyWidth(ctx, label, font);
  ctx.save();
  ctx.fillStyle = '#0a0a0a';
  ctx.beginPath();
  ctx.roundRect(x, y - 4, w, 10, 2);
  ctx.fill();
  ctx.fillStyle = '#3f3f46';
  ctx.beginPath();
  ctx.roundRect(x, y - 5, w, 9, 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x + 1.5, y - 4.5, w - 3, 1);
  ctx.restore();
  drawRichText(ctx, label, x + w / 2, y - 0.5, { size, color: '#fafafa', shadow: false, font });
  return w;
}

// ---------- menu identity (title, options, pause) ----------

/** Menu title: yellow, with the solid black drop shadow drawText gives it. */
export function drawMenuTitle(ctx: Ctx, text: string, y: number, size = 14): void {
  drawText(ctx, text, W / 2, y, { size, color: '#facc15' });
}

/** VOLTAR in the screen's top left corner, for touch (keys and gamepads have a button for it). */
const touchBack = () => ({ x: 10 - sideRoom(), y: 9, w: 62, h: 17 });

export function drawTouchBack(ctx: Ctx): void {
  const { x, y, w, h } = touchBack();
  drawSlant(ctx, x, y, w, h, { skew: 5, fill: 'rgba(10,10,18,0.85)', stroke: 'rgba(255,255,255,0.45)', drop: 2 });
  drawText(ctx, '◀ VOLTAR', x + w / 2, y + h / 2 + 0.5, { size: 6, color: '#e4e4e7', shadow: false });
}

/** Did this tap land on VOLTAR (or close to it)? */
export const touchedBack = (tap: Point | null): boolean => !!tap && inRect(tap, touchBack(), 10);

export interface MenuCardOptions {
  w?: number;
  h?: number;
  /** player tag on the selected card (default 1P) */
  tag?: string;
  /** frame and tag color (default 1P red) */
  color?: string;
  /** where the tag goes: above the card (default) or on the left (vertical lists) */
  tagSide?: 'top' | 'left';
}

/**
 * Menu item styled like the fighter-select cards: dark slanted card; the selected one
 * lights up, with a pulsing frame and the player tag floating.
 */
export function drawMenuCard(
  ctx: Ctx,
  label: string,
  cx: number,
  cy: number,
  selected: boolean,
  t: number,
  o: MenuCardOptions = {},
): void {
  const { w = 92, h = 20, tag = '1P', color = '#ef4444', tagSide = 'top' } = o;
  const skew = 8;
  const x = cx - w / 2;
  const y = cy - h / 2;
  slantPath(ctx, x, y, w, h, skew);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, selected ? 'rgba(70,24,34,0.95)' : 'rgba(40,40,58,0.9)');
  g.addColorStop(1, 'rgba(10,10,18,0.95)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = selected ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  ctx.stroke();
  drawText(ctx, label, cx, cy + 0.5, { size: 7, color: selected ? '#fff' : '#a1a1aa', shadow: selected });
  if (!selected) return;
  const pulse = (Math.sin(t * 0.25) + 1) * 0.8;
  ctx.save();
  slantPath(ctx, x - 2 - pulse, y - 2 - pulse, w + 4 + pulse * 2, h + 4 + pulse * 2, skew);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  const bob = Math.sin(t * 0.15);
  const tx = tagSide === 'top' ? cx : x - 14 + bob;
  const ty = tagSide === 'top' ? y - 8 + bob : cy;
  drawSlant(ctx, tx - 12, ty - 5, 24, 10, { skew: 3, fill: color, drop: 1 });
  drawText(ctx, tag, tx, ty, { size: 5, color: '#fff', shadow: false });
}

/** Slant of the menu frames, like the select screen's. */
export const FRAME_SKEW = 12;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** How far the menu frames' hard shadow is turned (radians), like the fight's life bars'. */
const FRAME_SHADOW_TILT = (1.5 * Math.PI) / 180;

/** Slanted frame: hard black shadow and background (the outlines go on top, with drawFrameEdges). */
export function drawFrameBack(ctx: Ctx, b: Box): void {
  // the shadow, offset down and right, turned a little around the frame's center
  ctx.save();
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  ctx.translate(cx, cy);
  ctx.rotate(FRAME_SHADOW_TILT);
  ctx.translate(-cx, -cy);
  drawSlant(ctx, b.x + 5, b.y + 5, b.w, b.h, { skew: FRAME_SKEW, fill: '#000' });
  ctx.restore();
  drawSlant(ctx, b.x, b.y, b.w, b.h, { skew: FRAME_SKEW, fill: 'rgba(10,10,14,0.96)' });
}

/**
 * Inside a menu frame (options, the fight's pause): the highlight band at height `hy` (eased toward
 * the selected row by the caller) with the yellow trim on the slanted edge, thin lines between the
 * rows at `rows` (heights) and, with `lastApart`, a brighter one above the last row (VOLTAR, SAIR).
 */
export function drawMenuRows(ctx: Ctx, b: Box, hy: number, rows: number[], pitch: number, lastApart: boolean): void {
  ctx.save();
  slantPath(ctx, b.x + 1, b.y + 1, b.w - 2, b.h - 2, FRAME_SKEW);
  ctx.clip();
  const g = ctx.createLinearGradient(b.x, 0, b.x + b.w, 0);
  g.addColorStop(0, 'rgba(250,204,21,0.18)');
  g.addColorStop(1, 'rgba(250,204,21,0.02)');
  ctx.fillStyle = g;
  ctx.fillRect(b.x, hy - 9, b.w, 18);
  // yellow trim in front, following the slanted edge
  const edge = b.x + 1 + ((b.y + b.h - hy) * FRAME_SKEW) / b.h;
  drawSlant(ctx, edge - (9 * FRAME_SKEW) / b.h, hy - 9, 2.5, 18, { skew: (18 * FRAME_SKEW) / b.h, fill: '#facc15' });
  const plain = lastApart ? rows.length - 1 : rows.length;
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let i = 1; i < plain; i++) ctx.fillRect(b.x, rows[i] - pitch / 2, b.w, 1);
  if (lastApart) {
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(b.x, rows[rows.length - 1] - 13, b.w, 1);
  }
  ctx.restore();
}

/**
 * ◀ value ▶: one option of a list shown at a time, `w` wide from `x` (← → step through it); each
 * arrow dims at its end of the list (`first`, `last`).
 */
export function drawPicker(
  ctx: Ctx,
  x: number,
  w: number,
  y: number,
  label: string,
  first: boolean,
  last: boolean,
  selected: boolean,
): void {
  const h = 12;
  ctx.fillStyle = '#000';
  ctx.fillRect(x + 2, y - h / 2 + 2, w, h);
  ctx.fillStyle = '#18181b';
  ctx.fillRect(x, y - h / 2, w, h);
  ctx.strokeStyle = selected ? 'rgba(250,204,21,0.6)' : 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
  const arrow = (on: boolean) => (on ? (selected ? '#facc15' : '#a1a1aa') : 'rgba(255,255,255,0.15)');
  drawText(ctx, '◀', x + 8, y + 0.5, { size: 6, font: 'body', color: arrow(!first), shadow: false });
  drawText(ctx, '▶', x + w - 8, y + 0.5, { size: 6, font: 'body', color: arrow(!last), shadow: false });
  drawText(ctx, label, x + w / 2, y + 0.5, { size: 6, color: selected ? '#facc15' : '#e4e4e7', shadow: false });
}

/** Selector of two (or more) options side by side, `w` wide from `x`; the active one is lit. */
export function drawSegments(
  ctx: Ctx,
  x: number,
  w: number,
  y: number,
  labels: string[],
  active: number,
  selected: boolean,
): void {
  const h = 12;
  const sw = w / labels.length;
  ctx.fillStyle = '#000';
  ctx.fillRect(x + 2, y - h / 2 + 2, w, h);
  ctx.fillStyle = '#18181b';
  ctx.fillRect(x, y - h / 2, w, h);
  ctx.strokeStyle = selected ? 'rgba(250,204,21,0.6)' : 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y - h / 2 + 0.5, w - 1, h - 1);
  labels.forEach((label, i) => {
    const on = i === active;
    const sx = x + i * sw;
    if (on) {
      ctx.fillStyle = selected ? '#facc15' : '#e4e4e7';
      ctx.fillRect(sx + 1, y - h / 2 + 1, sw - 2, h - 2);
    }
    drawText(ctx, label, sx + sw / 2, y + 0.5, { size: 6, color: on ? '#111' : '#71717a', shadow: false });
  });
}

/** Frame outlines: thick black border outside, light trim inside and the yellow top. */
export function drawFrameEdges(ctx: Ctx, b: Box): void {
  ctx.save();
  ctx.lineJoin = 'miter';
  slantPath(ctx, b.x, b.y, b.w, b.h, FRAME_SKEW);
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 3;
  ctx.stroke();
  const k = FRAME_SKEW / b.h;
  slantPath(ctx, b.x + 2.5 + 2.5 * k, b.y + 2.5, b.w - 5 - 5 * k, b.h - 5, FRAME_SKEW - 5 * k);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  // yellow top: as wide as the black border's outer edge, its ends slanted like the frame's sides
  const t = 2;
  const half = 1.5; // half the black border, which sticks out past the sides
  const left = b.x + FRAME_SKEW + k - half; // where the left side crosses the yellow's top (b.y - 1)
  const right = b.x + b.w + k + half;
  drawSlant(ctx, left - t * k, b.y - 1, right - left + t * k, t, { skew: t * k, fill: '#facc15' });
}
