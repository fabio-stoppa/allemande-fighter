// End of the fight: the zoom on the winner and the background behind them (wobble, rays, static).
import { FLOOR, H, VICTORY_ZOOM } from '../../core/config.ts';
import type { Fighter } from '../../core/fighter.ts';
import { texture } from '../../engine/fx.ts';
import { view } from '../../engine/view.ts';

/** How fast the camera zooms in on the winner (how far: VICTORY_ZOOM). */
export const VICTORY_EASE = 0.05;
/** how much everything behind the winner and the banner (stage, rays, HUD, the loser) dims at the end */
export const VICTORY_FOCUS = 0.5;
/** Rays spinning behind the winner, in the color of their special. */
const VICTORY_RAYS = 14;
/** Victory background: how much it darkens, how much it tints with the winner's color, the wobble (px) and the static. */
const VICTORY_DARK = 0.55;
const VICTORY_TINT = 0.6;
const VICTORY_WOBBLE = 3;
const VICTORY_STATIC = 0.14;
/** Static resolution (scaled up without smoothing, giving that old-TV grain). */
const STATIC_W = 160;
const STATIC_H = 90;
/**
 * Most canvas pixels per game pixel for the wobbling copy of the stage: it is tinted, darkened and
 * under static, so it has no detail to lose, and at 4K a full-size copy costs two full-screen passes.
 */
const WOBBLE_RES = 2;

/** The end zoom: strength k, scale z, the winner's point f on the unzoomed screen and where it ends up (a). */
export interface VictoryZoom {
  k: number;
  z: number;
  fx: number;
  fy: number;
  ax: number;
  ay: number;
}

/**
 * End-of-fight zoom, centered on the winner, at strength k (0 → 1), with the camera at `cam`: the
 * winner goes to `side` of the screen (-1 left, 1 right), without showing past the stage edges.
 */
export function victoryZoom(winner: Fighter | null, cam: number, k: number, side: number): VictoryZoom | null {
  if (!winner || k < 0.001) return null;
  const z = 1 + (VICTORY_ZOOM - 1) * k;
  const fx = winner.x - cam;
  const fy = FLOOR - winner.y - winner.def.height * 0.55;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  // the visible part of the stage, [f - a/z, f + (screen - a)/z], must fit in the original screen
  // the winner goes to one side of the screen; the banner stays on the other
  const tx = view.w / 2 + side * view.w * 0.22;
  const ax = clamp(fx + (tx - fx) * k, view.w - z * (view.w - fx), z * fx);
  const ay = clamp(fy + (H * 0.5 - fy) * k, H - z * (H - fy), z * fy);
  return { k, z, fx, fy, ax, ay };
}

export function applyZoom(ctx: CanvasRenderingContext2D, zoom: VictoryZoom): void {
  ctx.translate(zoom.ax, zoom.ay);
  ctx.scale(zoom.z, zoom.z);
  ctx.translate(-zoom.fx, -zoom.fy);
}

/**
 * Tints the w×h area at (x, y) with the winner's special color and darkens it, at strength k.
 * Leaves `g` blending normally at full alpha.
 */
function shadeVictory(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  k: number,
): void {
  g.globalCompositeOperation = 'color';
  g.globalAlpha = VICTORY_TINT * k;
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.fillStyle = `rgba(6, 4, 16, ${VICTORY_DARK * k})`;
  g.fillRect(x, y, w, h);
}

/** Wobbling stage, tinted with the winner's color, spinning rays, static and dark edges. */
export class VictoryBackdrop {
  /** copy of the screen for the wobble, and the static */
  private wobbleBuf: CanvasRenderingContext2D | null = null;
  private staticBuf: CanvasRenderingContext2D | null = null;
  /** the static's pixels, refilled in place (no new image every 2 frames) */
  private staticImg: ImageData | null = null;

  /** Over the already-drawn stage, in screen coordinates; `color` is the winner's special color, `t` the frame. */
  draw(ctx: CanvasRenderingContext2D, zoom: VictoryZoom, color: string, t: number): void {
    const { k, ax, ay } = zoom;
    // BAIXA quality: no wobble (a copy of the screen and ~135 strips) and no static (a new noise image every 2 frames).
    // The wobble tints and darkens its low-resolution copy; without it, that's done over the full screen.
    if (view.lite) {
      ctx.save();
      shadeVictory(ctx, -20, -20, view.w + 40, H + 40, color, k);
      ctx.restore();
    } else this.wobble(ctx, k, color, t);
    ctx.save();

    const reach = Math.hypot(view.w, H);
    drawVictoryRays(ctx, ax, ay, k, color, reach, t);
    ctx.restore();

    // dark edges, drawing the eye to the winner
    ctx.save();
    const vignette = ctx.createRadialGradient(ax, ay, H * 0.35, ax, ay, reach * 0.65);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, `rgba(0,0,0,${0.6 * k})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(-20, -20, view.w + 40, H + 40);
    ctx.restore();
    if (!view.lite) this.drawStatic(ctx, k, t);
  }

  /**
   * The already-drawn stage wobbles sideways, strip by strip, like a badly tuned TV picture, tinted
   * with `color` and darkened. The copy is made at no more than WOBBLE_RES canvas pixels per game
   * pixel, and the tint and darkening are done on it, so they don't cost full-screen passes.
   */
  private wobble(ctx: CanvasRenderingContext2D, k: number, color: string, t: number): void {
    const c = ctx.canvas;
    const px = c.width / view.w;
    const q = Math.min(px, WOBBLE_RES);
    const bw = Math.max(1, Math.round(view.w * q));
    const bh = Math.max(1, Math.round(H * q));
    let b = this.wobbleBuf;
    if (!b || b.canvas.width !== bw || b.canvas.height !== bh) {
      const canvas = document.createElement('canvas');
      canvas.width = bw;
      canvas.height = bh;
      b = this.wobbleBuf = canvas.getContext('2d', { alpha: false });
      if (!b) return;
    }
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.imageSmoothingEnabled = true;
    b.drawImage(c, 0, 0, bw, bh);
    shadeVictory(b, 0, 0, bw, bh, color, k);
    const band = Math.max(1, Math.round(2 * px));
    // each strip is drawn a little wider than the screen, so its shift never leaves a gap at the sides
    const margin = Math.ceil(VICTORY_WOBBLE * 1.35 * px * k) + 1;
    const sy = bh / c.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true; // the copy is smaller than the screen: scale it up smoothly
    for (let y = 0; y < c.height; y += band) {
      const v = y / c.height;
      const dx =
        Math.sin(v * Math.PI * 5 + t * 0.1) * VICTORY_WOBBLE * px * k +
        Math.sin(v * Math.PI * 17 - t * 0.23) * VICTORY_WOBBLE * 0.35 * px * k;
      const h = Math.min(band, c.height - y);
      ctx.drawImage(b.canvas, 0, y * sy, bw, h * sy, Math.round(dx) - margin, y, c.width + margin * 2, h);
    }
    ctx.restore();
  }

  /** TV static over the background (renewed every 2 frames), with scanlines. */
  private drawStatic(ctx: CanvasRenderingContext2D, k: number, t: number): void {
    if (!this.staticBuf) {
      const canvas = document.createElement('canvas');
      canvas.width = STATIC_W;
      canvas.height = STATIC_H;
      this.staticBuf = canvas.getContext('2d', { alpha: false });
    }
    const sctx = this.staticBuf;
    if (!sctx) return;
    if (t % 2 === 0) {
      const img = (this.staticImg ??= sctx.createImageData(STATIC_W, STATIC_H));
      const data = img.data;
      for (let i = 0; i < data.length; i += 4) {
        const v = Math.random() * 255;
        data[i] = data[i + 1] = data[i + 2] = v;
        data[i + 3] = 255;
      }
      sctx.putImageData(img, 0, 0);
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = VICTORY_STATIC * k;
    ctx.globalCompositeOperation = 'overlay';
    ctx.drawImage(sctx.canvas, 0, 0, view.w, H);
    ctx.globalCompositeOperation = 'source-over';
    // scanlines scrolling down slowly: one path, one fill
    ctx.globalAlpha = 0.18 * k;
    ctx.fillStyle = '#000';
    const off = (t * 0.5) % 3;
    ctx.beginPath();
    for (let y = off; y < H; y += 3) ctx.rect(0, y, view.w, 1);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Rays spinning behind the winner, in layers, each a single path: the main rays glowing from a
 * white heart, bands of light flowing outward along them, the same grain as the hit effects,
 * bright edges, and thin rays turning the other way for depth.
 */
function drawVictoryRays(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  k: number,
  color: string,
  reach: number,
  t: number,
): void {
  const rays = (n: number, half: number, spin: number) => {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + spin;
      ctx.moveTo(ax, ay);
      ctx.arc(ax, ay, reach, a - half, a + half);
      ctx.closePath();
    }
  };
  const half = Math.PI / VICTORY_RAYS / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  // main rays: white at the heart, the color, fading out toward the edges
  rays(VICTORY_RAYS, half, t * 0.004);
  const glow = ctx.createRadialGradient(ax, ay, 0, ax, ay, reach * 0.65);
  glow.addColorStop(0, '#ffffff');
  glow.addColorStop(0.12, color);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.globalAlpha = 0.42 * k;
  ctx.fill();

  // bands of light flowing outward (the inner radius moves by one band and loops)
  const band = 26;
  const phase = ((t * 0.6) % band) / band;
  const bands = ctx.createRadialGradient(ax, ay, phase * band, ax, ay, reach + phase * band);
  const n = Math.ceil(reach / band);
  for (let j = 0; j < n; j++) {
    bands.addColorStop(j / n, color);
    bands.addColorStop((j + 0.5) / n, 'rgba(0,0,0,0)');
  }
  ctx.fillStyle = bands;
  ctx.globalAlpha = 0.22 * k;
  ctx.fill();

  // grain, drifting along the rays, and bright edges
  texture(ctx, ax, ay, t * 0.004, t * 0.02, 0.5 * k);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.35 * k;
  ctx.stroke();

  // thin rays turning the other way, a layer behind
  rays(VICTORY_RAYS - 4, half * 0.3, -t * 0.007 + 0.2);
  ctx.fillStyle = glow;
  ctx.globalAlpha = 0.25 * k;
  ctx.fill();
  ctx.restore();
}
