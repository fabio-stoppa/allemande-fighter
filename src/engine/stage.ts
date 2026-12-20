// Stage. It's wider than the screen: the camera follows the fighters and the background scrolls sideways.
// With background.mp4, uses the video (looping); otherwise background.png/.jpg. With neither, draws a rehearsal room
// with the stage.json colors: brick wall, acoustic foam, neon sign,
// amplifiers, drum kit, plank floor and colored spotlights.
import { H, W } from '../core/config.ts';
import { view } from './view.ts';
import type { LoadedStage } from '../content/loader.ts';
import { keepPlaying, videoReady } from './video.ts';

type Ctx = CanvasRenderingContext2D;

const BEAMS = ['#ff4fd8', '#4dd8ff', '#ffd43b', '#4dd8ff', '#ff4fd8'];
/** The back wall moves slower than the floor (parallax), giving depth. */
const WALL_PARALLAX = 0.6;

/** where the wall meets the floor */
const horizon = (stage: LoadedStage) => stage.floor - 34;

/** How far the camera moves (0 = stage the size of the screen). */
export const cameraRange = (stage: LoadedStage) => Math.max(0, stage.width - W);

/** Camera position that puts stage point x in the middle of the screen. */
export function cameraFor(stage: LoadedStage, x: number): number {
  return Math.min(cameraRange(stage), Math.max(0, x - W / 2));
}

const wallWidth = (stage: LoadedStage) => W + cameraRange(stage) * WALL_PARALLAX;

/** Spotlights spread across the whole wall, one every ~96 px. */
function lightsX(stage: LoadedStage): number[] {
  const w = wallWidth(stage);
  const n = Math.max(5, Math.round(w / 96));
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) * w) / n));
}

/** how strongly the background's light colors the fighters (0 = none, 1 = fully lit by that color) */
const LIGHT_STRENGTH = 0.5;
/** the background is measured in this many vertical strips (and rows, shrunk to 32×18) */
const LIGHT_COLS = 32;
const LIGHT_ROWS = 18;
/** each strip's light is the average of its brightest pixels: this many */
const LIGHT_BRIGHTEST = 4;
/** each strip's color is averaged with this many neighbors on each side, so the light changes smoothly */
const LIGHT_BLUR = 2;

type RGB = [number, number, number];
/** a stage's strip light colors, and where the picture was last drawn on screen (left edge and width) */
interface StageLight {
  cols: RGB[];
  x: number;
  w: number;
}
const lights = new WeakMap<LoadedStage, StageLight>();
let probe: CanvasRenderingContext2D | null = null;

const luma = (c: RGB) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

/**
 * The light color of each vertical strip of the image: shrinks it to 32×18, averages each column's
 * brightest pixels (lamps and neon, not the wall), smooths across neighbors and raises the result to
 * full brightness, so only its hue and saturation are left (a gray strip becomes white: no change).
 */
function stripLights(img: CanvasImageSource): RGB[] {
  if (!probe) {
    const c = document.createElement('canvas');
    c.width = LIGHT_COLS;
    c.height = LIGHT_ROWS;
    probe = c.getContext('2d', { willReadFrequently: true })!;
  }
  probe.drawImage(img, 0, 0, LIGHT_COLS, LIGHT_ROWS);
  const d = probe.getImageData(0, 0, LIGHT_COLS, LIGHT_ROWS).data;
  const raw: RGB[] = [];
  for (let i = 0; i < LIGHT_COLS; i++) {
    const column: RGB[] = [];
    for (let j = 0; j < LIGHT_ROWS; j++) {
      const n = (j * LIGHT_COLS + i) * 4;
      column.push([d[n], d[n + 1], d[n + 2]]);
    }
    const top = column.sort((a, b) => luma(b) - luma(a)).slice(0, LIGHT_BRIGHTEST);
    raw.push([0, 1, 2].map(c => top.reduce((sum, p) => sum + p[c], 0) / top.length) as RGB);
  }
  return raw.map((_, i) => {
    const acc: RGB = [0, 0, 0];
    const from = Math.max(0, i - LIGHT_BLUR);
    const to = Math.min(LIGHT_COLS - 1, i + LIGHT_BLUR);
    for (let k = from; k <= to; k++) for (let c = 0; c < 3; c++) acc[c] += raw[k][c] / (to - from + 1);
    const max = Math.max(...acc, 1);
    return acc.map(v => (v * 255) / max) as RGB;
  });
}

/**
 * Keeps where the background picture sits on screen this frame; its strip colors are measured
 * only once, from the first picture drawn (for a video, its first frame).
 */
function noteLight(stage: LoadedStage, img: CanvasImageSource, x: number, w: number): void {
  let l = lights.get(stage);
  if (!l) lights.set(stage, (l = { cols: stripLights(img), x, w }));
  l.x = x;
  l.w = w;
}

/**
 * The background's light right behind screen position x (CSS rgba; the alpha is how strong), to light
 * a fighter standing there so it blends with the room; follows the camera. Undefined until the stage is drawn.
 */
export function stageLightAt(stage: LoadedStage, x: number, step = 1): string | undefined {
  const c = lightColor(stage, x, step);
  return c && `rgba(${c.join(',')},${LIGHT_STRENGTH})`;
}

/** how far to each side of the fighter the rim light's colors are read, in game pixels */
const RIM_REACH = 60;

/**
 * Colors for the rim light on each side of a fighter at screen position x (opaque CSS rgb): the
 * background's light a little to their left and right. Undefined until the stage is drawn.
 */
export function stageRimAt(stage: LoadedStage, x: number, step = 1): { left: string; right: string } | undefined {
  const l = lightColor(stage, x - RIM_REACH, step);
  const r = lightColor(stage, x + RIM_REACH, step);
  return l && r ? { left: `rgb(${l.join(',')})`, right: `rgb(${r.join(',')})` } : undefined;
}

/** The background's light color at screen position x (opaque CSS rgb), e.g. for HUD edges. */
export function stageGlowAt(stage: LoadedStage, x: number, step = 1): string | undefined {
  const c = lightColor(stage, x, step);
  return c && `rgb(${c.join(',')})`;
}

/**
 * The light color at screen position x, blended between the two nearest strips. `step` rounds each
 * channel to a multiple of it, so cached things lit by it (HUD portraits) aren't rebuilt for tiny changes.
 */
function lightColor(stage: LoadedStage, x: number, step = 1): RGB | undefined {
  const l = lights.get(stage);
  if (!l) return undefined;
  const u = Math.min(LIGHT_COLS - 1, Math.max(0, ((x - l.x) / l.w) * LIGHT_COLS - 0.5));
  const i = Math.min(LIGHT_COLS - 2, Math.floor(u));
  const k = u - i;
  return [0, 1, 2].map(c =>
    Math.min(255, Math.round((l.cols[i][c] * (1 - k) + l.cols[i + 1][c] * k) / step) * step),
  ) as RGB;
}

/**
 * @param camX how far the camera has moved right (0 to stage.width - 480).
 *             Without it, shows the middle of the stage.
 */
/** `still`: the background image even when there's a video (small previews: a video frame costs far more to draw). */
export function drawStage(ctx: Ctx, stage: LoadedStage, t: number, camX = cameraRange(stage) / 2, still = false): void {
  const range = cameraRange(stage);
  const along = range > 0 ? Math.min(1, Math.max(0, camX / range)) : 0.5;
  const video = still && stage.background ? null : stage.backgroundVideo;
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
    const s = Math.max(H / src.ih, Math.max(W, stage.width) / src.iw);
    const w = src.iw * s;
    const h = src.ih * s;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const x = -(w - W) * along;
    ctx.drawImage(src.img, x, H - h, w, h);
    noteLight(stage, src.img, x, w);
    ctx.imageSmoothingEnabled = false;
  } else {
    const wallX = -(wallWidth(stage) - W) * along;
    ctx.drawImage(wallLayer(stage), wallX, 0, wallWidth(stage), H);
    noteLight(stage, wallLayer(stage), wallX, wallWidth(stage));
    ctx.drawImage(floorLayer(stage), -camX, 0, stage.width, H);
    ctx.save();
    ctx.translate(wallX, 0);
    drawNeon(ctx, stage, t, wallWidth(stage) / 2);
    drawBeams(ctx, stage, t);
    ctx.restore();
  }
  // darkens the top of the screen so the life bar shows up well
  const g = ctx.createLinearGradient(0, 0, 0, 54);
  g.addColorStop(0, 'rgba(0,0,0,0.5)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 54);
  // and the background above the screen, which a jump reveals when the camera rises: without this
  // the shade slides down with the stage and leaves a bright strip under the life bars
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, -H, W, H);
}

// ---------- static parts (drawn once per stage) ----------

// rebuilt when the scale changes (window resized), so they stay crisp
const cache = new Map<string, { scale: number; canvas: HTMLCanvasElement }>();

function cached(key: string, width: number, draw: (ctx: Ctx) => void): HTMLCanvasElement {
  const scale = view.scale;
  const hit = cache.get(key);
  if (hit && hit.scale === scale) return hit.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  draw(ctx);
  cache.set(key, { scale, canvas });
  return canvas;
}

/** Wall, foam and truss: moves slowly. */
function wallLayer(stage: LoadedStage): HTMLCanvasElement {
  const w = wallWidth(stage);
  return cached(stage.id + ':wall', w, ctx => {
    drawWall(ctx, stage, w);
    drawFoam(ctx, 26, 58);
    drawFoam(ctx, w - 26 - 76, 58);
    drawTruss(ctx, stage, w);
  });
}

/** Floor, amplifiers and drums: moves with the fighters. */
function floorLayer(stage: LoadedStage): HTMLCanvasElement {
  const w = stage.width;
  return cached(stage.id + ':floor', w, ctx => {
    drawFloor(ctx, stage, w);
    drawAmp(ctx, 20, horizon(stage) + 12);
    drawAmp(ctx, w - 20 - 64, horizon(stage) + 12);
    drawDrums(ctx, stage, w / 2, horizon(stage) + 8);
  });
}

/** Fixed "random" number for each position (the drawing always comes out the same). */
function noise(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function drawWall(ctx: Ctx, stage: LoadedStage, width: number): void {
  const hz = horizon(stage);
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
function drawTruss(ctx: Ctx, stage: LoadedStage, width: number): void {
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
  for (const x of lightsX(stage)) {
    ctx.fillStyle = '#18181d';
    ctx.fillRect(x - 6, y + 10, 12, 10);
    ctx.fillStyle = '#3d3d47';
    ctx.fillRect(x - 6, y + 10, 12, 2);
    ctx.fillStyle = '#fffbe6';
    ctx.fillRect(x - 4, y + 19, 8, 2);
  }
}

function drawFloor(ctx: Ctx, stage: LoadedStage, width: number): void {
  const hz = horizon(stage);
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

function drawBeams(ctx: Ctx, stage: LoadedStage, t: number): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  lightsX(stage).forEach((x, i) => {
    const sway = Math.sin(t * 0.013 + i * 1.7) * 60;
    const bottom = stage.floor + 6;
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
