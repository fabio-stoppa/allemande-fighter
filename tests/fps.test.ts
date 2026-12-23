// FPS counter: average over a window, worst frame gap, and reset.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { drawsInSoftware, FPS_WINDOW, FpsMeter, SlowWatch, WindowAverage } from '../src/core/fps.ts';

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

describe('WindowAverage', () => {
  it('averages each window and keeps the last one', () => {
    const a = new WindowAverage();
    a.add(0, 2);
    a.add(100, 4);
    assert.equal(a.value, 0);
    a.add(FPS_WINDOW, 6);
    assert.equal(a.value, 4);
    a.add(FPS_WINDOW + 10, 1);
    assert.equal(a.value, 4);
    a.reset();
    assert.equal(a.value, 0);
  });
});

describe('SlowWatch', () => {
  it('turns on only after the frame rate stays low long enough, and stays on', () => {
    const w = new SlowWatch(45, 3000);
    w.add(0, 0); // no reading yet
    w.add(0, 30);
    w.add(2000, 30);
    assert.equal(w.slow, false);
    w.add(2500, 60); // recovered: starts over
    w.add(3000, 30);
    w.add(5900, 30);
    assert.equal(w.slow, false);
    w.add(6000, 30);
    assert.equal(w.slow, true);
    w.add(7000, 60);
    assert.equal(w.slow, true);
  });

  it('forgets a low stretch on reset', () => {
    const w = new SlowWatch(45, 3000);
    w.add(0, 30);
    w.reset();
    w.add(2000, 30);
    w.add(4000, 30);
    assert.equal(w.slow, false);
  });
});

describe('drawsInSoftware', () => {
  it('tells a graphics card from drawing on the CPU', () => {
    assert.equal(drawsInSoftware('ANGLE (Intel, Mesa Intel(R) Graphics (RPL-P), OpenGL ES 3.2)'), false);
    assert.equal(drawsInSoftware('ANGLE (NVIDIA, Vulkan 1.4 (NVIDIA GeForce RTX 3050 Laptop GPU), NVIDIA)'), false);
    assert.equal(
      drawsInSoftware('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'),
      true,
    );
    assert.equal(drawsInSoftware('llvmpipe (LLVM 17.0.6, 256 bits)'), true);
    assert.equal(drawsInSoftware(null), true); // no WebGL without the software fallback
  });
});
