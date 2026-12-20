// Controls panel (keyboard, gamepad or touch), shown on the opening screen while it waits for START.
import { W } from '../core/config.ts';
import { drawText, textWidth } from '../engine/render.ts';
import { drawKey, drawPanel, drawRichText, drawSlant } from '../engine/ui.ts';
import type { Game } from './scene.ts';

type Ctx = CanvasRenderingContext2D;

/** How the player is playing: changes the help texts. */
export type ControlsKind = 'touch' | 'pad' | 'keys';

export function controlsKind(game: Game): ControlsKind {
  if (game.input.padCount) return 'pad';
  return game.touch ? 'touch' : 'keys';
}

/** Height of the controls panel. */
export const CONTROLS_PANEL_H = 72;

/** Panel with its top at `y` (CONTROLS_PANEL_H tall). framed: false = content only, the caller draws the frame. */
export function drawControlsPanel(ctx: Ctx, y: number, kind: ControlsKind, framed = true): void {
  if (framed) drawPanel(ctx, 40, y, W - 80, CONTROLS_PANEL_H, 0.82, 'CONTROLES');
  if (kind === 'touch') {
    drawRichText(ctx, 'Botões na tela: 3 {P} e 3 {K} (fraco, médio, forte)', W / 2, y + 16, {
      color: '#e5e5e5',
      shadow: false,
    });
    drawRichText(ctx, 'ESP: tiro · BAIXO+ESP: gancho · LADO+ESP: giro · barra cheia: ESP+{P} = MAX', W / 2, y + 30, {
      size: 7,
      color: '#e5e5e5',
      shadow: false,
      font: 'body',
    });
  } else if (kind === 'pad') {
    controlsRow(ctx, 52, y + 14, 'LUTA', '#ef4444', [
      ['Analógico', 'mover'],
      ['X Y RB', '{P}'],
      ['A B RT', '{K}'],
      ['START', 'pausa'],
    ]);
    controlsRow(ctx, 52, y + 28, 'MAIS', '#38bdf8', [
      ['LB', 'agarra'],
      ['LT', 'especial'],
    ]);
  } else {
    controlsRow(ctx, 52, y + 14, '1P', '#ef4444', [
      ['WASD', 'mover'],
      ['R T Y', '{P}'],
      ['F G H', '{K}'],
      ['Enter', 'start'],
    ]);
    controlsRow(ctx, 52, y + 28, '2P', '#38bdf8', [
      ['Setas', 'mover'],
      ['4 5 6', '{P}'],
      ['1 2 3', '{K}'],
      ['Backspace', 'entra'],
    ]);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(52, y + 37, W - 104, 1);
  // the three specials: projectile, rising uppercut and spinning rush
  drawText(ctx, 'ESPECIAIS', 52, y + 49, { size: 6, color: '#facc15', align: 'left', shadow: false });
  let kx = 116;
  const motions: [string[], string][] = [
    [['↓', '↘', '→'], '+ {P}'],
    [['→', '↓', '↘'], '+ {P}'],
    [['↓', '↙', '←'], '+ {K}'],
  ];
  for (const [keys, button] of motions) {
    for (const k of keys) kx += drawKey(ctx, k, kx, y + 49) + 2;
    kx += small(ctx, button, kx + 3, y + 49, '#e5e5e5') + 16;
  }
  // crouching changes the attack (sweep, anti-air); up close, light punch + kick throws
  // full meter: the command done twice (↓ ↘ → ↓ ↘ → + punch...) is the MAX version
  small(ctx, 'TRÁS defende · BAIXO agacha · {P}+{K} fracos agarra · MAX: comando 2x', 52, y + 62, '#a1a1aa');
}

/** Small left-aligned text ({P} and {K} become the punch and kick icons); returns the width. */
function small(ctx: Ctx, text: string, x: number, y: number, color: string): number {
  return drawRichText(ctx, text, x, y, { size: 7, color, align: 'left', shadow: false });
}

function controlsRow(ctx: Ctx, x: number, y: number, player: string, color: string, items: [string, string][]): void {
  const tag = Math.max(18, textWidth(ctx, player, 5) + 8);
  drawSlant(ctx, x, y - 5, tag, 10, { skew: 3, fill: color });
  drawText(ctx, player, x + tag / 2, y, { size: 5, color: '#fff', shadow: false });
  let kx = x + tag + 8;
  for (const [key, action] of items) {
    kx += drawKey(ctx, key, kx, y) + 3;
    kx += small(ctx, action, kx, y, '#d4d4d8') + 10;
  }
}

/**
 * Notice in the bottom right corner, on every screen, while the browser blocks sound (main.ts draws it).
 * It stays up and only pulses, so it can't be missed between blinks. `y`: the text's baseline row.
 */
export function drawSoundHint(ctx: Ctx, t: number, touch: boolean, y: number): void {
  // the browser doesn't count a gamepad button as interaction: sound only unlocks with a key, click or touch
  const text = touch ? 'SEM SOM: toque na tela para ligar' : 'SEM SOM: aperte uma tecla ou clique para ligar';
  const w = textWidth(ctx, text, 6, 'body') + 12;
  ctx.save();
  ctx.globalAlpha = 0.75 + 0.25 * Math.sin(t / 15);
  drawSlant(ctx, W - 6 - w, y - 5, w, 11, { skew: 3, fill: 'rgba(0,0,0,0.7)', stroke: '#facc15' });
  drawText(ctx, text, W - 6 - w / 2, y, { size: 6, font: 'body', color: '#fde68a', shadow: false });
  ctx.restore();
}
