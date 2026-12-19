// Tela de OPÇÕES (aberta pela tela de título): filtro de TV, gráficos 16 bits ou HD e volumes.
// ↑ ↓ escolhe a linha, ← → muda o valor, soco/START confirma, chute volta.
import { H, W } from '../core/config.ts';
import { KICKS, PUNCHES } from '../core/types.ts';
import { drawText } from '../engine/render.ts';
import { settings, updateSettings, VOLUME_STEPS } from '../engine/settings.ts';
import { blip, confirmHit, punch } from '../engine/sfx.ts';
import { drawButton, drawPanel, drawSlant, drawSpeedLines } from '../engine/ui.ts';
import type { Game, Scene } from './scene.ts';

type Row = 'crt' | 'pixels' | 'music' | 'sfx' | 'back';
const ROWS: Row[] = ['crt', 'pixels', 'music', 'sfx', 'back'];
const LABELS: Record<Row, string> = { crt: 'FILTRO DE TV', pixels: 'GRÁFICOS', music: 'MÚSICA', sfx: 'EFEITOS', back: 'VOLTAR' };

const PANEL = { x: 90, y: 64, w: W - 180, h: 166 };
const ROW_Y = (i: number) => PANEL.y + 22 + i * 28;
/** segura ← → para o volume andar sozinho: espera REPEAT_DELAY quadros, depois um passo a cada REPEAT_EVERY */
const REPEAT_DELAY = 18;
const REPEAT_EVERY = 5;

export interface OptionsOptions {
  /** o que fazer ao sair (padrão: voltar para a tela de título) */
  onBack?: () => void;
  /** desenhada por cima de outra tela (a pausa da luta): sem o fundo próprio */
  overlay?: boolean;
}

export class OptionsScene implements Scene {
  private readonly game: Game;
  private readonly o: OptionsOptions;
  private t = 0;
  private row = 0;
  private held = 0;

  constructor(game: Game, o: OptionsOptions = {}) {
    this.game = game;
    this.o = o;
  }

  update(): void {
    this.t++;
    const input = this.game.input;
    if (input.anyPressed(...KICKS)) return this.leave();
    if (input.anyPressed('up')) this.move(-1);
    if (input.anyPressed('down')) this.move(1);

    const row = ROWS[this.row];
    const holding = (b: 'left' | 'right') => this.game.input.players.some(p => p.held[b]);
    const dir = holding('left') ? -1 : holding('right') ? 1 : 0;
    this.held = dir ? this.held + 1 : 0;
    const step = this.held === 1 || (this.held > REPEAT_DELAY && (this.held - REPEAT_DELAY) % REPEAT_EVERY === 0);
    if (dir && step) this.change(row, dir);

    if (input.anyPressed(...PUNCHES, 'start')) {
      if (row === 'back') return this.leave();
      if (row === 'crt' || row === 'pixels') this.change(row, 1);
    }
  }

  private move(d: number): void {
    this.row = (this.row + d + ROWS.length) % ROWS.length;
    blip();
  }

  private change(row: Row, d: number): void {
    if (row === 'crt' || row === 'pixels') {
      updateSettings({ [row]: !settings[row] });
      blip();
    } else if (row === 'music' || row === 'sfx') {
      const v = Math.max(0, Math.min(VOLUME_STEPS, settings[row] + d));
      if (v === settings[row]) return;
      updateSettings({ [row]: v });
      // os efeitos dão uma amostra do novo volume (a música já muda tocando)
      if (row === 'sfx') punch(0.4, 0.5);
      else blip();
    }
  }

  private leave(): void {
    confirmHit(0.3);
    if (this.o.onBack) this.o.onBack();
    else this.game.goTitle({ focus: 'options' });
  }

  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.o.overlay) this.drawBackground(ctx);

    drawText(ctx, 'OPÇÕES', W / 2, 40, { size: 16, color: '#facc15' });
    drawPanel(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, 0.85);

    ROWS.forEach((row, i) => {
      const y = ROW_Y(i);
      const selected = i === this.row;
      if (row === 'back') {
        drawButton(ctx, LABELS[row], W / 2, y + 4, 90, 14, selected, this.t);
        return;
      }
      const left = PANEL.x + 22;
      if (selected) {
        ctx.fillStyle = 'rgba(250,204,21,0.1)';
        ctx.fillRect(PANEL.x + 8, y - 10, PANEL.w - 16, 20);
        drawText(ctx, '▶', left - 8 + Math.sin(this.t * 0.2) * 1.5, y, { size: 7, color: '#facc15', font: 'body' });
      }
      drawText(ctx, LABELS[row], left, y, { size: 7, align: 'left', color: selected ? '#facc15' : '#d4d4d8', shadow: false });
      const right = PANEL.x + PANEL.w - 22;
      if (row === 'crt') this.drawToggle(ctx, right, y, settings.crt, selected);
      else if (row === 'pixels') this.drawToggle(ctx, right, y, settings.pixels, selected, '16-BIT', 'HD');
      else this.drawVolume(ctx, right, y, settings[row], selected);
    });

    const help = this.game.touch
      ? '▲ ▼ escolhe · ◀ ▶ muda · chute volta'
      : '↑ ↓ escolhe · ← → muda · soco confirma · chute volta';
    drawText(ctx, help, W / 2, H - 22, { size: 6, font: 'body', color: '#71717a', shadow: false });
  }

  private drawBackground(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#07040a';
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 260);
    g.addColorStop(0, 'rgba(196,30,46,0.22)');
    g.addColorStop(1, 'rgba(196,30,46,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    drawSpeedLines(ctx, this.t, 'rgba(255,220,200,0.04)', 12);
  }

  /** LIGADO / DESLIGADO (ou outros dois nomes), alinhado pela direita em `right`. */
  private drawToggle(ctx: CanvasRenderingContext2D, right: number, y: number, on: boolean, selected: boolean, yes = 'LIGADO', no = 'DESLIGADO'): void {
    const w = 64;
    drawSlant(ctx, right - w, y - 6, w, 12, { skew: 4, fill: on ? '#16a34a' : '#3f3f46', stroke: selected ? '#fff7d6' : undefined, lineWidth: 1 });
    drawText(ctx, on ? yes : no, right - w / 2, y + 0.5, { size: 6, color: '#fff', shadow: false });
    if (selected) this.drawArrows(ctx, right - w, right, y);
  }

  /** Barra de volume com VOLUME_STEPS blocos, alinhada pela direita em `right`. */
  private drawVolume(ctx: CanvasRenderingContext2D, right: number, y: number, value: number, selected: boolean): void {
    const bw = 5;
    const gap = 2;
    const total = VOLUME_STEPS * (bw + gap) - gap;
    const numW = 30;
    const x0 = right - numW - total;
    for (let i = 0; i < VOLUME_STEPS; i++) {
      const on = i < value;
      const h = 4 + i * 0.6; // cresce para a direita, como um medidor
      ctx.fillStyle = on ? (selected ? '#facc15' : '#e5e5e5') : 'rgba(255,255,255,0.12)';
      ctx.fillRect(x0 + i * (bw + gap), y + 5 - h, bw, h);
    }
    drawText(ctx, value === 0 ? 'MUDO' : String(value), right, y + 0.5, { size: 6, align: 'right', color: value === 0 ? '#f87171' : '#fff', shadow: false });
    if (selected) this.drawArrows(ctx, x0, right, y);
  }

  private drawArrows(ctx: CanvasRenderingContext2D, from: number, to: number, y: number): void {
    const nudge = Math.sin(this.t * 0.2) * 1.5;
    drawText(ctx, '◀', from - 8 - nudge, y, { size: 6, color: '#facc15', font: 'body' });
    drawText(ctx, '▶', to + 8 + nudge, y, { size: 6, color: '#facc15', font: 'body' });
  }
}
