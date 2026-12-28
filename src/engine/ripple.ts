// Liquid shockwaves: a ring that bends the image as it spreads from a point (the parry).
// The scenes spawn them; main.ts hands the live ones to the WebGL filter (crt.ts), which does the
// bending. Without WebGL, drawRippleFallback wobbles strips of the 2D frame instead.
import { H } from '../core/config.ts';
import { view } from './view.ts';

export interface Ripple {
  /** center, in screen game pixels */
  x: number;
  y: number;
  /** performance.now() when it started */
  born: number;
  /** 0..1: how hard it bends */
  strength: number;
}

/** A live ripple as the shader takes it: center (0..1 of the screen), age (0..1) and strength. */
export interface RippleState {
  u: number;
  v: number;
  age: number;
  strength: number;
}

/** How long a ripple lives (ms). */
export const RIPPLE_LIFE = 480;
/** The shader takes at most this many at once (the oldest one gives way). */
export const MAX_RIPPLES = 2;
/** How far the ring spreads by the end of its life, in game pixels. */
export const RIPPLE_REACH = 150;

let ripples: Ripple[] = [];

export function spawnRipple(x: number, y: number, now = performance.now(), strength = 1): void {
  ripples.push({ x, y, born: now, strength });
  if (ripples.length > MAX_RIPPLES) ripples = ripples.slice(-MAX_RIPPLES);
}

/** The ripples still alive at `now` (and forgets the finished ones). */
export function activeRipples(now = performance.now()): RippleState[] {
  ripples = ripples.filter(r => now - r.born < RIPPLE_LIFE);
  return ripples.map(r => ({
    u: r.x / view.w,
    v: r.y / H,
    age: Math.max(0, (now - r.born) / RIPPLE_LIFE),
    strength: r.strength,
  }));
}

export function clearRipples(): void {
  ripples = [];
}

/**
 * Without WebGL: slides the 2D frame's rows inside each ring sideways by a sine (cheap, but it still
 * reads as a wobble). `scale` is real pixels per game pixel.
 */
export function drawRippleFallback(ctx: CanvasRenderingContext2D, live: RippleState[], scale: number): void {
  if (!live.length) return;
  const canvas = ctx.canvas;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const strip = Math.max(2, Math.round(2 * scale));
  for (const r of live) {
    const cx = r.u * canvas.width;
    const cy = r.v * canvas.height;
    const radius = r.age * RIPPLE_REACH * scale;
    const band = 18 * scale;
    const amp = 4 * scale * r.strength * (1 - r.age);
    const top = Math.max(0, Math.floor(cy - radius - band));
    const bottom = Math.min(canvas.height, Math.ceil(cy + radius + band));
    for (let y = top; y < bottom; y += strip) {
      const dy = y - cy;
      // where this row crosses the ring, it slides; the rest stays put
      const across = Math.sqrt(Math.max(0, radius * radius - dy * dy));
      const near = Math.max(0, 1 - Math.abs(Math.abs(dy) - radius) / band);
      const off = Math.round(Math.sin(y / (6 * scale) + r.age * 20) * amp * Math.max(near, across > 0 ? 0.4 : 0));
      if (off === 0) continue;
      const x1 = Math.max(0, Math.floor(cx - radius - band));
      const w = Math.min(canvas.width, Math.ceil(cx + radius + band)) - x1;
      ctx.drawImage(canvas, x1, y, w, strip, x1 + off, y, w, strip);
    }
  }
  ctx.restore();
}
