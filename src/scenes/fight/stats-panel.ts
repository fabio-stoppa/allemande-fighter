// The numbers on the end screen (the fight's, or the bonus stage's): for each, a bar split between two parts by their share
// (or whole, for a number on its own) and, past it, a black plate with its name. They come out from behind the winner one under the other, parallel to the name's plate.
import type { SideStats } from '../../core/stats.ts';
import { drawText, textWidth } from '../../engine/render.ts';
import { drawSlant, grownSlant, plateShine, slantPath, tiltedShadow } from '../../engine/ui.ts';

const STATS: readonly [label: string, key: keyof SideStats][] = [
  ['DANO', 'damage'],
  ['GOLPES', 'hits'],
  ['MAIOR COMBO', 'bestCombo'],
  ['DEFESAS', 'blocks'],
  ['PARRIES', 'parries'],
  ['ESPECIAIS', 'specials'],
];
/** One line: its name, the part touching the winner and the other one (left out: the bar is all the first's). */
export interface StatRow {
  label: string;
  inner: number;
  outer?: number;
  /** how the numbers are written (whole numbers by default) */
  format?: (value: number) => string;
}

/** The fight's lines: the winner's part touching them, the loser's farther. */
export const fightRows = (stats: readonly [SideStats, SideStats], winner: 0 | 1): StatRow[] =>
  STATS.map(([label, key]) => ({ label, inner: stats[winner][key], outer: stats[winner === 0 ? 1 : 0][key] }));

/** Each side's part of the bars, one flat color: the red and blue of its tag in the HUD, under the white numbers. */
const BAR_COLORS = ['#dc2626', '#0369a1'] as const;
/** the part of a side with nothing to count */
const EMPTY = '#3f3f46';
/** The sizes of a line (the same for all): its height, its number's text and its name's. */
const LINE = { h: 15, number: 11.5, name: 7.5 } as const;
/** a line's lean, as a fraction of its height: the same angle for all */
const LEAN = 0.36;
/** black between one line and the next */
const GAP = 2;
/** how much bigger than what casts it the black shadow is, on every side */
const SHADOW = 2.5;
/** a name's color: a little dimmer than the numbers */
const NAME_COLOR = '#c4c4cc';
/** room on each side of a number, and of a name on its plate */
const PAD = 6;
/** the numbers run up from 0 in this many frames */
const COUNT = 20;

/**
 * The top of the first line at the winner's middle (px below it), to their left or right, right under the quote's
 * plate (higher on the left, where the plates come down away from the winner).
 */
const TOP_LEFT = -24.5;
const TOP_RIGHT = -1.5;

/** A line's middle (px below the winner's), height and lean. */
export interface StatLine {
  y: number;
  h: number;
  skew: number;
}
/** `count` lines, toward `dir` (-1 left, 1 right) */
export function statLines(dir: number, count: number): StatLine[] {
  let top = dir < 0 ? TOP_LEFT : TOP_RIGHT;
  return Array.from({ length: count }, () => {
    const { h } = LINE;
    const y = top + h / 2;
    top += h + GAP;
    return { y, h, skew: h * LEAN };
  });
}

/** Where a stat goes on its line (distances from the winner's middle): the bar starts at `root`, hidden behind the winner until `from`, and its name's plate ends at `to`. */
export interface StatSlot {
  root: number;
  from: number;
  to: number;
}
/** The lines, whose part is the inner one, and frames since it arrived. */
export interface StatData {
  rows: readonly StatRow[];
  winner: 0 | 1;
  at: number;
}

/**
 * Stat `n` along the x axis, toward `dir` (-1 left, 1 right): the bar, the inner part touching the winner
 * and the outer one farther, then its name. The bar starts split in half and slides to the real split while the numbers count up.
 * `shadow`: draws only the solid black shadows, which go under every stat.
 */
export function drawStat(
  ctx: CanvasRenderingContext2D,
  n: number,
  dir: number,
  { root, from, to }: StatSlot,
  d: StatData,
  shadow: boolean,
): void {
  const { label, inner, outer, format = v => String(Math.round(v)) } = d.rows[n];
  const { h, number, name } = LINE;
  const skew = h * LEAN;
  // every name's plate is as wide as the widest, so the bars line up
  const plate = Math.max(...d.rows.map(r => textWidth(ctx, r.label, LINE.name, 'body'))) + PAD * 2;
  const end = to - plate;
  // the slanted box between two distances from the origin
  const box = (a: number, b: number): [x: number, y: number, w: number, h: number] => [
    dir > 0 ? a : -b,
    -h / 2,
    b - a,
    h,
  ];
  // one shadow for the plate and the bar, so nothing shows through where they meet
  if (shadow) {
    tiltedShadow(ctx, (dir * (root + to)) / 2, 0, true, () => grownSlant(ctx, ...box(root, to), skew, SHADOW));
    return;
  }
  const write = (text: string, u: number, align: 'near' | 'center' | 'far') => {
    const size = align === 'center' ? name : number;
    const color = align === 'center' ? NAME_COLOR : '#fff';
    const side = (align === 'near') === dir > 0 ? 'left' : 'right';
    drawText(ctx, text, dir * u, 0.3, { size, color, font: 'body', align: align === 'center' ? 'center' : side });
  };
  drawSlant(ctx, ...box(end, to), { skew, fill: '#000' });
  write(label, end + plate / 2, 'center');

  const k = Math.min(1, Math.max(0, d.at / COUNT));
  const total = inner + (outer ?? 0);
  const share = total > 0 ? 0.5 + (inner / total - 0.5) * k : 0.5;
  // each part is at least as wide as its number, so a number never sits on the other side's color
  const least = (value: number) => textWidth(ctx, format(value), number, 'body') + PAD * 2;
  const [innerMin, outerMin] = [least(inner), least(outer ?? 0)];
  const split = outer === undefined ? end : from + innerMin + share * Math.max(0, end - from - innerMin - outerMin);
  const color = (value: number, side: 0 | 1) => (value > 0 ? BAR_COLORS[side] : EMPTY);
  // the whole bar in the outer part's color, the inner one over it, and around both a thin outline and a
  // faint shine now and then
  if (outer !== undefined) drawSlant(ctx, ...box(root, end), { skew, fill: color(outer, d.winner === 0 ? 1 : 0) });
  drawSlant(ctx, ...box(root, split), { skew, fill: color(inner, d.winner) });
  ctx.save();
  ctx.translate((dir * (root + end)) / 2, 0);
  slantPath(ctx, -(end - root) / 2, -h / 2, end - root, h, skew);
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (d.at >= COUNT) plateShine(ctx, end - root, h, d.at - COUNT);
  ctx.restore();
  write(format(inner * k), from + PAD, 'near');
  if (outer !== undefined) write(format(outer * k), end - PAD, 'far');
}
