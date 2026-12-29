import assert from 'node:assert/strict';
import { test } from 'vitest';
import { sheetStep } from '../src/engine/sheets.ts';

test('a sheet copy is the next 1/8 step up, never bigger than the sheet', () => {
  assert.equal(sheetStep(0.7), 0.75);
  assert.equal(sheetStep(0.76), 0.875);
  assert.equal(sheetStep(1.3), 1);
});

test('taking the hit zoom back out lands on the same copy, even right on a step', () => {
  for (let i = 1; i <= 8; i++) {
    for (let k = 0; k <= 1.5; k += 0.01) {
      const zoom = 1 + 0.045 * k;
      assert.equal(sheetStep(((i / 8) * zoom) / zoom), i / 8);
    }
  }
});
