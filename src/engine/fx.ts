// Fight effects: hit bursts, slashes, sparks, embers, smoke, dust, guard shields, rings, stars,
// floor shockwaves, flares and anime focus lines. Browser side only (draws on a canvas).
// The scene decides when to spawn them; this file moves and draws them.
//
// Look: the solid shapes (burst, slash, shield) have dark outlines, gradients and a flowing grain
// texture, and wear away (holes, thinning) instead of only fading; the light effects (flares,
// rings, rays) go on top in 'screen', sparks and embers in 'lighter'.
//
// Performance: no allocation per frame (dead effects are compacted in place), a hard cap on
// particles, glows and puffs drawn from small cached gradient sprites (one drawImage each), the
// grain is one 64x64 tile built once, and each shape is a single path (a few fills/strokes).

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
type ShapeKind = 'burst' | 'slash' | 'guard' | 'ring' | 'floor' | 'star' | 'flare' | 'lines';
interface Shape {
  kind: ShapeKind;
  x: number;
  y: number;
  color: string;
  /** second color (burst outline, slash edge) */
  edge: string;
  size: number;
  life: number;
  maxLife: number;
  /** rotation, or which way it faces (slash, guard) */
  angle: number;
  /** burst: spike lengths (0..1), random per hit so no two bursts look alike */
  spikes?: number[];
}

/** Above this, the oldest particles are dropped (a long combo can't snowball the frame time). */
const MAX_PARTICLES = 320;
/** Size of the cached gradient sprites (scaled when drawn). */
const SPRITE = 32;
const STAR_RAYS = 8;
const BURST_SPIKES = 16;
const FOCUS_LINES = 34;
const SLASH_STEPS = 12;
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

/** Darker (k < 1) or lighter (k > 1, toward white) version of a hex color. */
function shade(hex: string, k: number): string {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map(c => c + c).join('');
  const n = parseInt(h, 16);
  const ch = (v: number) => Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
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
   * The hit spark itself: a jagged starburst, white-hot inside, that pops open in two frames and
   * then breaks up into thin spikes. Leaning toward dir.
   */
  burst(x: number, y: number, color: string, edge: string, size: number, dir: -1 | 0 | 1 = 0, life = 9): void {
    const spikes = Array.from({ length: BURST_SPIKES }, (_, i) =>
      i % 2 ? rand(0.2, 0.34) : i % 4 ? rand(0.6, 0.8) : rand(0.9, 1.15),
    );
    this.push('burst', x, y, color, size, life, dir === 0 ? rand(0, TAU) : dir > 0 ? 0 : Math.PI, edge, spikes);
  }

  /** Crescent swoosh through the impact point, as if the blow cut the air. dir: which way it sweeps. */
  slash(x: number, y: number, color: string, edge: string, size: number, dir: -1 | 1, life = 8): void {
    // tilted a bit, randomly up or down, so a combo reads as several different blows
    const tilt = rand(-0.7, 0.7);
    this.push('slash', x, y, color, size, life, (dir > 0 ? 0 : Math.PI) + tilt, edge);
  }

  /** Guard: a curved shield flashing on the defender's side, facing the attacker (dir: toward the defender). */
  guard(x: number, y: number, color: string, size: number, dir: -1 | 1, life = 10): void {
    this.push('guard', x, y, color, size, life, dir > 0 ? Math.PI : 0, '#ffffff');
  }

  /** Shockwave that opens fast and thins out. */
  ring(x: number, y: number, color: string, size: number, life = 12): void {
    this.push('ring', x, y, color, size, life, 0, color);
  }

  /** Flattened shockwave along the floor (hard landings, K.O.). */
  floorWave(x: number, floor: number, color: string, size: number, life = 16): void {
    this.push('floor', x, floor, color, size, life, 0, color);
  }

  /** Streaks bursting out of the impact point, like in the arcades (heavy hits). */
  star(x: number, y: number, color: string, size: number, life = 10): void {
    this.push('star', x, y, color, size, life, Math.random() * Math.PI, color);
  }

  /** Short glow at the impact point: white core, colored halo. */
  flare(x: number, y: number, color: string, size: number, life = 7): void {
    this.push('flare', x, y, color, size, life, 0, color);
  }

  /** Anime focus lines: thin wedges rushing in from the screen edges toward a point. */
  focusLines(x: number, y: number, color: string, life = 10): void {
    this.push('lines', x, y, color, 0, life, 0, color);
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

    // solid bodies, normal blending: they have outlines, gradients and grain, so they read as
    // matter, not as see-through stickers
    for (const s of this.shapes) {
      const k = 1 - s.life / s.maxLife;
      if (s.kind === 'slash') this.drawSlash(ctx, s, k);
      else if (s.kind === 'guard') this.drawGuard(ctx, s, k);
      else if (s.kind === 'burst') this.drawBurst(ctx, s, k);
    }

    // light on top: 'screen' brightens without blowing out to flat white like 'lighter'
    ctx.globalCompositeOperation = 'screen';
    for (const s of this.shapes) {
      const k = 1 - s.life / s.maxLife;
      if (s.kind === 'flare') this.drawFlare(ctx, s, k);
      else if (s.kind === 'ring') this.drawRing(ctx, s, k, 1);
      else if (s.kind === 'floor') this.drawRing(ctx, s, k, 0.22);
      else if (s.kind === 'star') this.drawStar(ctx, s, k);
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

  private push(
    kind: ShapeKind,
    x: number,
    y: number,
    color: string,
    size: number,
    life: number,
    angle: number,
    edge: string,
    spikes?: number[],
  ): void {
    this.shapes.push({ kind, x, y, color, edge, size, life, maxLife: life, angle, spikes });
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
   * Shockwave: a broken ring (dashes, turned a little each time) with a colored body and a white-hot
   * core line; it thins as it opens instead of only fading. squash < 1 flattens it (floor wave).
   */
  private drawRing(ctx: CanvasRenderingContext2D, s: Shape, k: number, squash: number): void {
    const r = 3 + s.size * easeOut(k);
    const thin = 1 - k;
    ctx.globalAlpha = Math.min(1, thin * 1.8);
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, r, r * squash, 0, 0, TAU);
    // dashes get longer as it opens, so it breaks up into arcs
    const seg = r * 0.5;
    ctx.setLineDash([seg, seg * 0.18 + k * seg * 0.6, seg * 0.4, seg * 0.12]);
    ctx.lineDashOffset = -k * r * 0.8;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = (squash < 1 ? 6 : 4.5) * thin + 0.5;
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(0.4, 1.4 * thin);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /** Tapered rays in one path, filled with a gradient: white at the heart, the color, then nothing. */
  private drawStar(ctx: CanvasRenderingContext2D, s: Shape, k: number): void {
    const reach = s.size * easeOut(k, 2);
    if (reach < 1) return;
    const w = 3.4 * (1 - k) + 0.4;
    const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, reach);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.45, s.color);
    grad.addColorStop(1, rgba('#000000', 0));
    ctx.globalAlpha = Math.min(1, (1 - k) * 1.6);
    ctx.fillStyle = grad;
    ctx.beginPath();
    for (let i = 0; i < STAR_RAYS; i++) {
      const a = s.angle + (i / STAR_RAYS) * TAU;
      const len = i % 2 ? reach * 0.6 : reach;
      const cx = Math.cos(a);
      const cy = Math.sin(a);
      // the ray starts a little off the center (the flare fills it) and narrows to a point
      const r0 = len * 0.3;
      ctx.moveTo(s.x + cx * r0 - cy * w, s.y + cy * r0 + cx * w);
      ctx.lineTo(s.x + cx * len, s.y + cy * len);
      ctx.lineTo(s.x + cx * r0 + cy * w, s.y + cy * r0 - cx * w);
      ctx.closePath();
    }
    ctx.fill();
  }

  /** The burst outline at `scale` of its size, as part of the current path. */
  private burstPath(ctx: CanvasRenderingContext2D, s: Shape, r: number, scale: number): void {
    const spikes = s.spikes!;
    for (let i = 0; i < BURST_SPIKES; i++) {
      const a = s.angle + (i / BURST_SPIKES) * TAU;
      // the spikes facing the hit direction (angle) reach further
      const lean = 1 + 0.35 * Math.cos(a - s.angle);
      const len = r * spikes[i] * lean * scale;
      const px = s.x + Math.cos(a) * len;
      const py = s.y + Math.sin(a) * len;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  /**
   * Jagged starburst, solid: dark outline, gradient from white-hot to a deep shade at the tips,
   * grain flowing through it. Frames 0-2 it pops open; then a hole eats it from the center out
   * (it wears away instead of turning transparent).
   */
  private drawBurst(ctx: CanvasRenderingContext2D, s: Shape, k: number): void {
    const pop = Math.min(1, k / 0.25);
    const r = s.size * (0.55 + 0.45 * easeOut(pop, 2)) * (1 + 0.25 * k);
    const hole = k < 0.25 ? 0 : easeOut((k - 0.25) / 0.75, 2);
    ctx.beginPath();
    this.burstPath(ctx, s, r, 1);
    if (hole > 0) this.burstPath(ctx, s, r, hole);
    // only the very end fades
    ctx.globalAlpha = k < 0.75 ? 1 : (1 - k) * 4;
    ctx.lineJoin = 'miter';
    ctx.strokeStyle = shade(s.edge, 0.35);
    ctx.lineWidth = Math.max(0.8, 2.6 * (1 - k));
    ctx.stroke();
    const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 1.2);
    grad.addColorStop(0, s.color);
    grad.addColorStop(0.3, shade(s.edge, 1.55));
    grad.addColorStop(0.65, s.edge);
    grad.addColorStop(1, shade(s.edge, 0.55));
    ctx.fillStyle = grad;
    ctx.fill('evenodd');
    texture(ctx, s.x, s.y, s.angle, k, 0.75);
    ctx.lineJoin = 'round';
  }

  /** The crescent outline (thick in the middle, pointed at both ends), as the current path. */
  private slashPath(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    a0: number,
    sweep: number,
    thick: number,
  ): void {
    ctx.beginPath();
    for (let i = 0; i <= SLASH_STEPS; i++) {
      const a = a0 + (sweep * i) / SLASH_STEPS;
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    for (let i = SLASH_STEPS - 1; i > 0; i--) {
      const t = i / SLASH_STEPS;
      const a = a0 + sweep * t;
      // a bit fuller toward the leading end, like a blade's wake
      const rr = r - thick * Math.sin(Math.PI * t) * (0.7 + 0.6 * t);
      ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    ctx.closePath();
  }

  /**
   * Blade wake: a crescent whose gradient runs from nothing on the inside to the color and a white
   * cutting edge outside, with grain and dashed speed streaks running along it. It sweeps and thins.
   */
  private drawSlash(ctx: CanvasRenderingContext2D, s: Shape, k: number): void {
    const r = s.size;
    const sweep = 1.2 + 0.9 * easeOut(k, 2);
    const mid = s.angle + (k - 0.5) * 0.6;
    const a0 = mid - sweep / 2;
    const thick = r * 0.34 * (1 - k * 0.8);
    // centered behind the impact, so the arc passes through it
    const cx = s.x - Math.cos(s.angle) * r * 0.8;
    const cy = s.y - Math.sin(s.angle) * r * 0.8;
    const grad = ctx.createRadialGradient(cx, cy, r - thick * 1.3, cx, cy, r);
    grad.addColorStop(0, rgba('#000000', 0));
    grad.addColorStop(0.45, shade(s.color, 0.6));
    grad.addColorStop(0.8, s.color);
    grad.addColorStop(1, s.edge);
    ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) * 2.5;
    ctx.fillStyle = grad;
    this.slashPath(ctx, cx, cy, r, a0, sweep, thick);
    ctx.fill();
    // strands flowing along the blade (tangent at the middle)
    texture(ctx, s.x, s.y, mid + Math.PI / 2, k * 2, 0.6);
    // speed streaks inside the wake
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = s.edge;
    ctx.lineWidth = 0.8;
    ctx.setLineDash([r * 0.35, r * 0.12, r * 0.12, r * 0.2]);
    ctx.lineDashOffset = -k * r * 1.5;
    ctx.beginPath();
    for (const f of [0.25, 0.55]) {
      ctx.moveTo(cx + Math.cos(a0 + sweep * 0.2) * (r - thick * f), cy + Math.sin(a0 + sweep * 0.2) * (r - thick * f));
      ctx.arc(cx, cy, r - thick * f, a0 + sweep * 0.2, a0 + sweep * 0.85);
    }
    ctx.stroke();
    ctx.restore();
    // the cutting edge, white and crisp
    ctx.strokeStyle = s.edge;
    ctx.lineWidth = Math.max(0.5, 1.6 * (1 - k));
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0 + sweep * 0.1, a0 + sweep * 0.9);
    ctx.stroke();
  }

  /**
   * Energy shield: a curved band, gradient from clear inside to the color at the rim, grain, a dark
   * outer line and bright hex facets. Swells a little; the band narrows toward the rim as it goes.
   */
  private drawGuard(ctx: CanvasRenderingContext2D, s: Shape, k: number): void {
    const r = s.size * (0.85 + 0.25 * easeOut(k));
    const span = 2.3;
    const a0 = s.angle - span / 2;
    const inner = r * (0.62 + 0.3 * k);
    ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) * 2.5;
    const grad = ctx.createRadialGradient(s.x, s.y, inner, s.x, s.y, r);
    grad.addColorStop(0, rgba('#000000', 0));
    grad.addColorStop(0.55, shade(s.color, 0.8));
    grad.addColorStop(1, shade(s.color, 1.5));
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, a0, a0 + span);
    ctx.arc(s.x, s.y, inner, a0 + span, a0, true);
    ctx.closePath();
    ctx.fill();
    texture(ctx, s.x, s.y, s.angle + Math.PI / 2, k, 0.55);
    ctx.strokeStyle = shade(s.color, 0.35);
    ctx.lineWidth = 2.2 * (1 - k) + 0.6;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r + 1, a0, a0 + span);
    ctx.stroke();
    ctx.strokeStyle = s.edge;
    ctx.lineWidth = 1.6 * (1 - k) + 0.4;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, a0, a0 + span);
    // facets: short spokes across the band
    for (let i = 1; i < 5; i++) {
      const a = a0 + (span * i) / 5;
      ctx.moveTo(s.x + Math.cos(a) * inner, s.y + Math.sin(a) * inner);
      ctx.lineTo(s.x + Math.cos(a) * r, s.y + Math.sin(a) * r);
    }
    ctx.stroke();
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
