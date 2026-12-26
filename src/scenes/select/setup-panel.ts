// REGRAS DA LUTA: the match options picked once the stage is locked (kept through this game, not
// saved: each new game starts from the defaults).
import { H, W } from '../../core/config.ts';
import {
  CONTROL_MODES,
  CPU_LEVELS,
  LIFE_CHOICES,
  METER_MODES,
  ROUND_CHOICES,
  TIME_CHOICES,
  type MatchSetup,
} from '../../core/setup.ts';
import { pickerAt, rowAt, segmentAt, type Point } from '../../core/tap.ts';
import { KICKS, PUNCHES } from '../../core/types.ts';
import { drawText } from '../../engine/render.ts';
import { settings, updateSettings } from '../../engine/settings.ts';
import { blip, cancelHit, confirmHit } from '../../engine/sfx.ts';
import {
  drawFrameBack,
  drawFrameEdges,
  drawMenuRows,
  drawPicker,
  drawRichText,
  drawSegments,
  drawTouchBack,
  touchedBack,
} from '../../engine/ui.ts';
import type { Game } from '../scene.ts';

/**
 * A framed panel in the cover strip's place, laid out like the pause menu: width, row pitch, the
 * value column's width and the button hint at the bottom
 */
const SETUP_W = 236;
const SETUP_PITCH = 16;
const SETUP_VALUE_W = 100;
const SETUP_HINT_Y = H - 26;
/** the panel's middle, halfway between the screen title and the button hint (the stage name is hidden) */
const SETUP_CY = 136;
type SetupRow = 'control' | 'rounds' | 'time' | 'life0' | 'life1' | 'meter' | 'cpu' | 'go';
const SETUP_LABELS: Record<Exclude<SetupRow, 'life0' | 'life1'>, string> = {
  control: 'CONTROLE',
  rounds: 'RODADAS',
  time: 'TEMPO',
  meter: 'ESPECIAL',
  cpu: 'CPU',
  go: 'LUTAR!',
};
/** rows shown as side-by-side segments (short values); the rest are ◀ value ▶ pickers */
const SEGMENT_ROWS: readonly SetupRow[] = ['rounds'];
const setupBox = (n: number) => {
  const h = 18 + n * SETUP_PITCH + 6;
  return { x: (W - SETUP_W) / 2, y: SETUP_CY - h / 2, w: SETUP_W, h };
};
/** the last row (LUTAR!) sits apart, under a brighter line */
const setupRowY = (b: { y: number }, i: number, n: number) => b.y + 17 + i * SETUP_PITCH + (i === n - 1 ? 6 : 0);

export class SetupPanel {
  private readonly game: Game;
  /** row selected, and frames since the panel showed up */
  private row = 0;
  private t = 99;
  /** the highlight band's height (eased toward the selected row) */
  private hy = NaN;

  constructor(game: Game) {
    this.game = game;
  }

  /**
   * The panel shows up: it starts on LUTAR! (the options are the ones picked earlier in this game,
   * or the defaults, so one press fights again).
   */
  open(): void {
    this.row = this.rows.length - 1;
    this.t = 0;
    this.hy = NaN;
  }

  /** Once per screen frame, shown or not. */
  tick(): void {
    this.t++;
  }

  /** The option rows: who controls each side and the CPU's level only against the CPU. */
  private get rows(): SetupRow[] {
    const cpu = this.game.mode === 'cpu';
    const rows: SetupRow[] = cpu ? ['control'] : [];
    rows.push('rounds', 'time', 'life0', 'life1', 'meter');
    if (cpu) rows.push('cpu');
    rows.push('go');
    return rows;
  }

  /** Who is on each side, for the VIDA rows: 1P, 2P or CPU. */
  private sideTags(): [string, string] {
    if (this.game.mode !== 'cpu') return ['1P', '2P'];
    const c = settings.match.control;
    return c === 'p1-cpu' ? ['1P', 'CPU'] : c === 'cpu-p1' ? ['CPU', '1P'] : ['CPU 1', 'CPU 2'];
  }

  private rowLabel(row: SetupRow): string {
    if (row === 'life0' || row === 'life1') return `VIDA ${this.sideTags()[row === 'life0' ? 0 : 1]}`;
    return SETUP_LABELS[row];
  }

  /** A row's choices (as shown) and which one is on. */
  private rowChoices(row: SetupRow): { labels: string[]; index: number } {
    const m = settings.match;
    switch (row) {
      case 'control':
        return { labels: CONTROL_MODES.map(c => c.label), index: CONTROL_MODES.findIndex(c => c.id === m.control) };
      case 'rounds':
        return { labels: ROUND_CHOICES.map(String), index: ROUND_CHOICES.indexOf(m.rounds) };
      case 'time':
        return { labels: TIME_CHOICES.map(t => (t ? `${t} SEG` : 'SEM LIMITE')), index: TIME_CHOICES.indexOf(m.time) };
      case 'life0':
      case 'life1':
        return { labels: LIFE_CHOICES.map(l => `${l}%`), index: LIFE_CHOICES.indexOf(m.life[row === 'life0' ? 0 : 1]) };
      case 'meter':
        return { labels: METER_MODES.map(c => c.label), index: METER_MODES.findIndex(c => c.id === m.meter) };
      case 'cpu':
        return { labels: CPU_LEVELS.map(c => c.label), index: CPU_LEVELS.findIndex(c => c.id === m.cpu) };
      case 'go':
        return { labels: [], index: 0 };
    }
  }

  /** Puts choice `i` on a row (kept for the rest of this game; a new game starts from the defaults). */
  private setChoice(row: SetupRow, i: number): void {
    const m: MatchSetup = { ...settings.match, life: [...settings.match.life] };
    if (row === 'control') m.control = CONTROL_MODES[i].id;
    else if (row === 'rounds') m.rounds = ROUND_CHOICES[i];
    else if (row === 'time') m.time = TIME_CHOICES[i];
    else if (row === 'life0') m.life[0] = LIFE_CHOICES[i];
    else if (row === 'life1') m.life[1] = LIFE_CHOICES[i];
    else if (row === 'meter') m.meter = METER_MODES[i].id;
    else if (row === 'cpu') m.cpu = CPU_LEVELS[i].id;
    updateSettings({ match: m });
  }

  /**
   * ↑ ↓ pick a row, ← → change it. Punch or START fights (from any row): 'fight'; kick goes back to
   * the stage: 'back'; otherwise null. By touch, LUTAR! fights and the rest of the rows only change.
   */
  update(): 'fight' | 'back' | null {
    const { input } = this.game;
    const rows = this.rows;
    const row = Math.min(this.row, rows.length - 1);
    if (input.anyPressed('up')) {
      this.row = (row - 1 + rows.length) % rows.length;
      blip();
    }
    if (input.anyPressed('down')) {
      this.row = (row + 1) % rows.length;
      blip();
    }
    const delta = (input.anyPressed('right') ? 1 : 0) - (input.anyPressed('left') ? 1 : 0);
    const { labels, index } = this.rowChoices(rows[row]);
    const next = Math.max(0, Math.min(labels.length - 1, index + delta));
    if (delta && labels.length && next !== index) {
      this.setChoice(rows[row], next);
      blip();
    }
    const touched = input.tap ? this.touch(input.tap) : null;
    if (touched === 'go' || input.anyPressed(...PUNCHES, 'start')) {
      confirmHit();
      return 'fight';
    }
    if (touchedBack(input.tap) || input.anyPressed(...KICKS)) {
      cancelHit();
      return 'back';
    }
    return null;
  }

  /** A tap on a row picks it, and on its value changes it; returns the row (null: none). */
  private touch(tap: Point): SetupRow | null {
    const rows = this.rows;
    const box = setupBox(rows.length);
    const i = rowAt(
      tap,
      box,
      rows.map((_, r) => setupRowY(box, r, rows.length)),
      SETUP_PITCH,
    );
    if (i < 0) return null;
    const row = rows[i];
    const moved = i !== this.row;
    this.row = i;
    if (row === 'go') return row;
    const { labels, index } = this.rowChoices(row);
    const x = box.x + box.w - 20 - SETUP_VALUE_W;
    const to = SEGMENT_ROWS.includes(row)
      ? segmentAt(tap.x, x, SETUP_VALUE_W, labels.length)
      : pickerAt(tap.x, x, SETUP_VALUE_W, index, labels.length);
    if (to !== null && to !== index) this.setChoice(row, to);
    else if (!moved) return row;
    blip();
    return row;
  }

  /** Label on the left, value on the right, LUTAR! apart at the bottom. */
  draw(ctx: CanvasRenderingContext2D): void {
    const items = this.rows;
    const n = items.length;
    const sel = Math.min(this.row, n - 1);
    const late = 1 - (1 - Math.min(1, this.t / 10)) ** 3;
    ctx.save();
    ctx.globalAlpha = late;
    ctx.translate(0, (1 - late) * 10);
    const box = setupBox(n);
    const rows = items.map((_, i) => setupRowY(box, i, n));
    drawFrameBack(ctx, box);
    const target = rows[sel];
    this.hy = Number.isNaN(this.hy) ? target : this.hy + (target - this.hy) * 0.35;
    if (Math.abs(target - this.hy) < 0.2) this.hy = target;
    drawMenuRows(ctx, box, this.hy, rows, SETUP_PITCH, true);
    drawFrameEdges(ctx, box);
    items.forEach((row, i) => {
      const y = rows[i];
      const selected = i === sel;
      const color = selected ? '#facc15' : '#a1a1aa';
      if (row === 'go') {
        drawText(ctx, SETUP_LABELS.go, W / 2, y, { size: 7, color, shadow: false });
        return;
      }
      drawText(ctx, this.rowLabel(row), box.x + 22 + (selected ? 3 : 0), y, {
        size: 7,
        align: 'left',
        color,
        shadow: false,
      });
      const x = box.x + box.w - 20 - SETUP_VALUE_W;
      const { labels, index } = this.rowChoices(row);
      if (SEGMENT_ROWS.includes(row)) drawSegments(ctx, x, SETUP_VALUE_W, y, labels, index, selected);
      else drawPicker(ctx, x, SETUP_VALUE_W, y, labels[index], index === 0, index === labels.length - 1, selected);
    });
    ctx.restore();
    if (this.game.touch) {
      drawTouchBack(ctx);
      drawText(ctx, 'toque nos valores para mudar', W / 2, SETUP_HINT_Y, { size: 6, color: '#a1a1aa' });
      return;
    }
    drawRichText(ctx, '↑ ↓ escolhe · ◀ ▶ muda · {P} LUTAR · {K} volta', W / 2, SETUP_HINT_Y, {
      size: 6,
      color: '#a1a1aa',
    });
  }
}
