import type { Button, ButtonState } from './types.ts';

/** Analog stick: below this counts as released. */
const DEADZONE = 0.4;

/** A direction as an eighth of a turn, clockwise from the right: 0 = right, 2 = down, 4 = left, 6 = up. */
export type Sector = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export function sectorButtons(s: Sector): ButtonState {
  return { right: s === 7 || s === 0 || s === 1, down: s >= 1 && s <= 3, left: s >= 3 && s <= 5, up: s >= 5 && s <= 7 };
}

/** The analog stick in 8 directions (45° sectors), so diagonals come out easily. */
export function stickDirections(x: number, y: number): ButtonState {
  if (Math.hypot(x, y) < DEADZONE) return {};
  const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4)); // -4..4
  return sectorButtons((((sector % 8) + 8) % 8) as Sector);
}

/** On-screen arrow pad (CSS px): how far the thumb moves before it counts, and before the pad follows it. */
export const TOUCH_DEAD = 14;
export const TOUCH_REACH = 40;
/** Degrees above the horizontal where walking becomes a diagonal jump, and that becomes a straight jump. */
const TOUCH_UP_DIAGONAL = 35;
const TOUCH_UP = 67.5;

/**
 * The arrow pad's direction for a thumb `dx`, `dy` px from its center (null: neutral). Walking takes more of
 * the upper half than on a gamepad, so a tilted thumb doesn't jump; the lower half keeps even 45° sectors,
 * for ↓ ↘ →.
 */
export function touchSector(dx: number, dy: number): Sector | null {
  if (Math.hypot(dx, dy) < TOUCH_DEAD) return null;
  // angle from the horizontal, on whichever side: 90 = straight up or down
  const angle = (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI;
  const left = dx < 0;
  if (dy < 0) {
    if (angle >= TOUCH_UP) return 6;
    if (angle >= TOUCH_UP_DIAGONAL) return left ? 5 : 7;
  } else {
    if (angle >= 67.5) return 2;
    if (angle >= 22.5) return left ? 3 : 1;
  }
  return left ? 4 : 0;
}

/** Where the pad's center goes: dragged along so the thumb is never more than TOUCH_REACH px from it. */
export function followThumb(cx: number, cy: number, x: number, y: number): [number, number] {
  const len = Math.hypot(x - cx, y - cy);
  if (len <= TOUCH_REACH) return [cx, cy];
  const k = 1 - TOUCH_REACH / len;
  return [cx + (x - cx) * k, cy + (y - cy) * k];
}

/** Which kind of gamepad: changes the button names shown on screen (the buttons do the same everywhere). */
export type PadFamily = 'xbox' | 'playstation' | 'nintendo';

/** Buttons the help texts name, by their place on the standard layout. */
export type PadButton = 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt' | 'back' | 'start' | 'rs';

/**
 * Printed names per family. The standard layout is positional: `a` is always the bottom face button,
 * so on Nintendo pads it's the one printed B (and `b`, on the right, is A).
 * ✕ ○ □ △ are drawn as shapes by drawRichText.
 */
export const PAD_LABELS: Record<PadFamily, Record<PadButton, string>> = {
  xbox: {
    a: 'A',
    b: 'B',
    x: 'X',
    y: 'Y',
    lb: 'LB',
    rb: 'RB',
    lt: 'LT',
    rt: 'RT',
    back: 'BACK',
    start: 'START',
    rs: 'R3',
  },
  playstation: {
    a: '✕',
    b: '○',
    x: '□',
    y: '△',
    lb: 'L1',
    rb: 'R1',
    lt: 'L2',
    rt: 'R2',
    back: 'SHARE',
    start: 'OPTIONS',
    rs: 'R3',
  },
  nintendo: { a: 'B', b: 'A', x: 'Y', y: 'X', lb: 'L', rb: 'R', lt: 'ZL', rt: 'ZR', back: '-', start: '+', rs: 'R3' },
};

/**
 * The family from Gamepad.id, which carries the name and the USB vendor (Chrome: "... Vendor: 054c ...",
 * Firefox: "054c-0ce6-..."). Sony is 054c, Nintendo 057e; anything else gets the Xbox names, the common layout.
 */
export function padFamily(id: string): PadFamily {
  const s = id.toLowerCase();
  if (/054c|playstation|dualshock|dualsense/.test(s)) return 'playstation';
  if (/057e|nintendo|pro controller|joy-con/.test(s)) return 'nintendo';
  return 'xbox';
}

/** A player's button state, human or CPU. */
export class Controls {
  held: ButtonState = {};
  prev: ButtonState = {};

  /** Called once per frame with the buttons pressed now. */
  set(next: ButtonState): void {
    this.prev = this.held;
    this.held = next;
  }

  /** True only on the frame the button was pressed. */
  pressed(button: Button): boolean {
    return !!this.held[button] && !this.prev[button];
  }

  /** Was any of these buttons pressed this frame? */
  pressedAny(buttons: readonly Button[]): boolean {
    return buttons.some(b => this.pressed(b));
  }
}
