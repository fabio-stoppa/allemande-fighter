// Text on the select screens: the logo-styled names and the stage lore's line wrapping.
import { IMPACT } from '../../engine/fonts.ts';
import { textWidth } from '../../engine/render.ts';
import { drawBlurredShadow } from '../../engine/ui.ts';

/** How a side's name is animated: it follows that side's art (entry, confirm flash, light sweep). */
export interface NameLook {
  /** screen frame */
  t: number;
  /** the side confirmed its pick */
  locked: boolean;
  /** frames since the side's cursor changed teacher */
  artT: number;
  /** frames since the side confirmed */
  lockT: number;
}

export interface NameStyle {
  align: 'left' | 'right' | 'center';
  /** whose name (0 = 1P, red; 1 = 2P, blue) */
  side: 0 | 1;
  size: number;
  look: NameLook;
  /** single-color version (the giant name behind the art), in this color */
  flat?: string;
  /** font (default: the logo's) */
  face?: string;
}

/** Name styled like the logo's FIGHTER: italic, layered outlines and a shiny metal fill. */
export function drawName(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, style: NameStyle): void {
  const { align, side: p, size, look, flat, face = IMPACT } = style;
  const k = size / 28;
  const dev = ctx.getTransform().a; // real pixels per game pixel (canvas blur counts in real pixels)
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, 0, -0.2, 1, 0, 0); // italic
  ctx.scale(k, k);
  ctx.font = `28px ${face}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
  const w = ctx.measureText(text).width;
  const x0 = align === 'left' ? 0 : align === 'right' ? -w : -w / 2;
  if (flat) {
    // single-color version (the giant background name), with the same effects as the art shadow:
    // pulsing glow, copy offset behind (which arrives from afar on change) and light band
    const settle = 1 - (1 - Math.min(1, look.artT / 14)) ** 3;
    const pulse = (Math.sin(look.t * 0.06 + p * 2) + 1) / 2;
    const glow = look.locked ? 0.6 + Math.max(0, 1 - look.lockT / 20) * 0.4 : 0.25 + pulse * 0.25;
    const back = ((p === 0 ? -1 : 1) * (5 + (1 - settle) * 22)) / k;
    ctx.save();
    ctx.globalAlpha *= 0.6;
    // the glow is blurred at low resolution: a full-resolution shadowBlur this size is slow at 4K
    drawBlurredShadow(ctx, { x: back + x0, y: -2 / k - 18, w, h: 36 }, flat, 14 * glow * dev, g => {
      g.font = ctx.font;
      g.textAlign = align;
      g.textBaseline = 'middle';
      if ('letterSpacing' in g) (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
      g.fillStyle = flat;
      g.fillText(text, back, -2 / k);
    });
    ctx.fillStyle = flat;
    ctx.fillText(text, back, -2 / k);
    ctx.restore();
    ctx.fillStyle = flat;
    ctx.fillText(text, 0, 0);
    const sweep = look.locked ? Math.min(1, look.lockT / 18) : ((look.t + p * 80) % 160) / 50;
    if (sweep <= 1) {
      const gx = x0 - 30 + sweep * (w + 60);
      const shine = ctx.createLinearGradient(gx - 12, -16, gx + 12, 16);
      shine.addColorStop(0, 'rgba(255,255,255,0)');
      shine.addColorStop(0.5, 'rgba(255,255,255,0.55)');
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = shine;
      ctx.fillText(text, back, -2 / k);
      ctx.fillText(text, 0, 0);
    }
    ctx.restore();
    return;
  }
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#0c0306';
  ctx.lineWidth = 6;
  ctx.strokeText(text, 1.5, 2);
  ctx.strokeText(text, 0, 0);
  ctx.strokeStyle = p === 0 ? '#5b0d16' : '#0c2a5b';
  ctx.lineWidth = 4;
  ctx.strokeText(text, 0, 0);
  ctx.strokeStyle = '#fdf2d6';
  ctx.lineWidth = 1.4;
  ctx.strokeText(text, 0, 0);
  const fill = ctx.createLinearGradient(0, -14, 0, 14);
  const stops =
    p === 0 || look.locked
      ? ['#fff7d6', '#facc15', '#f97316', '#dc2626', '#7f1d1d']
      : ['#f0f9ff', '#bae6fd', '#38bdf8', '#2563eb', '#1e3a8a'];
  if (look.locked) stops.splice(3, 2, '#ea580c', '#9a3412');
  [0, 0.3, 0.5, 0.52, 1].forEach((at, i) => fill.addColorStop(at, stops[i]));
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, 0);
  // highlight sweeping across the letters
  const sweep = ((look.t + p * 120) % 240) / 45;
  if (sweep < 1) {
    const gx = x0 - 20 + sweep * (w + 40);
    const shine = ctx.createLinearGradient(gx - 10, -16, gx + 10, 16);
    shine.addColorStop(0, 'rgba(255,255,255,0)');
    shine.addColorStop(0.5, 'rgba(255,255,255,0.9)');
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = shine;
    ctx.fillText(text, 0, 0);
  }
  ctx.restore();
}

/** Wraps text into lines of up to `maxW` game pixels, in the small body font. */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(ctx, next, size, 'body') > maxW) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}
