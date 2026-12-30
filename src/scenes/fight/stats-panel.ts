// The numbers of the fight on the end screen: for each, a bar split between the two sides by their share and, past
// it, a black plate with its name. They come out from behind the winner one under the other, parallel to the name's plate.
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
/** Each side's part of the bars, one flat color: the red and blue of its tag in the HUD, under the white numbers. */
const BAR_COLORS = ['#dc2626', '#0369a1'] as const;
/** the part of a side with nothing to count */
const EMPTY = '#3f3f46';
/** The sizes of a line: its height, its number's text and its name's. The damage, on top, is the headline. */
const HEADLINE = { h: 14, number: 11, name: 8 } as const;
const LINE = { h: 9, number: 8, name: 6 } as const;
const sizes = (n: number) => (n === 0 ? HEADLINE : LINE);
/** a line's lean, as a fraction of its height: the same angle for all */
const LEAN = 0.36;
/** black between one line and the next */
const GAP = 2;
/** how much bigger than what casts it the black shadow is, on every side */
const SHADOW = 2.5;
/** a name's color: a little dimmer than the numbers */
const NAME_COLOR = '#c4c4cc';
/** room on each side of a number, and of a name on its plate */
const PAD = 4;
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
/** every line, toward `dir` (-1 left, 1 right) */
export function statLines(dir: number): StatLine[] {
  let top = dir < 0 ? TOP_LEFT : TOP_RIGHT;
  return STATS.map((_, n) => {
    const { h } = sizes(n);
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
/** The numbers, whose part is the inner one, and frames since it arrived. */
export interface StatData {
  stats: readonly [SideStats, SideStats];
  winner: 0 | 1;
  at: number;
}

/**
 * Stat `n` along the x axis, toward `dir` (-1 left, 1 right): the bar, the winner's part touching them
 * and the loser's farther, then its name. The bar starts split in half and slides to the real split while the numbers count up.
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
  const [label, key] = STATS[n];
  const { h, number, name } = sizes(n);
  const skew = h * LEAN;
  // every name's plate is as wide as the widest, so the bars line up
  const plate = Math.max(...STATS.map(([l], i) => textWidth(ctx, l, sizes(i).name, 'body'))) + PAD * 2;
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

  const loser = d.winner === 0 ? 1 : 0;
  const inner = d.stats[d.winner][key];
  const outer = d.stats[loser][key];
  const total = inner + outer;
  const k = Math.min(1, Math.max(0, d.at / COUNT));
  const share = total > 0 ? 0.5 + (inner / total - 0.5) * k : 0.5;
  // each part is at least as wide as its number, so a number never sits on the other side's color
  const least = (value: number) => textWidth(ctx, String(value), number, 'body') + PAD * 2;
  const [innerMin, outerMin] = [least(inner), least(outer)];
  const split = from + innerMin + share * Math.max(0, end - from - innerMin - outerMin);
  const color = (side: 0 | 1) => (d.stats[side][key] > 0 ? BAR_COLORS[side] : EMPTY);
  // the whole bar in the loser's color, the winner's part over it, and around both a thin outline and a
  // faint shine now and then
  drawSlant(ctx, ...box(root, end), { skew, fill: color(loser) });
  drawSlant(ctx, ...box(root, split), { skew, fill: color(d.winner) });
  ctx.save();
  ctx.translate((dir * (root + end)) / 2, 0);
  slantPath(ctx, -(end - root) / 2, -h / 2, end - root, h, skew);
  ctx.strokeStyle = '#111';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (d.at >= COUNT) plateShine(ctx, end - root, h, d.at - COUNT);
  ctx.restore();
  write(String(Math.round(inner * k)), from + PAD, 'near');
  write(String(Math.round(outer * k)), end - PAD, 'far');
}
