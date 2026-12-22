import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { JUMP_LANDING, METER, PARRY } from '../src/core/config.ts';
import type { Match, MatchEvent } from '../src/core/match.ts';
import type { ButtonState } from '../src/core/types.ts';
import { fightingMatch, placeClose, run, types } from './helpers.ts';

/** B (on the right, facing left) taps forward (←) on `tapFrame`, holding `hold` the whole time, while A attacks on frame 0. */
function attackAndTap(
  match: Match,
  attack: ButtonState,
  tapFrame: number | number[],
  hold: ButtonState = {},
  frames = 30,
) {
  const taps = Array.isArray(tapFrame) ? tapFrame : [tapFrame];
  const events: MatchEvent[] = [];
  for (let i = 0; i < frames; i++) {
    const p1 = i === 0 ? attack : attack.down ? { down: true } : {};
    const p2 = taps.includes(i) ? { ...hold, left: true } : hold;
    events.push(...run(match, 1, p1, p2));
  }
  return events;
}

/** Runs until an event of `type` shows up (at most `limit` frames). */
function until(match: Match, type: MatchEvent['type'], p1: ButtonState = {}, p2: ButtonState = {}, limit = 40) {
  for (let i = 0; i < limit; i++) if (types(run(match, 1, p1, p2)).includes(type)) return true;
  return false;
}

describe('parry', () => {
  it('a forward tap just before a mid hit parries it: no damage, no chip, meter for the defender', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    const events = attackAndTap(match, { mp: true }, 2);
    assert.ok(types(events).includes('parry'));
    assert.ok(!types(events).includes('hit') && !types(events).includes('block'));
    assert.equal(b.hp, 100);
    assert.equal(b.meter, 7 * METER.parry);
    assert.equal(a.meter, 0);
  });

  it('a tap too early lets the window run out: the hit lands in full', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    // the heavy kick takes 11 frames to come out: a tap on frame 0 has closed by then
    const events = attackAndTap(match, { hk: true }, 0);
    assert.ok(!types(events).includes('parry'));
    assert.equal(b.hp, 100 - 14);
  });

  it('the same heavy kick, tapped on time, is parried', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    const events = attackAndTap(match, { hk: true }, 8);
    assert.ok(types(events).includes('parry'));
    assert.equal(b.hp, 100);
  });

  it("mashing doesn't work: a second tap during the lockout doesn't open a new window", () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    const events = attackAndTap(match, { hk: true }, [0, 8]);
    assert.ok(!types(events).includes('parry'));
    assert.equal(b.hp, 100 - 14);
  });

  it('a low attack needs ↘: a standing → tap is hit', () => {
    const standing = fightingMatch();
    placeClose(standing.match);
    attackAndTap(standing.match, { down: true, lk: true }, 1);
    assert.equal(standing.b.hp, 100 - 4);

    const low = fightingMatch();
    placeClose(low.match);
    const events = attackAndTap(low.match, { down: true, lk: true }, 1, { down: true });
    assert.ok(types(events).includes('parry'));
    assert.equal(low.b.hp, 100);
  });

  it('heights mirror blocking: high needs a standing tap, mid takes either', () => {
    const { a, b } = fightingMatch();
    b.parryWindow = 3;
    b.parryLow = true;
    assert.ok(!b.isParrying(a.x, 'overhead'));
    assert.ok(b.isParrying(a.x, 'low'));
    assert.ok(b.isParrying(a.x, 'mid'));
    b.parryLow = false;
    assert.ok(b.isParrying(a.x, 'overhead'));
    assert.ok(!b.isParrying(a.x, 'low'));
  });

  it("doesn't parry from behind, in the air or while stuck landing", () => {
    const { a, b } = fightingMatch();
    b.parryWindow = 3;
    assert.ok(!b.isParrying(b.x + 50), 'attacker behind');
    b.y = 10;
    assert.ok(!b.isParrying(a.x), 'in the air');
    b.y = 0;
    b.landLag = 2;
    assert.ok(!b.isParrying(a.x), 'landing');
  });

  it('a parry clears the lockout: the next tap opens a window right away', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    assert.ok(types(attackAndTap(match, { mp: true }, 2, {}, 8)).includes('parry'));
    assert.equal(b.parryLock, 0);
    while (match.hitstop > 0) run(match, 1);
    run(match, 1, {}, { left: true });
    assert.equal(b.parryWindow, PARRY.window);
  });

  it('the parried attacker stays stuck: the defender punishes; after a block, the attacker recovers first', () => {
    const parried = fightingMatch();
    placeClose(parried.match);
    assert.ok(types(attackAndTap(parried.match, { mp: true }, 2, {}, 8)).includes('parry'));
    assert.equal(parried.a.attack?.recovery, 9 + PARRY.stagger);
    while (parried.match.hitstop > 0) run(parried.match, 1);
    const punish = run(parried.match, 1, {}, { mp: true }).concat(run(parried.match, 12));
    assert.ok(types(punish).includes('hit'));
    assert.ok(parried.a.hp < 100);

    const blocked = fightingMatch();
    placeClose(blocked.match);
    run(blocked.match, 1, { mp: true }, { right: true });
    assert.ok(until(blocked.match, 'block', {}, { right: true }));
    while (blocked.b.state === 'block') run(blocked.match, 1, {}, { right: true });
    assert.ok(blocked.a.canAct, 'the attacker is free by the time the guard drops');
  });

  it('a stagger in the air is paid on landing', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { up: true });
    while (!a.airborne) run(match, 1);
    a.staggered(PARRY.stagger);
    while (a.airborne) run(match, 1);
    assert.equal(a.landLag, JUMP_LANDING + PARRY.stagger);
    assert.equal(a.stagger, 0);
  });

  it('getting hit drops a pending stagger', () => {
    const { a } = fightingMatch();
    a.stagger = 6;
    a.setState('hit');
    assert.equal(a.stagger, 0);
  });

  it('what can be parried: normals and the plain uppercut, not the rush or any MAX', () => {
    const { a } = fightingMatch();
    a.state = 'attack';
    assert.ok(a.parryableHit);
    a.state = 'special';
    a.specialKind = 'rising';
    assert.ok(a.parryableHit);
    a.maxSpecial = true;
    assert.ok(!a.parryableHit);
    a.maxSpecial = false;
    a.specialKind = 'rush';
    assert.ok(!a.parryableHit);
  });

  it('parries the plain shot without staggering its owner, but not the MAX one', () => {
    for (const max of [false, true]) {
      const { match, a, b } = fightingMatch();
      placeClose(match, 140);
      a.maxSpecial = max;
      match.spawnProjectile(a);
      const events: MatchEvent[] = [];
      for (let i = 0; i < 60 && !match.projectiles.every(p => p.dead); i++) {
        b.parryWindow = 5;
        events.push(...match.step());
      }
      assert.equal(types(events).includes('parry'), !max, `max ${max}`);
      assert.equal(a.stagger, 0);
      if (!max) assert.equal(b.hp, 100);
      else assert.ok(b.hp < 100);
    }
  });

  it('a throw beats a parry', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    b.parryWindow = PARRY.window;
    run(match, 1, { lp: true, lk: true });
    assert.ok(until(match, 'throw'));
    assert.equal(b.state, 'thrown');
  });
});

describe('parry window length', () => {
  it("is the match's: widened, a tap far too early still parries", () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    match.parryWindow = 30;
    const events = attackAndTap(match, { hk: true }, 0);
    assert.ok(types(events).includes('parry'));
    assert.equal(b.hp, 100);
  });
});
