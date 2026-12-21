// Fight effects: pixel-art impacts (hit sparks, heavy hits, guards, ground bursts, dash dust),
// sparks, embers, smoke, dust, rings, flares and anime focus lines. Browser side only (draws on a
// canvas). The scene decides when to spawn them; this file moves and draws them.
//
// Look: the impacts are hand-drawn animations from one atlas (src/assets/impacts.png, cut by
// tools/cut_impacts.py), solid with dark outlines and no glow of their own: the light comes from
// the flares, rings and sparks on top ('screen' and 'lighter'), so it can follow the hit's color.
// They take the stage light like the fighters do: the dust and debris fully (matter), the hot
// frames only a little (they give off light of their own), and the rim light on both.
//
// Performance: no allocation per frame (dead effects are compacted in place), a hard cap on
// particles, glows and puffs drawn from small cached gradient sprites (one drawImage each), and
// each impact is one drawImage. Impacts don't move, so each one is lit once, not every frame: a
// lit copy of its strip, each cell lit the first time it shows, kept for the next impact in the
// same light.

import impactsUrl from '../assets/impacts.png?url';

/**
 * The impact animations in the atlas: one strip each, `n` cells of w x h, the anchor (impact point,
 * or floor contact for ground and dash) at (ax, ay) in every cell. Printed by tools/cut_impacts.py.
 * All of them face right (the blow travels to the right).
 */
const IMPACTS = {
  hit: { y: 0, w: 341, h: 205, ax: 146, ay: 104, n: 6 },
  heavy: { y: 205, w: 340, h: 247, ax: 196, ay: 101, n: 6 },
  guard: { y: 452, w: 198, h: 188, ax: 122, ay: 88, n: 6 },
  ground: { y: 640, w: 274, h: 207, ax: 124, ay: 205, n: 6 },
  dash: { y: 847, w: 247, h: 90, ax: 125, ay: 88, n: 6 },
} as const;
export type ImpactKind = keyof typeof IMPACTS;

/** The first frame where each animation is matter (dust, debris), fully lit; the frames before glow. */
const MATTER_FROM: Record<ImpactKind, number> = { hit: 6, heavy: 6, guard: 6, ground: 3, dash: 0 };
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
type ShapeKind = 'ring' | 'flare' | 'lines' | 'impact';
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

  /** Smoke: a few grey puffs left hanging where a heavy hit landed. */
  smoke(x: number, y: number, count: number, dir: -1 | 0 | 1 = 0): void {
    for (let i = 0; i < count; i++) {
      this.add(
        'dust',
        x + rand(-4, 4),
        y + rand(-4, 4),
        dir * rand(0.3, 1.2) + rand(-0.3, 0.3),
        rand(-0.6, -0.1),
        rand(6, 10),
        i % 2 ? '#6b6470' : '#9a92a0',
        rand(22, 36),
        {
          gravity: -0.01,
          drag: 0.9,
          grow: 0.35,
          alpha: 0.3,
        },
      );
    }
  }

  /**
   * A pixel-art impact from the atlas, played once over `life` frames. size: the cell's width in
   * game pixels (the animation's reach, debris included). dir: which way the blow travels
   * (0 = either way, picked at random). Hit sparks are also flipped upside down at random.
   */
  impact(kind: ImpactKind, x: number, y: number, size: number, dir: -1 | 0 | 1 = 0, life = 12): void {
    const flipX = dir === 0 ? (Math.random() < 0.5 ? -1 : 1) : dir;
    const flipY = kind === 'hit' || kind === 'heavy' ? (Math.random() < 0.5 ? -1 : 1) : 1;
    const strip = this.litStrip(kind, x, size, flipX);
    this.shapes.push({ kind: 'impact', x, y, color: '', size, life, maxLife: life, anim: kind, flipX, flipY, strip });
  }

  /** Shockwave that opens fast and thins out. */
  ring(x: number, y: number, color: string, size: number, life = 12): void {
    this.push('ring', x, y, color, size, life);
  }

  /** Short glow at the impact point: white core, colored halo. */
  flare(x: number, y: number, color: string, size: number, life = 7): void {
    this.push('flare', x, y, color, size, life);
  }

  /** Anime focus lines: thin wedges rushing in from the screen edges toward a point. */
  focusLines(x: number, y: number, color: string, life = 10): void {
    this.push('lines', x, y, color, 0, life);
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
      else if (s.kind === 'ring') this.drawRing(ctx, s, k);
    }
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      if (p.kind === 'spark') this.drawSpark(ctx, p);
      else if (p.kind === 'ember') this.drawEmber(ctx, p);
    }
    ctx.restore();
  }

  // ---------- internals ----------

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
  private litStrip(kind: ImpactKind, x: number, size: number, flipX: number): LitStrip | undefined {
    const light = this.lighting?.at(x);
    if (!light) return undefined;
    const a = IMPACTS[kind];
    // the strip is lit facing right and drawn mirrored when flipped: then each rim lights the other side
    const rim = light.rim && flipX < 0 ? { left: light.rim.right, right: light.rim.left } : light.rim;
    // in half steps, so impacts of about the same size share a strip
    const pxPerGame = Math.round((a.w / size) * 2) / 2;
    const key = `${kind}|${light.ambient}|${rim?.left ?? ''}|${rim?.right ?? ''}|${pxPerGame}`;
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
    let src: CanvasImageSource = sheet;
    let sy = a.y;
    const st = s.strip;
    if (st && this.lighting) {
      if (!st.done[frame]) {
        const light = frame < MATTER_FROM[kind] ? weaker(st.ambient, GLOW_LIGHT) : st.ambient;
        const g = st.canvas.getContext('2d')!;
        this.lighting.draw(g, frame * a.w, 0, sheet, frame * a.w, a.y, a.w, a.h, light, st.rim, st.pxPerGame);
        st.done[frame] = true;
      }
      src = st.canvas;
      sy = 0;
    }
    const k = s.size / a.w;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.scale(k * s.flipX!, k * s.flipY!);
    ctx.drawImage(src, frame * a.w, sy, a.w, a.h, -a.ax, -a.ay, a.w, a.h);
    ctx.restore();
  }

  /**
   * Shockwave: a broken ring (dashes, turned a little each time) with a colored body and a white-hot
   * core line; it thins as it opens instead of only fading.
   */
  private drawRing(ctx: CanvasRenderingContext2D, s: Shape, k: number): void {
    const r = 3 + s.size * easeOut(k);
    const thin = 1 - k;
    ctx.globalAlpha = Math.min(1, thin * 1.8);
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, TAU);
    // dashes get longer as it opens, so it breaks up into arcs
    const seg = r * 0.5;
    ctx.setLineDash([seg, seg * 0.18 + k * seg * 0.6, seg * 0.4, seg * 0.12]);
    ctx.lineDashOffset = -k * r * 0.8;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 4.5 * thin + 0.5;
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(0.4, 1.4 * thin);
    ctx.stroke();
    ctx.setLineDash([]);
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
