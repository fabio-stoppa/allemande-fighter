// Fighter getters the renderer relies on: attack and jump progress, spin frames.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { hasSpinFrames } from '../src/core/animation.ts';
import { fightingMatch, placeClose, run } from './helpers.ts';

describe('attackProgress (windup vs active, picks the sprite frame)', () => {
  it('a normal attack is 0 during startup and 1 once active', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { hp: true });
    assert.equal(a.state, 'attack');
    assert.equal(a.attackProgress, 0);
    run(match, a.attack!.startup + 1);
    assert.equal(a.attackProgress, 1);
  });

  it('the projectile special switches to 1 at its startup', () => {
    const { match, a } = fightingMatch();
    a.startSpecial();
    assert.equal(a.attackProgress, 0);
    run(match, a.def.special.startup + 1);
    assert.equal(a.attackProgress, 1);
  });

  it('the uppercut goes 0 (ground) → 0.5 (rising) → 1 (falling)', () => {
    const { match, a } = fightingMatch();
    a.startRising(1, match);
    assert.equal(a.attackProgress, 0);
    run(match, a.def.rising.startup + 2);
    assert.equal(a.attackProgress, 0.5);
    let guard = 200;
    while (a.vy > 0 && guard--) run(match, 1);
    assert.equal(a.attackProgress, 1);
  });

  it('the spinning rush is 1 only while advancing', () => {
    const { match, a } = fightingMatch();
    a.startRush(1, match);
    assert.equal(a.attackProgress, 0);
    run(match, a.def.rush.startup + 2);
    assert.equal(a.rushing, true);
    assert.equal(a.attackProgress, 1);
  });

  it('a throw is 1 only if it grabbed', () => {
    const { match, a } = fightingMatch();
    placeClose(match, 200); // too far: whiffs
    run(match, 1, { lp: true, lk: true });
    assert.equal(a.state, 'throw');
    assert.equal(a.attackProgress, 0);
  });

  it('is 1 when not attacking at all', () => {
    const { a } = fightingMatch();
    assert.equal(a.attackProgress, 1);
  });
});

describe('jumpProgress', () => {
  it('is 0 on the ground and rises toward 1 over the jump', () => {
    const { match, a } = fightingMatch();
    assert.equal(a.jumpProgress, 0);
    const seen: number[] = [];
    for (let i = 0; i < 80; i++) {
      run(match, 1, i === 0 ? { up: true } : {});
      if (a.airborne) seen.push(a.jumpProgress);
    }
    assert.ok(seen.length > 5, 'should have been airborne');
    assert.ok(seen.every(p => p >= 0 && p <= 1));
    assert.ok(seen[seen.length - 1] > seen[0], 'progress should increase');
  });
});

describe('hasSpinFrames', () => {
  it('needs at least 3 rush frames', () => {
    const sheet = (rush: number | number[] | undefined) => ({
      cols: 1,
      rows: 1,
      fps: 8,
      feet: 0,
      breath: 0.74,
      frames: rush === undefined ? {} : { rush },
    });
    assert.equal(hasSpinFrames(undefined), false);
    assert.equal(hasSpinFrames(sheet(undefined)), false);
    assert.equal(hasSpinFrames(sheet(5)), false);
    assert.equal(hasSpinFrames(sheet([1, 2])), false);
    assert.equal(hasSpinFrames(sheet([1, 2, 3])), true);
  });
});
