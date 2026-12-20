// Controls panel (keyboard, gamepad or touch), on the options screen.
import { W } from '../core/config.ts';
import { PAD_LABELS, type PadFamily } from '../core/controls.ts';
import { drawText, textWidth } from '../engine/render.ts';
import { drawKey, drawRichText, drawSlant, keyWidth, richTextWidth } from '../engine/ui.ts';
import type { Game } from './scene.ts';

type Ctx = CanvasRenderingContext2D;

/** How the player is playing: changes the help texts. */
export type ControlsKind = 'touch' | 'pad' | 'keys';

export function controlsKind(game: Game): ControlsKind {
  if (game.input.padCount) return 'pad';
  return game.touch ? 'touch' : 'keys';
}

type Item = [key: string, action: string];
/** A tagged row of key + action pairs, or (touch) a plain line of text. */
type Row = { tag: string; color: string; items: Item[] } | { text: string };

/** What the controls panel shows: side-by-side columns of rows, and a footer row under a divider. */
export interface ControlsLayout {
  columns: Row[][];
  footer?: Row;
}

/** rows are ROW_H apart; the first row's middle is ROW_H below the top, the last one's ROW_H above the bottom */
const ROW_H = 14;
/** from the last column row to the divider, and from the divider to the footer row's middle */
const DIVIDER_GAP = 8;
const FOOTER_GAP = 11;
/** space between the columns */
const COLUMN_GAP = 16;

/** Screen shortcuts (FPS counter, CRT filter, full screen) on the keyboard. */
const KEY_SHORTCUTS: Item[] = [
  ['F3', 'FPS'],
  ['F4', 'filtro CRT'],
  ['F11', 'tela cheia'],
];

/** The three strengths, light to heavy, for the keys (or buttons) given in that order. */
function strengths(light: string, medium: string, heavy: string): Item[] {
  return [
    [light, 'fraco'],
    [medium, 'médio'],
    [heavy, 'forte'],
  ];
}

/**
 * Which button does what. Only the buttons: the moves (specials, throws, crouching attacks) depend on
 * the teacher. `pad`: the kind of gamepad connected, so the buttons carry the names printed on it.
 */
export function controlsLayout(kind: ControlsKind, pad: PadFamily = 'xbox'): ControlsLayout {
  if (kind === 'touch')
    return {
      columns: [
        [
          { text: 'Botões na tela: 3 {P} soco e 3 {K} chute (fraco, médio, forte)' },
          { text: 'ESP: especial · START: pausa' },
        ],
      ],
    };
  if (kind === 'pad') {
    const b = PAD_LABELS[pad];
    return {
      columns: [
        [
          { tag: 'SOCO', color: '#ef4444', items: strengths(b.x, b.y, b.rb) },
          { tag: 'CHUTE', color: '#ef4444', items: strengths(b.a, b.b, b.rt) },
          {
            tag: 'MAIS',
            color: '#38bdf8',
            items: [
              ['Analógico', 'mover'],
              [b.lb, 'agarra'],
              [b.lt, 'especial'],
              [b.start, 'pausa'],
            ],
          },
          {
            tag: 'MENU',
            color: '#38bdf8',
            items: [
              [b.a, 'confirma'],
              [b.b, 'volta'],
            ],
          },
        ],
      ],
      footer: {
        tag: 'TELA',
        color: '#a78bfa',
        items: [
          [`${b.rs} + ${b.y}`, 'FPS'],
          [`${b.rs} + ${b.x}`, 'filtro CRT'],
          [`${b.rs} + ${b.a}`, 'tela cheia'],
        ],
      },
    };
  }
  // keyboard: one column per player
  const player = (tag: string, color: string, move: Item[], punches: Item[], kicks: Item[]): Row[] => [
    { tag, color, items: move },
    { tag: 'SOCO', color, items: punches },
    { tag: 'CHUTE', color, items: kicks },
  ];
  return {
    columns: [
      player(
        '1P',
        '#ef4444',
        [
          ['WASD', 'mover'],
          ['Enter', 'start'],
        ],
        strengths('R', 'T', 'Y'),
        strengths('F', 'G', 'H'),
      ),
      player(
        '2P',
        '#38bdf8',
        [
          ['Setas', 'mover'],
          ['Backspace', 'entra'],
        ],
        strengths('4', '5', '6'),
        strengths('1', '2', '3'),
      ),
    ],
    footer: { tag: 'TELA', color: '#a78bfa', items: KEY_SHORTCUTS },
  };
}

/** Size of the panel's content: as wide as its widest line (the columns side by side), one line per row. */
export function controlsPanelSize(ctx: Ctx, layout: ControlsLayout): { w: number; h: number } {
  const columns = layout.columns.map(c => Math.max(...c.map(r => rowWidth(ctx, r))));
  const w = Math.max(
    columns.reduce((sum, c) => sum + c, 0) + COLUMN_GAP * (columns.length - 1),
    layout.footer ? rowWidth(ctx, layout.footer) : 0,
  );
  const rows = Math.max(...layout.columns.map(c => c.length));
  const last = ROW_H * rows + (layout.footer ? DIVIDER_GAP + FOOTER_GAP : 0);
  return { w: Math.ceil(w), h: last + ROW_H };
}

/** The panel's content, with its top left corner at (x, y) (controlsPanelSize big). The caller draws the frame. */
export function drawControlsPanel(ctx: Ctx, x: number, y: number, layout: ControlsLayout): void {
  const { w } = controlsPanelSize(ctx, layout);
  let cx = x;
  for (const column of layout.columns) {
    column.forEach((row, i) => drawRow(ctx, cx, y + ROW_H * (i + 1), row));
    cx += Math.max(...column.map(r => rowWidth(ctx, r))) + COLUMN_GAP;
  }
  if (!layout.footer) return;
  const line = y + ROW_H * Math.max(...layout.columns.map(c => c.length)) + DIVIDER_GAP;
  ctx.fillStyle = 'rgba(255,255,255,0.1)';
  ctx.fillRect(x, line, w, 1);
  drawRow(ctx, x, line + FOOTER_GAP, layout.footer);
}

/** Small left-aligned text ({P} and {K} become the punch and kick icons); returns the width. */
function small(ctx: Ctx, text: string, x: number, y: number, color: string): number {
  return drawRichText(ctx, text, x, y, { size: 7, color, align: 'left', shadow: false });
}

/** All tags are as wide as CHUTE, so the rows line up. */
const tagWidth = (ctx: Ctx) => textWidth(ctx, 'CHUTE', 5) + 8;
const TAG_GAP = 6;
const KEY_GAP = 3;
const ITEM_GAP = 8;

function rowWidth(ctx: Ctx, row: Row): number {
  if ('text' in row) return richTextWidth(ctx, row.text, 7);
  const items = row.items.map(([key, action]) => keyWidth(ctx, key) + KEY_GAP + richTextWidth(ctx, action, 7));
  return tagWidth(ctx) + TAG_GAP + items.reduce((sum, w) => sum + w, 0) + ITEM_GAP * (items.length - 1);
}

/** A tag, then key + action pairs (or a line of text). */
function drawRow(ctx: Ctx, x: number, y: number, row: Row): void {
  if ('text' in row) {
    small(ctx, row.text, x, y, '#e5e5e5');
    return;
  }
  const w = tagWidth(ctx);
  drawSlant(ctx, x, y - 5, w, 10, { skew: 3, fill: row.color });
  drawText(ctx, row.tag, x + w / 2, y, { size: 5, color: '#fff', shadow: false });
  let kx = x + w + TAG_GAP;
  for (const [key, action] of row.items) {
    kx += drawKey(ctx, key, kx, y) + KEY_GAP;
    kx += small(ctx, action, kx, y, '#d4d4d8') + ITEM_GAP;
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
