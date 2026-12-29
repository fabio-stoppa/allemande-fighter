import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { ShoutTimer } from '../src/core/shouts.ts';

describe('ShoutTimer', () => {
  it('shouts on most attacks thrown on their own, always on heavy ones', () => {
    assert.equal(new ShoutTimer().next('light', 4, 0, 0.7), 'voiceLight');
    assert.equal(new ShoutTimer().next('light', 4, 0, 0.8), null);
    assert.equal(new ShoutTimer().next('medium', 9, 0, 0.85), 'voiceMedium');
    assert.equal(new ShoutTimer().next('heavy', 14, 0, 0.99), 'voiceHeavy');
  });

  it('never talks over its own last shout', () => {
    const s = new ShoutTimer();
    assert.equal(s.next('rush', 0, 0, 0), 'voiceRush');
    assert.equal(s.next('heavy', 14, 20, 0), null);
    assert.equal(s.next('heavy', 14, 40, 0), 'voiceHeavy');
  });

  it('shouts less and less in a flurry, and recovers after a rest', () => {
    const s = new ShoutTimer();
    // quiet jabs: only the moves count
    for (let t = 0; t < 100; t += 20) s.next('light', 4, t, 1);
    assert.equal(s.next('light', 4, 100, 0.4), null);
    assert.equal(s.next('light', 4, 500, 0.7), 'voiceLight');
  });

  it('a hit interrupts an attack shout, but a combo is not a shout per hit', () => {
    const s = new ShoutTimer();
    s.next('heavy', 14, 0, 0);
    assert.equal(s.next('hit', 14, 5, 0), 'voiceHit');
    assert.equal(s.next('hit', 14, 20, 0), null);
    assert.equal(s.next('hit', 14, 50, 0.99), null);
    assert.equal(s.next('hit', 14, 50, 0), 'voiceHit');
  });

  it('always shouts on specials and the K.O.', () => {
    const s = new ShoutTimer();
    s.next('hit', 14, 0, 0);
    assert.equal(s.next('projectile', 0, 1, 1), 'voiceProjectile');
    assert.equal(s.next('rising', 0, 1, 1), 'voiceRising');
    assert.equal(s.next('ko', 0, 2, 1), 'voiceKo');
  });
});
