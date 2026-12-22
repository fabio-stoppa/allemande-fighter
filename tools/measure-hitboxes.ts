// Compares each teacher's attack boxes with the drawings. The boxes are game rules: they come from
// the table in DEFAULT_FIGHTER (config.ts) and whatever a fighter.json overrides, never from the art.
// The art is the reference: a move drawn much longer or shorter than its box is worth a look (redraw the
// frame, or, on purpose, change the table), and the drawings' proportions guide the table's ladder.
//
//   npm run measure-hitboxes             every teacher
//   npm run measure-hitboxes -- chamy    one
//
// Per move, on the frame whose fist or foot reaches furthest:
//   reach  how far ahead of the body's middle the tip is drawn (forwardTip, as the hit sparks use)
//   y, h   the limb's height range around the tip, padded a little
// and the uppercut's and the spin's reach. Numbers are in fighter.json units: before the loader fits
// y/h to the body (BASE_HEIGHT) and scales everything by FIGHTER_SCALE.
import { forwardTip } from '../src/core/animation.ts';
import { FIGHTER_SCALE } from '../src/core/config.ts';
import { MOVES, type SheetData } from '../src/core/types.ts';
import { cell, framesOf, loadTeacher, teacherIds, type Image } from './lib/fighters.ts';

/** padding above and below the limb, and the smallest box height (fighter.json units) */
const PAD = 3;
const MIN_H = 12;
/** the limb's height is read over this fraction of the cell's width, back from the tip */
const LIMB_DEPTH = 0.06;

interface Measured {
  /** game pixels: ahead of the middle, and the limb's bottom and top above the feet */
  ahead: number;
  low: number;
  high: number;
}

/** The move's frame reaching furthest: its tip, and the limb's height range near it. */
function measure(img: Image, sheet: SheetData, frames: number[], px: number): Measured | null {
  let best: Measured | null = null;
  for (const i of frames) {
    const c = cell(img, sheet, i);
    const tip = forwardTip(c.rgba, c.w, c.h);
    if (!tip) continue;
    const ahead = (tip.x - c.w / 2) * px;
    if (best && ahead <= best.ahead) continue;
    // the limb: the opaque pixels joined to the tip within the strip just behind it (not the body or
    // another limb that happens to be in the same columns)
    const x0 = Math.max(0, tip.x - Math.round(c.w * LIMB_DEPTH));
    const solid = (x: number, y: number) => c.rgba[(y * c.w + x) * 4 + 3] > 128;
    // the tip's row is an average: look up and down from it for the limb
    const row = Math.round(tip.y);
    let start = row;
    for (let d = 1; !solid(tip.x, start) && d < c.h; d++)
      start = Math.min(c.h - 1, Math.max(0, row + (d % 2 ? -1 : 1) * Math.ceil(d / 2)));
    const seen = new Set<number>([start * c.w + tip.x]);
    const queue = [start * c.w + tip.x];
    let top = start;
    let bottom = start;
    while (queue.length) {
      const at = queue.pop()!;
      const x = at % c.w;
      const y = (at - x) / c.w;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ]) {
        const k = ny * c.w + nx;
        if (nx < x0 || nx > tip.x || ny < 0 || ny >= c.h || seen.has(k) || !solid(nx, ny)) continue;
        seen.add(k);
        queue.push(k);
      }
    }
    best = { ahead, low: (c.h - sheet.feet - bottom) * px, high: (c.h - sheet.feet - top) * px };
  }
  return best;
}

/** Art this much longer or shorter than the box (share of the box's reach) is flagged. */
const FLAG = 0.25;

function run(id: string): void {
  const { def, sheet, image } = loadTeacher(id);
  if (!sheet || !image) return console.log(`${id}: no sheet, nothing to compare`);
  // game px per sheet px, and fighter.json units per game px (reach: before FIGHTER_SCALE; y/h: also
  // before the fit to the body, which together scale them by height / BASE_HEIGHT)
  const px = def.spriteHeight / Math.floor(image.h / sheet.rows);
  const toReach = (v: number) => Math.round(v / FIGHTER_SCALE);
  const toY = (v: number) => Math.round(v / (def.height / 80));
  const drawn = (m: Measured, ground: boolean) => {
    const y = Math.max(ground ? 0 : -Infinity, toY(m.low) - PAD);
    return { reach: Math.max(10, toReach(m.ahead)), y, h: Math.max(MIN_H, toY(m.high) + PAD - y) };
  };
  const rules = (a: { reach: number; y: number; h: number }) => ({ reach: toReach(a.reach), y: toY(a.y), h: toY(a.h) });
  const row = (name: string, box: { reach: number; y: number; h: number }, m: Measured | null, ground: boolean) => {
    const rule = `${box.reach}/${box.y}/${box.h}`.padEnd(12);
    if (!m) return console.log(`  ${name.padEnd(6)} ${rule} (no frame drawn)`);
    const art = drawn(m, ground);
    const off = (art.reach - box.reach) / box.reach;
    const note =
      Math.abs(off) >= FLAG ? `  <- drawn ${off > 0 ? 'longer' : 'shorter'} (${Math.round(off * 100)}%)` : '';
    console.log(`  ${name.padEnd(6)} ${rule} ${`${art.reach}/${art.y}/${art.h}`.padEnd(12)}${note}`);
  };

  console.log(`\n${def.name} (${id})   box reach/y/h   drawn`);
  for (const move of MOVES)
    row(move, rules(def.attacks[move]), measure(image, sheet, framesOf(sheet, move), px), !move.startsWith('j'));
  row(
    'rising',
    { ...rules({ ...def.rising, y: 0, h: 0 }) },
    measure(image, sheet, framesOf(sheet, 'rising'), px),
    true,
  );
  row('rush', rules(def.rush), measure(image, sheet, framesOf(sheet, 'rush'), px), true);
}

const ids = process.argv.slice(2).filter(a => !a.startsWith('--'));
for (const id of ids.length ? ids : teacherIds()) run(id);
