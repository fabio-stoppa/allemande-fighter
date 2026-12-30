// Pause menu (START or Esc during the fight): CONTINUAR, GOLPES (move list), the training rows, RECOMEÇAR, OPÇÕES, SAIR.
import { TRAINING_CPU, type TrainingCpu } from '../../core/ai.ts';
import { H, W } from '../../core/config.ts';
import { moveList } from '../../core/movelist.ts';
import { CPU_LEVELS } from '../../core/setup.ts';
import { pickerAt, rowAt, segmentAt, type Point } from '../../core/tap.ts';
import { KICKS, PUNCHES } from '../../core/types.ts';
import type { LoadedFighter } from '../../content/loader.ts';
import { drawText } from '../../engine/render.ts';
import { blip, cancelHit, confirmHit } from '../../engine/sfx.ts';
import {
  drawFrameBack,
  drawFrameEdges,
  drawMenuRows,
  drawMenuTitle,
  drawPicker,
  drawRichText,
  drawSegments,
  drawShakenScene,
} from '../../engine/ui.ts';
import { sideRoom, view } from '../../engine/view.ts';
import { OptionsScene } from '../options.ts';
import type { Game } from '../scene.ts';
import { trainingSettings } from './training.ts';

// the CPU, NÍVEL and HITBOX rows only in training
const PAUSE_ITEMS = ['continue', 'moves', 'dummy', 'level', 'boxes', 'restart', 'options', 'title'] as const;
type PauseItem = (typeof PAUSE_ITEMS)[number];
/** rows only in training */
const TRAINING_ITEMS: readonly PauseItem[] = ['dummy', 'level', 'boxes'];
const PAUSE_LABELS: Record<Exclude<PauseItem, 'dummy' | 'level' | 'boxes'>, string> = {
  continue: 'CONTINUAR',
  restart: 'RECOMEÇAR',
  moves: 'GOLPES',
  options: 'OPÇÕES',
  title: 'SAIR',
};
/** pause panel, laid out like the options screen's (narrower): width and row pitch */
const PAUSE_W = 184;
/** the panel without the training rows' value column: only the labels, so it can be thinner */
const PAUSE_W_PLAIN = 132;
const PAUSE_PITCH = 22;
/** the training rows' value column (CPU ◀ value ▶, HITBOX NÃO/SIM): ESPECIAIS fits between the arrows */
const PAUSE_VALUE_W = 88;
const DUMMY_LABELS: Record<TrainingCpu, string> = {
  still: 'PARADO',
  normal: 'NORMAL',
  specials: 'ESPECIAIS',
  max: 'MAX',
};
/** the last row (SAIR) sits apart, under a brighter line, like VOLTAR in the options */
const pauseBox = (n: number, w = PAUSE_W) => {
  const h = 18 + n * PAUSE_PITCH;
  return { x: (W - w) / 2, y: (H - h) / 2 + 6, w, h };
};
const pauseRowY = (b: { y: number }, i: number, n: number) => b.y + 17 + i * PAUSE_PITCH + (i === n - 1 ? 8 : 0);
/** Move list (GOLPES): the panel and the height of each row. */
const MOVES_PANEL = { w: 380, h: 176 };
const movesBox = () => {
  const { w, h } = MOVES_PANEL;
  return { x: (W - w) / 2, y: (H - h) / 2 + 8, w, h };
};
const MOVES_ROW = 13;
/** blur of the fight behind the menu, in game pixels */
const PAUSE_BLUR = 2.5;
/** tag color of whoever paused (1P red, 2P blue, as in fighter select) */
const PAUSE_COLORS = ['#ef4444', '#38bdf8'];
/** Button hints at the bottom of the menus (small gray text with the punch/kick icons). */
const HINT = { size: 6, color: '#71717a', shadow: false } as const;

/** What the menu asks the fight to do. */
export interface PauseActions {
  /** back to the fight (CONTINUAR, kick or Esc) */
  resume(): void;
  /** leave the fight: RECOMEÇAR fights again, SAIR goes to the title */
  leave(to: 'restart' | 'title'): void;
}

/** One opening of the pause: made when the fight pauses, dropped when it resumes. */
export class PauseMenu {
  private readonly game: Game;
  private readonly training: boolean;
  private readonly defs: readonly [LoadedFighter, LoadedFighter];
  /** who pressed START (0 = 1P, 1 = 2P); Esc counts as 1P */
  private readonly by: 0 | 1;
  private readonly actions: PauseActions;
  private row = 0;
  /** height of the highlight band (slides toward the selected row; NaN: placed there on the first draw) */
  private hy = NaN;
  /** frames since pausing (animates the menu arrows) */
  private t = 0;
  /** whose move list is open (null: the menu) */
  private movesOf: 0 | 1 | null = null;
  /** options screen open on top of the menu */
  private options: OptionsScene | null = null;
  /** the frozen, blurred fight, made once (the fight doesn't advance) */
  private frozen: HTMLCanvasElement | null = null;

  constructor(
    game: Game,
    training: boolean,
    defs: readonly [LoadedFighter, LoadedFighter],
    by: 0 | 1,
    actions: PauseActions,
  ) {
    this.game = game;
    this.training = training;
    this.defs = defs;
    this.by = by;
    this.actions = actions;
  }

  /** Is there another fighter's move list to see (the bonus stage has only one)? */
  private get two(): boolean {
    return this.defs[0] !== this.defs[1];
  }

  /** The menu's rows: the training ones only in training. */
  private get items(): readonly PauseItem[] {
    return this.training ? PAUSE_ITEMS : PAUSE_ITEMS.filter(i => !TRAINING_ITEMS.includes(i));
  }

  /** ↑ ↓ picks, punch/START confirms, kick or Esc returns to the fight. */
  update(): void {
    this.t++;
    const input = this.game.input;
    if (this.options) {
      if (input.keyPressed('Escape')) {
        this.options = null;
        cancelHit();
        return;
      }
      return this.options.update();
    }
    // move list: ◀ ▶ shows the other fighter's, any attack button (or Esc) goes back to the menu
    if (this.movesOf !== null) {
      // by touch: the name (or a swipe) shows the other fighter's, anywhere else goes back
      const onName = this.two && !!input.tap && Math.abs(input.tap.y - movesBox().y - 16) < 12;
      if ((this.two && input.swipe) || onName) {
        this.movesOf = this.movesOf === 0 ? 1 : 0;
        blip();
      } else if (input.tap || input.keyPressed('Escape') || input.anyPressed(...PUNCHES, ...KICKS, 'start')) {
        this.movesOf = null;
        cancelHit();
      } else if (this.two && input.anyPressed('left', 'right')) {
        this.movesOf = this.movesOf === 0 ? 1 : 0;
        blip();
      }
      return;
    }
    if (input.keyPressed('Escape') || input.anyPressed(...KICKS)) return this.actions.resume();
    if (input.tap) return this.touch(input.tap);
    if (input.anyPressed('up')) this.move(-1);
    if (input.anyPressed('down')) this.move(1);
    const item = this.items[this.row];
    const side = input.anyPressed('left') ? false : input.anyPressed('right') ? true : null;
    const s = trainingSettings;
    // ← → flip the HITBOX switch, like the options' NÃO/SIM rows
    if (side !== null && item === 'boxes' && s.boxes !== side) {
      s.boxes = side;
      blip();
    }
    // ← → pick what the training CPU does
    if (side !== null && item === 'dummy') {
      const i = TRAINING_CPU.indexOf(s.cpu) + (side ? 1 : -1);
      if (i >= 0 && i < TRAINING_CPU.length) {
        s.cpu = TRAINING_CPU[i];
        blip();
      }
    }
    // ← → the training CPU's level
    if (side !== null && item === 'level') {
      const i = CPU_LEVELS.findIndex(c => c.id === s.level) + (side ? 1 : -1);
      if (i >= 0 && i < CPU_LEVELS.length) {
        s.level = CPU_LEVELS[i].id;
        blip();
      }
    }
    if (input.anyPressed(...PUNCHES, 'start')) this.choose(item);
  }

  private get box() {
    return pauseBox(this.items.length, this.training ? PAUSE_W : PAUSE_W_PLAIN);
  }

  /** A tap chooses the row; on the training rows, the value is what changes. */
  private touch(tap: Point): void {
    const { items, box } = this;
    const i = rowAt(
      tap,
      box,
      items.map((_, r) => pauseRowY(box, r, items.length)),
      PAUSE_PITCH,
    );
    if (i < 0) return;
    this.row = i;
    const item = items[i];
    if (!TRAINING_ITEMS.includes(item)) return this.choose(item);
    const s = trainingSettings;
    const x = box.x + box.w - 22 - PAUSE_VALUE_W;
    if (item === 'dummy') {
      const to = pickerAt(tap.x, x, PAUSE_VALUE_W, TRAINING_CPU.indexOf(s.cpu), TRAINING_CPU.length);
      if (to !== null) s.cpu = TRAINING_CPU[to];
    } else if (item === 'level') {
      const now = CPU_LEVELS.findIndex(c => c.id === s.level);
      const to = pickerAt(tap.x, x, PAUSE_VALUE_W, now, CPU_LEVELS.length);
      if (to !== null) s.level = CPU_LEVELS[to].id;
    } else {
      const to = segmentAt(tap.x, x, PAUSE_VALUE_W, 2);
      if (to !== null) s.boxes = to === 1;
    }
    blip();
  }

  private move(d: number): void {
    const n = this.items.length;
    this.row = (this.row + d + n) % n;
    blip();
  }

  private choose(item: PauseItem): void {
    if (item === 'continue') return this.actions.resume();
    const s = trainingSettings;
    confirmHit(0.3);
    if (item === 'dummy') s.cpu = TRAINING_CPU[(TRAINING_CPU.indexOf(s.cpu) + 1) % TRAINING_CPU.length];
    else if (item === 'level')
      s.level = CPU_LEVELS[(CPU_LEVELS.findIndex(c => c.id === s.level) + 1) % CPU_LEVELS.length].id;
    else if (item === 'boxes') s.boxes = !s.boxes;
    else if (item === 'moves') this.movesOf = this.by;
    else if (item === 'options')
      this.options = new OptionsScene(this.game, { overlay: true, onBack: () => (this.options = null) });
    else this.actions.leave(item);
  }

  /**
   * The paused, blurred fight (`drawFight` draws it), with the menu on top. The snapshot is taken on
   * the first pause frame and redone if the canvas size changes (window, or 16-BIT/HD GRAPHICS in the options).
   */
  draw(ctx: CanvasRenderingContext2D, drawFight: (ctx: CanvasRenderingContext2D) => void): void {
    const src = ctx.canvas;
    if (!this.frozen || this.frozen.width !== src.width || this.frozen.height !== src.height) {
      drawFight(ctx);
      this.frozen = blurred(src, (PAUSE_BLUR * src.width) / view.w);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.frozen, 0, 0);
    ctx.restore();

    ctx.fillStyle = 'rgba(4,3,8,0.5)';
    ctx.fillRect(0, 0, view.w, H);
    ctx.save();
    ctx.translate(sideRoom(), 0);
    this.drawOver(ctx);
    ctx.restore();
  }

  /** The open menu (options, move list or the pause itself), in the centered W-wide area. */
  private drawOver(ctx: CanvasRenderingContext2D): void {
    if (this.options) return this.options.draw(ctx);
    // same look as the title and options: slanted frame, cards and the tube-TV shake
    const side = this.movesOf;
    if (side !== null) return drawShakenScene(ctx, this.t, 0, g => this.drawMoveList(g, side));
    drawShakenScene(ctx, this.t, 0, g => this.drawMenu(g));
  }

  /** The pause panel, in the options screen's look: labels on the left, a highlight band that slides. */
  private drawMenu(ctx: CanvasRenderingContext2D): void {
    const { items, box } = this;
    const rows = items.map((_, i) => pauseRowY(box, i, items.length));
    const s = trainingSettings;
    drawMenuTitle(ctx, 'PAUSA', box.y - 20);
    drawFrameBack(ctx, box);
    const target = rows[this.row];
    this.hy = Number.isNaN(this.hy) ? target : this.hy + (target - this.hy) * 0.35;
    if (Math.abs(target - this.hy) < 0.2) this.hy = target;
    drawMenuRows(ctx, box, this.hy, rows, PAUSE_PITCH, true);
    drawFrameEdges(ctx, box);
    items.forEach((item, i) => {
      const y = rows[i];
      const selected = i === this.row;
      const color = selected ? '#facc15' : '#a1a1aa';
      if (i === items.length - 1) {
        drawText(ctx, PAUSE_LABELS.title, W / 2, y, { size: 7, color, shadow: false });
        return;
      }
      const label =
        item === 'dummy' ? 'CPU' : item === 'level' ? 'NÍVEL' : item === 'boxes' ? 'HITBOX' : PAUSE_LABELS[item];
      drawText(ctx, label, box.x + 24 + (selected ? 3 : 0), y, { size: 7, align: 'left', color, shadow: false });
      const right = box.x + box.w - 22;
      if (item === 'dummy') {
        const i = TRAINING_CPU.indexOf(s.cpu);
        const last = i === TRAINING_CPU.length - 1;
        drawPicker(ctx, right - PAUSE_VALUE_W, PAUSE_VALUE_W, y, DUMMY_LABELS[s.cpu], i === 0, last, selected);
      }
      if (item === 'level') {
        const i = CPU_LEVELS.findIndex(c => c.id === s.level);
        const last = i === CPU_LEVELS.length - 1;
        drawPicker(ctx, right - PAUSE_VALUE_W, PAUSE_VALUE_W, y, CPU_LEVELS[i].label, i === 0, last, selected);
      }
      if (item === 'boxes') {
        drawSegments(ctx, right - PAUSE_VALUE_W, PAUSE_VALUE_W, y, ['NÃO', 'SIM'], s.boxes ? 1 : 0, selected);
      }
    });
  }

  /**
   * A fighter's move list: the three specials and, below, their MAX versions (full meter),
   * each with its command in the teacher's style (motion or charge) and the punch/kick icons.
   */
  private drawMoveList(ctx: CanvasRenderingContext2D, side: 0 | 1): void {
    const def = this.defs[side];
    const box = movesBox();
    const { w, h } = box;
    drawMenuTitle(ctx, 'GOLPES', box.y - 15);
    drawFrameBack(ctx, box);
    drawFrameEdges(ctx, box);
    const color = PAUSE_COLORS[side];
    const left = box.x + 18;
    const right = box.x + w - 18;
    // whose list: the name, with arrows to see the other one
    let y = box.y + 16;
    drawRichText(ctx, this.two ? `◀  ${def.name.toUpperCase()}  ▶` : def.name.toUpperCase(), W / 2, y, {
      size: 9,
      color,
      font: 'arcade',
    });
    const moves = moveList(def);
    const section = (title: string, list: typeof moves) => {
      y += 16;
      drawText(ctx, title, left, y, { size: 6, color: '#facc15', align: 'left', shadow: false });
      for (const m of list) {
        y += MOVES_ROW;
        drawText(ctx, m.name, left, y, { size: 7, font: 'body', color: '#f4f4f5', align: 'left', shadow: false });
        drawRichText(ctx, m.command, right, y, { size: 7, color: '#d4d4d8', align: 'right', shadow: false });
      }
    };
    section(
      'ESPECIAIS',
      moves.filter(m => !m.max),
    );
    section(
      'MAX · BARRA CHEIA',
      moves.filter(m => m.max),
    );
    y += 16;
    drawText(ctx, 'Agarrão', left, y, { size: 7, font: 'body', color: '#f4f4f5', align: 'left', shadow: false });
    drawRichText(ctx, 'de perto: {P} + {K} fracos', right, y, {
      size: 7,
      color: '#d4d4d8',
      align: 'right',
      shadow: false,
    });
    // the parry: same for everyone
    y += MOVES_ROW;
    drawText(ctx, 'Aparar', left, y, { size: 7, font: 'body', color: '#f4f4f5', align: 'left', shadow: false });
    drawRichText(ctx, 'toque → na hora do golpe (↘ contra baixo)', right, y, {
      size: 7,
      color: '#d4d4d8',
      align: 'right',
      shadow: false,
    });
    if (def.inputs === 'charge') {
      drawRichText(ctx, '[←] = segure ← antes, até carregar', W / 2, box.y + h - 10, HINT);
    }
    const back = this.game.touch ? 'toque para voltar' : '{P} ou {K} volta';
    const swap = this.game.touch
      ? 'toque no nome para trocar de lutador · fora dele, volta'
      : '◀ ▶ troca de lutador · {P} ou {K} volta';
    const hint = this.two ? swap : back;
    drawRichText(ctx, hint, W / 2, H - 14, HINT);
  }
}

/**
 * Blurred copy of a canvas (radius in canvas pixels). Uses the canvas filter;
 * without it (old browsers), shrinks and scales back up, which gives a similar blur.
 */
function blurred(src: HTMLCanvasElement, radius: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const g = out.getContext('2d')!;
  // dark background: the blurred edge darkens instead of going transparent
  g.fillStyle = '#000';
  g.fillRect(0, 0, out.width, out.height);
  // Safari only has the canvas filter from version 18 on
  if (typeof (g as { filter?: unknown }).filter === 'string') {
    g.filter = `blur(${radius}px)`;
    g.drawImage(src, 0, 0);
    g.filter = 'none';
    return out;
  }
  const k = Math.max(1, radius * 1.5);
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(src.width / k));
  small.height = Math.max(1, Math.round(src.height / k));
  const sg = small.getContext('2d')!;
  sg.imageSmoothingEnabled = true;
  sg.drawImage(src, 0, 0, small.width, small.height);
  g.imageSmoothingEnabled = true;
  g.drawImage(small, 0, 0, out.width, out.height);
  return out;
}
