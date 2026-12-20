import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stickDirections } from '../src/core/controls.ts';

const dirs = (x: number, y: number) =>
  Object.entries(stickDirections(x, y))
    .filter(([, v]) => v)
    .map(([k]) => k)
    .sort();

test('analógico solto (dentro da zona morta) não aperta nada', () => {
  assert.deepEqual(dirs(0, 0), []);
  assert.deepEqual(dirs(0.2, -0.25), []);
});

test('analógico dá as quatro direções retas', () => {
  assert.deepEqual(dirs(1, 0), ['right']);
  assert.deepEqual(dirs(-1, 0), ['left']);
  assert.deepEqual(dirs(0, -1), ['up']);
  assert.deepEqual(dirs(0, 1), ['down']);
  // um pouco torto ainda é reto
  assert.deepEqual(dirs(0.95, 0.3), ['right']);
});

test('analógico dá as diagonais (para ↓ ↘ → e ↙ de defesa)', () => {
  assert.deepEqual(dirs(0.7, 0.7), ['down', 'right']);
  assert.deepEqual(dirs(-0.7, 0.7), ['down', 'left']);
  assert.deepEqual(dirs(-0.7, -0.7), ['left', 'up']);
  assert.deepEqual(dirs(0.7, -0.7), ['right', 'up']);
});
