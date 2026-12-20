import type { Button, ButtonState } from './types.ts';

/** Analog stick: below this counts as released. */
const DEADZONE = 0.4;

/** The analog stick in 8 directions (45° sectors), so diagonals come out easily. */
export function stickDirections(x: number, y: number): ButtonState {
  if (Math.hypot(x, y) < DEADZONE) return {};
  const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4)); // -4..4, 0 = right, 2 = down
  const s = ((sector % 8) + 8) % 8;
  return { right: s === 7 || s === 0 || s === 1, down: s >= 1 && s <= 3, left: s >= 3 && s <= 5, up: s >= 5 && s <= 7 };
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
