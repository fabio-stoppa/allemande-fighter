import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { forwardTip, sheetFrame, shownPose, spinAngle } from '../src/core/animation.ts';
import { DEFAULT_SHEET, withDefaults } from '../src/core/config.ts';

// 6 fps = a new frame every 10 game frames
const sheet = withDefaults(
  { fps: 6, frames: { idle: 0, walk: [1, 2, 3, 2], punch: [8, 9], kick: 10, ko: [13, 14] } },
  DEFAULT_SHEET,
);
const frame = (...args: Parameters<typeof sheetFrame> extends [unknown, ...infer R] ? R : never) =>
  sheetFrame(sheet, ...args).frame;

describe('sheetFrame', () => {
  it('uses the fixed frame of a pose', () => {
    assert.equal(frame('idle', 0), 0);
    assert.equal(frame('kick', 99), 10);
  });

  it('loops the walk animation', () => {
    assert.deepEqual(
      [0, 10, 20, 30, 40, 50].map(t => frame('walk', t)),
      [1, 2, 3, 2, 1, 2],
    );
  });

  it('in a jump, the frame follows the jump phase, not the clock', () => {
    const jumpSheet = withDefaults({ frames: { idle: 0, jump: [11, 12, 13] } }, DEFAULT_SHEET);
    const jf = (progress: number) => sheetFrame(jumpSheet, 'jump', 99, progress).frame;
    assert.deepEqual([0, 0.2, 0.3, 0.5, 0.75, 0.85, 1].map(jf), [11, 11, 12, 12, 12, 13, 13]);
  });

  it('in an attack, shows the windup and then the hitting frame', () => {
    assert.equal(frame('punch', 0, 0), 8);
    assert.equal(frame('punch', 30, 0), 8);
    assert.equal(frame('punch', 2, 1), 9);
  });

  it('non-looping poses hold on the last frame', () => {
    assert.deepEqual(
      [0, 10, 200].map(t => frame('ko', t)),
      [13, 14, 14],
    );
  });

  it('a pose without a frame uses the idle one and flags it', () => {
    assert.deepEqual(sheetFrame(sheet, 'win', 0), { frame: 0, used: 'idle', missing: true, squash: false });
    assert.equal(sheetFrame(sheet, 'walk', 0).missing, false);
  });

  it('light/medium/heavy punch without their own frames use the "punch" ones', () => {
    assert.deepEqual(sheetFrame(sheet, 'hp', 2, 1), { frame: 9, used: 'punch', missing: false, squash: false });
    assert.equal(frame('lk', 0, 0), 10);
    const own = withDefaults({ frames: { idle: 0, punch: [8, 9], hp: [4, 5, 6] } }, DEFAULT_SHEET);
    assert.equal(sheetFrame(own, 'hp', 0, 1).frame, 6);
    assert.equal(sheetFrame(own, 'lp', 0, 1).frame, 9);
  });
});

describe('shownPose (the pre-fight intro)', () => {
  const has = (p: string) => p === 'intro';

  it('plays the intro while the round is announced, if the sheet draws one', () => {
    assert.equal(shownPose('idle', true, has), 'intro');
    assert.equal(
      shownPose('idle', true, () => false),
      'idle',
    );
  });

  it('keeps the real pose outside the intro or when not standing still', () => {
    assert.equal(shownPose('idle', false, has), 'idle');
    assert.equal(shownPose('walk', true, has), 'walk');
  });

  it('the intro plays once and holds its last frame', () => {
    const introSheet = withDefaults({ fps: 6, frames: { idle: 0, intro: [20, 21, 22] } }, DEFAULT_SHEET);
    assert.deepEqual(
      [0, 10, 20, 30, 90].map(t => sheetFrame(introSheet, 'intro', t).frame),
      [20, 21, 22, 22, 22],
    );
  });
});

describe('spinAngle', () => {
  it('has the limb in front during the front spin frame and behind during the back one', () => {
    const rushSheet = withDefaults({ frames: { idle: 0, rush: [5, 6, 7] } }, DEFAULT_SHEET);
    for (let t = 0; t < 40; t++) {
      const inFront = Math.cos(spinAngle(t)) > 0;
      assert.equal(sheetFrame(rushSheet, 'rush', t).frame, inFront ? 6 : 7, `t = ${t}`);
    }
  });
});

describe('forwardTip', () => {
  /** A w×h RGBA cell with the given pixels opaque. */
  const cell = (w: number, h: number, solid: [number, number][]) => {
    const px = new Uint8ClampedArray(w * h * 4);
    for (const [x, y] of solid) px[(y * w + x) * 4 + 3] = 255;
    return px;
  };

  it('finds the furthest-forward limb and its height', () => {
    // a body (columns 0-3) and an arm reaching to column 9 at rows 4-5
    const solid: [number, number][] = [];
    for (let x = 0; x < 4; x++) for (let y = 0; y < 20; y++) solid.push([x, y]);
    for (let x = 4; x < 10; x++) solid.push([x, 4], [x, 5]);
    const tip = forwardTip(cell(16, 20, solid), 16, 20);
    assert.deepEqual(tip, { x: 9, y: 4.5 });
  });

  it('ignores a stray speck in front of the figure', () => {
    const solid: [number, number][] = [[15, 2]];
    for (let y = 0; y < 20; y++) solid.push([3, y]);
    assert.equal(forwardTip(cell(16, 20, solid), 16, 20)?.x, 3);
  });

  it('is null for an empty cell', () => {
    assert.equal(forwardTip(cell(8, 8, []), 8, 8), null);
  });
});
