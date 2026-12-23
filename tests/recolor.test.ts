import assert from 'node:assert/strict';
import { test } from 'vitest';
import { recolorPixels } from '../src/engine/recolor.ts';

const recolored = (...rgba: number[]): number[] => {
  const px = new Uint8ClampedArray(rgba);
  recolorPixels(px);
  return [...px];
};

test('the second color turns red to blue and green to red', () => {
  assert.deepEqual(recolored(200, 0, 0, 255), [0, 0, 200, 255]);
  assert.deepEqual(recolored(0, 200, 0, 255), [200, 0, 0, 255]);
});

test('the second color keeps grays, see-through pixels and skin', () => {
  assert.deepEqual(recolored(128, 128, 128, 255), [128, 128, 128, 255]);
  assert.deepEqual(recolored(200, 0, 0, 0), [200, 0, 0, 0]);
  assert.deepEqual(recolored(224, 172, 140, 255), [224, 172, 140, 255]);
});
