import { H, W } from '../core/config.ts';

// Drawing scale: how many real canvas pixels fit in 1 game pixel.
// Follows the window size and the screen density, so everything comes out crisp.
// `lite`: draw the cheap way (OPÇÕES › QUALIDADE, see lowQuality in settings.ts).
// `w`: how many game pixels wide the canvas is (its height is always H): W, or more with TELA LARGA
// (see screenWidth in settings.ts). Only the drawing gets wider: the match always plays on a W-wide screen.
// `hitZoom`: how much a hit's zoom punch enlarges the frame being drawn (1 = none). The fighters keep the
// sheet copies they already use through it (render.ts, sheetScale).
export const view = { scale: 2, lite: false, w: W, hitZoom: 1 };

/**
 * How far from the canvas's left edge the centered W-wide area starts, in whole game pixels. The menus and the
 * life bars are drawn in that area's coordinates: there, the screen goes from -sideRoom() to W + sideRoom().
 */
export const sideRoom = (): number => (view.w - W) / 2;

/** Fills the whole screen, edge to edge, from the centered area's coordinates; `pad`: that much past every edge. */
export function fillScreen(ctx: CanvasRenderingContext2D, pad = 0): void {
  ctx.fillRect(-sideRoom() - pad, -pad, view.w + pad * 2, H + pad * 2);
}
