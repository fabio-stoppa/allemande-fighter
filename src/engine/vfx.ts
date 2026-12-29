// Every fight effect, drawn in code in a smooth, modern look: soft glows, gradients and light
// beams with a white-hot core, added on top of the scene ('lighter'). Shots and their impacts,
// uppercut, spinning rush ring, specials powering up, hits, guards, and the dust and smoke
// (matter, drawn in normal blending).
// A teacher's "vfx" picks the specials' style: "glow" (soft light), "plasma" (crackling arcs that
// change every other frame, plasma globes with filaments crawling to a turbulent rim, forked
// discharges) or "sound" (sound waves woven out of fine crossing curves, in lines and rings).
// Draws only: the callers own the timing (k: 0 when it starts, 1 when it's gone) and the state.
import { toRGB } from '../core/light.ts';
import type { VfxStyle } from '../core/types.ts';
import { view } from './view.ts';

type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];

const TAU = Math.PI * 2;
const ease = (k: number, p = 2) => 1 - (1 - k) ** p;

/** Repeatable random numbers in [0, 1) for one effect (`seed`), so its pieces don't jump between frames. */
export const seeded = (seed: number) => (n: number) => {
  const v = Math.sin((seed + n) * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};

/** A color with alpha, as CSS. */
function rgba(color: string, a: number): string {
  const [r, g, b] = toRGB(color);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, a))})`;
}

const deeper = new Map<string, string>();
/**
 * The same color, richer: its weaker channels turned down. Halos use it, so that light piling up
 * ('lighter') goes through the color before it burns out to white.
 */
function deep(color: string): string {
  let d = deeper.get(color);
  if (!d) {
    const hex = (v: number) =>
      Math.round(255 * (v / 255) ** 1.7)
        .toString(16)
        .padStart(2, '0');
    const [r, g, b] = toRGB(color);
    d = `#${hex(r)}${hex(g)}${hex(b)}`;
    deeper.set(color, d);
  }
  return d;
}

/** A soft round glow: strong in the middle, melting away to nothing at `r` (no visible edge). */
function glow(ctx: Ctx, x: number, y: number, r: number, color: string, alpha: number): void {
  if (r <= 0 || alpha <= 0) return;
  const c = deep(color);
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  for (const u of [0, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 1]) g.addColorStop(u, rgba(c, alpha * (1 - u) ** 2.2));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/** A glowing ball: a small white-hot core melting into the color, then a rich halo gone at `r`. */
function orb(ctx: Ctx, x: number, y: number, r: number, color: string, alpha = 1): void {
  if (r <= 0 || alpha <= 0) return;
  const c = deep(color);
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba('#ffffff', alpha));
  g.addColorStop(0.16, rgba('#ffffff', alpha * 0.92));
  g.addColorStop(0.32, rgba(color, alpha * 0.8));
  g.addColorStop(0.5, rgba(c, alpha * 0.45));
  g.addColorStop(0.72, rgba(c, alpha * 0.14));
  g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function polyline(ctx: Ctx, pts: Pt[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
}

/**
 * How a line of light is built up, wide to thin: [width (1 = the colored line), which color, alpha].
 * Many faint halos in small steps, so the light falls off smoothly instead of in bands.
 */
const LIGHT: readonly [number, 'deep' | 'color' | 'white', number][] = [
  [4.6, 'deep', 0.045],
  [3.4, 'deep', 0.07],
  [2.4, 'deep', 0.12],
  [1.6, 'deep', 0.24],
  [1, 'color', 0.6],
  [0.42, 'white', 0.95],
];
const tone = (which: 'deep' | 'color' | 'white', color: string) =>
  which === 'white' ? '#ffffff' : which === 'deep' ? deep(color) : color;

/**
 * A beam of light along whatever path `trace` makes: a halo falling off smoothly, the color, and a
 * thin white core on top. `width` is the colored stroke's width.
 */
function beam(ctx: Ctx, trace: () => void, width: number, color: string, alpha = 1): void {
  if (alpha <= 0 || width <= 0) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [w, c, a] of LIGHT) {
    // BAIXA quality: without the two widest, faintest halos
    if (view.lite && w > 3) continue;
    ctx.globalAlpha = alpha * a;
    ctx.strokeStyle = tone(c, color);
    ctx.lineWidth = Math.max(0.35, width * w);
    trace();
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Fills a line of points whose width changes along it: `half(u)` is half of it, u from 0 to 1. */
function ribbon(ctx: Ctx, pts: Pt[], half: (u: number) => number): void {
  const n = pts.length - 1;
  const side = (i: number, k: 1 | -1): Pt => {
    const [ax, ay] = pts[Math.max(0, i - 1)];
    const [bx, by] = pts[Math.min(n, i + 1)];
    const l = Math.hypot(bx - ax, by - ay) || 1;
    const h = half(i / n) * k;
    return [pts[i][0] - ((by - ay) / l) * h, pts[i][1] + ((bx - ax) / l) * h];
  };
  ctx.beginPath();
  for (let i = 0; i <= n; i++) ctx.lineTo(...side(i, 1));
  for (let i = n; i >= 0; i--) ctx.lineTo(...side(i, -1));
  ctx.closePath();
  ctx.fill();
}

/**
 * A crescent of light on the circle (or, with `squash`, the ellipse) of radius r around (x, y), from
 * a0 - span to a0 + span: `width` thick in the middle, tapering to points, its outer edge crisp and
 * bright and its inside melting away.
 */
function crescent(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  a0: number,
  span: number,
  width: number,
  color: string,
  alpha: number,
  squash = 1,
): void {
  if (alpha <= 0 || r <= 0 || width <= 0) return;
  const steps = 36;
  const edge = (from: number, to: number, offset: number) => {
    for (let i = 0; i <= steps; i++) {
      const u = from + ((to - from) * i) / steps;
      const rr = r + offset * Math.cos((u * Math.PI) / 2) ** 1.3;
      ctx.lineTo(x + Math.cos(a0 + u * span) * rr, y + Math.sin(a0 + u * span) * rr * squash);
    }
  };
  for (const [inside, outside, c, a] of [
    [1, 0.3, 'deep', 0.04],
    [0.88, 0.26, 'deep', 0.05],
    [0.76, 0.22, 'deep', 0.06],
    [0.65, 0.18, 'deep', 0.08],
    [0.54, 0.14, 'deep', 0.1],
    [0.44, 0.11, 'deep', 0.13],
    [0.34, 0.08, 'deep', 0.16],
    [0.24, 0.06, 'color', 0.5],
    [0.1, 0.02, 'white', 0.95],
  ] as const) {
    ctx.fillStyle = rgba(tone(c, color), alpha * a);
    ctx.beginPath();
    edge(-1, 1, outside * width);
    edge(1, -1, -inside * width);
    ctx.closePath();
    ctx.fill();
  }
}

/** Points of a jagged lightning bolt from a to b (each pass splits every segment and nudges its middle). */
function bolt(a: Pt, b: Pt, rnd: (n: number) => number, jag: number, seed = 0): Pt[] {
  let pts: Pt[] = [a, b];
  let disp = jag;
  let n = seed;
  for (let level = 0; level < 4; level++) {
    const next: Pt[] = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const [x1, y1] = pts[i - 1];
      const [x2, y2] = pts[i];
      const len = Math.hypot(x2 - x1, y2 - y1) || 1;
      const off = (rnd(n++) - 0.5) * disp;
      next.push([(x1 + x2) / 2 + (-(y2 - y1) / len) * off, (y1 + y2) / 2 + ((x2 - x1) / len) * off], pts[i]);
    }
    pts = next;
    disp /= 2;
  }
  return pts;
}

/** A lightning bolt drawn as a beam. */
function lightning(
  ctx: Ctx,
  a: Pt,
  b: Pt,
  rnd: (n: number) => number,
  jag: number,
  width: number,
  color: string,
  alpha: number,
  seed = 0,
): void {
  const pts = bolt(a, b, rnd, jag, seed);
  beam(ctx, () => polyline(ctx, pts), width, color, alpha);
}

/**
 * A ray of light from (x, y) along angle `a`: `len` long, `w` wide at the base, its sides curving in
 * to a needle point; white at the root, then the color, gone at the tip.
 */
function spike(ctx: Ctx, x: number, y: number, a: number, len: number, w: number, color: string, alpha: number): void {
  if (len <= 0 || alpha <= 0) return;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const at = (l: number, side: number): Pt => [x + cos * l - sin * side, y + sin * l + cos * side];
  for (const [k, root, c, f] of [
    [1.9, color, deep(color), 0.3],
    [1, '#ffffff', color, 0.9],
  ] as const) {
    const h = w * 0.6 * k;
    const g = ctx.createLinearGradient(x, y, x + cos * len, y + sin * len);
    g.addColorStop(0, rgba(root, alpha * f));
    g.addColorStop(0.3, rgba(c, alpha * f * 0.85));
    g.addColorStop(0.65, rgba(c, alpha * f * 0.35));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(...at(0, h));
    ctx.quadraticCurveTo(...at(len * 0.3, h * 0.3), ...at(len, 0));
    ctx.quadraticCurveTo(...at(len * 0.3, -h * 0.3), ...at(0, -h));
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * A spark in motion from `from` to `to`: a needle of light, thin and faint at the tail, thickest and
 * white near the head (`to`), in a soft halo.
 */
function streak(ctx: Ctx, from: Pt, to: Pt, width: number, color: string, alpha: number): void {
  if (alpha <= 0) return;
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const l = Math.hypot(dx, dy);
  if (l < 0.01) return;
  const nx = -dy / l;
  const ny = dx / l;
  const at = (u: number, side: number): Pt => [from[0] + dx * u + nx * side, from[1] + dy * u + ny * side];
  for (const [w, head, c, a] of [
    [1.5, color, deep(color), 0.22],
    [0.85, color, deep(color), 0.4],
    [0.42, '#ffffff', color, 1],
  ] as const) {
    const h = Math.max(0.2, width * w);
    const g = ctx.createLinearGradient(from[0], from[1], to[0], to[1]);
    g.addColorStop(0, rgba(c, 0));
    g.addColorStop(0.55, rgba(c, alpha * a * 0.6));
    g.addColorStop(0.9, rgba(head, alpha * a));
    g.addColorStop(1, rgba(head, alpha * a * 0.7));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    ctx.quadraticCurveTo(...at(0.6, h * 0.8), ...at(0.86, h));
    ctx.quadraticCurveTo(...at(1, h * 0.7), to[0], to[1]);
    ctx.quadraticCurveTo(...at(1, -h * 0.7), ...at(0.86, -h));
    ctx.quadraticCurveTo(...at(0.6, -h * 0.8), from[0], from[1]);
    ctx.fill();
  }
}

/** Light pooled on the floor under something glowing (a flat ellipse). */
function floorLight(ctx: Ctx, x: number, floor: number, r: number, color: string, alpha: number): void {
  ctx.save();
  ctx.translate(x, floor);
  ctx.scale(1, 0.14);
  glow(ctx, 0, 0, r, color, alpha);
  ctx.restore();
}

// ---------- plasma pieces ----------

/**
 * A bolt's points drawn as a crackling arc: a smooth halo and a core tapering to points at its ends;
 * `fade`: it starts at full width and thins and fades out toward its last point.
 */
function arc(ctx: Ctx, pts: Pt[], width: number, color: string, alpha: number, fade = false): void {
  if (alpha <= 0 || width <= 0) return;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const paint = (c: string, k: number) => {
    if (!fade) return rgba(c, alpha * k);
    const g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]);
    g.addColorStop(0, rgba(c, alpha * k));
    g.addColorStop(0.55, rgba(c, alpha * k * 0.6));
    g.addColorStop(1, rgba(c, 0));
    return g;
  };
  for (const [w, k] of [
    [5, 0.05],
    [3.4, 0.09],
    [2.1, 0.2],
  ] as const) {
    // BAIXA quality: only the brightest halo
    if (view.lite && w > 3) continue;
    ctx.strokeStyle = paint(deep(color), k);
    ctx.lineWidth = width * w;
    polyline(ctx, pts);
    ctx.stroke();
  }
  const taper = (u: number) => (fade ? 1 - u * 0.85 : Math.min(1, 0.15 + 6 * Math.min(u, 1 - u)));
  ctx.fillStyle = paint(color, 0.75);
  ribbon(ctx, pts, u => Math.max(0.15, width * 0.65 * taper(u)));
  ctx.fillStyle = paint('#ffffff', 1);
  ribbon(ctx, pts, u => Math.max(0.12, width * 0.3 * taper(u)));
}

/** A discharge from a to b: a jagged arc with `forks` thinner, shorter arcs splitting off it. */
function forked(
  ctx: Ctx,
  a: Pt,
  b: Pt,
  rnd: (n: number) => number,
  width: number,
  color: string,
  alpha: number,
  forks: number,
  seed = 0,
): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const pts = bolt(a, b, rnd, len * 0.4, seed);
  arc(ctx, pts, width, color, alpha, true);
  const dir = Math.atan2(b[1] - a[1], b[0] - a[0]);
  for (let i = 0; i < forks; i++) {
    const from = pts[3 + Math.floor(rnd(seed + 100 + i) * (pts.length - 7))];
    const ang = dir + (rnd(seed + 120 + i) - 0.5) * 1.8;
    const l = len * (0.2 + rnd(seed + 140 + i) * 0.3);
    const to: Pt = [from[0] + Math.cos(ang) * l, from[1] + Math.sin(ang) * l];
    arc(ctx, bolt(from, to, rnd, l * 0.45, seed + 200 + i * 20), width * 0.55, color, alpha * 0.75, true);
  }
}

/** Random numbers that change every other frame (`t`), for crackling that doesn't strobe. */
const crackle = (seed: number, t: number) => seeded(seed + Math.floor(t / 2) * 13.37);

/**
 * A plasma globe of radius r: a turbulent shell (glowing at its rim, see-through inside), filaments
 * crawling from the white-hot core to the shell, lighting it up where they touch.
 */
function plasmaBall(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  t: number,
  color: string,
  alpha: number,
  filaments: number,
  seed = 0,
): void {
  if (r <= 0 || alpha <= 0) return;
  const rnd = crackle(seed, t);
  const flicker = 0.85 + 0.15 * rnd(0);
  glow(ctx, x, y, r * 2.3, color, 0.4 * alpha * flicker);
  // the shell: see-through inside, its edge boiling and glowing softly to both sides
  glow(ctx, x, y, r * 1.1, color, 0.3 * alpha);
  const rim = ctx.createRadialGradient(x, y, r * 0.5, x, y, r * 1.4);
  for (const [u, a] of [
    [0, 0],
    [0.2, 0.04],
    [0.35, 0.13],
    [0.48, 0.3],
    [0.56, 0.36],
    [0.64, 0.24],
    [0.76, 0.1],
    [0.88, 0.03],
    [1, 0],
  ] as const)
    rim.addColorStop(u, rgba(deep(color), a * alpha * flicker));
  ctx.fillStyle = rim;
  ctx.beginPath();
  ctx.arc(x, y, r * 1.4, 0, TAU);
  ctx.fill();
  const trace = () => {
    ctx.beginPath();
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * TAU;
      const n =
        Math.sin(a * 3 + t * 0.21) * 0.05 + Math.sin(a * 5 - t * 0.34) * 0.03 + Math.sin(a * 9 + t * 0.6) * 0.01;
      ctx.lineTo(x + Math.cos(a) * r * (1 + n), y + Math.sin(a) * r * (1 + n));
    }
    ctx.closePath();
  };
  ctx.lineJoin = 'round';
  for (const [w, c, a] of [
    [4, deep(color), 0.12],
    [2, color, 0.25],
    [0.6, '#ffffff', 0.5],
  ] as const) {
    ctx.strokeStyle = rgba(c, a * alpha * flicker);
    ctx.lineWidth = w * Math.min(1, Math.max(0.5, r / 24));
    trace();
    ctx.stroke();
  }
  // the filaments, wandering around
  for (let i = 0; i < filaments; i++) {
    const a = (i / filaments) * TAU + Math.sin(t * 0.045 + i * 1.7) * 1.1 + t * 0.02;
    const end: Pt = [x + Math.cos(a) * r * 0.97, y + Math.sin(a) * r * 0.97];
    arc(ctx, bolt([x, y], end, rnd, r * 0.45, i * 30), Math.min(1.1, Math.max(0.5, r * 0.045)), color, alpha * 0.9);
    glow(ctx, end[0], end[1], r * 0.3, color, 0.6 * alpha);
  }
  if (filaments) orb(ctx, x, y, r * 0.62, color, alpha);
}

/** A ring of electricity: an ellipse whose edge jitters (new jitter every other frame). */
function electricRing(
  ctx: Ctx,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rnd: (n: number) => number,
  jitter: number,
  width: number,
  color: string,
  alpha: number,
  from = 0,
  to = TAU,
): void {
  const whole = to - from >= TAU;
  const steps = Math.max(8, Math.round(((to - from) / TAU) * 56));
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps;
    // a whole ring closes on itself; an open one's ends stay put, so two halves meet
    const d =
      (rnd(whole ? i % steps : i) - 0.5) * jitter * (whole ? 1 : Math.min(1, (4 * Math.min(i, steps - i)) / steps));
    pts.push([x + Math.cos(a) * (rx + d), y + Math.sin(a) * (ry + d * (ry / rx))]);
  }
  arc(ctx, pts, width, color, alpha);
}

// ---------- the shot ----------

/** A comet tail: a tapering cone fading behind the head (rounded inside it, so the head's glow hides the join). */
function cometTail(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  dir: number,
  tailLen: number,
  ty: number,
  color: string,
): void {
  const tx = x - dir * tailLen;
  for (const [w, c, a] of [
    [1.5, deep(color), 0.07],
    [1.25, deep(color), 0.09],
    [1, deep(color), 0.13],
    [0.76, deep(color), 0.18],
    [0.54, color, 0.22],
    [0.34, color, 0.3],
    [0.14, '#ffffff', 0.7],
  ] as const) {
    const g = ctx.createLinearGradient(x, y, tx, ty);
    g.addColorStop(0, rgba(c, a));
    g.addColorStop(0.5, rgba(c, a * 0.4));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x, y - r * w);
    ctx.arc(x, y, r * w, -Math.PI / 2, Math.PI / 2, dir < 0);
    ctx.quadraticCurveTo(x - dir * tailLen * 0.35, y + r * w * 0.8, tx, ty);
    ctx.quadraticCurveTo(x - dir * tailLen * 0.35, y - r * w * 0.8, x, y - r * w);
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * The shot: a glowing orb with a white-hot core, a comet tail fading behind it, energy ribbons
 * waving along the tail, wave arcs peeling off backwards and sparks orbiting it. The MAX one is
 * bigger, with more arcs and lightning crackling out of the head. (x, y): the head; `size`: the
 * special's size, already grown; `floor`: the floor's y under it.
 */
export function drawShot(
  ctx: Ctx,
  x: number,
  y: number,
  floor: number,
  size: number,
  dir: number,
  t: number,
  color: string,
  max: boolean,
  style: VfxStyle = 'glow',
): void {
  if (style === 'plasma') {
    drawPlasmaShot(ctx, x, y, floor, size, dir, t, color, max);
    return;
  }
  if (style === 'sound') {
    drawSoundShot(ctx, x, y, floor, size, dir, t, color, max);
    return;
  }
  const s = size;
  const r = s * 0.3 * (1 + Math.sin(t * 0.9) * 0.05);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  floorLight(ctx, x, floor, s * 1.1, color, 0.5 * Math.max(0.15, 1 - (floor - y) / 140));
  glow(ctx, x, y, s * (max ? 1.5 : 1.1), color, max ? 0.55 : 0.4);

  // the comet tail: a tapering, fading cone behind the head, with a white streak inside
  const tailLen = s * (max ? 2.1 : 1.6);
  const tx = x - dir * tailLen;
  const ty = y + Math.sin(t * 0.3) * s * 0.06;
  cometTail(ctx, x, y, r, dir, tailLen, ty, color);

  // energy ribbons waving along the tail
  const ribbons = max ? 4 : 3;
  for (let i = 0; i < ribbons; i++) {
    const pts: Pt[] = [];
    for (let u = 0; u <= 1.001; u += 0.05) {
      const amp = s * 0.16 * u;
      pts.push([x - dir * u * tailLen * 0.95, y + Math.sin(u * 9 - t * 0.55 + (i * TAU) / ribbons) * amp]);
    }
    const g = ctx.createLinearGradient(x, y, tx, ty);
    g.addColorStop(0, rgba('#ffffff', 0.7));
    g.addColorStop(0.3, rgba(color, 0.55));
    g.addColorStop(1, rgba(color, 0));
    ctx.strokeStyle = g;
    ctx.lineWidth = max ? 1.1 : 0.8;
    ctx.lineCap = 'round';
    polyline(ctx, pts);
    ctx.stroke();
  }

  // wave arcs peeling off the head backwards, opening up and fading
  const rings = max ? 5 : 3;
  for (let j = 0; j < rings; j++) {
    const k = (t * 0.055 + j / rings) % 1;
    const cx = x - dir * k * tailLen * 0.7;
    const ry = s * (0.22 + 0.2 * k);
    const trace = () => {
      ctx.beginPath();
      ctx.ellipse(
        cx,
        y,
        ry * 0.32,
        ry,
        0,
        dir > 0 ? -Math.PI / 2 : Math.PI / 2,
        dir > 0 ? Math.PI / 2 : (3 * Math.PI) / 2,
      );
    };
    beam(ctx, trace, 1 * (1 - k) + 0.3, color, (1 - k) * 0.7);
  }

  // the head
  orb(ctx, x, y, r * 1.6, color);
  orb(ctx, x + dir * r * 0.15, y, r * 0.7, '#ffffff', 0.9);

  // sparks orbiting it, each with a short trail
  const orbit = max ? 6 : 4;
  for (let i = 0; i < orbit; i++) {
    const a = t * 0.3 * dir + (i / orbit) * TAU;
    const p: Pt = [x + Math.cos(a) * r * 1.6, y + Math.sin(a) * r * 1.25];
    const q: Pt = [x + Math.cos(a - 0.5 * dir) * r * 1.6, y + Math.sin(a - 0.5 * dir) * r * 1.25];
    streak(ctx, q, p, 1.2, color, 0.9);
    glow(ctx, p[0], p[1], 3, '#ffffff', 0.8);
  }

  if (max) {
    // lightning crackling out of the head, new bolts every other frame
    const rnd = seeded(Math.floor(t / 2) * 31.7);
    for (let i = 0; i < 4; i++) {
      const a = rnd(i) * TAU;
      const len = r * (1.6 + rnd(i + 9) * 1.6);
      lightning(ctx, [x, y], [x + Math.cos(a) * len, y + Math.sin(a) * len], rnd, len * 0.45, 0.9, color, 0.9, i * 50);
    }
  }
  ctx.restore();
}

/**
 * The shot in electric plasma: a plasma globe for a head (filaments crawling to its boiling rim),
 * a comet tail with crackling arcs whipping along it and discharges forking off the head. The MAX
 * one: a bigger globe in a second, fainter shell, more arcs, more discharges.
 */
function drawPlasmaShot(
  ctx: Ctx,
  x: number,
  y: number,
  floor: number,
  size: number,
  dir: number,
  t: number,
  color: string,
  max: boolean,
): void {
  const s = size;
  const r = s * 0.34;
  const rnd = crackle(x * 0.13, t);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  floorLight(ctx, x, floor, s * 1.1, color, 0.5 * Math.max(0.15, 1 - (floor - y) / 140));
  glow(ctx, x, y, s * (max ? 1.6 : 1.15), color, (max ? 0.5 : 0.36) * (0.85 + 0.15 * rnd(1)));
  const tailLen = s * (max ? 2.1 : 1.6);
  cometTail(ctx, x, y, r * 0.8, dir, tailLen, y + Math.sin(t * 0.3) * s * 0.06, color);
  // arcs whipping along the tail
  const arcs = max ? 5 : 3;
  for (let i = 0; i < arcs; i++) {
    const end: Pt = [x - dir * tailLen * (0.55 + rnd(i + 10) * 0.45), y + (rnd(i + 20) - 0.5) * s * 0.7];
    arc(ctx, bolt([x, y], end, rnd, s * 0.4, i * 40), max ? 1 : 0.8, color, 0.95, true);
  }
  // discharges forking off the head (a new set every other frame)
  const jumps = max ? 4 : 2;
  for (let i = 0; i < jumps; i++) {
    // mostly forward and up/down: not into the tail
    const a = (dir > 0 ? 0 : Math.PI) + (rnd(i + 30) - 0.5) * Math.PI * 1.5;
    const len = r * (1.5 + rnd(i + 40) * (max ? 1.8 : 1.1));
    forked(
      ctx,
      [x, y],
      [x + Math.cos(a) * len, y + Math.sin(a) * len],
      rnd,
      0.8,
      color,
      0.9,
      max ? 2 : 1,
      300 + i * 60,
    );
  }
  if (max) plasmaBall(ctx, x, y, r * 2.1, t + 7, color, 0.4, 0, x * 0.3 + 9);
  plasmaBall(ctx, x, y, r * 1.35, t, color, 1, max ? 8 : 6, x * 0.3);
  ctx.restore();
}

/**
 * The shot landing (k from 0 to 1): a white flash, a glow, a shockwave ring opening up (a second,
 * wider one for MAX), spikes of light shooting out and sparks flying on the way the shot flew.
 * `size`: how far it reaches.
 */
export function drawBurst(
  ctx: Ctx,
  x: number,
  y: number,
  size: number,
  k: number,
  dir: number,
  color: string,
  max: boolean,
  rnd: (n: number) => number,
  style: VfxStyle = 'glow',
): void {
  if (style === 'plasma') {
    drawPlasmaBurst(ctx, x, y, size, k, dir, color, max, rnd);
    return;
  }
  if (style === 'sound') {
    drawSoundBurst(ctx, x, y, size, k, dir, color, max, rnd);
    return;
  }
  const R = size / 2;
  const e = ease(k);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, x, y, R * (0.9 + 0.4 * e), color, 0.7 * (1 - k));
  if (k < 0.4) orb(ctx, x, y, R * 0.55 * (1 - k / 0.4) + 2, color);
  // shockwave rings
  const ring = (radius: number, alpha: number, width: number) =>
    beam(
      ctx,
      () => {
        ctx.beginPath();
        ctx.ellipse(x, y, radius, radius * 0.85, 0, 0, TAU);
      },
      width,
      color,
      alpha,
    );
  ring(R * (0.25 + 0.85 * e), 1 - k, 3 * (1 - k) + 0.4);
  if (max) ring(R * (0.15 + 1.15 * e * e), (1 - k) * 0.8, 2 * (1 - k) + 0.4);
  // spikes
  const rays = max ? 14 : 9;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * TAU + rnd(i) * 0.5;
    const len = R * (0.5 + rnd(i + 20) * 0.7) * (0.4 + 0.9 * e);
    spike(ctx, x, y, a, len, R * 0.09 * (1 - k) + 0.5, color, 1 - k);
  }
  // sparks
  const sparks = max ? 18 : 10;
  for (let i = 0; i < sparks; i++) {
    const a = (rnd(i + 60) - 0.5) * Math.PI * 1.6 + (dir > 0 ? 0 : Math.PI);
    const d = R * (0.5 + rnd(i + 80) * 1.1) * e;
    const drop = k * k * R * 0.5;
    const head: Pt = [x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8 + drop];
    const tail: Pt = [x + Math.cos(a) * d * 0.7, y + Math.sin(a) * d * 0.56 + drop * 0.6];
    streak(ctx, tail, head, 1.3, color, 1 - k);
  }
  ctx.restore();
}

/**
 * The plasma shot landing (k from 0 to 1): the globe bursting (a white flash, the globe swelling
 * and fading), an electric shockwave ring, forked discharges shooting out and crackling, sparks
 * flying on. MAX: a second ring and more, longer discharges.
 */
function drawPlasmaBurst(
  ctx: Ctx,
  x: number,
  y: number,
  size: number,
  k: number,
  dir: number,
  color: string,
  max: boolean,
  rnd: (n: number) => number,
): void {
  const R = size / 2;
  const e = ease(k);
  const fade = 1 - k;
  // what crackles changes every couple of frames; where the discharges go stays
  const frame = Math.floor(k * (max ? 11 : 8));
  const cr = (n: number) => rnd(n + 500 + frame * 97);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, x, y, R * (0.9 + 0.4 * e), color, 0.7 * fade);
  if (k < 0.3) orb(ctx, x, y, R * 0.6 * (1 - k / 0.3) + 2, color);
  if (k < 0.7) plasmaBall(ctx, x, y, R * (0.3 + 0.25 * e), frame * 2, color, 1 - k / 0.7, max ? 7 : 5, x);
  electricRing(
    ctx,
    x,
    y,
    R * (0.3 + 0.85 * e),
    R * (0.3 + 0.85 * e) * 0.85,
    cr,
    R * 0.07,
    1.6 * fade + 0.4,
    color,
    fade,
  );
  if (max) {
    const r2 = R * (0.2 + 1.2 * e * e);
    electricRing(ctx, x, y, r2, r2 * 0.85, n => cr(n + 200), R * 0.09, 1.1 * fade + 0.3, color, fade * 0.8);
  }
  // forked discharges, reaching out and then dying off
  const rays = max ? 9 : 6;
  for (let i = 0; i < rays; i++) {
    if (k > 0.5 && rnd(i + 70) < (k - 0.5) * 2) continue;
    const a = (i / rays) * TAU + rnd(i) * 0.6;
    const len = R * (0.6 + rnd(i + 20) * 0.6) * (0.45 + 0.85 * e);
    forked(ctx, [x, y], [x + Math.cos(a) * len, y + Math.sin(a) * len], cr, 1.1 * fade + 0.3, color, fade, 2, i * 70);
  }
  // sparks flying on
  const sparks = max ? 16 : 9;
  for (let i = 0; i < sparks; i++) {
    const a = (rnd(i + 60) - 0.5) * Math.PI * 1.6 + (dir > 0 ? 0 : Math.PI);
    const d = R * (0.5 + rnd(i + 80) * 1.1) * e;
    const drop = k * k * R * 0.5;
    const head: Pt = [x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8 + drop];
    const tail: Pt = [x + Math.cos(a) * d * 0.7, y + Math.sin(a) * d * 0.56 + drop * 0.6];
    streak(ctx, tail, head, 1.2, color, fade);
  }
  ctx.restore();
}

// ---------- hits and guards ----------

/**
 * A blow landing (k from 0 to 1): a white flash, a thick star of light (long across, shorter up and
 * down and between), billows of light swelling out of it (its volume), spikes shooting out mostly
 * away from the attacker (`dir`), sparks flying on with the blow. Golden yellow; a heavy one is
 * orange and red, with more of it all and a crescent slash opening on the far side.
 */
export function drawHit(
  ctx: Ctx,
  x: number,
  y: number,
  size: number,
  k: number,
  dir: number,
  heavy: boolean,
  rnd: (n: number) => number,
): void {
  const R = size / 2;
  const [main, edge] = heavy ? ['#fb923c', '#ef4444'] : ['#fde047', '#f59e0b'];
  const e = ease(k);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, x, y, R * 1.05, edge, 0.6 * (1 - k));
  // the billows: round puffs of light swelling out, mostly with the blow, each lit from the middle
  const billows = heavy ? 9 : 6;
  for (let i = 0; i < billows; i++) {
    const a = (i / billows) * TAU + rnd(i + 110) * 0.7;
    const ahead = 1 + 0.35 * Math.cos(a) * dir;
    const d = R * (0.16 + 0.4 * e) * (0.75 + rnd(i + 120) * 0.5) * ahead;
    const r = R * (0.2 + 0.14 * rnd(i + 130)) * (0.7 + 0.6 * e) * ahead;
    const bx = x + Math.cos(a) * d;
    const by = y + Math.sin(a) * d * 0.85;
    const f = (1 - k) ** 1.4;
    glow(ctx, bx, by, r * 1.25, edge, 0.75 * f);
    // the bright side faces the flash
    glow(ctx, bx - Math.cos(a) * r * 0.3, by - Math.sin(a) * r * 0.3, r * 0.7, main, 0.8 * f);
  }
  if (k < 0.55) {
    const f = 1 - k / 0.55;
    orb(ctx, x, y, R * 0.56 * f + 1, main);
    // the star
    const tilt = (rnd(99) - 0.5) * 0.5;
    for (let i = 0; i < 8; i++) {
      const a = tilt + (i / 8) * TAU;
      const reach = i % 2 ? 0.55 : i % 4 ? 0.7 : 1.1;
      spike(ctx, x, y, a, R * reach * (0.6 + 0.4 * f), R * (i % 2 ? 0.2 : 0.3) * f + 0.5, main, f);
    }
  }
  // spikes, mostly away from the attacker
  const rays = heavy ? 12 : 8;
  for (let i = 0; i < rays; i++) {
    const back = i % 4 === 3;
    const a = (dir > 0 ? 0 : Math.PI) + (back ? Math.PI : 0) + (rnd(i) - 0.5) * (back ? 1.2 : 2.2);
    const len = R * (0.55 + rnd(i + 10) * 0.6) * (back ? 0.5 : 1) * (0.5 + 0.7 * e);
    spike(ctx, x, y, a, len, R * 0.15 * (1 - k) + 0.4, i % 2 ? main : edge, 1 - k);
  }
  // heavy: a crescent slash on the far side
  if (heavy && k < 0.85) {
    const f = 1 - k / 0.85;
    const a0 = dir > 0 ? 0 : Math.PI;
    crescent(ctx, x, y, R * (0.5 + 0.55 * e), a0, 1.25, R * 0.5 * (0.5 + 0.5 * f), main, f);
  }
  // sparks flying on with the blow, falling
  const sparks = heavy ? 16 : 10;
  for (let i = 0; i < sparks; i++) {
    const a = (dir > 0 ? 0 : Math.PI) + (rnd(i + 30) - 0.5) * 2.2;
    const d = R * (0.5 + rnd(i + 50) * 0.9) * e;
    const drop = k * k * R * 0.5;
    const head: Pt = [x + Math.cos(a) * d, y + Math.sin(a) * d + drop];
    const tail: Pt = [x + Math.cos(a) * d * 0.65, y + Math.sin(a) * d * 0.65 + drop * 0.5];
    streak(ctx, tail, head, (heavy ? 2.4 : 1.8) * (0.6 + rnd(i + 70) * 0.7), main, 1 - k);
  }
  ctx.restore();
}

/**
 * The slash of a spinning blow (k from 0 to 1): a wide, flat crescent of light in the special's color
 * cutting across the target the way the blow goes (`dir`), opening fast and thinning out. `tilt`:
 * radians, so a run of hits doesn't stamp the same mark.
 */
export function drawSlash(
  ctx: Ctx,
  x: number,
  y: number,
  size: number,
  k: number,
  dir: number,
  color: string,
  tilt: number,
): void {
  const R = size / 2;
  const e = ease(k, 3);
  const f = 1 - k;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(x, y);
  ctx.rotate(tilt);
  // seen nearly edge-on, like the ring: its near side, sweeping past the target
  ctx.scale(1, 0.34);
  const r = R * (0.75 + 0.3 * e);
  crescent(ctx, -dir * R * 0.3 * (1 - e), 0, r, Math.PI / 2 - dir * 0.75 * e, 1.5, R * 0.95 * f + 1, color, f ** 0.7);
  ctx.restore();
}

/**
 * A blow stopped by a guard (k from 0 to 1): a big energy shield bulging toward the attacker
 * (`toward`: their side), a translucent lens of blue light edged by a bright rim, a ripple running
 * out and sparks glancing back off it.
 */
export function drawGuard(
  ctx: Ctx,
  x: number,
  y: number,
  size: number,
  k: number,
  toward: number,
  rnd: (n: number) => number,
): void {
  const R = size / 2;
  const e = ease(k, 3);
  const fade = 1 - k * k;
  const a0 = toward > 0 ? 0 : Math.PI;
  const span = 1.05;
  const r = R * (0.9 + 0.12 * e);
  const ry = 1.2; // the shield is a bit taller than wide
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(x, y);
  ctx.scale(1, ry);
  // the lens: its face crisp and bright, the light melting away behind it, the ends in points
  crescent(ctx, 0, 0, r, a0, span * 1.12, R * 0.5, '#38bdf8', fade);
  // the ripple running out
  crescent(ctx, 0, 0, r + R * 0.45 * e, a0, span * 0.9, R * 0.12, '#7dd3fc', (1 - k) * 0.6);
  // the flash where it was struck
  if (k < 0.4) orb(ctx, Math.cos(a0) * r, 0, R * 0.4 * (1 - k / 0.4) + 1, '#38bdf8');
  ctx.restore();
  // sparks glancing back off it toward the attacker
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 8; i++) {
    const a = a0 + (rnd(i + 20) - 0.5) * 1.8;
    const d0 = r * 0.95;
    const d = d0 + R * (0.35 + rnd(i + 40) * 0.6) * e;
    const drop = k * k * R * 0.3;
    streak(
      ctx,
      [x + Math.cos(a) * (d0 + (d - d0) * 0.5), y + Math.sin(a) * (d0 + (d - d0) * 0.5) * ry + drop * 0.5],
      [x + Math.cos(a) * d, y + Math.sin(a) * d * ry + drop],
      1.2,
      '#38bdf8',
      1 - k,
    );
  }
  ctx.restore();
}

// ---------- the uppercut ----------

/**
 * The uppercut, from the floor to the fist: a pillar of light widening and brightening toward the
 * fist, strands of energy spiraling up around it (the far side dimmer), sparks rising, a shockwave
 * on the floor as it takes off and a star of light at the fist. The MAX one is wider, with three
 * strands, more sparks, a stronger glow, lightning running up the pillar and a bigger star.
 */
export function drawRising(
  ctx: Ctx,
  fistX: number,
  floor: number,
  top: number,
  t: number,
  color: string,
  facing: number,
  max: boolean,
  alpha: number,
  style: VfxStyle = 'glow',
): void {
  const plasma = style === 'plasma';
  const sound = style === 'sound';
  const len = Math.max(1, floor - top);
  const wide = max ? 20 : 13;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha;
  // the glow around the pillar
  ctx.save();
  ctx.translate(fistX, top + len * 0.55);
  ctx.scale(1, (len * 0.65) / (wide * 2.6));
  glow(ctx, 0, 0, wide * 2.6, color, max ? 0.6 : 0.4);
  ctx.restore();
  // the shockwave on the floor
  if (t < 16) {
    const k = t / 16;
    const rx = 10 + ease(k) * (max ? 60 : 42);
    beam(
      ctx,
      () => {
        ctx.beginPath();
        ctx.ellipse(fistX, floor, rx, rx * 0.18, 0, 0, TAU);
      },
      2 * (1 - k) + 0.4,
      color,
      (1 - k) * alpha,
    );
  }
  // the pillar: soft glows stacked along it, then a smooth tapered body and a white-hot core, thin
  // and faint at the floor, wide and bright toward the fist
  // half as wide as it gets at height j, closing like a flame at the fist. Sound: only the thin
  // bright axis of the wave
  const half = (j: number) =>
    (1 + (j / len) * wide) * Math.sqrt(Math.min(1, (1 - j / len) / (sound ? 0.45 : 0.3))) * (sound ? 0.45 : 1);
  const wob = (j: number) => Math.sin(j * 0.07 - t * 0.8) * 3 * (1 - j / len);
  for (let j = 0; j <= len; j += 12) {
    const u = j / len;
    glow(ctx, fistX + wob(j), floor - j, (3 + u * wide) * 1.8, color, alpha * 0.28 * (0.2 + u));
  }
  const layers = view.lite ? 3 : 9;
  const body = Array.from({ length: layers }, (_, i) => {
    const u = i / layers;
    return [1.4 - u * 0.9, deep(color), (0.36 + u * 1.15) / layers] as const;
  });
  for (const [w, c, a] of [...body, [0.5, color, 0.3], [0.32, color, 0.4], [0.16, '#ffffff', 0.9]] as const) {
    const g = ctx.createLinearGradient(0, floor, 0, top);
    g.addColorStop(0, rgba(c, 0));
    g.addColorStop(0.5, rgba(c, a * 0.55));
    g.addColorStop(1, rgba(c, a));
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let j = 0; j <= len; j += 5) ctx.lineTo(fistX + wob(j) - half(j) * w, floor - j);
    // the tip, a bit past the fist
    ctx.lineTo(fistX, top - (sound ? 0 : wide * 0.3));
    for (let j = len; j >= 0; j -= 5) ctx.lineTo(fistX + wob(j) + half(j) * w, floor - j);
    ctx.closePath();
    ctx.fill();
  }
  // strands spiraling up, turning the way the fighter faces
  const strands = max ? 3 : 2;
  ctx.lineCap = 'round';
  if (plasma) plasmaPillar(ctx, fistX, floor, len, wide, t, facing, strands, color, max, alpha);
  if (sound) soundPillar(ctx, fistX, floor, len, wide, t, facing, color, max, alpha);
  for (let i = 0; i < (plasma || sound ? 0 : strands); i++) {
    let prev: Pt | null = null;
    for (let j = 0; j <= len; j += 3) {
      const u = j / len;
      const ang = j * 0.11 - t * 0.5 * facing + (i / strands) * TAU;
      const p: Pt = [fistX + Math.cos(ang) * (4 + u * wide * 1.1), floor - j];
      if (prev) {
        const near = Math.sin(ang) > 0;
        ctx.globalAlpha = alpha * (0.15 + u * 0.85) * (near ? 1 : 0.35);
        ctx.strokeStyle = near && u > 0.5 ? '#ffffff' : color;
        ctx.lineWidth = near ? 1.8 : 1.1;
        ctx.beginPath();
        ctx.moveTo(prev[0], prev[1]);
        ctx.lineTo(p[0], p[1]);
        ctx.stroke();
      }
      prev = p;
    }
  }
  ctx.globalAlpha = alpha;
  // sparks rising past the fist
  const rnd = seeded(fistX * 0.37);
  const sparks = max ? 14 : 7;
  for (let i = 0; i < sparks; i++) {
    const k = (t * 0.05 + i / sparks) % 1;
    const sx = fistX + (rnd(i) - 0.5) * wide * 3;
    const sy = floor - k * len * 1.2;
    streak(ctx, [sx, sy + 10], [sx, sy], 1.2, color, (1 - k) * alpha);
  }
  if (max) {
    // lightning running up the pillar, new bolts every other frame
    const lr = seeded(Math.floor(t / 2) * 17.3);
    for (let i = 0; i < 2; i++) {
      const x0 = fistX + (lr(i) - 0.5) * wide;
      lightning(
        ctx,
        [x0, floor],
        [fistX + (lr(i + 5) - 0.5) * wide, top],
        lr,
        wide * 1.6,
        1,
        color,
        0.9 * alpha,
        i * 40,
      );
    }
  }
  // the star at the fist (plasma: a globe, with thinner rays)
  const rays = max ? 8 : 4;
  const reach = (max ? 34 : 22) * (0.85 + Math.sin(t * 0.7) * 0.15);
  if (plasma) plasmaBall(ctx, fistX, top, reach * 0.42, t, color, alpha, max ? 8 : 5, fistX);
  else if (!sound) orb(ctx, fistX, top, reach * 0.45, color, alpha);
  if (sound) pulseRings(ctx, fistX, top, reach * 1.1, t, max ? 4 : 3, 1, color, alpha);
  for (let i = 0; i < rays; i++) {
    const a = t * 0.12 + (i / rays) * TAU;
    spike(ctx, fistX, top, a, reach * (i % 2 ? 0.6 : 1) * (plasma ? 1.2 : 1), plasma ? 2 : 4, color, alpha);
  }
  ctx.restore();
}

/**
 * The plasma uppercut's strands: crackling arcs spiraling up the pillar (the far side dimmer),
 * and discharges jumping off it sideways.
 */
function plasmaPillar(
  ctx: Ctx,
  fistX: number,
  floor: number,
  len: number,
  wide: number,
  t: number,
  facing: number,
  strands: number,
  color: string,
  max: boolean,
  alpha: number,
): void {
  const rnd = crackle(fistX * 0.21, t);
  for (let i = 0; i < strands; i++) {
    // split the helix into runs on the near and the far side
    let run: Pt[] = [];
    let runNear = true;
    let runU = 0;
    const flush = () => {
      if (run.length > 1) arc(ctx, run, runNear ? 1 : 0.6, color, alpha * (0.25 + runU * 0.75) * (runNear ? 1 : 0.4));
    };
    for (let j = 0; j <= len; j += 4) {
      const u = j / len;
      const ang = j * 0.11 - t * 0.5 * facing + (i / strands) * TAU;
      const near = Math.sin(ang) > 0;
      const jit = (rnd(i * 200 + j) - 0.5) * (2 + u * 4);
      const p: Pt = [fistX + Math.cos(ang) * (4 + u * wide * 1.1) + jit, floor - j];
      if (near !== runNear && run.length) {
        run.push(p);
        flush();
        run = [];
      }
      runNear = near;
      runU = u;
      run.push(p);
    }
    flush();
  }
  // discharges jumping off the pillar, mostly near the top
  const jumps = max ? 5 : 3;
  for (let i = 0; i < jumps; i++) {
    const u = 0.3 + rnd(i + 900) * 0.7;
    const side = rnd(i + 910) < 0.5 ? -1 : 1;
    const from: Pt = [fistX + side * (2 + u * wide * 0.6), floor - u * len];
    const l = wide * (1 + rnd(i + 920) * 1.6);
    const a = (side > 0 ? 0 : Math.PI) - side * (rnd(i + 930) * 0.9);
    forked(ctx, from, [from[0] + Math.cos(a) * l, from[1] + Math.sin(a) * l], rnd, 0.8, color, alpha, 1, 600 + i * 40);
  }
}

// ---------- the spinning rush ----------

/** Points sampled around the rush ring. */
const RING_STEPS = 96;
/** How far behind the head the blade of light reaches (radians). */
const BLADE_TAIL = 2.8;
/** The blade's layers, deep to shallow: [how far in, color, alpha]; together they melt away inward. */
const BLADE: readonly [number, 'deep' | 'color', number][] = [
  [0.85, 'deep', 0.11],
  [0.72, 'deep', 0.13],
  [0.6, 'deep', 0.15],
  [0.48, 'deep', 0.18],
  [0.37, 'deep', 0.2],
  [0.26, 'color', 0.24],
  [0.15, 'color', 0.32],
];

/**
 * The rush ring around (x, cy), rx across and ry up and down: a band of light whose bright heads
 * race around it with fading tails (`heads`, `tail` radians long), turning the fighter's way. Seen
 * from slightly above: the far half (top) is drawn with layer 'back' (dimmer, behind the body), the
 * near half (bottom) with 'front' (thicker). `spin`: the heads' angle now. `look.blade`: each head
 * drags a broad sheet of light swept out inside the ring, like a blade cutting the air.
 */
export function drawRushRing(
  ctx: Ctx,
  x: number,
  cy: number,
  rx: number,
  ry: number,
  spin: number,
  facing: number,
  heads: number,
  tail: number,
  color: string,
  alpha: number,
  layer: 'back' | 'front' | 'all',
  look: { t: number; style: VfxStyle; blade?: boolean } = { t: 0, style: 'glow' },
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  // the band and the heads grow with the ring (sized for a ring 60 game pixels across each way)
  const z = Math.max(0.6, rx / 60);
  const at = (a: number): Pt => [x + Math.cos(a) * rx, cy + Math.sin(a) * ry];
  const hidden = (near: boolean) => (layer === 'front' && !near) || (layer === 'back' && near);
  // the far side is dimmer: the light fades evenly from the near edge of the ring to the far one
  const paint = (c: string, k: number) => {
    const g = ctx.createLinearGradient(0, cy - ry, 0, cy + ry);
    g.addColorStop(0, rgba(c, alpha * k * 0.4));
    g.addColorStop(1, rgba(c, alpha * k));
    return g;
  };
  // the faint band all around, so the ring reads as one piece: one smooth stroke per half
  ctx.lineCap = 'butt';
  for (const near of [false, true]) {
    if (hidden(near)) continue;
    for (const [w, c, a] of [
      [16, deep(color), 0.06],
      [12, deep(color), 0.08],
      [8, deep(color), 0.12],
      [4.8, deep(color), 0.22],
      [2.2, color, 0.55],
    ] as const) {
      ctx.strokeStyle = paint(c, a);
      ctx.lineWidth = w * z;
      ctx.beginPath();
      ctx.ellipse(x, cy, rx, ry, 0, near ? 0 : Math.PI, near ? Math.PI : TAU);
      ctx.stroke();
    }
  }
  // the bright tail behind each head: one ribbon, widest at the head and tapering to a point, cut
  // where the ring passes from the near half to the far one
  const edge = (from: number, to: number, back: (a: number) => number, w: number) => {
    const n = Math.max(3, Math.ceil((Math.abs(to - from) / TAU) * RING_STEPS));
    for (let i = 0; i <= n; i++) {
      const a = from + ((to - from) * i) / n;
      const h = w * z * Math.max(0, 1 - back(a) / tail) ** 0.8 * (0.85 + 0.15 * Math.sin(a));
      ctx.lineTo(x + Math.cos(a) * (rx + h), cy + Math.sin(a) * (ry + h));
    }
  };
  // the blade's inner edge, reaching `depth` of the way to the middle at the head
  const sheet = (from: number, to: number, back: (a: number) => number, depth: number) => {
    const n = Math.max(3, Math.ceil((Math.abs(to - from) / TAU) * RING_STEPS));
    for (let i = 0; i <= n; i++) {
      const a = from + ((to - from) * i) / n;
      const k = 1 - depth * Math.max(0, 1 - back(a) / BLADE_TAIL) ** 0.7;
      ctx.lineTo(x + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k);
    }
  };
  for (let h = 0; h < heads; h++) {
    const head = spin + (h / heads) * TAU;
    const back = (a: number) => Math.abs(head - a);
    // the tail from its low angle to its high one, half a turn at a time
    const lo = facing > 0 ? head - tail : head;
    const hi = lo + tail;
    for (let from = lo; from < hi - 1e-6;) {
      const half = Math.floor(from / Math.PI + 1e-6);
      const to = Math.min(hi, (half + 1) * Math.PI);
      if (!hidden(half % 2 === 0)) {
        for (const [depth, c, k] of look.blade ? BLADE : []) {
          ctx.fillStyle = paint(tone(c, color), k);
          ctx.beginPath();
          sheet(from, to, back, 0);
          sheet(to, from, back, depth);
          ctx.closePath();
          ctx.fill();
        }
        for (const [w, c, k] of [
          [10.5, deep(color), 0.07],
          [8.6, deep(color), 0.09],
          [7, deep(color), 0.13],
          [5.5, deep(color), 0.2],
          [4.2, color, 0.35],
          [3, color, 0.6],
          [1.5, '#ffffff', 1],
        ] as const) {
          ctx.fillStyle = paint(c, k);
          ctx.beginPath();
          edge(from, to, back, w);
          edge(to, from, back, -w);
          ctx.closePath();
          ctx.fill();
        }
      }
      from = to;
    }
  }
  ctx.lineCap = 'round';
  ctx.globalAlpha = 1;
  if (look.style === 'sound') soundBelt(ctx, x, cy, rx, ry, look.t, facing, z, color, alpha, layer);
  if (look.style === 'plasma') {
    // plasma: electricity crawling along the belt, its edge jittering
    const rnd = crackle(rx, look.t);
    for (const near of [false, true]) {
      if (hidden(near)) continue;
      const [from, to] = near ? [0, Math.PI] : [Math.PI, TAU];
      for (let n = 0; n < 2; n++) {
        const r = (m: number) => rnd(m + n * 300 + (near ? 0 : 150));
        electricRing(
          ctx,
          x,
          cy,
          rx,
          ry,
          r,
          ry * 0.45,
          (near ? 0.8 : 0.5) * z,
          color,
          alpha * (near ? 0.75 : 0.35),
          from,
          to,
        );
      }
    }
  }
  // a glow on each head (plasma: a little globe, with discharges forking off it)
  for (let h = 0; h < heads; h++) {
    const a = spin + (h / heads) * TAU;
    const near = Math.sin(a) >= 0;
    if (hidden(near)) continue;
    const [hx, hy] = at(a);
    const da = near ? 1 : 0.5;
    // sound: the wave alone carries the motion
    if (look.style === 'sound') continue;
    if (look.style !== 'plasma') {
      orb(ctx, hx, hy, (near ? 7 : 5) * z, color, alpha * da);
      continue;
    }
    plasmaBall(ctx, hx, hy, (near ? 5 : 3.5) * z, look.t, color, alpha * da, 4, h * 7 + rx);
    const rnd = crackle(h * 31 + rx, look.t);
    for (let i = 0; i < 2; i++) {
      const out = a + (rnd(i) - 0.5) * 0.9;
      const d = 1 + (rnd(i + 5) - 0.3) * 0.35;
      const to: Pt = [x + Math.cos(out) * rx * d, cy + Math.sin(out) * ry * d - rnd(i + 9) * 10 * z];
      forked(ctx, [hx, hy], to, rnd, 0.7 * z, color, alpha * da * 0.85, 1, i * 50);
    }
  }
  ctx.restore();
}

/** Speed lines streaming off behind the rush (drawn behind the body). */
export function drawRushStreaks(
  ctx: Ctx,
  x: number,
  cy: number,
  rx: number,
  ry: number,
  t: number,
  facing: number,
  count: number,
  len: number,
  color: string,
  alpha: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const off = (t * 5 + i * 11) % 26;
    const lx = x - facing * (rx + 4 + off);
    const ly = cy - ry + ((i + 0.5) / count) * ry * 2;
    streak(ctx, [lx - facing * len, ly], [lx, ly], 1.4, color, alpha * (1 - off / 26) * 0.8);
  }
  ctx.restore();
}

/** The spin's light pooled on the floor, with rings of wind running out along it from under the feet. */
export function drawRushFloor(
  ctx: Ctx,
  x: number,
  floor: number,
  rx: number,
  t: number,
  color: string,
  alpha: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  floorLight(ctx, x, floor, rx * 1.5, color, 0.75 * alpha);
  for (let i = 0; i < 2; i++) {
    const k = (t / 14 + i / 2) % 1;
    const r = rx * (0.35 + 0.95 * ease(k));
    const trace = () => {
      ctx.beginPath();
      ctx.ellipse(x, floor, r, r * 0.13, 0, 0, TAU);
    };
    beam(ctx, trace, 1.6 * (1 - k) + 0.3, color, alpha * (1 - k) * 0.7);
  }
  ctx.restore();
}

/** A glow behind the body during the MAX rush. */
export function drawRushGlow(
  ctx: Ctx,
  x: number,
  cy: number,
  rx: number,
  t: number,
  color: string,
  alpha: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(x, cy);
  ctx.scale(1, 0.75);
  glow(ctx, 0, 0, rx * 1.4 * (1 + Math.sin(t * 0.6) * 0.06), color, 0.5 * alpha);
  ctx.restore();
}

/** Sparks flung off the MAX rush ring's heads, along the spin. */
export function drawRushSparks(
  ctx: Ctx,
  x: number,
  cy: number,
  rx: number,
  ry: number,
  spin: number,
  t: number,
  facing: number,
  count: number,
  color: string,
  alpha: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const life = (t + i * 3) % 12;
    const k = life / 12;
    const a = spin + (i / count) * TAU;
    const out = 1 + k * 0.5;
    const head: Pt = [
      x + Math.cos(a) * rx * out - facing * Math.sin(a) * life * 1.6,
      cy + Math.sin(a) * ry * out - life * 0.9,
    ];
    const tail: Pt = [x + Math.cos(a) * rx * (out - 0.12), cy + Math.sin(a) * ry * (out - 0.12) - life * 0.5];
    streak(ctx, tail, head, 1.3, i % 3 ? color : '#ffffff', alpha * (1 - k));
  }
  ctx.restore();
}

// ---------- sound waves ----------

/**
 * An arc of a circle around (x, y), radius r, from a0 - span to a0 + span, its radius rippling
 * (`amp` deep, `freq` waves per radian, shifted by `phase`): a sound wave front, drawn as a beam.
 */
function waveArc(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  a0: number,
  span: number,
  amp: number,
  freq: number,
  phase: number,
  width: number,
  color: string,
  alpha: number,
  squash = 1,
): void {
  if (alpha <= 0 || r <= 0) return;
  const steps = Math.max(10, Math.round(span * 24));
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 - span + (2 * span * i) / steps;
    // the ripple fades toward the arc's ends, so they taper off cleanly
    const edge = Math.sin((Math.PI * i) / steps);
    const rr = r + Math.sin(a * freq + phase) * amp * edge;
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * squash]);
  }
  beam(ctx, () => polyline(ctx, pts), width, color, alpha);
}

/** Rings rippling out of (x, y) up to radius `reach`, one after another (`count` alive at a time). */
function pulseRings(
  ctx: Ctx,
  x: number,
  y: number,
  reach: number,
  t: number,
  count: number,
  squash: number,
  color: string,
  alpha: number,
): void {
  for (let i = 0; i < count; i++) {
    const k = (t * 0.045 + i / count) % 1;
    const r = reach * (0.2 + 0.8 * ease(k));
    waveArc(
      ctx,
      x,
      y,
      r,
      0,
      Math.PI,
      r * 0.012,
      8,
      t * 0.3 + i,
      1.1 * (1 - k) + 0.3,
      color,
      alpha * (1 - k) * 0.8,
      squash,
    );
  }
}

/** A point on a wave's axis and the way it swings there (nx, ny: a unit vector). */
interface AxisPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/**
 * A sound wave as a woven sheaf of fine lines: the same curve drawn `lines` times, from nearly flat
 * to its full swing, each a bit out of step with the last, so they fan out at the crests, cross into
 * a mesh (with a second, smaller sheaf) and pinch together on the axis. `at(u)`: the axis, u from `from` to `to`; `swing(u)`: how
 * far the wave reaches there, in game pixels; `waves`: whole crests for u from 0 to 1 (so it closes
 * on itself around a ring); `phase`: slides it along.
 */
function waveMesh(
  ctx: Ctx,
  at: (u: number) => AxisPoint,
  swing: (u: number) => number,
  waves: number,
  phase: number,
  lines: number,
  width: number,
  color: string,
  alpha: number,
  from = 0,
  to = 1,
): void {
  if (alpha <= 0) return;
  const slow = Math.max(1, Math.round(waves * 0.6));
  const steps = Math.max(16, Math.ceil((to - from) * waves * 32));
  const axis: AxisPoint[] = [];
  const reach: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = from + ((to - from) * i) / steps;
    axis.push(at(u));
    reach.push(swing(u));
  }
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = width;
  const main = Math.ceil(lines * 0.6);
  const rich = deep(color);
  for (let l = 0; l < lines; l++) {
    // two in five belong to a second, smaller sheaf out of step with the first: they cross into a mesh
    const second = l >= main;
    const s = second ? (0.7 * (l - main + 1)) / (lines - main) : (l + 1) / main;
    const shift = second ? 1.5 : 0;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = (from + ((to - from) * i) / steps) * TAU;
      const a = u * waves - phase + s * 1.1 + shift;
      // the crests lean, like a wave about to break
      const v =
        Math.sin(a + 0.45 * Math.sin(a)) * 0.68 + Math.sin(u * slow + phase * 0.55 - s * 1.3 + 1 + shift) * 0.42;
      const d = v * s * reach[i];
      const p = axis[i];
      if (i) ctx.lineTo(p.x + p.nx * d, p.y + p.ny * d);
      else ctx.moveTo(p.x + p.nx * d, p.y + p.ny * d);
    }
    // the inner lines, bunched near the axis, burn whiter; the outer ones keep the color
    ctx.strokeStyle = l % 3 === 0 && s < 0.5 ? '#ffffff' : s < 0.6 ? color : rich;
    ctx.globalAlpha = alpha * (0.8 - 0.35 * s);
    ctx.stroke();
  }
  ctx.restore();
}

/** A ring of woven sound wave around (x, y) at radius r, swinging `reach` in and out of it. */
function waveRing(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  waves: number,
  reach: number,
  phase: number,
  lines: number,
  width: number,
  color: string,
  alpha: number,
): void {
  const at = (u: number): AxisPoint => {
    const nx = Math.cos(u * TAU);
    const ny = Math.sin(u * TAU);
    return { x: x + nx * r, y: y + ny * r, nx, ny };
  };
  waveMesh(ctx, at, () => reach, waves, phase, lines, width, color, alpha);
}

/**
 * The shot as sound: a woven wave (waveMesh) streaming out behind its front (tall at
 * the front, dying away toward the tail, bouncing like a live audio meter), a couple of wave fronts
 * ahead. The MAX one: a longer, taller wave, rings pulsing around it.
 */
function drawSoundShot(
  ctx: Ctx,
  x: number,
  y: number,
  floor: number,
  size: number,
  dir: number,
  t: number,
  color: string,
  max: boolean,
): void {
  const s = size;
  const r = s * 0.26 * (1 + Math.sin(t * 0.8) * 0.08);
  const a0 = dir > 0 ? 0 : Math.PI;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  floorLight(ctx, x, floor, s * 1.1, color, 0.5 * Math.max(0.15, 1 - (floor - y) / 140));
  glow(ctx, x, y, s * (max ? 1.6 : 1.15), color, max ? 0.5 : 0.36);
  // the wave: its tallest crests on the hit area, the rest sliding away behind
  const len = s * (max ? 2.5 : 1.9);
  const tip = x + dir * r * 2;
  const total = len + r * 2;
  waveMesh(
    ctx,
    u => ({ x: tip - dir * u * total, y, nx: 0, ny: 1 }),
    // full on the hit area, dying away behind
    u => s * (max ? 0.85 : 0.72) * Math.sin(Math.PI * u ** 0.6) ** 2,
    max ? 5 : 4,
    t * 0.32,
    max ? 30 : 24,
    0.5,
    color,
    1,
  );
  // the bright axis
  streak(ctx, [tip - dir * total, y], [x, y], 1.1, color, 0.9);
  streak(ctx, [tip, y], [x, y], 1.1, color, 0.9);
  // wave fronts ahead
  const fronts = max ? 3 : 2;
  for (let j = 0; j < fronts; j++) {
    const k = (t * 0.07 + j / fronts) % 1;
    const rr = r * (1.1 + k * 2.4);
    crescent(ctx, x, y, rr, a0, 1.05 - 0.25 * k, s * 0.12 * (1 - k) + 1, color, (1 - k) * 0.8);
  }
  if (max) pulseRings(ctx, x, y, s * 1.1, t, 3, 1, color, 0.4);
  ctx.restore();
}

/**
 * The sound shot landing (k from 0 to 1): a ring of woven wave
 * bursting open and fading, and a few sparks. MAX: a second, wider
 * ring.
 */
function drawSoundBurst(
  ctx: Ctx,
  x: number,
  y: number,
  size: number,
  k: number,
  dir: number,
  color: string,
  max: boolean,
  rnd: (n: number) => number,
): void {
  const R = size / 2;
  const e = ease(k);
  const fade = 1 - k;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, x, y, R * (0.9 + 0.4 * e), color, 0.65 * fade);
  waveRing(ctx, x, y, R * (0.3 + 0.6 * e), max ? 8 : 6, R * 0.3 * (1 - k * 0.5), k * 7, 16, 0.5, color, fade);
  if (max && k > 0.12) {
    const k2 = (k - 0.12) / 0.88;
    waveRing(ctx, x, y, R * (0.4 + 0.85 * ease(k2)), 10, R * 0.2 * (1 - k2 * 0.5), -k * 7, 12, 0.5, color, 1 - k2);
  }
  for (let i = 0; i < (max ? 10 : 6); i++) {
    const a = (rnd(i + 60) - 0.5) * Math.PI * 1.6 + (dir > 0 ? 0 : Math.PI);
    const d = R * (0.5 + rnd(i + 80) * 1.1) * e;
    const head: Pt = [x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8];
    const tail: Pt = [x + Math.cos(a) * d * 0.7, y + Math.sin(a) * d * 0.56];
    streak(ctx, tail, head, 1.1, color, fade);
  }
  ctx.restore();
}

/**
 * The sound uppercut's detail: a woven wave running up the pillar, swinging across it (wider
 * toward the fist, bouncing and climbing).
 */
function soundPillar(
  ctx: Ctx,
  fistX: number,
  floor: number,
  len: number,
  wide: number,
  t: number,
  facing: number,
  color: string,
  max: boolean,
  alpha: number,
): void {
  waveMesh(
    ctx,
    u => ({ x: fistX + Math.sin(u * len * 0.07 - t * 0.8) * 3 * (1 - u), y: floor - u * len, nx: 1, ny: 0 }),
    // widest below the fist, pinched at both ends
    u => wide * 3.2 * Math.sin(Math.PI * u ** 1.4) ** 0.8,
    max ? 5 : 4,
    t * 0.4 * facing,
    max ? 28 : 22,
    0.5,
    color,
    alpha,
  );
}

/**
 * The sound rush belt's detail: a woven wave wrapped around it, swinging up and down across the
 * ring, bouncing and running around with the spin (the far side dimmer). Only the half for `layer`.
 */
function soundBelt(
  ctx: Ctx,
  x: number,
  cy: number,
  rx: number,
  ry: number,
  t: number,
  facing: number,
  z: number,
  color: string,
  alpha: number,
  layer: 'back' | 'front' | 'all',
): void {
  for (const near of [false, true]) {
    if ((layer === 'front' && !near) || (layer === 'back' && near)) continue;
    waveMesh(
      ctx,
      u => ({ x: x + Math.cos(u * TAU) * rx, y: cy + Math.sin(u * TAU) * ry, nx: 0, ny: 1 }),
      // smaller toward the sides, where the belt turns away
      u => ry * 1.7 * (0.35 + 0.65 * Math.abs(Math.sin(u * TAU))),
      8,
      t * 0.35 * facing,
      near ? 22 : 14,
      (near ? 0.55 : 0.45) * z,
      color,
      alpha * (near ? 0.95 : 0.45),
      near ? 0 : 0.5,
      near ? 0.5 : 1,
    );
  }
}

// ---------- a special starting ----------

/**
 * A special powering up (k from 0 to 1), at (x, y), reaching `size` across: energy rushing in to a
 * point, then a ring and a flash bursting out. In the teacher's style: light streaks rushing in
 * (glow), forked arcs (plasma) or rings closing in and a wave ring out (sound). `max`:
 * the MAX one: bigger, longer rays and a second ring.
 */
export function drawCharge(
  ctx: Ctx,
  x: number,
  y: number,
  size: number,
  k: number,
  color: string,
  style: VfxStyle,
  max: boolean,
  rnd: (n: number) => number,
): void {
  const R = size / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  glow(ctx, x, y, R * (0.7 + 0.5 * k), color, 0.55 * (1 - k * k));
  // gathering (first half): energy rushing in
  if (k < 0.55) {
    const g = k / 0.55;
    const count = max ? 14 : 9;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + rnd(i) * 0.4;
      const d0 = R * (1 - g * 0.75);
      const d1 = R * (0.75 - g * 0.6) * (0.8 + rnd(i + 9) * 0.4);
      const from: Pt = [x + Math.cos(a) * d0, y + Math.sin(a) * d0];
      const to: Pt = [x + Math.cos(a) * d1, y + Math.sin(a) * d1];
      if (style === 'plasma')
        arc(ctx, bolt(from, to, crackle(i, k * 30), R * 0.12, i * 17), 0.8, color, 0.9 * (1 - g * 0.3));
      else if (style !== 'sound') streak(ctx, from, to, 1.3, color, 0.9);
    }
    // sound: a ring of woven wave closing in
    if (style === 'sound')
      waveRing(ctx, x, y, R * (0.85 - g * 0.55), max ? 9 : 7, R * 0.22, k * 9, 20, 0.45, color, 0.9);
    if (style !== 'sound') orb(ctx, x, y, R * 0.1 + R * 0.25 * g, color, 0.6 + 0.4 * g);
  }
  // bursting out (from 40%)
  if (k > 0.4) {
    const b = (k - 0.4) / 0.6;
    const fade = 1 - b;
    if (b < 0.4 && style !== 'sound') orb(ctx, x, y, R * 0.45 * (1 - b / 0.4) + 1, color);
    const ring = (r: number, w: number, a: number, seed: number) => {
      if (style === 'sound')
        waveRing(ctx, x, y, r, max ? 10 : 7, R * 0.26 * (1 - b * 0.5), b * 7 + seed * 9, 18, w * 0.12 + 0.35, color, a);
      else if (style === 'plasma') electricRing(ctx, x, y, r, r, crackle(seed, b * 40), r * 0.08, w * 0.8, color, a);
      else
        beam(
          ctx,
          () => {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, TAU);
          },
          w,
          color,
          a,
        );
    };
    ring(R * (0.25 + 0.75 * ease(b)), 2.2 * fade + 0.4, fade, 1);
    if (max) ring(R * (0.15 + 1.1 * ease(b) * ease(b)), 1.6 * fade + 0.3, fade * 0.8, 2);
    const rays = max ? 12 : 8;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * TAU + rnd(i + 40) * 0.3;
      const len = R * (max ? 1.1 : 0.7) * (0.4 + 0.6 * ease(b)) * (i % 2 ? 0.6 : 1);
      if (style === 'plasma' && i % 2 === 0) {
        forked(
          ctx,
          [x, y],
          [x + Math.cos(a) * len, y + Math.sin(a) * len],
          crackle(i, b * 40),
          0.9,
          color,
          fade,
          1,
          i * 30,
        );
      } else spike(ctx, x, y, a, len, R * 0.06 * fade + 0.5, color, fade);
    }
  }
  ctx.restore();
}

// ---------- dust and smoke ----------

/** What the floor effects look like: dust thrown up by a landing body, a dash, a knocked-out body. */
export type DustKind = 'ground' | 'dash' | 'smoke';

/** A soft puff of dust or smoke: a round blob, denser in the middle. */
function puff(ctx: Ctx, x: number, y: number, r: number, color: string, alpha: number): void {
  if (r <= 0 || alpha <= 0) return;
  const g = ctx.createRadialGradient(x, y - r * 0.15, 0, x, y, r);
  g.addColorStop(0, rgba(color, alpha));
  g.addColorStop(0.55, rgba(color, alpha * 0.6));
  g.addColorStop(1, rgba(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

/**
 * Dust on the floor (k from 0 to 1), at (x, floor), `size` across. ground: a low cloud bursting
 * out to both sides with grit thrown up; dash: a streak of dust kicked back (`dir`: the way it
 * goes); smoke: a big cloud rolling the way the body flew (`dir`, 0 = both ways), slow to clear.
 * Matter, not light: drawn in normal blending, in the dust colors (darker first, lighter last).
 */
export function drawDust(
  ctx: Ctx,
  kind: DustKind,
  x: number,
  floor: number,
  size: number,
  k: number,
  dir: number,
  colors: readonly string[],
  rnd: (n: number) => number,
): void {
  const R = size / 2;
  const e = ease(k, 3);
  const fade = (1 - k) ** 1.5;
  ctx.save();
  const count = kind === 'smoke' ? 14 : kind === 'ground' ? 12 : 8;
  for (let i = 0; i < count; i++) {
    const u = rnd(i);
    const side = kind === 'dash' ? dir : dir !== 0 && kind === 'smoke' ? dir : i % 2 ? 1 : -1;
    let px: number;
    let py: number;
    let r: number;
    if (kind === 'dash') {
      // strung out behind, low, the far ones thinner
      px = x + side * R * (0.1 + u * 1.1) * (0.4 + 0.6 * e);
      py = floor - 2 - rnd(i + 20) * R * 0.25 - e * R * 0.15;
      r = R * (0.16 + 0.16 * (1 - u)) * (0.6 + 0.8 * e);
    } else if (kind === 'ground') {
      px = x + side * R * (0.05 + u * 0.95) * e;
      py = floor - 2 - rnd(i + 20) * R * 0.3 * (0.3 + e) - (1 - u) * R * 0.15 * e;
      r = R * (0.14 + 0.18 * rnd(i + 30)) * (0.5 + 0.9 * e);
    } else {
      const drift = dir === 0 ? side : side * (0.4 + 0.6 * rnd(i + 40));
      px = x + drift * R * (0.1 + u * 0.9) * e;
      py = floor - R * (0.1 + rnd(i + 20) * 0.45) * (0.4 + e) - k * R * 0.25;
      r = R * (0.16 + 0.2 * rnd(i + 30)) * (0.5 + 0.9 * e);
    }
    puff(ctx, px, py, r, colors[i % colors.length], fade * (kind === 'smoke' ? 0.6 : 0.55));
  }
  // grit thrown up by a hard landing, falling back
  if (kind === 'ground') {
    for (let i = 0; i < 8; i++) {
      const vx = (rnd(i + 60) - 0.5) * R * 1.6;
      const vy = R * (0.4 + rnd(i + 70) * 0.5);
      const gx = x + vx * e;
      const gy = floor - (vy * k * 2 - vy * k * k * 2.2);
      if (gy > floor) continue;
      ctx.fillStyle = rgba(colors[0], fade);
      ctx.beginPath();
      ctx.arc(gx, gy, 0.9, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}
