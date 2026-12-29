// Fight effects: hit sparks, guards, shot impacts, specials powering up, floor dust and KO smoke
// (all drawn in code, see vfx.ts), sparks, embers, dust puffs, flares and anime focus lines.
// Browser side only (draws on a canvas). The scene decides when to spawn them; this file moves and
// draws them.
//
// Performance: no allocation per frame (dead effects are compacted in place), a hard cap on
// particles, and glows and puffs drawn from small cached gradient sprites (one drawImage each).

import { toRGB, type PowerLight } from '../core/light.ts';
import { view } from './view.ts';
import type { VfxStyle } from '../core/types.ts';
import {
  drawBurst as drawBurstFx,
  drawCharge,
  drawDust,
  drawGuard as drawGuardFx,
  drawHit as drawHitFx,
  drawSlash,
  seeded,
  type DustKind,
} from './vfx.ts';

/** The one-off animations: a special powering up (charge, or max for a MAX one), and floor dust. */
export type ImpactKind = 'charge' | 'max' | DustKind;
/** The dust and smoke clouds' colors, darker to lighter, before the stage lights them. */
export const CLOUD_TONES: readonly string[] = ['#7d7268', '#a29586', '#c4b8a8'];

/** A flare this big (or bigger) lights the fighters' rims at full strength; its light reaches this many times its size. */
const FLARE_FULL_LIGHT = 48;
const FLARE_LIGHT_REACH = 2.5;

type ParticleKind = 'spark' | 'ember' | 'dust';
interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  drag: number;
  grow: number;
  alpha: number;
}
type ShapeKind = 'flare' | 'lines' | 'impact' | 'burst' | 'hit' | 'guard' | 'slash';
interface Shape {
  kind: ShapeKind;
  x: number;
  y: number;
  color: string;
  size: number;
  life: number;
  maxLife: number;
  /** impact: which animation */
  anim?: ImpactKind;
  /** which way it goes: 1 = right, -1 = left (dust: 0 = both ways) */
  flipX?: number;
  /** burst: the MAX one (more spikes, a second ring, more sparks); hit: a heavy hit */
  max?: boolean;
  /** slash: how it's turned (radians) */
  tilt?: number;
  /** burst and charge: the teacher's style ("vfx") */
  style?: VfxStyle;
  /** dust and smoke: their colors, lit by the stage */
  tones?: readonly string[];
}

/** Above this, the oldest particles are dropped (a long combo can't snowball the frame time). */
const MAX_PARTICLES = 320;
/** Size of the cached gradient sprites (scaled when drawn). */
const SPRITE = 64;
/** Where a spark's head is along its sprite (0 = the tail's end, 1 = the very front). */
const SPARK_HEAD = 0.85;
const FOCUS_LINES = 34;
const GRAIN = 64;
const TAU = Math.PI * 2;

/** Radial gradient sprites, one per color and look, built once. */
const sprites = new Map<string, HTMLCanvasElement>();

function rgba(hex: string, a: number): string {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map(c => c + c).join('');
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * flare: white-hot core, colored halo. puff: soft round blob (dust, smoke). spark: a needle of light
 * flying to the right, thin and faint at its tail, white near its head.
 */
function sprite(color: string, look: 'flare' | 'puff' | 'spark'): HTMLCanvasElement {
  const key = `${look}${color}`;
  let c = sprites.get(key);
  if (c) return c;
  // dust lit by the stage comes in many colors: keep the cache small
  if (sprites.size > 256) sprites.clear();
  c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  // kept in normal memory (what willReadFrequently does): as canvases on the graphics card, going from one
  // color's sprite to the next for every speck of a dusty spin took it from 60 to under 50 FPS at 4K
  const g = c.getContext('2d', { willReadFrequently: true })!;
  if (look === 'spark') {
    paintSpark(g, color);
    sprites.set(key, c);
    return c;
  }
  const r = SPRITE / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  if (look === 'flare') {
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.14, rgba(color, 0.9));
    grad.addColorStop(0.3, rgba(color, 0.5));
    grad.addColorStop(0.5, rgba(color, 0.2));
    grad.addColorStop(0.75, rgba(color, 0.05));
    grad.addColorStop(1, rgba(color, 0));
  } else {
    grad.addColorStop(0, rgba(color, 1));
    grad.addColorStop(0.55, rgba(color, 0.6));
    grad.addColorStop(1, rgba(color, 0));
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, SPRITE, SPRITE);
  sprites.set(key, c);
  return c;
}

/** Paints the spark sprite (see sprite): soft across, its light growing from the tail to the head. */
function paintSpark(g: CanvasRenderingContext2D, color: string): void {
  const [cr, cg, cb] = toRGB(color);
  const img = g.createImageData(SPRITE, SPRITE);
  for (let y = 0; y < SPRITE; y++) {
    for (let x = 0; x < SPRITE; x++) {
      const u = (x + 0.5) / SPRITE;
      const v = Math.abs((y + 0.5) / SPRITE - 0.5) * 2;
      // how wide it is here: growing to the head, then rounding off
      const wide = u < SPARK_HEAD ? (u / SPARK_HEAD) ** 0.9 : Math.sqrt(1 - ((u - SPARK_HEAD) / (1 - SPARK_HEAD)) ** 2);
      const d = Math.min(1, v / Math.max(0.001, wide));
      const light = (1 - d * d) ** 2.5 * Math.min(1, u / SPARK_HEAD) ** 1.3;
      const white = light ** 2;
      const i = (y * SPRITE + x) * 4;
      img.data[i] = cr + (255 - cr) * white;
      img.data[i + 1] = cg + (255 - cg) * white;
      img.data[i + 2] = cb + (255 - cb) * white;
      img.data[i + 3] = 255 * light;
    }
  }
  g.putImageData(img, 0, 0);
}

/** Drops dead entries without allocating a new array. */
function sweep<T extends { life: number }>(list: T[]): void {
  let n = 0;
  for (const p of list) if (p.life > 0) list[n++] = p;
  list.length = n;
}

/**
 * Grain for the solid shapes: a grey tile of fibrous noise (streaks along x), laid over a shape in
 * 'overlay' so the shape gets lighter and darker strands instead of a flat fill. Built once.
 */
let grainTile: HTMLCanvasElement | null = null;
const grainPatterns = new WeakMap<CanvasRenderingContext2D, CanvasPattern>();
function grain(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  let pat = grainPatterns.get(ctx);
  if (pat) return pat;
  if (!grainTile) {
    const n = GRAIN;
    grainTile = document.createElement('canvas');
    grainTile.width = grainTile.height = n;
    const g = grainTile.getContext('2d')!;
    const img = g.createImageData(n, n);
    // a random level per row, smeared along the row (strands), plus fine speckle
    const rows = Array.from({ length: n }, () => Math.random());
    for (let y = 0; y < n; y++) {
      const row = (rows[y] + rows[(y + 1) % n] + rows[(y + n - 1) % n]) / 3;
      for (let x = 0; x < n; x++) {
        const v = 128 + (row - 0.5) * 190 + (Math.random() - 0.5) * 70 + Math.sin((x / n) * TAU * 2 + row * 6) * 25;
        const i = (y * n + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v));
        img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }
  pat = ctx.createPattern(grainTile, 'repeat') ?? undefined;
  if (!pat) return null;
  grainPatterns.set(ctx, pat);
  return pat;
}

/** Lays the grain over the current path, its strands turned to `angle` and drifting with `t`. */
export function texture(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  t: number,
  alpha: number,
): void {
  const pat = grain(ctx);
  if (!pat) return;
  const c = Math.cos(angle);
  const sn = Math.sin(angle);
  // scaled down: finer strands; moved along the strands so the texture flows
  pat.setTransform(new DOMMatrix([c * 0.5, sn * 0.5, -sn * 0.5, c * 0.5, x + c * t * 30, y + sn * t * 30]));
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = alpha;
  ctx.fillStyle = pat;
  ctx.fill('evenodd');
  ctx.restore();
}

const easeOut = (k: number, p = 3) => 1 - (1 - k) ** p;
/** Energy (light, drawn over the matter) or matter (dust, drawn first)? */
const isEnergy = (kind: ImpactKind | undefined) => kind === 'charge' || kind === 'max';
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

export class Effects {
  private particles: Particle[] = [];
  private shapes: Shape[] = [];

  clear(): void {
    this.particles.length = 0;
    this.shapes.length = 0;
  }

  // ---------- spawning ----------

  /**
   * Sparks: thin streaks that shoot out fast, slow down and fall.
   * dir: which way most of them fly (away from the attacker); 0 = every way.
   */
  sparks(x: number, y: number, colors: string[], count: number, speed: number, dir: -1 | 0 | 1 = 0): void {
    for (let i = 0; i < count; i++) {
      // two in three follow the hit, a bit upward; the rest scatter
      const aimed = dir !== 0 && i % 3 !== 0;
      const a = aimed ? (dir > 0 ? 0 : Math.PI) + (Math.random() - 0.5) * 1.6 - dir * 0.25 : Math.random() * TAU;
      const s = speed * 1.7 * rand(0.45, 1.25);
      const life = rand(10, 19);
      this.add('spark', x, y, Math.cos(a) * s, Math.sin(a) * s - 0.6, rand(1, 2.3), colors[i % colors.length], life, {
        gravity: 0.16,
        drag: 0.86,
      });
    }
  }

  /** Embers: glowing specks that drift up and flicker out, after the sparks are gone. */
  embers(x: number, y: number, color: string, count: number, spread = 14): void {
    for (let i = 0; i < count; i++) {
      this.add(
        'ember',
        x + rand(-spread, spread),
        y + rand(-spread, spread) * 0.6,
        rand(-0.8, 0.8),
        rand(-1.4, -0.3),
        rand(3, 6),
        color,
        rand(28, 52),
        { gravity: -0.015, drag: 0.95 },
      );
    }
  }

  /**
   * Wake behind a flying shot: glowing wisps peeled off its tail, drifting back and up.
   * dir: which way the shot flies.
   */
  wake(x: number, y: number, color: string, dir: -1 | 1, spread: number, count = 2): void {
    for (let i = 0; i < count; i++) {
      this.add(
        'ember',
        x - dir * rand(0, spread * 0.5),
        y + rand(-spread, spread) * 0.45,
        -dir * rand(0.4, 1.6),
        rand(-0.7, 0.1),
        rand(2, 4.5),
        i % 3 === 2 ? '#ffffff' : color,
        rand(12, 24),
        { gravity: -0.02, drag: 0.93 },
      );
    }
  }

  /** Floor dust: soft puffs that spread and rise slowly. dir: which way it goes (0 = both ways). */
  dust(x: number, floor: number, colors: string[], count: number, dir: -1 | 0 | 1 = 0, power = 1): void {
    for (let i = 0; i < count; i++) {
      const side = dir === 0 ? (i % 2 ? 1 : -1) : dir;
      this.add(
        'dust',
        x + rand(-5, 5),
        floor - 1 - Math.random() * 3,
        side * rand(0.4, 1.8) * power,
        -rand(0.15, 0.65) * power,
        3 + Math.random() * 3 * power,
        colors[i % colors.length],
        rand(18, 34),
        { gravity: 0.005, drag: 0.92, grow: 0.18, alpha: 0.35 },
      );
    }
  }

  /**
   * Dust or smoke on the floor played over `life` frames, `size` across: ground (a landing), dash
   * (kicked back) or smoke (a knocked-out body), going `dir` (0 = both ways), in `tones` (darker to
   * lighter: CLOUD_TONES lit by the stage where it appears).
   */
  cloud(
    kind: DustKind,
    x: number,
    floor: number,
    size: number,
    dir: -1 | 0 | 1,
    life: number,
    tones: readonly string[] = CLOUD_TONES,
  ): void {
    this.shapes.push({
      kind: 'impact',
      x,
      y: floor,
      color: '',
      size,
      life,
      maxLife: life,
      anim: kind,
      flipX: dir,
      tones,
    });
  }

  /**
   * A special powering up played over `life` frames, `size` across in game pixels, at (x, y), in
   * the special's `color` and the teacher's `style` (max: the MAX one).
   */
  impact(
    kind: 'charge' | 'max',
    x: number,
    y: number,
    size: number,
    dir: -1 | 0 | 1 = 0,
    life = 12,
    color = '',
    style: VfxStyle = 'glow',
  ): void {
    this.shapes.push({ kind: 'impact', x, y, color, size, life, maxLife: life, anim: kind, flipX: dir, style });
  }

  /**
   * A shot landing, drawn in code (vfx.drawBurst): a white flash, a shockwave opening up, spikes of
   * light shooting out and sparks flying on, in the special's color.
   * `size`: how far it reaches, in game pixels. dir: which way the shot was flying (the debris goes on).
   */
  burst(x: number, y: number, color: string, size: number, dir: -1 | 1, max = false, style: VfxStyle = 'glow'): void {
    const life = max ? 22 : 16;
    this.shapes.push({ kind: 'burst', x, y, color, size, life, maxLife: life, flipX: dir, max, style });
  }

  /**
   * A blow landing, drawn in code (vfx.drawHit): a white flash, a star of light, spikes shooting out
   * mostly away from the attacker (`dir`, 0 = either way) and sparks; golden, or orange-red with a
   * crescent slash for a heavy one. `size`: how far it reaches, in game pixels.
   */
  hitSpark(x: number, y: number, size: number, dir: -1 | 0 | 1 = 0, heavy = false): void {
    const flipX = dir === 0 ? (Math.random() < 0.5 ? -1 : 1) : dir;
    const life = heavy ? 15 : 11;
    this.shapes.push({ kind: 'hit', x, y, color: '', size, life, maxLife: life, flipX, max: heavy });
  }

  /**
   * The slash of a spinning blow, drawn in code (vfx.drawSlash): a wide, flat crescent in `color`
   * across the target, `size` wide in game pixels, going `dir`, turned a bit at random.
   */
  slash(x: number, y: number, color: string, size: number, dir: -1 | 1, life = 11): void {
    this.shapes.push({ kind: 'slash', x, y, color, size, life, maxLife: life, flipX: dir, tilt: rand(-0.3, 0.3) });
  }

  /**
   * A blow stopped by a guard, drawn in code (vfx.drawGuard): a big blue energy shield facing the
   * attacker (`dir` is away from them, 0 = either way), with sparks glancing back toward them.
   */
  guardSpark(x: number, y: number, size: number, dir: -1 | 0 | 1 = 0): void {
    const flipX = dir === 0 ? (Math.random() < 0.5 ? -1 : 1) : dir;
    this.shapes.push({ kind: 'guard', x, y, color: '', size, life: 12, maxLife: 12, flipX });
  }

  /** Short glow at the impact point: white core, colored halo. */
  flare(x: number, y: number, color: string, size: number, life = 7): void {
    this.push('flare', x, y, color, size, life);
  }

  /** Anime focus lines: thin wedges rushing in from the screen edges toward a point. */
  focusLines(x: number, y: number, color: string, life = 10): void {
    this.push('lines', x, y, color, 0, life);
  }

  /**
   * The glows alive now, as lights for the fighters' rims (added to `out`): each flare, strongest when
   * it appears and fading with it, reaching about two and a half times its size.
   */
  lights(out: PowerLight[]): void {
    for (const s of this.shapes) {
      if (s.kind !== 'flare') continue;
      const k = s.life / s.maxLife;
      out.push({
        x: s.x,
        y: s.y,
        color: toRGB(s.color),
        strength: Math.min(1, s.size / FLARE_FULL_LIGHT) * k,
        reach: s.size * FLARE_LIGHT_REACH,
      });
    }
  }

  // ---------- frame ----------

  /** One fight frame. */
  update(): void {
    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.vx *= p.drag;
      if (p.kind !== 'dust') p.vy *= p.drag;
      // embers sway as they rise
      if (p.kind === 'ember') p.vx += Math.sin(p.life * 0.35) * 0.04;
      p.size += p.grow;
      p.life--;
    }
    sweep(this.particles);
    for (const s of this.shapes) s.life--;
    sweep(this.shapes);
  }

  /** Draws in the current transform (stage coordinates). */
  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.particles.length && !this.shapes.length) return;
    ctx.save();
    // the gradient sprites are scaled up: smoothing keeps them soft even in the pixel-art look
    ctx.imageSmoothingEnabled = true;
    ctx.lineCap = 'round';

    // matter first, normal blending: dust and smoke, then the focus lines and guard shields
    for (const p of this.particles) {
      if (p.kind !== 'dust') continue;
      ctx.globalAlpha = (p.life / p.maxLife) * p.alpha;
      const s = p.size;
      ctx.drawImage(sprite(p.color, 'puff'), p.x - s / 2, p.y - s / 2, s, s);
    }
    for (const s of this.shapes) if (s.kind === 'impact' && !isEnergy(s.anim)) this.drawImpact(ctx, s);
    for (const s of this.shapes) if (s.kind === 'lines') this.drawLines(ctx, s);
    for (const s of this.shapes) if (s.kind === 'burst') this.drawBurst(ctx, s);
    for (const s of this.shapes) if (s.kind === 'guard') this.drawGuard(ctx, s);
    for (const s of this.shapes) if (s.kind === 'hit') this.drawHit(ctx, s);
    for (const s of this.shapes)
      if (s.kind === 'slash')
        drawSlash(ctx, s.x, s.y, s.size, 1 - s.life / s.maxLife, s.flipX ?? 1, s.color, s.tilt ?? 0);
    for (const s of this.shapes) if (s.kind === 'impact' && isEnergy(s.anim)) this.drawImpact(ctx, s);

    // light on top: 'screen' brightens without blowing out to flat white like 'lighter'
    ctx.globalCompositeOperation = 'screen';
    for (const s of this.shapes) {
      const k = 1 - s.life / s.maxLife;
      if (s.kind === 'flare') this.drawFlare(ctx, s, k);
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      if (p.kind === 'spark') this.drawSpark(ctx, p);
      else if (p.kind === 'ember') this.drawEmber(ctx, p);
    }
    ctx.restore();
  }

  // ---------- internals ----------

  /** counts particles asked for, so BAIXA quality can skip every other one */
  private skip = 0;

  private add(
    kind: ParticleKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    color: string,
    life: number,
    o: { gravity?: number; drag?: number; grow?: number; alpha?: number } = {},
  ): void {
    // BAIXA quality: half the particles (every other one is skipped)
    if (view.lite && this.skip++ % 2 === 1) return;
    this.particles.push({
      kind,
      x,
      y,
      vx,
      vy,
      size,
      color,
      life,
      maxLife: life,
      gravity: o.gravity ?? 0,
      drag: o.drag ?? 1,
      grow: o.grow ?? 0,
      alpha: o.alpha ?? 1,
    });
    if (this.particles.length > MAX_PARTICLES) this.particles.splice(0, this.particles.length - MAX_PARTICLES);
  }

  private push(kind: ShapeKind, x: number, y: number, color: string, size: number, life: number): void {
    this.shapes.push({ kind, x, y, color, size, life, maxLife: life });
  }

  /** A spark: its sprite turned along the velocity, as long as the speed, thinning as it dies. */
  private drawSpark(ctx: CanvasRenderingContext2D, p: Particle): void {
    const k = p.life / p.maxLife;
    const speed = Math.hypot(p.vx, p.vy) || 1;
    const ux = p.vx / speed;
    const uy = p.vy / speed;
    const len = speed * 3.4 + 3;
    const w = Math.max(1, p.size * 2.2 * (0.35 + 0.65 * k));
    ctx.globalAlpha = Math.min(1, k * 1.6);
    ctx.save();
    ctx.transform(ux, uy, -uy, ux, p.x, p.y);
    ctx.drawImage(sprite(p.color, 'spark'), -len * SPARK_HEAD, -w / 2, len, w);
    ctx.restore();
  }

  private drawEmber(ctx: CanvasRenderingContext2D, p: Particle): void {
    const k = p.life / p.maxLife;
    // flickers, and fades in the last third
    ctx.globalAlpha = Math.min(1, k * 3) * (0.55 + Math.random() * 0.45);
    const s = p.size * (0.6 + 0.4 * k);
    ctx.drawImage(sprite(p.color, 'flare'), p.x - s / 2, p.y - s / 2, s, s);
  }

  private drawFlare(ctx: CanvasRenderingContext2D, s: Shape, k: number): void {
    const size = s.size * (0.7 + 0.5 * easeOut(k, 2));
    ctx.globalAlpha = (1 - k) ** 2;
    ctx.drawImage(sprite(s.color, 'flare'), s.x - size / 2, s.y - size / 2, size, size);
  }

  /** A special powering up or dust (see impact), at k = 0 (just spawned) to 1 (gone). */
  private drawImpact(ctx: CanvasRenderingContext2D, s: Shape): void {
    const k = 1 - s.life / s.maxLife;
    const kind = s.anim!;
    const rnd = seeded(s.x * 4.37 + s.y * 1.93);
    if (kind === 'charge' || kind === 'max') {
      drawCharge(ctx, s.x, s.y, s.size, k, s.color, s.style ?? 'glow', kind === 'max', rnd);
    } else {
      drawDust(ctx, kind, s.x, s.y, s.size, k, s.flipX ?? 0, s.tones ?? CLOUD_TONES, rnd);
    }
  }

  /** The code-drawn hit (see hitSpark). */
  private drawHit(ctx: CanvasRenderingContext2D, s: Shape): void {
    const k = 1 - s.life / s.maxLife;
    drawHitFx(ctx, s.x, s.y, s.size, k, s.flipX ?? 1, !!s.max, seeded(s.x * 5.31 + s.y * 2.17));
  }

  /** The code-drawn guard (see guardSpark). */
  private drawGuard(ctx: CanvasRenderingContext2D, s: Shape): void {
    const k = 1 - s.life / s.maxLife;
    drawGuardFx(ctx, s.x, s.y, s.size, k, -(s.flipX ?? 1), seeded(s.x * 3.7 + s.y * 9.1));
  }

  /** The code-drawn shot impact (see burst), at k = 0 (just landed) to 1 (gone). */
  private drawBurst(ctx: CanvasRenderingContext2D, s: Shape): void {
    const k = 1 - s.life / s.maxLife;
    const rnd = seeded(s.x * 7.13 + s.y * 3.71);
    drawBurstFx(ctx, s.x, s.y, s.size, k, s.flipX ?? 1, s.color, !!s.max, rnd, s.style);
  }

  /** Wedges from far outside the screen toward the point, redrawn at random every frame (the flicker is the look). */
  private drawLines(ctx: CanvasRenderingContext2D, s: Shape): void {
    const k = 1 - s.life / s.maxLife;
    ctx.globalAlpha = 0.5 * (1 - k * k);
    // fading in from their inner tips
    const g = ctx.createRadialGradient(s.x, s.y, 80, s.x, s.y, 320);
    g.addColorStop(0, rgba(s.color, 0));
    g.addColorStop(1, rgba(s.color, 1));
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let i = 0; i < FOCUS_LINES; i++) {
      const a = (i / FOCUS_LINES) * TAU + Math.random() * 0.15;
      // the inner end closes in on the point as the effect goes on
      const inner = rand(110, 170) * (1 - 0.3 * k);
      const outer = 520;
      const w = rand(0.012, 0.03);
      ctx.moveTo(s.x + Math.cos(a) * inner, s.y + Math.sin(a) * inner);
      ctx.lineTo(s.x + Math.cos(a - w) * outer, s.y + Math.sin(a - w) * outer);
      ctx.lineTo(s.x + Math.cos(a + w) * outer, s.y + Math.sin(a + w) * outer);
      ctx.closePath();
    }
    ctx.fill();
  }
}
