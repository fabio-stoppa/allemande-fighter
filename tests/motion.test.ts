import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { directionFrom, MotionBuffer, type Direction } from '../src/core/motion.ts';

describe('directionFrom', () => {
  it('converts buttons into a direction relative to someone facing right', () => {
    assert.equal(directionFrom({}, 1), 5);
    assert.equal(directionFrom({ right: true }, 1), 6);
    assert.equal(directionFrom({ left: true }, 1), 4);
    assert.equal(directionFrom({ down: true, right: true }, 1), 3);
    assert.equal(directionFrom({ up: true }, 1), 8);
  });

  it('swaps forward and back when the fighter faces left', () => {
    assert.equal(directionFrom({ left: true }, -1), 6);
    assert.equal(directionFrom({ down: true, left: true }, -1), 3);
    assert.equal(directionFrom({ right: true }, -1), 4);
  });

  it('left and right together cancel out', () => {
    assert.equal(directionFrom({ left: true, right: true }, 1), 5);
  });
});

function buffer(...codes: Direction[]): MotionBuffer {
  const b = new MotionBuffer();
  codes.forEach(c => b.push(c));
  return b;
}

describe('quarter-circle forward (↓ ↘ →)', () => {
  it('recognizes the full command', () => {
    assert.ok(buffer(5, 2, 2, 3, 6).quarterCircleForward());
  });

  it('accepts skipping the diagonal (↓ →)', () => {
    assert.ok(buffer(2, 2, 5, 6).quarterCircleForward());
  });

  it('does not accept just going forward', () => {
    assert.ok(!buffer(5, 6, 6, 6).quarterCircleForward());
  });

  it('does not accept the wrong order (→ ↓)', () => {
    assert.ok(!buffer(6, 5, 2).quarterCircleForward());
  });

  it('expires if the → was long ago', () => {
    assert.ok(!buffer(2, 3, 6, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5).quarterCircleForward());
  });

  it('forgets old commands after clear()', () => {
    const b = buffer(2, 3, 6);
    b.clear();
    assert.ok(!b.quarterCircleForward());
  });
});
