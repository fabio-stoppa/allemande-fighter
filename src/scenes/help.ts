// Controls panel (keyboard, gamepad or touch), shown on the opening screen while it waits for START.
import { W } from '../core/config.ts';
import { drawText, textWidth } from '../engine/render.ts';
import { drawKey, drawPanel, drawSlant } from '../engine/ui.ts';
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
    drawText(ctx, 'Botões na tela: 3 socos e 3 chutes (fraco, médio, forte)', W / 2, y + 16, {
      size: 7,
      color: '#e5e5e5',
      shadow: false,
      font: 'body',
    });
    drawText(ctx, 'ESP: tiro · BAIXO+ESP: gancho · LADO+ESP: giro · barra cheia: ESP+SOCO = MAX', W / 2, y + 30, {
      size: 7,
      color: '#e5e5e5',
      shadow: false,
      font: 'body',
    });
  } else if (kind === 'pad') {
    controlsRow(ctx, 52, y + 14, 'LUTA', '#ef4444', [
      ['Analógico', 'mover'],
      ['X Y RB', 'socos'],
      ['A B RT', 'chutes'],
      ['START', 'pausa'],
    ]);
    controlsRow(ctx, 52, y + 28, 'MAIS', '#38bdf8', [
      ['LB', 'agarra'],
      ['LT', 'especial'],
      ['A', 'confirma'],
      ['B', 'volta'],
    ]);
  } else {
    controlsRow(ctx, 52, y + 14, '1P', '#ef4444', [
      ['WASD', 'mover'],
      ['R T Y', 'socos'],
      ['F G H', 'chutes'],
      ['Enter', 'start'],
    ]);
    controlsRow(ctx, 52, y + 28, '2P', '#38bdf8', [
      ['Setas', 'mover'],
      ['4 5 6', 'socos'],
      ['1 2 3', 'chutes'],
      ['Backspace', 'entra'],
    ]);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(52, y + 37, W - 104, 1);
  // the three specials: projectile, rising uppercut and spinning rush
  drawText(ctx, 'ESPECIAIS', 52, y + 49, { size: 6, color: '#facc15', align: 'left', shadow: false });
  let kx = 116;
  const motions: [string[], string][] = [
    [['↓', '↘', '→'], '+ SOCO'],
    [['→', '↓', '↘'], '+ SOCO'],
    [['↓', '↙', '←'], '+ CHUTE'],
  ];
  for (const [keys, button] of motions) {
    for (const k of keys) kx += drawKey(ctx, k, kx, y + 49) + 2;
    kx += small(ctx, button, kx + 3, y + 49, '#e5e5e5') + 16;
  }
  // crouching changes the attack (sweep, anti-air); up close, light punch + kick throws
  // full meter: the command done twice (↓ ↘ → ↓ ↘ → + punch...) is the MAX version
  small(ctx, 'TRÁS defende · BAIXO agacha · FRACOS juntos agarra · MAX: comando 2x', 52, y + 62, '#a1a1aa');
}

/** Small left-aligned text; returns the width. */
function small(ctx: Ctx, text: string, x: number, y: number, color: string): number {
  drawText(ctx, text, x, y, { size: 7, color, align: 'left', shadow: false, font: 'body' });
  return textWidth(ctx, text, 7, 'body');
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

/** Corner notice while the browser blocks sound. */
export function drawSoundHint(ctx: Ctx, t: number, touch: boolean): void {
  if (Math.floor(t / 30) % 2 !== 0) return;
  // the browser doesn't count a gamepad button as interaction: sound only unlocks with a key, click or touch
  const text = touch ? 'toque na tela para ligar o som' : 'aperte uma tecla ou clique para ligar o som';
  drawText(ctx, text, W - 8, 262, {
    size: 6,
    font: 'body',
    align: 'right',
    color: 'rgba(255,255,255,0.45)',
    shadow: false,
  });
}
