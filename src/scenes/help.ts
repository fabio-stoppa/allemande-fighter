// Painel de controles (teclado ou toque), mostrado na tela de abertura enquanto ela espera o START.
import { W } from '../core/config.ts';
import { drawText, textWidth } from '../engine/render.ts';
import { drawKey, drawPanel, drawSlant } from '../engine/ui.ts';

type Ctx = CanvasRenderingContext2D;

/** Painel com o topo em `y` (62 de altura). */
export function drawControlsPanel(ctx: Ctx, y: number, touch: boolean): void {
  drawPanel(ctx, 40, y, W - 80, 62, 0.82, 'CONTROLES');
  if (touch) {
    drawText(ctx, 'Botões na tela: 3 socos e 3 chutes (fraco, médio, forte)', W / 2, y + 16, { size: 7, color: '#e5e5e5', shadow: false, font: 'body' });
    drawText(ctx, 'ESP solta o especial. Segure PRA TRÁS para defender', W / 2, y + 30, { size: 7, color: '#e5e5e5', shadow: false, font: 'body' });
  } else {
    controlsRow(ctx, 52, y + 14, '1P', '#ef4444', [['WASD', 'mover'], ['R T Y', 'socos'], ['F G H', 'chutes'], ['Enter', 'start']]);
    controlsRow(ctx, 52, y + 28, '2P', '#38bdf8', [['Setas', 'mover'], ['4 5 6', 'socos'], ['1 2 3', 'chutes'], ['Backspace', 'entra']]);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(52, y + 37, W - 104, 1);
  drawText(ctx, 'ESPECIAL', 52, y + 49, { size: 6, color: '#facc15', align: 'left', shadow: false });
  let kx = 106;
  for (const k of ['↓', '↘', '→']) kx += drawKey(ctx, k, kx, y + 49) + 2;
  kx += small(ctx, '+ SOCO', kx + 3, y + 49, '#e5e5e5') + 12;
  kx += small(ctx, 'segure PRA TRÁS para defender', kx, y + 49, '#a1a1aa') + 12;
  if (!touch) small(ctx, 'fraco · médio · forte', kx, y + 49, '#71717a');
}

/** Texto pequeno alinhado à esquerda; devolve a largura. */
function small(ctx: Ctx, text: string, x: number, y: number, color: string): number {
  drawText(ctx, text, x, y, { size: 7, color, align: 'left', shadow: false, font: 'body' });
  return textWidth(ctx, text, 7, 'body');
}

function controlsRow(ctx: Ctx, x: number, y: number, player: string, color: string, items: [string, string][]): void {
  drawSlant(ctx, x, y - 5, 18, 10, { skew: 3, fill: color });
  drawText(ctx, player, x + 9, y, { size: 5, color: '#fff', shadow: false });
  let kx = x + 26;
  for (const [key, action] of items) {
    kx += drawKey(ctx, key, kx, y) + 3;
    kx += small(ctx, action, kx, y, '#d4d4d8') + 10;
  }
}

/** Aviso no canto enquanto o navegador bloqueia o som. */
export function drawSoundHint(ctx: Ctx, t: number, touch: boolean): void {
  if (Math.floor(t / 30) % 2 !== 0) return;
  const text = touch ? 'toque na tela para ligar o som' : 'aperte qualquer tecla para ligar o som';
  drawText(ctx, text, W - 8, 262, { size: 6, font: 'body', align: 'right', color: 'rgba(255,255,255,0.45)', shadow: false });
}
