// FPS counter: average over a window, worst frame gap, and reset.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { FPS_WINDOW, FpsMeter } from '../src/core/fps.ts';

/** Feeds frames spaced by `gap` ms, starting at `from`; returns the last timestamp. */
function feed(m: FpsMeter, count: number, gap: number, from = 0): number {
  let t = from;
  for (let i = 0; i < count; i++) m.tick((t += gap));
  return t;
}

describe('FpsMeter', () => {
  it('shows nothing until the first window ends', () => {
    const m = new FpsMeter();
    feed(m, 10, 1000 / 60);
    assert.equal(m.fps, 0);
  });

  it('measures a steady 60 fps', () => {
    const m = new FpsMeter();
    feed(m, Math.ceil(FPS_WINDOW / (1000 / 60)) + 2, 1000 / 60);
    assert.ok(Math.abs(m.fps - 60) < 0.5, `fps ${m.fps}`);
    assert.ok(Math.abs(m.worstMs - 1000 / 60) < 0.01);
  });

  it('reports the longest gap of the window, then starts over', () => {
    const m = new FpsMeter();
    let t = feed(m, 10, 16);
    m.tick((t += 80)); // one stutter
    t = feed(m, 40, 16, t);
    assert.equal(m.worstMs, 80);
    feed(m, 40, 16, t);
    assert.equal(m.worstMs, 16);
  });

  it('reset forgets the old timing', () => {
    const m = new FpsMeter();
    const t = feed(m, 40, 16);
    m.reset();
    assert.equal(m.fps, 0);
    m.tick(t + 5000); // a long pause while hidden must not count as a gap
    feed(m, 40, 16, t + 5000);
    assert.equal(m.worstMs, 16);
  });
});
