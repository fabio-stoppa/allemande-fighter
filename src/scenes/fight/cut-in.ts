// The MAX special's cut-in: the attacker's art in a big slanted panel behind the fight during the freeze.
import { MAX } from '../../core/config.ts';
import type { Fighter } from '../../core/fighter.ts';
import type { LoadedFighter } from '../../content/loader.ts';
import { drawSlant, slantPath } from '../../engine/ui.ts';
import { view } from '../../engine/view.ts';

/**
 * Top, height, width of each row, how far the top leans, how long it stays (frames), and how
 * far behind the attacker its middle is.
 */
export const CUT_IN = { y: 24, h: 200, w: 210, skew: 70, life: MAX.freeze + 8, behind: 30 } as const;

/** The MAX special that just came out: whose, its color and the frames left. */
export interface CutIn {
  side: number;
  color: string;
  life: number;
}

/** Whoever fired the MAX special, while the fight is frozen for it. */
export function inSuperFreeze(c: CutIn, f: Fighter): boolean {
  return c.life > 0 && c.side === f.side && CUT_IN.life - c.life < MAX.freeze;
}

/**
 * Right behind the attacker `f` (kept on screen; `cam` is the camera, in whole pixels), facing where
 * they face. It shoots in from their back, drifts slowly toward where they face, and shuts like a
 * blade at the end.
 */
export function drawSuperCutIn(
  ctx: CanvasRenderingContext2D,
  c: CutIn,
  def: LoadedFighter,
  f: Fighter,
  cam: number,
): void {
  if (c.life <= 0) return;
  const art = def.images.art;
  if (!art) return;
  const age = CUT_IN.life - c.life;
  // it comes in from the attacker's back
  const from = -f.facing;
  const slide = 1 - (1 - Math.min(1, age / 7)) ** 3;
  const shut = Math.min(1, c.life / 6);
  // the top leans away from the attacker; the box is wider than a row by the lean
  const skew = -from * CUT_IN.skew;
  const bw = CUT_IN.w * shut + CUT_IN.skew;
  // centered a little behind the attacker on screen, all of it inside the screen
  const at = f.x - cam + from * CUT_IN.behind;
  const half = (CUT_IN.w + CUT_IN.skew) / 2;
  const cx = Math.min(view.w - half, Math.max(half, at)) + from * (1 - slide) * view.w * 0.8;
  const x = cx - bw / 2;
  const { y, h } = CUT_IN;
  ctx.save();
  // tilted hard shadow, like the menu frames
  drawSlant(ctx, x + 6, y + 6, bw, h, { skew, fill: 'rgba(0,0,0,0.85)' });
  slantPath(ctx, x, y, bw, h, skew);
  ctx.save();
  ctx.clip();
  // background: dark, glowing in the special's color from the attacker's side
  ctx.fillStyle = '#0b0712';
  ctx.fillRect(x, y, bw, h);
  const glow = ctx.createLinearGradient(from < 0 ? x : x + bw, 0, from < 0 ? x + bw : x, 0);
  glow.addColorStop(0, c.color);
  glow.addColorStop(1, 'rgba(11,7,18,0)');
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, bw, h);
  // streaks running away from the attacker's side
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = c.color;
  for (let k = 0; k < 18; k++) {
    const ly = y + ((k * 41) % h);
    const len = 30 + ((k * 53) % 80);
    const span = bw + len;
    const lx = x + ((((k * 97 - from * age * 12) % span) + span) % span) - len;
    ctx.fillRect(lx, ly, len, 1);
  }
  ctx.globalAlpha = 1;
  // the art, big: the face in the upper part of the panel, drifting slowly toward the opponent
  // hudFace is in art.webp pixels; images.art may be the half-size copy
  const k = def.artScale;
  const face = def.hudFace
    ? { x: def.hudFace.x * k, y: def.hudFace.y * k, size: def.hudFace.size * k }
    : { x: art.width * 0.3, y: 0, size: art.width * 0.4 };
  const s = (h * 0.5) / face.size;
  ctx.save();
  ctx.translate(cx - from * age * 0.5, y + h * 0.36);
  // the art faces right: mirrored when the attacker faces left
  if (f.facing < 0) ctx.scale(-1, 1);
  ctx.imageSmoothingEnabled = true;
  const fx = face.x + face.size / 2;
  const fy = face.y + face.size / 2;
  ctx.drawImage(art, -fx * s, -fy * s, art.width * s, art.height * s);
  ctx.restore();
  // the body melts into the dark toward the bottom
  const fade = ctx.createLinearGradient(0, y + h * 0.55, 0, y + h);
  fade.addColorStop(0, 'rgba(11,7,18,0)');
  fade.addColorStop(1, 'rgba(11,7,18,0.95)');
  ctx.fillStyle = fade;
  ctx.fillRect(x, y, bw, h);
  // white flash as it lands
  if (age < 5) {
    ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - age / 5)})`;
    ctx.fillRect(x, y, bw, h);
  }
  ctx.restore();
  // edges: the special's color on the outline, and a thin echo of it a bit further out
  ctx.strokeStyle = c.color;
  ctx.lineWidth = 2;
  slantPath(ctx, x, y, bw, h, skew);
  ctx.stroke();
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1;
  slantPath(ctx, x - 7, y - 7, bw + 14, h + 14, skew);
  ctx.stroke();
  ctx.restore();
}
