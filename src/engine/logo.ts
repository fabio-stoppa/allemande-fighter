// "Allemande Fighter" emblem: the school's crest (striped circle, treble clef, laurels and banner)
// redrawn as vectors, with FIGHTER underneath.
// Everything is drawn in "emblem units": the circle has radius 60 and center at (0, 0).
// The caller picks where and at what scale (drawEmblem). The intro (intro.ts) assembles the emblem
// gradually, by changing the EmblemState values.
import { SLAB, IMPACT } from './fonts.ts';

type Ctx = CanvasRenderingContext2D;

export const PALETTE = {
  red: '#c41e2e',
  deep: '#8e1322',
  wine: '#5c0b17',
  cream: '#f7e7cb',
  stripe: '#ecd0ae',
  gold: '#fcd34d',
};

/** How much of each part has appeared (0 to 1). With everything at 1 it's the finished emblem. */
export interface EmblemState {
  /** frames since the start: glint and sway */
  t: number;
  /** the striped circle growing */
  badge: number;
  /** the laurel leaves, bottom to top */
  laurel: number;
  /** the clef being drawn, like a pen */
  clef: number;
  /** the ALLEMANDE banner opening from the center outward */
  banner: number;
  /** FIGHTER dropping from above (1 = in place) */
  title: number;
  /** white flash over everything (0 = none) */
  flash: number;
}

export const EMBLEM_DONE: Readonly<EmblemState> = { t: 0, badge: 1, laurel: 1, clef: 1, banner: 1, title: 1, flash: 0 };

/** Vertical bounds of the emblem, in units (to fit it on screen). */
export const EMBLEM_TOP = -76;
export const EMBLEM_BOTTOM = 110;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const easeOut = (p: number) => 1 - (1 - clamp01(p)) ** 3;
export const easeBack = (p: number) => {
  p = clamp01(p);
  const c = 1.9;
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
};

/**
 * Draws the emblem with the circle's center at (x, y). `scale` = game pixels per unit.
 */
export function drawEmblem(ctx: Ctx, x: number, y: number, scale: number, s: EmblemState): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (s.badge > 0) drawBadge(ctx, easeBack(s.badge));
  if (s.laurel > 0) {
    drawLaurel(ctx, -1, s.laurel);
    drawLaurel(ctx, 1, s.laurel);
  }
  // the clef's stem goes down behind the banner, so the name stays readable at small size
  if (s.clef > 0) drawClef(ctx, s.clef);
  if (s.banner > 0) drawBanner(ctx, s.banner, s.t);
  if (s.title > 0) drawFighter(ctx, s.title, s.t);

  if (s.flash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = `rgba(255,240,220,${clamp01(s.flash) * 0.9})`;
    ctx.beginPath();
    ctx.arc(0, 0, 64, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ---------- circle ----------

function drawBadge(ctx: Ctx, k: number): void {
  const r = 60 * k;
  if (r <= 0.5) return;
  ctx.save();
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath();
  ctx.arc(2, 4, r + 4, 0, Math.PI * 2);
  ctx.fill();
  // red outer ring and cream trim
  ctx.fillStyle = PALETTE.deep;
  ctx.beginPath();
  ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = PALETTE.cream;
  ctx.beginPath();
  ctx.arc(0, 0, r + 1.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = PALETTE.red;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // cream core with thin stripes, as in the crest
  ctx.beginPath();
  ctx.arc(0, 0, r - 3, 0, Math.PI * 2);
  ctx.clip();
  const g = ctx.createLinearGradient(0, -r, 0, r);
  g.addColorStop(0, '#fff6e6');
  g.addColorStop(1, PALETTE.cream);
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.fillStyle = PALETTE.stripe;
  for (let yy = -r; yy < r; yy += 3.2) ctx.fillRect(-r, yy, r * 2, 1.1);
  // bottom half in red, like the sun rising behind the banner
  ctx.fillStyle = PALETTE.red;
  ctx.fillRect(-r, 30 * k, r * 2, r);
  ctx.restore();
}

// ---------- laurels ----------

/** One laurel branch on each side, outside the circle, rising from the banner's foot to near the top. */
function drawLaurel(ctx: Ctx, side: -1 | 1, p: number): void {
  const R = 72;
  const from = Math.PI * 0.62; // angle (y pointing down) measured from "up", sideways
  const to = Math.PI * 0.09;
  const leaves = 9;
  ctx.save();
  ctx.scale(side, 1);
  ctx.fillStyle = PALETTE.red;
  ctx.strokeStyle = PALETTE.red;
  ctx.lineWidth = 2.2;

  // branch
  const point = (a: number, rr = R): [number, number] => [-Math.sin(a) * rr, -Math.cos(a) * rr];
  const stemEnd = from + (to - from) * easeOut(p);
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const a = from + (stemEnd - from) * (i / 24);
    const [px, py] = point(a);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  for (let i = 0; i < leaves; i++) {
    const appear = clamp01(p * (leaves + 2) - i);
    if (appear <= 0) break;
    const k = easeBack(appear);
    const a = from + (to - from) * ((i + 0.6) / leaves);
    const [px, py] = point(a);
    // the branch rises in the direction of angle -a (on screen); the leaves come out slanted outward and inward
    const size = (12.5 - i * 0.5) * k;
    leaf(ctx, px, py, -a - 0.62, size);
    leaf(ctx, px, py, -a + 0.5, size * 0.78);
  }
  // tip leaf
  if (p >= 1) {
    const [px, py] = point(to);
    leaf(ctx, px, py, -to, 11);
  }
  ctx.restore();
}

/** Almond-shaped leaf, with its base at (x, y), pointing at angle `dir`. */
function leaf(ctx: Ctx, x: number, y: number, dir: number, len: number): void {
  if (len <= 0.3) return;
  const w = len * 0.36;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(dir);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(len * 0.45, -w, len, 0);
  ctx.quadraticCurveTo(len * 0.45, w, 0, 0);
  ctx.fill();
  ctx.restore();
}

// ---------- treble clef ----------

// The clef's stroke, as a pen would draw it: starts at the curl's core, opens the belly,
// rises thick on the left to the tip, comes down the thin stem and ends at the hook with the dot.
// Each segment: [x0,y0, c1x,c1y, c2x,c2y, x1,y1] and the thickness at the start and end.
// Clef units: 100 tall (y from -50 to 50), taken from the classic drawing of the symbol.
const CLEF: { c: number[]; w: [number, number] }[] = [
  { c: [1.3, 19.2, -3, 18, -5, 13, -4, 9.3], w: [1.2, 3] },
  { c: [-4, 9.3, -3, 2, 2, -3, 7.5, -2.7], w: [3, 3.6] },
  { c: [7.5, -2.7, 13, -2.5, 17.6, 3, 17.6, 9.3], w: [3.6, 4.6] },
  { c: [17.6, 9.3, 17.6, 18, 9, 24, 0, 24], w: [4.6, 5.6] },
  { c: [0, 24, -10, 24, -17.3, 16, -17.3, 6.7], w: [5.6, 8.6] },
  { c: [-17.3, 6.7, -17.3, -2, -14, -8, -9.3, -13.3], w: [8.6, 7.6] },
  { c: [-9.3, -13.3, -4, -19, 3, -25, 5.9, -30.7], w: [7.6, 4.6] },
  { c: [5.9, -30.7, 10, -37, 9, -50, 3.2, -50], w: [4.6, 1.8] },
  { c: [3.2, -50, -1, -50, -3, -42, -2.7, -36], w: [1.8, 2] },
  { c: [-2.7, -36, -2.5, -20, 9, 20, 10.7, 37.3], w: [2, 2.5] },
  { c: [10.7, 37.3, 12, 48, 2, 52, -4, 46], w: [2.5, 2.2] },
];
const CLEF_BALL = { x: -4.8, y: 40, r: 4.6 };
const CLEF_SCALE = 1.3;
const CLEF_Y = -4;

interface StrokePoint {
  x: number;
  y: number;
  w: number;
}

let clefPoints: StrokePoint[] | null = null;
function clefStroke(): StrokePoint[] {
  if (clefPoints) return clefPoints;
  const pts: StrokePoint[] = [];
  for (const seg of CLEF) {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = seg.c;
    const n = 36;
    for (let i = pts.length ? 1 : 0; i <= n; i++) {
      const u = i / n;
      const v = 1 - u;
      const x = v * v * v * x0 + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3;
      const y = v * v * v * y0 + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3;
      const e = u * u * (3 - 2 * u);
      pts.push({
        x: x * CLEF_SCALE,
        y: y * CLEF_SCALE + CLEF_Y,
        w: (seg.w[0] + (seg.w[1] - seg.w[0]) * e) * CLEF_SCALE,
      });
    }
  }
  clefPoints = pts;
  return pts;
}

/** Variable-width stroke: a polygon with the left and right edges of the stroke. */
function variableStroke(ctx: Ctx, pts: StrokePoint[], count: number): void {
  if (count < 2) return;
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(count - 1, i + 1)];
    let nx = -(b.y - a.y);
    let ny = b.x - a.x;
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    const h = pts[i].w / 2;
    left.push([pts[i].x + nx * h, pts[i].y + ny * h]);
    right.push([pts[i].x - nx * h, pts[i].y - ny * h]);
  }
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (const [x, y] of left) ctx.lineTo(x, y);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
  ctx.fill();
  // rounded ends
  for (const i of [0, count - 1]) {
    ctx.beginPath();
    ctx.arc(pts[i].x, pts[i].y, pts[i].w / 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawClef(ctx: Ctx, p: number): void {
  const pts = clefStroke();
  const count = Math.max(2, Math.round(pts.length * easeOut(p)));
  ctx.save();
  const g = ctx.createLinearGradient(-20, -70, 20, 60);
  g.addColorStop(0, '#9f1528');
  g.addColorStop(1, PALETTE.wine);
  // cream outline to set the clef apart from the striped background and the red banner
  ctx.fillStyle = PALETTE.cream;
  const fat = pts.map(q => ({ ...q, w: q.w + 3 }));
  variableStroke(ctx, fat, count);
  ctx.fillStyle = g;
  variableStroke(ctx, pts, count);
  // the final dot
  if (count === pts.length) {
    const bx = CLEF_BALL.x * CLEF_SCALE;
    const by = CLEF_BALL.y * CLEF_SCALE + CLEF_Y;
    const br = CLEF_BALL.r * CLEF_SCALE;
    ctx.fillStyle = PALETTE.cream;
    ctx.beginPath();
    ctx.arc(bx, by, br + 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }
  // pen's point of light while drawing
  if (p < 1 && p > 0) {
    const tip = pts[count - 1];
    const glow = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, 10);
    glow.addColorStop(0, 'rgba(255,240,200,0.95)');
    glow.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ---------- ALLEMANDE banner ----------

const BANNER_Y = 30;
const BANNER_H = 26;
const BANNER_W = 196;

function drawBanner(ctx: Ctx, p: number, t: number): void {
  const k = easeOut(p);
  const half = (BANNER_W / 2) * k;
  const top = BANNER_Y;
  const bot = BANNER_Y + BANNER_H;
  ctx.save();

  // folded ends behind (appear at the end)
  const tails = clamp01((p - 0.7) / 0.3);
  if (tails > 0) {
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.scale(side, 1);
      const x0 = BANNER_W / 2 - 14;
      const reach = 22 * easeBack(tails);
      ctx.fillStyle = PALETTE.wine;
      ctx.beginPath();
      ctx.moveTo(x0, top + 7);
      ctx.lineTo(x0 + reach, top + 7);
      ctx.lineTo(x0 + reach - 7, top + 7 + BANNER_H / 2);
      ctx.lineTo(x0 + reach, bot + 7);
      ctx.lineTo(x0, bot + 7);
      ctx.closePath();
      ctx.fill();
      // fold (dark triangle between the banner and the end)
      ctx.fillStyle = '#2e0309';
      ctx.beginPath();
      ctx.moveTo(BANNER_W / 2 - 14, bot);
      ctx.lineTo(BANNER_W / 2, bot);
      ctx.lineTo(BANNER_W / 2 - 14, bot + 7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // shadow and banner
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(-half + 2, top + 3, half * 2, BANNER_H);
  const g = ctx.createLinearGradient(0, top, 0, bot);
  g.addColorStop(0, '#e0303f');
  g.addColorStop(0.5, PALETTE.red);
  g.addColorStop(1, '#a3172a');
  ctx.fillStyle = g;
  ctx.fillRect(-half, top, half * 2, BANNER_H);
  // cream trims above and below
  ctx.fillStyle = PALETTE.cream;
  ctx.fillRect(-half, top + 2.5, half * 2, 1.2);
  ctx.fillRect(-half, bot - 3.7, half * 2, 1.2);

  // letters: appear from the center outward as the banner opens
  ctx.beginPath();
  ctx.rect(-half, top, half * 2, BANNER_H);
  ctx.clip();
  ctx.font = `24px ${SLAB}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  setSpacing(ctx, '1.5px');
  const ty = top + BANNER_H / 2 + 1.5;
  const lx = -ctx.measureText('ALLEMANDE').width / 2;
  ctx.fillStyle = PALETTE.wine;
  ctx.fillText('ALLEMANDE', lx + 1.2, ty + 1.6);
  ctx.fillStyle = PALETTE.cream;
  ctx.fillText('ALLEMANDE', lx, ty);
  // glint crossing the banner every so often
  const sweep = ((t + 90) % 240) / 50;
  if (sweep < 1 && p >= 1) {
    const sx = -BANNER_W / 2 - 20 + sweep * (BANNER_W + 40);
    const sh = ctx.createLinearGradient(sx - 16, top, sx + 16, bot);
    sh.addColorStop(0, 'rgba(255,255,255,0)');
    sh.addColorStop(0.5, 'rgba(255,255,255,0.45)');
    sh.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sh;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillRect(-BANNER_W / 2, top, BANNER_W, BANNER_H);
  }
  ctx.restore();
}

// ---------- FIGHTER ----------

const FIGHTER_Y = 84;

function drawFighter(ctx: Ctx, p: number, t: number): void {
  // drops from above, big, and slams into place
  const k = easeOut(p);
  const zoom = 1 + (1 - k) * 2.2;
  const alpha = clamp01(p * 3);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(0, FIGHTER_Y);
  ctx.scale(zoom, zoom);
  ctx.transform(1, 0, -0.2, 1, 0, 0); // italic
  ctx.font = `46px ${IMPACT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setSpacing(ctx, '2px');
  const text = 'FIGHTER';

  // speed streaks behind the letters
  const w = ctx.measureText(text).width;
  ctx.fillStyle = PALETTE.red;
  for (const [dy, len, off] of [
    [-12, 0.5, -0.62],
    [8, 0.42, 0.64],
    [16, 0.3, -0.58],
  ] as const) {
    const lw = w * len;
    const x0 = off < 0 ? -w / 2 - 8 - lw * 0.4 : w / 2 + 8 - lw * 0.6;
    ctx.fillRect(x0, dy, lw, 2.2);
  }

  // layered outlines: thick black, wine, thin cream
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#0c0306';
  ctx.lineWidth = 9;
  ctx.strokeText(text, 2, 3);
  ctx.strokeText(text, 0, 0);
  ctx.strokeStyle = PALETTE.wine;
  ctx.lineWidth = 6;
  ctx.strokeText(text, 0, 0);
  ctx.strokeStyle = PALETTE.cream;
  ctx.lineWidth = 2.4;
  ctx.strokeText(text, 0, 0);

  // fill: gold on top, red at the bottom, with a highlight band in the middle (metal)
  const fill = ctx.createLinearGradient(0, -22, 0, 22);
  fill.addColorStop(0, '#fff7d6');
  fill.addColorStop(0.3, PALETTE.gold);
  fill.addColorStop(0.5, '#f97316');
  fill.addColorStop(0.52, '#dc2626');
  fill.addColorStop(1, '#7f1d1d');
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, 0);

  // glint sweeping across the letters
  const sweep = (t % 240) / 45;
  if (sweep < 1 && p >= 1) {
    const gx = -w / 2 - 20 + sweep * (w + 40);
    const shine = ctx.createLinearGradient(gx - 12, -24, gx + 12, 24);
    shine.addColorStop(0, 'rgba(255,255,255,0)');
    shine.addColorStop(0.5, 'rgba(255,255,255,0.9)');
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = shine;
    ctx.fillText(text, 0, 0);
  }
  ctx.restore();
}

function setSpacing(ctx: Ctx, v: string): void {
  if ('letterSpacing' in ctx) (ctx as Ctx & { letterSpacing: string }).letterSpacing = v;
}
