// Cancels (light/medium normal → special), combo damage scaling, dash and backdash, throw break,
// punish counter.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CANCEL, DASH, PUNISH, STUN_DECAY, THROW, THROW_TECH, comboScale, stunDecay } from '../src/core/config.ts';
import { MotionBuffer, type Direction } from '../src/core/motion.ts';
import type { Match, MatchEvent } from '../src/core/match.ts';
import type { ButtonState } from '../src/core/types.ts';
import { fightingMatch, placeClose, run, types } from './helpers.ts';

/** P1 (facing right) rolls ↓ ↘ → and presses `button` with the → (one frame each). */
function fireball(match: Match, button: keyof ButtonState = 'mp'): MatchEvent[] {
  return run(match, 1, { down: true })
    .concat(run(match, 1, { down: true, right: true }))
    .concat(run(match, 1, { right: true, [button]: true }));
}

/** Runs until P1's attack connects (hit or block); returns the events. */
function untilContact(match: Match, p2: ButtonState = {}): MatchEvent[] {
  const [a] = match.fighters;
  const events: MatchEvent[] = [];
  for (let i = 0; i < 20 && !a.attackHit; i++) events.push(...run(match, 1, {}, p2));
  return events;
}

const buffer = (...codes: Direction[]) => {
  const m = new MotionBuffer();
  for (const c of codes) m.push(c);
  return m;
};

describe('cancels', () => {
  it('a light punch that hits turns into the shot when the command comes before it ends', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 36);
    run(match, 1, { lp: true });
    untilContact(match);
    assert.equal(b.state, 'hit');
    fireball(match);
    // the rest of the hit's freeze, then the special comes out
    run(match, match.hitstop + 1);
    assert.equal(a.state, 'special');
    assert.equal(a.specialKind, 'projectile');
  });

  it('works on a blocked attack too, and with the command typed during the hit freeze', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 36);
    run(match, 1, { mp: true }, { right: true });
    const events = untilContact(match, { right: true });
    assert.ok(types(events).includes('block'));
    assert.equal(b.state, 'block');
    // the whole command during the freeze (the match is frozen: nobody moves)
    assert.ok(match.hitstop > 0);
    run(match, 1, { down: true }, { right: true });
    run(match, 1, { down: true, right: true }, { right: true });
    run(match, 1, { right: true, mp: true }, { right: true });
    // the press stays good a few frames after the freeze
    run(match, match.hitstop + 1, { right: true }, { right: true });
    assert.equal(a.state, 'special');
  });

  it('not a whiff, not a heavy attack, not an attack that got parried', () => {
    const whiff = fightingMatch();
    placeClose(whiff.match, 120);
    run(whiff.match, 1, { lp: true });
    run(whiff.match, 3);
    fireball(whiff.match);
    assert.equal(whiff.a.state, 'attack');

    const heavy = fightingMatch();
    placeClose(heavy.match, 36);
    run(heavy.match, 1, { hp: true });
    untilContact(heavy.match);
    fireball(heavy.match);
    assert.equal(heavy.a.state, 'attack');
    assert.ok(!CANCEL.moves.includes('hp'));

    const parried = fightingMatch();
    placeClose(parried.match, 36);
    run(parried.match, 1, { mp: true });
    untilContact(parried.match);
    parried.a.staggered(1);
    assert.ok(!parried.a.cancelable);
  });
});

describe('stun decay', () => {
  it('the first two moves stun in full, then 4 frames less each', () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4].map(n => stunDecay(n)),
      [0, 0, 4, 8, 12],
    );
  });

  // walking in and repeating the light punch every `every` frames, against someone who just stands:
  // how many frames in a row they spend unable to act
  const longestLock = (every: number) => {
    const { match, b } = fightingMatch();
    placeClose(match);
    let lock = 0;
    let longest = 0;
    for (let f = 0; f < 60 * 8 && match.phase === 'fight'; f++) {
      run(match, 1, { right: true, lp: f % every === 0 });
      lock = b.state === 'hit' || b.state === 'block' ? lock + 1 : 0;
      longest = Math.max(longest, lock);
    }
    return longest;
  };

  it('a light punch repeated while walking in lets the opponent act within a second and a half', () => {
    // before the decay, it held them until the knockout
    for (const every of [7, 8, 10, 11, 12]) assert.ok(longestLock(every) < 90, `every ${every}`);
  });

  it('a block string stuns less from the third move on, never under the minimum', () => {
    const { match, b } = fightingMatch();
    const stuns = [1, 2, 3, 4, 5, 6].map(() => {
      b.controls.set({ right: true });
      match.applyHit(b, 4, 0, b.x - 10, b.x, 40, { source: {} });
      return b.stun;
    });
    assert.deepEqual(stuns, [12, 12, 8, STUN_DECAY.min, STUN_DECAY.min, STUN_DECAY.min]);
  });
});

describe('combo damage', () => {
  it('the first two moves do full damage, then 80%, 70%... never under 40%', () => {
    assert.deepEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => Math.round(comboScale(n) * 100)),
      [100, 100, 80, 70, 60, 50, 40, 40, 40],
    );
  });

  it('a third move in a row does less; the hits of one move count once', () => {
    const { match, b } = fightingMatch();
    const hit = (damage: number, source: object) => {
      const before = b.hp;
      match.applyHit(b, damage, 0, b.x - 10, b.x, 40, { source });
      return before - b.hp;
    };
    const one = {};
    const two = {};
    const three = {};
    assert.equal(hit(10, one), 10);
    assert.equal(hit(10, one), 10, 'same move');
    assert.equal(hit(10, two), 10);
    assert.equal(hit(10, three), 8);
    // the opponent recovers: a new combo starts at full damage
    b.setState('idle');
    assert.equal(hit(10, {}), 10);
  });
});

describe('dash', () => {
  it('→ · → dashes (only neutral between the taps); ↓ ↘ → ↓ ↘ → does not', () => {
    assert.ok(buffer(6, 5, 5, 6).doubleTap(6, DASH.window));
    assert.ok(buffer(4, 5, 4).doubleTap(4, DASH.window));
    assert.ok(!buffer(2, 3, 6, 2, 3, 6).doubleTap(6, DASH.window));
    assert.ok(!buffer(6, 6, 6).doubleTap(6, DASH.window), 'holding is no tap');
    assert.ok(!buffer(6, ...Array<Direction>(DASH.window).fill(5), 6).doubleTap(6, DASH.window), 'too slow');
  });

  it('dashes forward further than walking, and backdashes untouchable at first', () => {
    const { match, a } = fightingMatch();
    const start = a.x;
    run(match, 1, { right: true });
    run(match, 1);
    run(match, 1, { right: true });
    assert.equal(a.state, 'dash');
    assert.equal(a.pose, 'walk');
    assert.ok(!a.canAct);
    run(match, DASH.forward.frames);
    assert.equal(a.state, 'idle');
    // the same time spent walking covers clearly less ground
    assert.ok(a.x - start > a.def.stats.speed * (DASH.forward.frames + 3) * 1.2, `${a.x - start}`);

    run(match, 1, { left: true });
    run(match, 1);
    run(match, 1, { left: true });
    assert.equal(a.state, 'dash');
    assert.equal(a.dashDir, -1);
    assert.ok(a.invulnerable);
    run(match, DASH.back.invuln + 1);
    assert.ok(!a.invulnerable);
  });

  it('crouching does not dash', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { right: true, down: true });
    run(match, 1, { down: true });
    run(match, 1, { right: true, down: true });
    assert.notEqual(a.state, 'dash');
  });
});

describe('throw break', () => {
  /** P1 throws B and waits for the hand to arrive. */
  const grab = (match: Match) => run(match, 1, { lp: true, lk: true }).concat(run(match, THROW.startup));

  it('light punch + light kick held while held up breaks free: no damage', () => {
    const { match, b } = fightingMatch();
    placeClose(match, 30);
    grab(match);
    assert.equal(b.state, 'thrown');
    const events = run(match, 8, {}, { lp: true, lk: true });
    assert.ok(types(events).includes('tech'));
    assert.equal(b.state, 'block');
    assert.equal(b.y, 0);
    run(match, THROW.hold + THROW.flight + 30);
    assert.equal(b.hp, 100);
  });

  it('too late (already flying): the throw lands', () => {
    const { match, b } = fightingMatch();
    placeClose(match, 30);
    grab(match);
    // past the freeze and the hold
    run(match, THROW_TECH + 8);
    const events = run(match, THROW.flight + 30, {}, { lp: true, lk: true });
    assert.ok(!types(events).includes('tech'));
    assert.equal(b.hp, 100 - THROW.damage);
  });
});

describe('punish counter', () => {
  it('a hit on someone recovering does more damage, stuns longer and says so', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 36);
    // B's heavy kick is past its hits: recovering
    b.startAttack('hk', match);
    b.t = b.attack!.startup + b.attack!.active + 1;
    assert.ok(b.recovering);
    const events: MatchEvent[] = [];
    match.events = events;
    match.applyHit(b, 10, 0, a.x, b.x, 40, { source: {} });
    assert.ok(types(events).includes('punish'));
    assert.equal(b.hp, 100 - Math.round(10 * PUNISH.damage));
    assert.equal(b.stun, 16 + Math.round(10 * PUNISH.damage) + PUNISH.stun);
  });

  it('recovering: past an attack’s hits, a shot’s or spin’s recovery, a falling uppercut, landing', () => {
    const { match, a } = fightingMatch();
    assert.ok(!a.recovering);
    a.landLag = 3;
    assert.ok(a.recovering);
    a.landLag = 0;
    a.startSpecial(1, match);
    assert.ok(!a.recovering);
    a.t = a.def.special.startup + 1;
    assert.ok(a.recovering);
    a.startRush(1, match);
    a.t = a.def.rush.startup + a.rushDuration;
    assert.ok(a.recovering);
    a.startRising(1, match);
    a.t = a.def.rising.startup + 1;
    a.vy = -1;
    assert.ok(a.recovering);
  });

  it('a normal hit (not recovering) is no punish counter', () => {
    const { match, b } = fightingMatch();
    const events = (match.events = [] as MatchEvent[]);
    match.applyHit(b, 10, 0, b.x - 10, b.x, 40, { source: {} });
    assert.ok(!types(events).includes('punish'));
    assert.equal(b.hp, 90);
  });
});
