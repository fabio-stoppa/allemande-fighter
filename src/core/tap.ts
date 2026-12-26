// Hit testing for touches on the menus, in game pixels. Rows and values are easier to hit than they look:
// the whole row counts, and a value's arrows take half of it each.

export interface Point {
  x: number;
  y: number;
}

export interface Rect extends Point {
  w: number;
  h: number;
}

/** Is the point in the rectangle, or up to `pad` px outside it? */
export function inRect(p: Point, r: Rect, pad = 0): boolean {
  return p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;
}

/** The row under the point: the nearest of `rows` (each one's middle), or -1 outside the panel or away from any. */
export function rowAt(p: Point, box: Rect, rows: readonly number[], pitch: number): number {
  if (!inRect(p, box)) return -1;
  let best = -1;
  rows.forEach((y, i) => {
    const d = Math.abs(p.y - y);
    if (d <= pitch * 0.75 && (best < 0 || d < Math.abs(p.y - rows[best]))) best = i;
  });
  return best;
}

/** How far left of its value column a touch still counts for the value. */
const VALUE_PAD = 8;

/** The segment (of `n` side by side, `w` wide from `x`) at `px`; null left of them. */
export function segmentAt(px: number, x: number, w: number, n: number): number | null {
  if (px < x - VALUE_PAD) return null;
  return Math.max(0, Math.min(n - 1, Math.floor(((px - x) / w) * n)));
}

/** ◀ value ▶ with choice `index` of `n` on: the choice a touch at `px` moves to (null left of it). */
export function pickerAt(px: number, x: number, w: number, index: number, n: number): number | null {
  if (px < x - VALUE_PAD) return null;
  return Math.max(0, Math.min(n - 1, index + (px < x + w / 2 ? -1 : 1)));
}

/** A volume meter of `steps` blocks: the value at `px`; just left of the first block is 0 (null further left). */
export function meterAt(px: number, x: number, w: number, steps: number): number | null {
  if (px < x - VALUE_PAD) return null;
  return Math.max(0, Math.min(steps, Math.ceil(((px - x) / w) * steps)));
}

/** A finger that moved less than this (CSS px) tapped; sideways further than SWIPE, it swiped. */
const TAP_SLOP = 14;
const SWIPE = 36;

/** What a finger did between touching and letting go, `dx`, `dy` CSS px apart (null: neither). */
export function gesture(dx: number, dy: number): 'tap' | 'next' | 'previous' | null {
  if (Math.hypot(dx, dy) < TAP_SLOP) return 'tap';
  if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  return dx < 0 ? 'next' : 'previous';
}
