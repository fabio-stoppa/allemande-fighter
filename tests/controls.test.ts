import assert from 'node:assert/strict';
import { describe, it, test } from 'vitest';
import {
  Controls,
  PAD_LABELS,
  padFamily,
  stickDirections,
  followThumb,
  sectorButtons,
  TOUCH_DEAD,
  TOUCH_REACH,
  touchSector,
} from '../src/core/controls.ts';

const dirs = (x: number, y: number) =>
  Object.entries(stickDirections(x, y))
    .filter(([, v]) => v)
    .map(([k]) => k)
    .sort();

test('released stick (inside the dead zone) presses nothing', () => {
  assert.deepEqual(dirs(0, 0), []);
  assert.deepEqual(dirs(0.2, -0.25), []);
});

test('stick gives the four straight directions', () => {
  assert.deepEqual(dirs(1, 0), ['right']);
  assert.deepEqual(dirs(-1, 0), ['left']);
  assert.deepEqual(dirs(0, -1), ['up']);
  assert.deepEqual(dirs(0, 1), ['down']);
  // slightly off-axis is still straight
  assert.deepEqual(dirs(0.95, 0.3), ['right']);
});

test('stick gives the diagonals (for ↓ ↘ → and ↙ blocking)', () => {
  assert.deepEqual(dirs(0.7, 0.7), ['down', 'right']);
  assert.deepEqual(dirs(-0.7, 0.7), ['down', 'left']);
  assert.deepEqual(dirs(-0.7, -0.7), ['left', 'up']);
  assert.deepEqual(dirs(0.7, -0.7), ['right', 'up']);
});

test('Controls: pressed is true only on the first frame, pressedAny checks a list', () => {
  const c = new Controls();
  c.set({ lp: true });
  assert.equal(c.pressed('lp'), true);
  assert.equal(c.pressedAny(['hp', 'lp']), true);
  c.set({ lp: true });
  assert.equal(c.pressed('lp'), false, 'held, not pressed again');
  assert.equal(c.pressedAny(['lp', 'hp']), false);
});

test('gamepad family comes from the name or the USB vendor in Gamepad.id', () => {
  assert.equal(padFamily('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'), 'playstation');
  assert.equal(padFamily('054c-09cc-Wireless Controller'), 'playstation');
  assert.equal(padFamily('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)'), 'nintendo');
  assert.equal(padFamily('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)'), 'xbox');
  assert.equal(padFamily('8BitDo generic pad'), 'xbox');
});

test('Nintendo names follow the positions: the bottom button is printed B', () => {
  assert.equal(PAD_LABELS.nintendo.a, 'B');
  assert.equal(PAD_LABELS.nintendo.b, 'A');
  assert.equal(PAD_LABELS.playstation.a, '✕');
});

describe('touch arrow pad', () => {
  /** The sector for a thumb 30 px away, `deg` clockwise from the right (as on screen: 90 = down). */
  const at = (deg: number) => touchSector(30 * Math.cos((deg * Math.PI) / 180), 30 * Math.sin((deg * Math.PI) / 180));

  it('gives the eight directions, clockwise from the right', () => {
    assert.deepEqual([0, 45, 90, 135, 180, 225, 270, 315].map(at), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(sectorButtons(3), { right: false, down: true, left: true, up: false });
  });

  it('stays neutral until the thumb moves a little', () => {
    assert.equal(touchSector(0, 0), null);
    assert.equal(touchSector(TOUCH_DEAD - 1, 0), null);
    assert.equal(touchSector(TOUCH_DEAD, 0), 0);
  });

  it('keeps walking with the thumb tilted up, on both sides', () => {
    assert.equal(at(-30), 0);
    assert.equal(at(-150), 4);
    assert.equal(at(-40), 7);
    assert.equal(at(-140), 5);
    // downward, the diagonal comes as early as on a gamepad
    assert.equal(at(30), 1);
    assert.equal(at(150), 3);
  });

  it('follows the thumb past its reach, so turning around is a short slide', () => {
    assert.deepEqual(followThumb(100, 100, 100 + TOUCH_REACH, 100), [100, 100]);
    const [cx, cy] = followThumb(100, 100, 300, 100);
    assert.deepEqual([cx, cy], [300 - TOUCH_REACH, 100]);
    assert.equal(touchSector(300 - TOUCH_REACH - TOUCH_DEAD - cx, 0), 4);
  });
});
