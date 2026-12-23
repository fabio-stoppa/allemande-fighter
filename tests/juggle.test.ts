// Juggles: a falling fighter can be hit again by a special or a MAX, a limited number of times (JUGGLE).
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { FALL_BODY, JUGGLE, SUPER_CANCEL } from '../src/core/config.ts';
import type { Fighter } from '../src/core/fighter.ts';
import type { Match } from '../src/core/match.ts';
import { fightingMatch, placeClose, run, types } from './helpers.ts';

/** B knocked into the air in front of A, `y` above the floor going up at `vy`, from a hit that `juggle`s or not. */
function falling(juggle: boolean, y = 30, vy = 0): { match: Match; a: Fighter; b: Fighter } {
  const { match, a, b } = fightingMatch();
  placeClose(match, 30);
  b.knockDown(0, vy, juggle);
  b.y = y;
  return { match, a, b };
}

/** Lets `frames` go by and says whether B got hit. */
const hits = (match: Match, frames = 20) => types(run(match, frames)).includes('hit');

describe('juggles', () => {
  it('the uppercut hits a body falling from an air hit, and sends it up again', () => {
    const { match, a, b } = falling(true);
    a.startRising(1, match);
    assert.ok(hits(match));
    assert.equal(b.state, 'knockdown');
    assert.equal(b.juggleMoves, 1);
  });

  it('the rush and the MAX juggle too', () => {
    const rush = falling(true, 6, 4);
    rush.a.startRush(1, rush.match);
    assert.ok(hits(rush.match));
    const max = falling(true);
    max.a.startRising(1, max.match, true);
    assert.ok(hits(max.match, 70));
  });

  it('a normal attack goes through a falling body', () => {
    // at the height where the heavy punch connects with a standing body
    const { match, a } = falling(true, 40, 2);
    a.startAttack('hp', match);
    assert.ok(!hits(match));
  });

  it("the fall from a sweep or a throw can't be juggled", () => {
    const { match, a } = falling(false);
    a.startRising(1, match);
    assert.ok(!hits(match));
  });

  it('nothing hits once the body is on the floor', () => {
    const { match, a } = falling(true, 0);
    a.startRising(1, match);
    assert.ok(!hits(match));
  });

  it(`stops after ${JUGGLE.moves} moves in one fall`, () => {
    const { match, a, b } = falling(true);
    b.juggleMoves = JUGGLE.moves;
    a.startRising(1, match);
    assert.ok(!hits(match));
  });

  it('a juggle carries the combo on: the first hit of a new combo does more', () => {
    const fresh = fightingMatch();
    placeClose(fresh.match, 30);
    fresh.a.startRising(1, fresh.match);
    const first = run(fresh.match, 20).find(e => e.type === 'hit');
    const { match, a, b } = falling(true);
    match['combos'][b.side].moves = 3;
    a.startRising(1, match);
    const juggled = run(match, 20).find(e => e.type === 'hit');
    assert.ok(first?.type === 'hit' && juggled?.type === 'hit');
    assert.ok(juggled.damage < first.damage, `${juggled.damage} < ${first.damage}`);
  });
});

describe('the launch and the falling body', () => {
  it('the uppercut sends the body up high', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 30);
    a.startRising(1, match);
    let peak = 0;
    for (let i = 0; i < 40; i++) {
      run(match, 1);
      peak = Math.max(peak, b.y);
    }
    assert.ok(peak > 40, `flew to ${peak}`);
  });

  it('a flying body is hit on a taller box than one lying on the floor', () => {
    const { b } = falling(true, 30);
    const tall = (box: { y1: number; y2: number }) => box.y2 - box.y1;
    assert.equal(tall(b.hurtbox()), Math.round(b.def.height * FALL_BODY));
    b.y = 0;
    assert.equal(tall(b.hurtbox()), 20);
  });
});

/** past the hit's freeze and the cancel window */
const HITSTOP_AND_MORE = SUPER_CANCEL.window + 10;

describe('super cancel', () => {
  /** A with the meter full, its rush connecting on B. */
  function rushHit(meter = 100) {
    const { match, a, b, c1 } = fightingMatch();
    placeClose(match, 40);
    a.meter = meter;
    a.startRush(1, match);
    while (a.rushHits === 0) run(match, 1);
    return { match, a, b, c1 };
  }
  const MAX_RUSH = { special: true, right: true, hk: true };

  it('the MAX command turns a special that connected into the MAX', () => {
    const { match, a } = rushHit();
    assert.ok(a.superCancelable);
    run(match, 8, MAX_RUSH);
    assert.ok(a.maxSpecial);
    assert.equal(a.meter, 0);
  });

  it('an attack button tapped during the freeze still makes it the MAX', () => {
    const { match, a } = rushHit();
    run(match, 1, { right: true, hk: true });
    run(match, 6, { right: true, special: true });
    assert.ok(a.maxSpecial);
  });

  it('not without the full meter, nor once the window has passed', () => {
    const empty = rushHit(50);
    assert.ok(!empty.a.superCancelable);
    run(empty.match, 8, MAX_RUSH);
    assert.ok(!empty.a.maxSpecial);
    // the uppercut hits once: its window closes
    const late = fightingMatch();
    placeClose(late.match, 30);
    late.a.meter = 100;
    late.a.startRising(1, late.match);
    while (late.b.state !== 'knockdown') run(late.match, 1);
    assert.ok(late.a.superCancelable);
    run(late.match, HITSTOP_AND_MORE);
    assert.ok(!late.a.superCancelable);
  });

  it('uppercut → MAX uppercut juggles the launched body', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 30);
    a.meter = 100;
    a.startRising(1, match);
    while (b.state !== 'knockdown') run(match, 1);
    const events = run(match, 9, { special: true, down: true, hp: true });
    events.push(...run(match, 60));
    assert.ok(a.maxSpecial);
    assert.ok(types(events).includes('hit'));
    assert.equal(b.juggleMoves, 1);
  });
});
