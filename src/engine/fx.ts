// Fight effects: pixel-art animations (hit sparks, heavy hits, guards, floor dust, dash dust,
// special charge and MAX bursts, KO smoke), sparks, embers, dust, flares and anime focus lines. Browser side only (draws on a
// canvas). The scene decides when to spawn them; this file moves and draws them.
//
// Look: the impacts are hand-drawn animations from one atlas (src/assets/impacts.png, cut by
// tools/cut_impacts.py), solid with dark outlines and no glow of their own: the light comes from
// the flares and sparks on top ('screen' and 'lighter'), so it can follow the hit's color.
// They take the stage light like the fighters do: the dust and debris fully (matter), the hot
// frames only a little (they give off light of their own), and the rim light on both. The energy
// animations are drawn in white and gray and recolored with the special's color.
//
// Performance: no allocation per frame (dead effects are compacted in place), a hard cap on
// particles, glows and puffs drawn from small cached gradient sprites (one drawImage each), and
// each impact is one drawImage. Impacts don't move, so each one is lit once, not every frame: a
// lit copy of its strip, each cell lit the first time it shows, kept for the next impact in the
// same light.

import impactsUrl from '../assets/impacts.png?url';
import { toRGB, type PowerLight } from '../core/light.ts';
import { view } from './view.ts';

/**
 * The impact animations in the atlas: one strip each, `n` cells of w x h, the anchor (impact point,
 * or floor contact for ground and dash) at (ax, ay) in every cell. Printed by tools/cut_impacts.py.
 * All of them face right (the blow travels to the right). `from` skips the strip's first cells: the
 * ground strip opens with a fire burst, wrong for a body hitting the floor, so only its dust cloud plays.
 */
const IMPACTS = {
  hit: { y: 0, w: 341, h: 205, ax: 146, ay: 104, from: 0, n: 6 },
  heavy: { y: 205, w: 340, h: 247, ax: 196, ay: 101, from: 0, n: 6 },
  guard: { y: 452, w: 198, h: 188, ax: 122, ay: 88, from: 0, n: 6 },
  ground: { y: 640, w: 274, h: 207, ax: 124, ay: 205, from: 3, n: 3 },
  dash: { y: 847, w: 247, h: 90, ax: 125, ay: 88, from: 0, n: 6 },
  charge: { y: 937, w: 191, h: 136, ax: 96, ay: 68, from: 0, n: 6 },
  max: { y: 1073, w: 236, h: 188, ax: 118, ay: 94, from: 0, n: 6 },
  arcs: { y: 1261, w: 180, h: 133, ax: 90, ay: 66, from: 0, n: 6 },
  smoke: { y: 1394, w: 238, h: 125, ax: 97, ay: 123, from: 0, n: 6 },
} as const;
export type ImpactKind = keyof typeof IMPACTS;

/** The first played frame where each animation is matter (dust, debris), fully lit; the frames before glow. */
const MATTER_FROM: Record<ImpactKind, number> = {
  hit: 6,
  heavy: 6,
  guard: 6,
  ground: 0,
  dash: 0,
  charge: 6,
  max: 6,
  arcs: 6,
  smoke: 0,
};
/**
 * Energy drawn in white and grays (charge burst, MAX burst, MAX shot arcs): recolored with the
 * special's color. Below TINT_KNEE brightness a pixel takes the color, darker toward the outline;
 * above it, the color whitens, so the core stays white-hot.
 */
const TINTED: readonly ImpactKind[] = ['charge', 'max', 'arcs'];
const TINT_KNEE = 0.92;
/** A flare this big (or bigger) lights the fighters' rims at full strength; its light reaches this many times its size. */
const FLARE_FULL_LIGHT = 48;
const FLARE_LIGHT_REACH = 2.5;
/** How much of the stage light the glowing frames take (0: none, 1: as much as the dust). */
const GLOW_LIGHT = 0.25;
/** Lit strips kept (each up to ~2 MB); the least recently used go first. */
const LIT_STRIPS_MAX = 8;

/** The stage light at a spot: ambient (CSS rgba, alpha = strength) and the rim light's two sides. */
export interface StageLight {
  ambient: string;
  rim?: { left: string; right: string };
}

/** How the impacts get lit (the fight scene supplies it; without it they're drawn as is). */
export interface ImpactLighting {
  /** the stage light at x (stage coordinates); undefined: no light there yet */
  at(x: number): StageLight | undefined;
  /** draws a region of an image lit like the fighters (render.ts drawLit) */
  draw(
    g: CanvasRenderingContext2D,
    dx: number,
    dy: number,
    img: CanvasImageSource,
    x: number,
    y: number,
    w: number,
    h: number,
    light: string,
    rim: { left: string; right: string } | undefined,
    pxPerGame: number,
  ): void;
}

/** One animation's strip lit for one light; each cell is lit the first time it's drawn. */
interface LitStrip {
  canvas: HTMLCanvasElement;
  done: boolean[];
  ambient: string;
  rim?: { left: string; right: string };
  pxPerGame: number;
}

/** The light at `k` of its strength (rgba(r,g,b,a) -> rgba(r,g,b,a*k)). */
function weaker(light: string, k: number): string {
  return light.replace(/,([\d.]+)\)$/, (_, a: string) => `,${(Number(a) * k).toFixed(2)})`);
}

let impactSheet: HTMLImageElement | null = null;
/** The atlas, loaded on first use (an impact spawned before it arrives is just not drawn). */
function impactImage(): HTMLImageElement | null {
  if (!impactSheet) {
    impactSheet = new Image();
    impactSheet.src = impactsUrl;
  }
  return impactSheet.complete && impactSheet.naturalWidth > 0 ? impactSheet : null;
}

/** The cells of a white energy strip recolored, one canvas per kind and color, built once. */
const tinted = new Map<string, HTMLCanvasElement>();

function tintedStrip(kind: ImpactKind, color: string, sheet: HTMLImageElement): HTMLCanvasElement {
  const key = `${kind}|${color}`;
  let c = tinted.get(key);
  if (c) return c;
  const a = IMPACTS[kind];
  c = document.createElement('canvas');
  c.width = a.w * a.n;
  c.height = a.h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(sheet, a.from * a.w, a.y, c.width, c.height, 0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const hex = color.replace('#', '');
  const rgb = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    for (let ch = 0; ch < 3; ch++) {
      d[i + ch] =
        l < TINT_KNEE ? rgb[ch] * (l / TINT_KNEE) : rgb[ch] + (255 - rgb[ch]) * ((l - TINT_KNEE) / (1 - TINT_KNEE));
    }
  }
  g.putImageData(img, 0, 0);
  tinted.set(key, c);
  return c;
}

/** Where an animation's played cells are: cell i at (x0 + i * w, y), in the atlas or its tinted copy. */
function cells(
  kind: ImpactKind,
  color: string,
  sheet: HTMLImageElement,
): { src: CanvasImageSource; x0: number; y: number } {
  const a = IMPACTS[kind];
  if (TINTED.includes(kind) && color) return { src: tintedStrip(kind, color, sheet), x0: 0, y: 0 };
  return { src: sheet, x0: a.from * a.w, y: a.y };
}

/**
 * One frame of an animation drawn straight from the atlas, unlit (for looping effects drawn outside
 * Effects, like the arcs around the MAX shot): `size` wide, its anchor on (x, y).
 */
export function drawImpactFrame(
  ctx: CanvasRenderingContext2D,
  kind: ImpactKind,
  frame: number,
  x: number,
  y: number,
  size: number,
  color = '',
): void {
  const sheet = impactImage();
  if (!sheet) return;
  const a = IMPACTS[kind];
  const { src, x0, y: sy } = cells(kind, color, sheet);
  const k = size / a.w;
  const i = ((frame % a.n) + a.n) % a.n;
  ctx.drawImage(src, x0 + i * a.w, sy, a.w, a.h, x - a.ax * k, y - a.ay * k, a.w * k, a.h * k);
}

/** Starts loading the impact atlas (the fight scene calls it, so the first hit already has it). */
export function preloadImpacts(): void {
  impactImage();
}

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
type ShapeKind = 'flare' | 'lines' | 'impact';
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
  /** impact: 1 = as drawn (facing right), -1 = mirrored */
  flipX?: number;
  /** impact: 1 = as drawn, -1 = upside down (hit sparks only, so a combo doesn't repeat itself) */
  flipY?: number;
  /** impact: its strip lit by the stage where it appeared (none: drawn straight from the atlas) */
  strip?: LitStrip;
}

/** Above this, the oldest particles are dropped (a long combo can't snowball the frame time). */
const MAX_PARTICLES = 320;
/** Size of the cached gradient sprites (scaled when drawn). */
const SPRITE = 32;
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

/** flare: white-hot core, colored halo. puff: soft round blob (dust, smoke). */
function sprite(color: string, look: 'flare' | 'puff'): HTMLCanvasElement {
  const key = `${look}${color}`;
  let c = sprites.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const g = c.getContext('2d')!;
  const r = SPRITE / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  if (look === 'flare') {
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.18, rgba(color, 0.95));
    grad.addColorStop(0.5, rgba(color, 0.35));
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

/** The soft glow sprite (white core, colored halo) for drawing auras outside this file. */
export function glowSprite(color: string): HTMLCanvasElement {
  return sprite(color, 'flare');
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
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

export class Effects {
  private particles: Particle[] = [];
  private shapes: Shape[] = [];
  private strips = new Map<string, LitStrip>();

  private lighting?: ImpactLighting;

  constructor(lighting?: ImpactLighting) {
    this.lighting = lighting;
  }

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
   * A pixel-art impact from the atlas, played once over `life` frames. size: the cell's width in
   * game pixels (the animation's reach, debris included). dir: which way the blow travels
   * (0 = either way, picked at random). Hit sparks are also flipped upside down at random. color:
   * for the white energy animations (charge, max, arcs), the special's color.
   */
  impact(kind: ImpactKind, x: number, y: number, size: number, dir: -1 | 0 | 1 = 0, life = 12, color = ''): void {
    const flipX = dir === 0 ? (Math.random() < 0.5 ? -1 : 1) : dir;
    const flipY = kind === 'hit' || kind === 'heavy' ? (Math.random() < 0.5 ? -1 : 1) : 1;
    const strip = this.litStrip(kind, x, size, flipX, color);
    this.shapes.push({ kind: 'impact', x, y, color, size, life, maxLife: life, anim: kind, flipX, flipY, strip });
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
    for (const s of this.shapes) if (s.kind === 'lines') this.drawLines(ctx, s);

    // the impacts, normal blending: solid pixel art with dark outlines, so they read as matter
    const sheet = impactImage();
    if (sheet) {
      ctx.globalAlpha = 1;
      ctx.imageSmoothingQuality = 'high';
      for (const s of this.shapes) if (s.kind === 'impact') this.drawImpact(ctx, sheet, s);
    }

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

  /** A comet: a narrow kite pointing along the velocity, its tail as long as the speed, white-hot at first. */
  private drawSpark(ctx: CanvasRenderingContext2D, p: Particle): void {
    const k = p.life / p.maxLife;
    const speed = Math.hypot(p.vx, p.vy) || 1;
    const ux = p.vx / speed;
    const uy = p.vy / speed;
    const len = speed * 2.8 + 1.5;
    const w = Math.max(0.5, p.size * (0.4 + 0.6 * k));
    ctx.globalAlpha = Math.min(1, k * 1.6);
    ctx.fillStyle = p.color;
    kite(ctx, p.x, p.y, ux, uy, len, w);
    if (k > 0.5) {
      ctx.fillStyle = '#ffffff';
      kite(ctx, p.x, p.y, ux, uy, len * 0.55, w * 0.45);
    }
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

  /**
   * The lit strip for an impact of `kind` appearing at x, from the cache or a new (still blank) one.
   * Undefined when there's no stage light there.
   */
  private litStrip(kind: ImpactKind, x: number, size: number, flipX: number, color: string): LitStrip | undefined {
    const light = this.lighting?.at(x);
    if (!light) return undefined;
    const a = IMPACTS[kind];
    // the strip is lit facing right and drawn mirrored when flipped: then each rim lights the other side
    const rim = light.rim && flipX < 0 ? { left: light.rim.right, right: light.rim.left } : light.rim;
    // in half steps, so impacts of about the same size share a strip
    const pxPerGame = Math.round((a.w / size) * 2) / 2;
    const key = `${kind}|${color}|${light.ambient}|${rim?.left ?? ''}|${rim?.right ?? ''}|${pxPerGame}`;
    let strip = this.strips.get(key);
    if (strip) {
      this.strips.delete(key); // moved to the end: most recently used
    } else {
      const canvas = document.createElement('canvas');
      canvas.width = a.w * a.n;
      canvas.height = a.h;
      strip = { canvas, done: [], ambient: light.ambient, rim, pxPerGame };
      if (this.strips.size >= LIT_STRIPS_MAX) this.strips.delete(this.strips.keys().next().value!);
    }
    this.strips.set(key, strip);
    return strip;
  }

  /** One frame of an impact animation: the cell scaled to `size` wide, its anchor on (x, y). */
  private drawImpact(ctx: CanvasRenderingContext2D, sheet: HTMLImageElement, s: Shape): void {
    const kind = s.anim!;
    const a = IMPACTS[kind];
    const frame = Math.min(a.n - 1, Math.floor((1 - s.life / s.maxLife) * a.n));
    const from = cells(kind, s.color, sheet);
    let src = from.src;
    let sx = from.x0 + frame * a.w;
    let sy = from.y;
    const st = s.strip;
    if (st && this.lighting) {
      if (!st.done[frame]) {
        const light = frame < MATTER_FROM[kind] ? weaker(st.ambient, GLOW_LIGHT) : st.ambient;
        const g = st.canvas.getContext('2d')!;
        this.lighting.draw(
          g,
          frame * a.w,
          0,
          from.src,
          from.x0 + frame * a.w,
          from.y,
          a.w,
          a.h,
          light,
          st.rim,
          st.pxPerGame,
        );
        st.done[frame] = true;
      }
      src = st.canvas;
      sx = frame * a.w;
      sy = 0;
    }
    const k = s.size / a.w;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.scale(k * s.flipX!, k * s.flipY!);
    ctx.drawImage(src, sx, sy, a.w, a.h, -a.ax, -a.ay, a.w, a.h);
    ctx.restore();
  }

  /** Wedges from far outside the screen toward the point, redrawn at random every frame (the flicker is the look). */
  private drawLines(ctx: CanvasRenderingContext2D, s: Shape): void {
    const k = 1 - s.life / s.maxLife;
    ctx.globalAlpha = 0.5 * (1 - k * k);
    ctx.fillStyle = s.color;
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

function kite(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ux: number,
  uy: number,
  len: number,
  w: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x - ux * len, y - uy * len);
  ctx.lineTo(x - uy * w, y + ux * w);
  ctx.lineTo(x + ux * w * 1.5, y + uy * w * 1.5);
  ctx.lineTo(x + uy * w, y - ux * w);
  ctx.closePath();
  ctx.fill();
}
