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
