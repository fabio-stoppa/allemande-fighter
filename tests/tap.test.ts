import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { gesture, inRect, meterAt, pickerAt, rowAt, segmentAt } from '../src/core/tap.ts';

describe('touches on the menus', () => {
  const box = { x: 100, y: 50, w: 200, h: 80 };

  it('inRect takes a margin around the rectangle', () => {
    assert.equal(inRect({ x: 100, y: 50 }, box), true);
    assert.equal(inRect({ x: 95, y: 50 }, box), false);
    assert.equal(inRect({ x: 95, y: 50 }, box, 6), true);
  });

  it('rowAt finds the nearest row inside the panel', () => {
    const rows = [60, 80, 118];
    assert.equal(rowAt({ x: 110, y: 62 }, box, rows, 20), 0);
    assert.equal(rowAt({ x: 290, y: 72 }, box, rows, 20), 1);
    assert.equal(rowAt({ x: 110, y: 125 }, box, rows, 20), 2);
    assert.equal(rowAt({ x: 110, y: 99 }, box, rows, 20), -1); // the gap above the last row
    assert.equal(rowAt({ x: 90, y: 62 }, box, rows, 20), -1);
  });

  it('segmentAt picks the segment touched', () => {
    assert.equal(segmentAt(210, 200, 90, 3), 0);
    assert.equal(segmentAt(245, 200, 90, 3), 1);
    assert.equal(segmentAt(300, 200, 90, 3), 2);
    assert.equal(segmentAt(150, 200, 90, 3), null);
  });

  it('pickerAt steps to the side touched and stops at the ends', () => {
    assert.equal(pickerAt(210, 200, 90, 1, 3), 0);
    assert.equal(pickerAt(280, 200, 90, 1, 3), 2);
    assert.equal(pickerAt(280, 200, 90, 2, 3), 2);
    assert.equal(pickerAt(150, 200, 90, 1, 3), null);
  });

  it('meterAt goes from 0, left of the first block, to full', () => {
    assert.equal(meterAt(197, 200, 100, 10), 0);
    assert.equal(meterAt(205, 200, 100, 10), 1);
    assert.equal(meterAt(320, 200, 100, 10), 10);
    assert.equal(meterAt(150, 200, 100, 10), null);
  });

  it('gesture tells taps, sideways swipes and anything else apart', () => {
    assert.equal(gesture(3, -4), 'tap');
    assert.equal(gesture(-60, 10), 'next');
    assert.equal(gesture(60, 10), 'previous');
    assert.equal(gesture(20, 0), null);
    assert.equal(gesture(50, 60), null);
  });
});
