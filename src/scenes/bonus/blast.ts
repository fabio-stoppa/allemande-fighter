// The car blowing up at the end of the bonus stage: rolling fireballs that burn out into a column of smoke, a
// shockwave along the floor, and pieces of the car (cut from its own drawings) flying off, the licence plate
// right at the screen. Moves one step per game frame, so the slow motion slows it too.
import { FLOOR, W } from '../../core/config.ts';
import type { Picture } from '../../content/loader.ts';
import { CAR_PIECES, carPiece, type CarPiece } from '../../engine/car.ts';
import { view } from '../../engine/view.ts';

type Ctx = CanvasRenderingContext2D;
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const easeOut = (k: number) => 1 - (1 - k) ** 3;

/** A ball of fire that turns into smoke as it rises. */
interface Puff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** radius once grown */
  r: number;
  /** steps lived (negative: not lit yet) and how many it lives */
  t: number;
  life: number;
  /** when the fire has burnt out, 0 to 1 of its life (0: smoke from the start) */
  burnt: number;
}

interface Debris {
  piece: CarPiece;
  x: number;
  /** height above the floor */
  y: number;
  vx: number;
  vy: number;
  a: number;
  spin: number;
  bounces: number;
}

/** From white-hot to dark red; then the smoke. */
const FIRE = ['#fff3c4', '#ffc246', '#f97316', '#b3260f'] as const;
const SMOKE = '#5a5054';
const BALLS = 34;
const COLUMN = 14;
/** steps between the first blast and each of the smaller ones after it */
export const AFTERBLASTS: readonly { t: number; dx: number; y: number }[] = [
  { t: 7, dx: -52, y: 40 },
  { t: 13, dx: 48, y: 62 },
];
/** steps the shockwave runs along the floor, and how far */
const WAVE_LIFE = 20;
const WAVE_REACH = 260;
/** steps the fire lights the room */
const GLOW_LIFE = 46;
const GRAVITY = 0.42;
/** steps the plate takes to fly past the screen */
const PLATE_LIFE = 34;

const SPRITE = 128;
const sprites = new Map<string, HTMLCanvasElement>();
/** A soft, lumpy ball in one color: a few overlapping gradients, so it doesn't look like a perfect disc. */
function ball(color: string): HTMLCanvasElement {
  let c = sprites.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const g = c.getContext('2d')!;
  const lump = (x: number, y: number, r: number) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(0.6, `${color}b0`);
    grad.addColorStop(1, `${color}00`);
    g.fillStyle = grad;
    g.fillRect(0, 0, SPRITE, SPRITE);
  };
  const m = SPRITE / 2;
  lump(m, m, m * 0.72);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    lump(m + Math.cos(a) * m * 0.5, m + Math.sin(a) * m * 0.5, m * (0.32 + 0.16 * ((i * 5) % 3) * 0.5));
  }
  sprites.set(color, c);
  return c;
}

export class CarBlast {
  private readonly x: number;
  private readonly img: Picture | null;
  private t = 0;
  private puffs: Puff[] = [];
  private readonly debris: Debris[] = [];

  /** `x`: the car's middle, in stage coordinates. */
  constructor(x: number, img: Picture | null) {
    this.x = x;
    this.img = img;
    // the first blast, then the smaller ones; BAIXA quality: half of the balls
    const balls = view.lite ? BALLS / 2 : BALLS;
    for (let i = 0; i < balls; i++) this.fire(rand(-62, 62), rand(12, 80), rand(26, 46), -Math.floor(rand(0, 5)));
    for (const b of AFTERBLASTS)
      for (let i = 0; i < balls / 4; i++)
        this.fire(b.dx + rand(-20, 20), b.y + rand(-14, 18), rand(20, 34), -b.t - Math.floor(rand(0, 3)));
    // the column: smoke still lit from below, climbing off the screen
    for (let i = 0; i < COLUMN; i++)
      this.puffs.push({
        x: x + rand(-26, 26),
        y: rand(40, 80),
        vx: rand(-0.25, 0.25),
        vy: rand(1.4, 3),
        r: rand(28, 46),
        t: -4 - i * 2,
        life: rand(60, 90),
        burnt: 0.22,
      });
    for (const p of CAR_PIECES) {
      if (p.name === 'plate') continue;
      this.debris.push({
        piece: p,
        x: x + p.from.x,
        y: p.from.y,
        vx: p.vx * rand(0.85, 1.15),
        vy: p.vy * rand(0.9, 1.1),
        a: 0,
        spin: p.spin * rand(0.8, 1.2),
        bounces: 0,
      });
    }
  }

  private fire(dx: number, y: number, r: number, t: number): void {
    // thrown outward from the middle of the car
    const a = Math.atan2(y - 30, dx) + rand(-0.3, 0.3);
    const speed = rand(1.5, 5);
    this.puffs.push({
      x: this.x + dx * 0.6,
      y,
      vx: Math.cos(a) * speed,
      vy: Math.max(-0.3, Math.sin(a) * speed) + 0.6,
      r,
      t,
      life: rand(30, 52),
      burnt: rand(0.45, 0.65),
    });
  }

  /** How strongly the fire lights what's around it now, 0 to 1. */
  get glow(): number {
    const k = Math.max(0, 1 - this.t / GLOW_LIFE);
    return k * (0.85 + 0.15 * Math.sin(this.t * 1.7));
  }

  update(): void {
    this.t++;
    // the scrap goes on smoking
    if (this.t > 40 && this.t % 14 === 0)
      this.puffs.push({
        x: this.x + rand(-40, 40),
        y: rand(14, 30),
        vx: rand(-0.1, 0.25),
        vy: rand(0.5, 0.9),
        r: rand(9, 16),
        t: 0,
        life: rand(70, 100),
        burnt: 0,
      });
    for (const p of this.puffs) {
      if (++p.t <= 0) continue;
      p.x += p.vx;
      p.y = Math.max(p.r * 0.3, p.y + p.vy);
      p.vx *= 0.88;
      // slows down, then hot air lifts it
      p.vy = p.vy * 0.92 + 0.06;
    }
    this.puffs = this.puffs.filter(p => p.t < p.life);
    for (const d of this.debris) {
      if (d.bounces >= 3) continue;
      d.x += d.vx;
      d.y += d.vy;
      d.vy -= GRAVITY;
      d.a += d.spin;
      const rest = d.piece.rest;
      if (d.y > rest || d.vy > 0) continue;
      d.y = rest;
      d.bounces++;
      d.vy = -d.vy * 0.42;
      d.vx *= 0.6;
      d.spin *= 0.45;
      if (d.bounces >= 3) d.a = Math.round(d.a / Math.PI) * Math.PI + (d.piece.tall ? Math.PI / 2 : 0); // lying flat
    }
  }

  /** Behind the teacher: the light on the room, the shockwave, the fire and the smoke. */
  drawBack(ctx: Ctx): void {
    const { x } = this;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    if (this.glow > 0) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.5 * this.glow;
      const r = 300;
      ctx.drawImage(glowSprite(), x - r, FLOOR - 50 - r * 0.7, r * 2, r * 1.4);
      ctx.globalCompositeOperation = 'source-over';
    }
    this.drawWave(ctx);
    // smoke first, so the fire shows through it; the hottest on top
    const alive = this.puffs.filter(p => p.t > 0);
    for (const p of alive) this.drawPuff(ctx, p, false);
    for (const p of alive) this.drawPuff(ctx, p, true);
    ctx.restore();
  }

  private drawPuff(ctx: Ctx, p: Puff, fire: boolean): void {
    const k = p.t / p.life;
    const r = p.r * (0.35 + 0.65 * easeOut(Math.min(1, k * 2.4))) * (1 + 0.35 * k);
    const put = (color: string, size: number, alpha: number) => {
      if (alpha <= 0.01) return;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.drawImage(ball(color), p.x - size, FLOOR - p.y - size, size * 2, size * 2);
    };
    if (!fire) {
      // the smoke builds up as the fire dies, then thins out
      const on = p.burnt ? Math.min(1, k / p.burnt) : Math.min(1, k * 5);
      return put(SMOKE, r * 1.12, 0.8 * on * (1 - k) ** 0.7);
    }
    if (k >= p.burnt) return;
    // its color cools through FIRE, cross-fading, with a hotter heart inside
    const heat = (k / p.burnt) * (FIRE.length - 1);
    const i = Math.floor(heat);
    const fade = 1 - (k / p.burnt) ** 2.5;
    put(FIRE[Math.min(FIRE.length - 1, i + 1)], r, 0.9 * fade);
    put(FIRE[i], r * (0.86 - 0.3 * (heat - i)), (1 - (heat - i) * 0.6) * fade);
  }

  /** The shockwave: a flat ring of light racing along the floor. */
  private drawWave(ctx: Ctx): void {
    const k = this.t / WAVE_LIFE;
    if (k >= 1) return;
    const rx = 40 + WAVE_REACH * easeOut(k);
    ctx.globalCompositeOperation = 'lighter';
    for (const [width, color, alpha] of [
      [12, '#f97316', 0.3],
      [5, '#fdba74', 0.55],
      [1.6, '#ffffff', 0.9],
    ] as const) {
      ctx.globalAlpha = alpha * (1 - k) ** 1.4;
      ctx.strokeStyle = color;
      ctx.lineWidth = width * (1 - 0.5 * k);
      ctx.beginPath();
      ctx.ellipse(this.x, FLOOR, rx, rx * 0.13, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  /** In front of the teacher: the pieces of the car. */
  drawFront(ctx: Ctx): void {
    if (!this.img) return;
    for (const d of this.debris) this.drawPiece(ctx, d.piece, d.x, FLOOR - d.y, d.a, 1);
  }

  /** The licence plate tumbling at the screen, in screen coordinates (`x`: the car's middle there). */
  drawPlate(ctx: Ctx, x: number): void {
    const k = this.t / PLATE_LIFE;
    const plate = CAR_PIECES.find(p => p.name === 'plate');
    if (k >= 1 || !plate) return;
    const middle = view.w / 2 + (x < view.w / 2 ? W * 0.12 : -W * 0.12);
    const size = 0.8 + 6.5 * k ** 2;
    // up from the car, over the middle of the screen, and down past the bottom edge
    const y = FLOOR - 40 - 190 * Math.sin(k * Math.PI * 0.62) + 330 * k ** 4;
    this.drawPiece(ctx, plate, x + (middle - x) * k, y, -0.5 + k * 6.1, size);
  }

  private drawPiece(ctx: Ctx, piece: CarPiece, x: number, y: number, angle: number, scale: number): void {
    if (!this.img) return;
    const { image, w, h } = carPiece(this.img, piece);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
}

let warm: HTMLCanvasElement | null = null;
/** The fire's light on the room: a wide orange glow. */
function glowSprite(): HTMLCanvasElement {
  if (warm) return warm;
  warm = document.createElement('canvas');
  warm.width = warm.height = SPRITE;
  const g = warm.getContext('2d')!;
  const m = SPRITE / 2;
  const grad = g.createRadialGradient(m, m, 0, m, m, m);
  grad.addColorStop(0, 'rgba(255,170,70,1)');
  grad.addColorStop(0.4, 'rgba(249,115,22,0.45)');
  grad.addColorStop(1, 'rgba(180,40,10,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, SPRITE, SPRITE);
  return warm;
}
