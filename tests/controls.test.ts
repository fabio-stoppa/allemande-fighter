import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Controls, stickDirections } from '../src/core/controls.ts';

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
