// Stage. It's wider than the screen: the camera follows the fighters and the background scrolls sideways.
// With background.mp4, uses the video (looping); otherwise background.png/.jpg. With neither, draws a rehearsal room
// with the stage.json colors: brick wall, acoustic foam, neon sign,
// amplifiers, drum kit, plank floor and colored spotlights.
import { FLOOR, H, W } from '../core/config.ts';
import { view } from './view.ts';
import type { LoadedStage } from '../content/loader.ts';
import { keepPlaying, videoReady } from './video.ts';

type Ctx = CanvasRenderingContext2D;

const BEAMS = ['#ff4fd8', '#4dd8ff', '#ffd43b', '#4dd8ff', '#ff4fd8'];
/** The back wall moves slower than the floor (parallax), giving depth. */
const WALL_PARALLAX = 0.6;

/** where the wall meets the floor */
const HORIZON = FLOOR - 34;

// `screenW` in this file: how many game pixels wide the picture is (W, or more in a wide fight: view.w)

/** How far the camera moves (0 = stage the size of the screen, or narrower). */
export const cameraRange = (stage: LoadedStage, screenW = W) => Math.max(0, stage.width - screenW);

/** Camera position that puts stage point x in the middle of the screen; a stage narrower than the screen stays centered. */
export function cameraFor(stage: LoadedStage, x: number, screenW = W): number {
  if (stage.width < screenW) return Math.round((stage.width - screenW) / 2);
  return Math.min(cameraRange(stage, screenW), Math.max(0, x - screenW / 2));
}

const wallWidth = (stage: LoadedStage, screenW: number) => screenW + cameraRange(stage, screenW) * WALL_PARALLAX;

/** Spotlights spread across the whole wall, one every ~96 px. */
function lightsX(w: number): number[] {
  const n = Math.max(5, Math.round(w / 96));
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) * w) / n));
}

/*
 * The fighters are lit like the room in the background, in two parts:
 * - the rim: a thin glowing edge in the color of the room's light sources (its brightest spots:
 *   lamps, neon), at full saturation, so a neon club paints their outlines;
 * - the ambient: the room's average color and brightness multiplied over the whole figure. A bright,
 *   naturally lit room averages to a mild gray, so the fighters keep their colors like the people
 *   drawn in it; a dark, saturated one (neon, firelight) darkens and tints them.
 * Both are measured once per stage from the picture above the floor, in 32 vertical strips, and
 * follow the camera. stage.json's "light" replaces the measured colors.
 */
/** the background is measured in this many vertical strips (and rows, shrunk to 32×18) */
const LIGHT_COLS = 32;
const LIGHT_ROWS = 18;
/**
 * only this top part of the picture is measured: below it is the floor (a lit surface, not a light
 * source: a bright wooden floor would otherwise tint the fighters the color of the planks)
 */
const LIGHT_ABOVE_FLOOR = 0.75;
/** the ambient skips the rows above this part of the picture (the hidden ceiling, behind the life bars) */
const AMBIENT_FROM = 0.25;
/** each strip's rim color is the average of its brightest pixels: this many */
const LIGHT_BRIGHTEST = 4;
/** colors are averaged with this many neighbors on each side, so the light changes smoothly */
const RIM_BLUR = 2;
const AMBIENT_BLUR = 4;
/** how much of the room's saturation the ambient takes (1 = all of it) */
const AMBIENT_TINT = 0.6;
/**
 * the ambient's brightness from the room's average brightness (0 to 1): AMBIENT_BASE + this × it,
 * kept between AMBIENT_DARKEST and 1 (a bright room doesn't darken the fighters at all)
 */
const AMBIENT_GAIN = 1.5;
const AMBIENT_BASE = 0.55;
const AMBIENT_DARKEST = 0.7;
/** with stage.json's "light", how strongly its color tints the fighters (0 = none, 1 = fully) */
const FIXED_STRENGTH = 0.5;

type RGB = [number, number, number];
/**
 * A stage's measured light: per strip, the rim color and the ambient (multiplied in: 255 = no
 * change), and where the picture was last drawn on screen (left edge and width).
 */
interface StageLight {
  rim: RGB[];
  ambient: RGB[];
  x: number;
  w: number;
}
const lights = new WeakMap<LoadedStage, StageLight>();
let probe: CanvasRenderingContext2D | null = null;

const luma = (c: RGB) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
/** Full brightness, keeping only the hue and saturation: a light's color, not its strength. */
const fullBright = (c: RGB): RGB => {
  const max = Math.max(...c, 1);
  return c.map(v => (v * 255) / max) as RGB;
};
const average = (list: RGB[]): RGB => [0, 1, 2].map(c => list.reduce((sum, p) => sum + p[c], 0) / list.length) as RGB;
/** Each strip averaged with `blur` neighbors on each side. */
function smooth(cols: RGB[], blur: number): RGB[] {
  return cols.map((_, i) => average(cols.slice(Math.max(0, i - blur), Math.min(cols.length, i + blur + 1))));
}

/** Measures the rim and ambient light of each vertical strip of the picture (see the top of this section). */
function measureLight(img: CanvasImageSource, iw: number, ih: number): Pick<StageLight, 'rim' | 'ambient'> {
  if (!probe) {
    const c = document.createElement('canvas');
    c.width = LIGHT_COLS;
    c.height = LIGHT_ROWS;
    probe = c.getContext('2d', { willReadFrequently: true })!;
  }
  probe.drawImage(img, 0, 0, iw, ih * LIGHT_ABOVE_FLOOR, 0, 0, LIGHT_COLS, LIGHT_ROWS);
  const d = probe.getImageData(0, 0, LIGHT_COLS, LIGHT_ROWS).data;
  const firstAmbientRow = Math.round((AMBIENT_FROM / LIGHT_ABOVE_FLOOR) * LIGHT_ROWS);
  const brightest: RGB[] = [];
  const means: RGB[] = [];
  for (let i = 0; i < LIGHT_COLS; i++) {
    const column: RGB[] = [];
    for (let j = 0; j < LIGHT_ROWS; j++) {
      const n = (j * LIGHT_COLS + i) * 4;
      column.push([d[n], d[n + 1], d[n + 2]]);
    }
    means.push(average(column.slice(firstAmbientRow)));
    brightest.push(average([...column].sort((a, b) => luma(b) - luma(a)).slice(0, LIGHT_BRIGHTEST)));
  }
  // one brightness for the whole room (so walking past a white board doesn't flicker the fighters)
  const roomLuma = luma(average(means)) / 255;
  const bright = Math.min(1, Math.max(AMBIENT_DARKEST, AMBIENT_BASE + AMBIENT_GAIN * roomLuma));
  const ambient = smooth(means, AMBIENT_BLUR).map(m => {
    const max = Math.max(...m, 1);
    const tint = Math.min(1, ((max - Math.min(...m)) / max) * AMBIENT_TINT);
    return fullBright(m).map(v => bright * (255 * (1 - tint) + v * tint)) as RGB;
  });
  return { rim: smooth(brightest, RIM_BLUR).map(fullBright), ambient };
}

/** The light from stage.json's "light": one color everywhere, or several spread left to right. */
function fixedLight(light: string | string[]): Pick<StageLight, 'rim' | 'ambient'> {
  const list = (Array.isArray(light) ? light : [light]).map(
    hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as RGB,
  );
  const rim = Array.from({ length: LIGHT_COLS }, (_, i) => {
    const u = list.length > 1 ? (i / (LIGHT_COLS - 1)) * (list.length - 1) : 0;
    const a = list[Math.floor(u)];
    const b = list[Math.min(list.length - 1, Math.floor(u) + 1)];
    const k = u - Math.floor(u);
    return fullBright([0, 1, 2].map(c => a[c] * (1 - k) + b[c] * k) as RGB);
  });
  const ambient = rim.map(c => c.map(v => 255 * (1 - FIXED_STRENGTH) + v * FIXED_STRENGTH) as RGB);
  return { rim, ambient };
}

/**
 * Keeps where the background picture sits on screen this frame; its light comes from the stage's
 * "light" or is measured only once, from the first picture drawn (for a video, its first frame).
 */
function noteLight(stage: LoadedStage, img: CanvasImageSource, iw: number, ih: number, x: number, w: number): void {
  let l = lights.get(stage);
  if (!l) lights.set(stage, (l = { ...(stage.light ? fixedLight(stage.light) : measureLight(img, iw, ih)), x, w }));
  l.x = x;
  l.w = w;
}

/**
 * The room's ambient light right behind screen position x (CSS rgba, multiplied over a fighter
 * standing there so it blends with the room); follows the camera. Undefined until the stage is drawn.
 */
export function stageLightAt(stage: LoadedStage, x: number, step = 1): string | undefined {
  const c = sampleLight(stage, 'ambient', x, step);
  return c && `rgba(${c.join(',')},1)`;
}

/** how far to each side of the fighter the rim light's colors are read, in game pixels */
const RIM_REACH = 60;

/**
 * Colors for the rim light on each side of a fighter at screen position x (opaque CSS rgb): the
 * room's light sources a little to their left and right. Undefined until the stage is drawn.
 */
export function stageRimAt(stage: LoadedStage, x: number, step = 1): { left: string; right: string } | undefined {
  const l = sampleLight(stage, 'rim', x - RIM_REACH, step);
  const r = sampleLight(stage, 'rim', x + RIM_REACH, step);
  return l && r ? { left: `rgb(${l.join(',')})`, right: `rgb(${r.join(',')})` } : undefined;
}

/** The color of the room's light sources at screen position x (opaque CSS rgb), e.g. for HUD edges. */
export function stageGlowAt(stage: LoadedStage, x: number, step = 1): string | undefined {
  const c = sampleLight(stage, 'rim', x, step);
  return c && `rgb(${c.join(',')})`;
}

/**
 * One kind of light at screen position x, blended between the two nearest strips. `step` rounds each
 * channel to a multiple of it, so cached things lit by it (HUD portraits) aren't rebuilt for tiny changes.
 */
function sampleLight(stage: LoadedStage, kind: 'rim' | 'ambient', x: number, step = 1): RGB | undefined {
  const l = lights.get(stage);
  if (!l) return undefined;
  const cols = l[kind];
  const u = Math.min(LIGHT_COLS - 1, Math.max(0, ((x - l.x) / l.w) * LIGHT_COLS - 0.5));
  const i = Math.min(LIGHT_COLS - 2, Math.floor(u));
  const k = u - i;
  return [0, 1, 2].map(c =>
    Math.min(255, Math.round((cols[i][c] * (1 - k) + cols[i + 1][c] * k) / step) * step),
  ) as RGB;
}

/**
 * @param camX how far the camera has moved right (0 to stage.width - screenW).
 *             Without it, shows the middle of the stage.
 */
/**
 * `still`: the background image even when there's a video (small previews: a video frame costs far
 * more to draw). BAIXA quality (view.lite) always uses the image, when the stage has one.
 */
export function drawStage(
  ctx: Ctx,
  stage: LoadedStage,
  t: number,
  camX = cameraRange(stage) / 2,
  still = false,
  screenW = W,
): void {
  const range = cameraRange(stage, screenW);
  const along = range > 0 ? Math.min(1, Math.max(0, camX / range)) : 0.5;
  const video = (still || view.lite) && stage.background ? null : stage.backgroundVideo;
  if (video) keepPlaying(video);
  // the video, once it has a picture; until then (or with no video), the still image
  const src =
    video && videoReady(video)
      ? { img: video, iw: video.videoWidth, ih: video.videoHeight }
      : stage.background
        ? { img: stage.background, iw: stage.background.width, ih: stage.background.height }
        : null;
  if (src) {
    // image height = screen height; the extra width is how far it scrolls. If it's too narrow
    // for the whole stage (16:9 video), scales up to cover the width and crops at the top
    // (the floor stays flush with the bottom edge)
    const s = Math.max(H / src.ih, Math.max(screenW, stage.width) / src.iw);
    const w = src.iw * s;
    const h = src.ih * s;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const x = -(w - screenW) * along;
    // the still image is shrunk once to the size it's shown at: scaling a big picture down on every frame is slow
    const img = src.img === stage.background ? shownStill(stage.background, w, h) : src.img;
    ctx.drawImage(img, x, H - h, w, h);
    noteLight(stage, src.img, src.iw, src.ih, x, w);
    ctx.imageSmoothingEnabled = false;
  } else {
    const wallW = wallWidth(stage, screenW);
    const wallX = -(wallW - screenW) * along;
    const wall = wallLayer(stage, wallW);
    ctx.drawImage(wall, wallX, 0, wallW, H);
    noteLight(stage, wall, wall.width, wall.height, wallX, wallW);
    // the floor reaches both edges even when the stage is narrower than the screen
    const floorW = Math.max(stage.width, screenW);
    ctx.drawImage(floorLayer(stage, floorW), (stage.width - floorW) / 2 - camX, 0, floorW, H);
    ctx.save();
    ctx.translate(wallX, 0);
    drawNeon(ctx, stage, t, wallW / 2);
    drawBeams(ctx, wallW, t);
    ctx.restore();
  }
  // darkens the top of the screen so the life bar shows up well
  const g = ctx.createLinearGradient(0, 0, 0, 54);
  g.addColorStop(0, 'rgba(0,0,0,0.5)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, screenW, 54);
  // and the background above the screen, which a jump reveals when the camera rises: without this
  // the shade slides down with the stage and leaves a bright strip under the life bars
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, -H, screenW, H);
}

/** the still background at the size it's shown (w × h game pixels), redone when the scale changes */
const stills = new WeakMap<HTMLImageElement, HTMLCanvasElement>();

function shownStill(img: HTMLImageElement, w: number, h: number): CanvasImageSource {
  const cw = Math.ceil(w * view.scale);
  const ch = Math.ceil(h * view.scale);
  // already about that size (or smaller): nothing to gain
  if (img.width <= cw * 1.1) return img;
  let c = stills.get(img);
  if (c && c.width === cw && c.height === ch) return c;
  c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, cw, ch);
  stills.set(img, c);
  return c;
}

// ---------- static parts (drawn once per stage) ----------

// rebuilt when the scale or the width changes (window resized, TELA LARGA), so they stay crisp
const cache = new Map<string, { scale: number; width: number; canvas: HTMLCanvasElement }>();

function cached(key: string, width: number, draw: (ctx: Ctx) => void): HTMLCanvasElement {
  const scale = view.scale;
  const hit = cache.get(key);
  if (hit && hit.scale === scale && hit.width === width) return hit.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  draw(ctx);
  cache.set(key, { scale, width, canvas });
  return canvas;
}

/** Wall, foam and truss: moves slowly. */
function wallLayer(stage: LoadedStage, w: number): HTMLCanvasElement {
  return cached(stage.id + ':wall', w, ctx => {
    drawWall(ctx, stage, w);
    drawFoam(ctx, 26, 58);
    drawFoam(ctx, w - 26 - 76, 58);
    drawTruss(ctx, w);
  });
}

/** Floor, amplifiers and drums: moves with the fighters. */
function floorLayer(stage: LoadedStage, w: number): HTMLCanvasElement {
  return cached(stage.id + ':floor', w, ctx => {
    drawFloor(ctx, stage, w);
    drawAmp(ctx, 20, HORIZON + 12);
    drawAmp(ctx, w - 20 - 64, HORIZON + 12);
    drawDrums(ctx, stage, w / 2, HORIZON + 8);
  });
}

/** Fixed "random" number for each position (the drawing always comes out the same). */
function noise(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function drawWall(ctx: Ctx, stage: LoadedStage, width: number): void {
  const hz = HORIZON;
  const g = ctx.createLinearGradient(0, 0, 0, hz);
  g.addColorStop(0, stage.colors.top);
  g.addColorStop(1, stage.colors.bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, hz);

  // bricks
  const bw = 24;
  const bh = 9;
  for (let row = 0, y = 22; y < hz; row++, y += bh) {
    const offset = row % 2 ? bw / 2 : 0;
    for (let x = -offset; x < width; x += bw) {
      const n = noise(x, y);
      ctx.fillStyle = n > 0.5 ? `rgba(255,255,255,${(n - 0.5) * 0.09})` : `rgba(0,0,0,${(0.5 - n) * 0.22})`;
      ctx.fillRect(x + 1, y + 1, bw - 1, bh - 1);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, y, width, 1);
    for (let x = -offset; x < width; x += bw) ctx.fillRect(x, y, 1, bh);
  }
  // baseboard
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, hz - 6, width, 6);
}

/** Acoustic foam panel (4 × 4 wedge squares). */
function drawFoam(ctx: Ctx, x: number, y: number): void {
  const n = 4;
  const s = 19;
  ctx.fillStyle = '#0d0b12';
  ctx.fillRect(x - 2, y - 2, n * s + 4, n * s + 4);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const tx = x + i * s;
      const ty = y + j * s;
      const vertical = (i + j) % 2 === 0;
      ctx.fillStyle = '#2b2536';
      ctx.fillRect(tx, ty, s - 1, s - 1);
      ctx.fillStyle = '#1b1723';
      ctx.beginPath();
      if (vertical) {
        ctx.moveTo(tx + (s - 1) / 2, ty);
        ctx.lineTo(tx + s - 1, ty);
        ctx.lineTo(tx + s - 1, ty + s - 1);
        ctx.lineTo(tx + (s - 1) / 2, ty + s - 1);
      } else {
        ctx.moveTo(tx, ty + (s - 1) / 2);
        ctx.lineTo(tx + s - 1, ty + (s - 1) / 2);
        ctx.lineTo(tx + s - 1, ty + s - 1);
        ctx.lineTo(tx, ty + s - 1);
      }
      ctx.fill();
    }
  }
}

/** Lighting truss on the ceiling, with the spotlights. */
function drawTruss(ctx: Ctx, width: number): void {
  const y = 8;
  ctx.fillStyle = '#3b3b45';
  ctx.fillRect(0, y, width, 2);
  ctx.fillRect(0, y + 8, width, 2);
  ctx.fillStyle = '#2a2a32';
  for (let x = 0; x < width; x += 10) {
    ctx.beginPath();
    ctx.moveTo(x, y + 2);
    ctx.lineTo(x + 2, y + 2);
    ctx.lineTo(x + 7, y + 8);
    ctx.lineTo(x + 5, y + 8);
    ctx.fill();
  }
  for (const x of lightsX(width)) {
    ctx.fillStyle = '#18181d';
    ctx.fillRect(x - 6, y + 10, 12, 10);
    ctx.fillStyle = '#3d3d47';
    ctx.fillRect(x - 6, y + 10, 12, 2);
    ctx.fillStyle = '#fffbe6';
    ctx.fillRect(x - 4, y + 19, 8, 2);
  }
}

function drawFloor(ctx: Ctx, stage: LoadedStage, width: number): void {
  const hz = HORIZON;
  ctx.fillStyle = stage.colors.floor;
  ctx.fillRect(0, hz, width, H - hz);

  // planks in perspective: lines converging on a point above the center
  const vx = width / 2;
  const vy = hz - 300;
  ctx.strokeStyle = stage.colors.floorLine;
  ctx.lineWidth = 1;
  for (let x = -900; x <= width + 900; x += 34) {
    const top = vx + ((x - vx) * (hz - vy)) / (H - vy);
    ctx.beginPath();
    ctx.moveTo(top, hz);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  // plank seams, spaced wider and wider near the screen
  for (let i = 1, y = hz + 3; y < H; i++, y += 2 + i * 1.6) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, Math.round(y), width, 1);
  }
  // varnish shine near the wall
  const g = ctx.createLinearGradient(0, hz, 0, H);
  g.addColorStop(0, 'rgba(255,220,170,0.16)');
  g.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = g;
  ctx.fillRect(0, hz, width, H - hz);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, hz, width, 2);
}

/** Amplifier cabinet with head (base at y). */
function drawAmp(ctx: Ctx, x: number, y: number): void {
  const w = 64;
  const cab = 34;
  for (let k = 0; k < 2; k++) {
    const top = y - cab * (k + 1);
    ctx.fillStyle = '#121216';
    ctx.fillRect(x, top, w, cab - 1);
    ctx.fillStyle = '#26262e';
    ctx.fillRect(x + 4, top + 4, w - 8, cab - 9);
    // screen
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let gx = x + 4; gx < x + w - 4; gx += 3) ctx.fillRect(gx, top + 4, 1, cab - 9);
    for (let gy = top + 4; gy < top + cab - 5; gy += 3) ctx.fillRect(x + 4, gy, w - 8, 1);
  }
  const head = y - cab * 2 - 16;
  ctx.fillStyle = '#121216';
  ctx.fillRect(x, head, w, 15);
  ctx.fillStyle = '#c9a227';
  ctx.fillRect(x + 4, head + 3, w - 8, 3);
  ctx.fillStyle = '#e9e9ef';
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.arc(x + 9 + i * 9, head + 10, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Drum kit seen from the front, at the back of the stage (base at y). */
function drawDrums(ctx: Ctx, stage: LoadedStage, cx: number, y: number): void {
  ctx.save();
  ctx.globalAlpha = 0.85;
  const stand = '#6b6b76';
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  ctx.strokeStyle = stand;
  ctx.lineWidth = 1.5;
  // cymbals (stands and discs)
  for (const [x, top, w] of [
    [cx - 44, y - 64, 15],
    [cx + 46, y - 72, 18],
    [cx - 30, y - 46, 10],
  ] as const) {
    line(x, top, x, y);
    ctx.fillStyle = '#d4a72c';
    ctx.beginPath();
    ctx.ellipse(x, top, w, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // floor tom and snare
  ctx.fillStyle = '#1e1e24';
  ctx.fillRect(cx + 22, y - 26, 18, 26);
  ctx.fillStyle = '#ececf2';
  ctx.fillRect(cx + 22, y - 28, 18, 3);
  ctx.fillStyle = '#9a9aa6';
  ctx.fillRect(cx - 40, y - 30, 16, 9);
  ctx.fillStyle = '#ececf2';
  ctx.fillRect(cx - 40, y - 32, 16, 3);
  // toms
  for (const x of [cx - 13, cx + 13]) {
    ctx.fillStyle = '#1e1e24';
    ctx.fillRect(x - 8, y - 46, 16, 12);
    ctx.fillStyle = '#ececf2';
    ctx.fillRect(x - 8, y - 48, 16, 3);
  }
  // kick drum
  ctx.fillStyle = '#1e1e24';
  ctx.beginPath();
  ctx.arc(cx, y - 19, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ececf2';
  ctx.beginPath();
  ctx.arc(cx, y - 19, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = stage.colors.bottom;
  ctx.beginPath();
  ctx.arc(cx, y - 19, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ececf2';
  ctx.font = '900 8px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('♪', cx, y - 19);
  ctx.restore();
}

// ---------- moving part ----------

function drawNeon(ctx: Ctx, stage: LoadedStage, t: number, x: number): void {
  // every so often the neon flickers
  const flicker = t % 240 > 228 && t % 4 < 2 ? 0.35 : 1;
  const text = stage.name.toUpperCase();
  ctx.save();
  ctx.font = 'italic 900 17px Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 34;
  const y = 72;
  ctx.globalAlpha = flicker;
  ctx.shadowColor = '#4dd8ff';
  ctx.shadowBlur = 8;
  ctx.strokeStyle = '#a9f1ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 16, w, 32, 8);
  ctx.stroke();
  ctx.shadowColor = '#ff4fd8';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#ffd6f6';
  ctx.fillText(text, x, y + 1);
  ctx.fillText('♪', x - w / 2 + 10, y + 1);
  ctx.fillText('♪', x + w / 2 - 10, y + 1);
  ctx.restore();
}

function drawBeams(ctx: Ctx, wallW: number, t: number): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  lightsX(wallW).forEach((x, i) => {
    const sway = Math.sin(t * 0.013 + i * 1.7) * 60;
    const bottom = FLOOR + 6;
    const g = ctx.createLinearGradient(0, 30, 0, bottom);
    g.addColorStop(0, hexAlpha(BEAMS[i % BEAMS.length], 0.22));
    g.addColorStop(1, hexAlpha(BEAMS[i % BEAMS.length], 0.04));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - 4, 29);
    ctx.lineTo(x + 4, 29);
    ctx.lineTo(x + sway + 34, bottom);
    ctx.lineTo(x + sway - 34, bottom);
    ctx.fill();
    // pool of light on the floor
    ctx.fillStyle = hexAlpha(BEAMS[i % BEAMS.length], 0.12);
    ctx.beginPath();
    ctx.ellipse(x + sway, bottom - 2, 40, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

function hexAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
