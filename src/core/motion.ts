// Special-move commands (e.g. ↓ ↘ → + PUNCH).
// Directions in "numpad" notation, always relative to someone facing right:
//   7 8 9      ↖ ↑ ↗
//   4 5 6  =   ← · →     (6 = forward, 4 = back)
//   1 2 3      ↙ ↓ ↘
import type { ButtonState } from './types.ts';

export type Direction = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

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

  constructor(size = 24) {
    this.size = size;
  }

  push(direction: Direction): void {
    this.codes.push(direction);
    if (this.codes.length > this.size) this.codes.shift();
  }

  clear(): void {
    this.codes = [];
  }

  /**
   * ↓ ↘ → (quarter-circle forward). Accepts skipping the ↘, which is hard on a keyboard.
   * The → must have been done in the last `recent` frames.
   */
  quarterCircleForward(recent = 8): boolean {
    const c = this.codes;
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
    const c = this.codes;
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
    const c = this.codes;
    const backAt = c.lastIndexOf(4);
    if (backAt < 0 || c.length - 1 - backAt > recent) return false;
    for (let i = backAt - 1; i >= 0; i--) {
      if (c[i] === 2 || c[i] === 1) return true;
    }
    return false;
  }
}
