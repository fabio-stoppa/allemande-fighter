// Special-move commands (e.g. ↓ ↘ → + PUNCH).
// Directions in "numpad" notation, always relative to someone facing right:
//   7 8 9      ↖ ↑ ↗
//   4 5 6  =   ← · →     (6 = forward, 4 = back)
//   1 2 3      ↙ ↓ ↘
import type { ButtonState } from './types.ts';

export type Direction = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

const BACK: readonly Direction[] = [1, 4, 7];
const DOWN: readonly Direction[] = [1, 2, 3];
const FORWARD: readonly Direction[] = [3, 6, 9];
const UP: readonly Direction[] = [7, 8, 9];

/**
 * Charge commands (as Street Fighter's Guile): hold back (or down) for `frames`, then press
 * forward (or up) + button. The charge survives `buffer` frames after letting go; the MAX
 * commands ([←] → ← → and [↙] ↘ ↙ ↗) have `superBuffer` frames for the rest of the motion.
 */
export const CHARGE = { frames: 40, buffer: 10, superBuffer: 24 } as const;
/** Double motions (↓ ↘ → ↓ ↘ →) must fit in this many frames. */
export const DOUBLE_WINDOW = 30;

export function directionFrom(held: ButtonState, facing: 1 | -1): Direction {
  const forward = facing === 1 ? held.right : held.left;
  const back = facing === 1 ? held.left : held.right;
  const h = forward && !back ? 1 : back && !forward ? -1 : 0;
  const v = held.up ? 1 : held.down ? -1 : 0;
  return (5 + h + v * 3) as Direction;
}

export class MotionBuffer {
  private codes: Direction[] = [];
  private readonly size: number;
  /** single motions only look at the last `window` frames (the buffer is longer, for double motions) */
  private readonly window: number;
  /** frames back (or down) has been held in a row */
  private backRun = 0;
  private downRun = 0;
  /** frames since a full charge was last held (0 = holding one now) */
  private backAgo = Infinity;
  private downAgo = Infinity;

  constructor(size = 36, window = 24) {
    this.size = size;
    this.window = window;
  }

  push(direction: Direction): void {
    this.codes.push(direction);
    if (this.codes.length > this.size) this.codes.shift();
    this.backRun = BACK.includes(direction) ? this.backRun + 1 : 0;
    this.downRun = DOWN.includes(direction) ? this.downRun + 1 : 0;
    this.backAgo = this.backRun >= CHARGE.frames ? 0 : this.backAgo + 1;
    this.downAgo = this.downRun >= CHARGE.frames ? 0 : this.downAgo + 1;
  }

  /** Forgets the motions and the charges (after a special: the next one starts from zero). */
  clear(): void {
    this.codes = [];
    this.backRun = this.downRun = 0;
    this.backAgo = this.downAgo = Infinity;
  }

  /** The last `n` directions (single motions don't look further back). */
  private recentCodes(n = this.window): Direction[] {
    return this.codes.slice(-n);
  }

  private get now(): Direction {
    return this.codes[this.codes.length - 1] ?? 5;
  }

  /**
   * Do the last `within` frames contain these steps in order? Each step accepts any of its
   * directions; the last one must be in the final `recent` frames.
   */
  private sequence(steps: readonly (readonly Direction[])[], within: number, recent = 8): boolean {
    const c = this.recentCodes(within);
    let i = c.length - 1;
    for (let s = steps.length - 1; s >= 0; s--) {
      while (i >= 0 && !steps[s].includes(c[i])) i--;
      if (i < 0) return false;
      if (s === steps.length - 1 && c.length - 1 - i > recent) return false;
      i--;
    }
    return true;
  }

  /**
   * A fresh second tap of → (6) or ← (4), with only neutral (5) since the first one, all within
   * `within` frames (the dash). The neutral gap keeps ↓ ↘ → ↓ ↘ → from dashing.
   */
  doubleTap(dir: 4 | 6, within: number): boolean {
    const c = this.codes;
    const last = c.length - 1;
    if (last < 2 || c[last] !== dir || c[last - 1] !== 5) return false;
    let i = last - 1;
    while (i >= 0 && c[i] === 5) i--;
    return i >= 0 && c[i] === dir && last - i <= within;
  }

  /** ↓ ↘ → ↓ ↘ → (the ↘ can be skipped). */
  doubleQuarterCircleForward(): boolean {
    return this.sequence([[2, 3], [6], [2, 3], [6]], DOUBLE_WINDOW);
  }

  /** ↓ ↙ ← ↓ ↙ ← (the ↙ can be skipped). */
  doubleQuarterCircleBack(): boolean {
    return this.sequence([[2, 1], [4], [2, 1], [4]], DOUBLE_WINDOW);
  }

  /** Back (or down) held long enough, now or a moment ago. */
  get backCharged(): boolean {
    return this.backAgo <= CHARGE.buffer;
  }

  get downCharged(): boolean {
    return this.downAgo <= CHARGE.buffer;
  }

  /** [←] →: back charged, now forward. */
  chargeBackForward(): boolean {
    return this.backCharged && FORWARD.includes(this.now);
  }

  /** [↓] ↑: down charged, now up. */
  chargeDownUp(): boolean {
    return this.downCharged && UP.includes(this.now);
  }

  /** [←] → ← → (the MAX of a back-charge move). */
  chargeBackSuper(): boolean {
    return this.backAgo <= CHARGE.superBuffer && this.sequence([FORWARD, BACK, FORWARD], CHARGE.superBuffer, 4);
  }

  /** [↙] ↘ ↙ ↗ (the MAX of a down-charge move); the end can also be ↑. */
  chargeDownSuper(): boolean {
    return this.downAgo <= CHARGE.superBuffer && this.sequence([[3], [1], [9, 8]], CHARGE.superBuffer, 4);
  }

  /**
   * ↓ ↘ → (quarter-circle forward). Accepts skipping the ↘, which is hard on a keyboard.
   * The → must have been done in the last `recent` frames.
   */
  quarterCircleForward(recent = 8): boolean {
    const c = this.recentCodes();
    const forwardAt = c.lastIndexOf(6);
    if (forwardAt < 0 || c.length - 1 - forwardAt > recent) return false;
    for (let i = forwardAt - 1; i >= 0; i--) {
      if (c[i] === 2 || c[i] === 3) return true;
    }
    return false;
  }

  /**
   * → ↓ ↘ (the "shoryuken"): ends on ↘, without going back to → afterward (so a quarter-circle
   * forward done while walking doesn't become an uppercut). The ↘ must be recent.
   */
  dragonPunch(recent = 8): boolean {
    const c = this.recentCodes();
    const end = c.lastIndexOf(3);
    if (end < 0 || c.length - 1 - end > recent) return false;
    if (c.slice(end + 1).includes(6)) return false;
    let i = end - 1;
    while (i >= 0 && c[i] !== 2 && c[i] !== 1) i--;
    if (i < 0) return false;
    for (i--; i >= 0; i--) if (c[i] === 6) return true;
    return false;
  }

  /** ↓ ↙ ← (quarter-circle back). Accepts skipping the ↙. */
  quarterCircleBack(recent = 8): boolean {
    const c = this.recentCodes();
    const backAt = c.lastIndexOf(4);
    if (backAt < 0 || c.length - 1 - backAt > recent) return false;
    for (let i = backAt - 1; i >= 0; i--) {
      if (c[i] === 2 || c[i] === 1) return true;
    }
    return false;
  }
}
