import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { Controls } from '../src/core/controls.ts';
import { JUMP_LANDING, JUMP_SQUAT } from '../src/core/config.ts';
import { INTRO_FRAMES, KO_FRAMES, Match } from '../src/core/match.ts';
import { fighter, fightingMatch, placeClose, run, tap, types } from './helpers.ts';

describe('fight start', () => {
  it('nobody moves during "ROUND 1"', () => {
    const match = new Match([fighter(), fighter()], [new Controls(), new Controls()]);
    const [a] = match.fighters;
    const startX = a.x;
    run(match, INTRO_FRAMES - 1, { right: true });
    assert.equal(match.phase, 'intro');
    assert.equal(a.x, startX);
  });

  it('enables the controls after the intro', () => {
    const { match, a } = fightingMatch();
    const startX = a.x;
    run(match, 10, { right: true });
    assert.equal(match.phase, 'fight');
    assert.ok(a.x > startX);
  });

  it('fighters start facing each other', () => {
    const { a, b } = fightingMatch();
    assert.equal(a.facing, 1);
    assert.equal(b.facing, -1);
  });
});

describe('attacks', () => {
  it('a close punch deals the configured damage', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    const events = tap(match, 0, 'mp').concat(run(match, 20));
    assert.equal(b.hp, 100 - 7);
    assert.ok(types(events).includes('hit'));
  });

  it('each attack hits only once', () => {
    const { match, b } = fightingMatch({ defs: [fighter({ attacks: { mp: { active: 10 } } }), fighter()] });
    placeClose(match);
    tap(match, 0, 'mp');
    run(match, 30);
    assert.equal(b.hp, 93);
  });

  it('an attack from afar does not hit', () => {
    const { match, b } = fightingMatch();
    placeClose(match, 120);
    tap(match, 0, 'mk');
    run(match, 30);
    assert.equal(b.hp, 100);
  });

  it('the attack only counts after the "startup"', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    run(match, 1, { mp: true });
    assert.equal(b.hp, 100); // still winding up
    run(match, 6);
    assert.equal(b.hp, 93);
  });

  it('whoever gets hit is stunned and pushed back', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    const before = b.x;
    tap(match, 0, 'mk');
    run(match, 12);
    assert.equal(b.state, 'hit');
    assert.ok(b.x > before);
  });
});

describe('six buttons', () => {
  it('light is fast and weak, heavy is slow and strong', () => {
    const { a } = fightingMatch();
    const { lp, mp, hp, lk, mk, hk } = a.def.attacks;
    assert.ok(lp.startup < mp.startup && mp.startup < hp.startup);
    assert.ok(lp.damage < mp.damage && mp.damage < hp.damage);
    assert.ok(lk.reach < mk.reach && mk.reach < hk.reach);
  });

  it('each button does its own attack and deals its own damage', () => {
    for (const name of ['lp', 'mp', 'hp', 'lk', 'mk', 'hk'] as const) {
      const { match, a, b } = fightingMatch();
      placeClose(match);
      run(match, 1, { [name]: true });
      assert.equal(a.attackName, name);
      assert.equal(a.pose, name);
      run(match, 40);
      assert.equal(b.hp, 100 - a.def.attacks[name].damage, name);
    }
  });

  it('the heavy punch reaches further than the light one', () => {
    const reachOf = (name: 'lp' | 'hp') => {
      const { match, b } = fightingMatch();
      placeClose(match, 72);
      tap(match, 0, name);
      run(match, 40);
      return b.hp < 100;
    };
    assert.equal(reachOf('lp'), false);
    assert.equal(reachOf('hp'), true);
  });

  it('pressing two together, the stronger one comes out', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { lp: true, hk: true });
    assert.equal(a.attackName, 'hk');
  });

  it('an old fighter.json with "punch" and "kick" becomes the six attacks', () => {
    const f = fighter({ attacks: { punch: { damage: 10, reach: 40 }, kick: { damage: 20 } } });
    assert.equal(f.attacks.mp.damage, 10);
    assert.equal(f.attacks.mp.reach, 40);
    assert.ok(f.attacks.lp.damage < 10 && f.attacks.hp.damage > 10);
    assert.ok(f.attacks.hp.reach > 40);
    assert.equal(f.attacks.mk.damage, 20);
    assert.ok(!('punch' in f.attacks));
  });
});

describe('blocking', () => {
  it('holding back blocks and lets only a little damage through', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    // B is on the right, so "back" is the right arrow
    run(match, 1, { mk: true }, { right: true });
    const events = run(match, 12, {}, { right: true });
    assert.equal(b.state, 'block');
    assert.ok(b.hp >= 98 && b.hp < 100, `hp is ${b.hp}`);
    assert.ok(types(events).includes('block'));
    assert.ok(!types(events).includes('hit'));
  });

  it('blocking never knocks down', () => {
    const { match, b } = fightingMatch();
    b.hp = 1;
    placeClose(match);
    run(match, 1, { mk: true }, { right: true });
    run(match, 12, {}, { right: true });
    assert.equal(b.hp, 1);
    assert.equal(match.phase, 'fight');
  });

  it('cannot block in the air', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    b.y = 10;
    b.vy = 2;
    b.setState('jump');
    assert.equal(b.isBlocking(match.fighters[0].x), false);
  });
});

describe('special move', () => {
  it('fires a projectile that crosses the screen and hits', () => {
    const { match, b } = fightingMatch();
    const events = tap(match, 0, 'special').concat(run(match, 120));
    assert.ok(types(events).includes('special'));
    // with the shortcut button: 80% of the 12
    assert.equal(b.hp, 100 - 10);
    assert.equal(match.projectiles.length, 0);
  });

  it('tells where the shot landed, so its impact plays there', () => {
    const { match, a, b } = fightingMatch();
    const events = tap(match, 0, 'special').concat(run(match, 120));
    const landed = events.filter(e => e.type === 'shotLanded');
    assert.equal(landed.length, 1);
    const [e] = landed;
    assert.ok(e.type === 'shotLanded' && e.owner === a && !e.max);
    assert.ok(Math.abs(e.x - b.x) < 40);
  });

  it('also comes out with ↓ ↘ → + punch', () => {
    const { match, a } = fightingMatch();
    run(match, 2, { down: true });
    run(match, 2, { down: true, right: true });
    run(match, 1, { right: true });
    run(match, 1, { right: true, mp: true });
    assert.equal(a.state, 'special');
  });

  it('heavy punch fires the special faster than light', () => {
    const speed = (punch: 'lp' | 'hp') => {
      const { match } = fightingMatch();
      run(match, 2, { down: true });
      run(match, 2, { down: true, right: true });
      run(match, 1, { right: true });
      run(match, 1, { right: true, [punch]: true });
      run(match, 30);
      return Math.abs(match.projectiles[0].vx);
    };
    assert.ok(speed('hp') > speed('lp'));
  });

  it('has a cooldown', () => {
    const { match, a } = fightingMatch();
    tap(match, 0, 'special');
    run(match, 40);
    assert.equal(a.state, 'idle');
    tap(match, 0, 'special');
    assert.notEqual(a.state, 'special');
    assert.ok(a.cooldown > 0);
  });

  it('two projectiles head-on cancel each other out', () => {
    const { match, a, b } = fightingMatch();
    run(match, 1, { special: true }, { special: true });
    const events = run(match, 80);
    assert.ok(types(events).includes('clash'));
    assert.equal(a.hp, 100);
    assert.equal(b.hp, 100);
    // both shots burst where they met
    const landed = events.filter(e => e.type === 'shotLanded');
    assert.deepEqual(
      landed.map(e => e.type === 'shotLanded' && e.owner),
      [a, b],
    );
  });
});

describe('movement', () => {
  it('does not let a fighter pass through the other', () => {
    const { match, a, b } = fightingMatch();
    run(match, 200, { right: true }, { left: true });
    assert.ok(b.x - a.x >= a.def.width - 0.01, `distance ${b.x - a.x}`);
  });

  it('on a wide stage, the two are never further apart than the screen', () => {
    const { match, a, b } = fightingMatch({ width: 800, screen: 480 });
    run(match, 400, { left: true }, { right: true });
    assert.ok(b.x - a.x <= 480 - 40 + 0.01, `distance ${b.x - a.x}`);
    assert.ok(a.x >= 20 && b.x <= 780);
  });

  it('the screen edge holds whoever runs away, without dragging whoever stands still', () => {
    const { match, a, b } = fightingMatch({ width: 800, screen: 480 });
    const bx = b.x;
    run(match, 400, { left: true });
    assert.equal(b.x, bx);
    assert.ok(b.x - a.x <= 440 + 0.01);
  });

  it('starts in the middle of the stage', () => {
    const { a, b } = fightingMatch({ width: 800, screen: 480 });
    assert.equal((a.x + b.x) / 2, 400);
  });

  it('does not let anyone leave the screen', () => {
    const { match, a } = fightingMatch();
    run(match, 300, { left: true });
    assert.ok(a.x >= 20);
  });

  it('jumping forward, goes over the other and lands on the other side', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 40);
    run(match, 1, { up: true, right: true });
    run(match, 80);
    assert.equal(a.y, 0);
    assert.ok(a.x > b.x, `a.x ${a.x}, b.x ${b.x}`);
    assert.ok(a.x - b.x >= (a.def.width + b.def.width) / 2 - 0.01);
  });

  it('on the ground, still does not pass through whoever stands still', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 40);
    run(match, 120, { right: true });
    assert.ok(a.x < b.x);
  });

  it('crouches a few frames before leaving the ground', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { up: true });
    run(match, JUMP_SQUAT - 2);
    assert.equal(a.y, 0);
    assert.equal(a.state, 'jump');
    run(match, 3);
    assert.ok(a.y > 0);
  });

  it('on landing, stays still a few frames before walking', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { up: true });
    while (a.y > 0 || a.state === 'jump') run(match, 1);
    const x = a.x;
    run(match, JUMP_LANDING - 1, { left: true });
    assert.equal(a.x, x);
    run(match, 3, { left: true });
    assert.ok(a.x < x);
  });

  it('jumps and comes back to the ground', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { up: true });
    run(match, 5);
    assert.ok(a.y > 0);
    run(match, 60);
    assert.equal(a.y, 0);
    assert.equal(a.state, 'idle');
  });
});

describe('rounds', () => {
  it('K.O. ends the round and counts a win', () => {
    const { match, a, b } = fightingMatch();
    b.hp = 5;
    placeClose(match);
    const events = tap(match, 0, 'mp').concat(run(match, 20));
    assert.ok(types(events).includes('ko'));
    assert.equal(match.phase, 'ko');
    assert.equal(match.roundWinner, a);
    assert.equal(a.roundsWon, 1);
    assert.equal(match.roundEndReason, 'ko');
  });

  it('the knocked-out body bounces off the floor, lower each time, then settles', () => {
    const { match, b } = fightingMatch();
    b.hp = 5;
    placeClose(match);
    tap(match, 0, 'mp');
    const peaks: number[] = [];
    let peak = 0;
    let wasUp = false;
    for (let i = 0; i < 120; i++) {
      run(match, 1);
      if (b.y > 0) peak = Math.max(peak, b.y);
      else if (wasUp) {
        peaks.push(peak);
        peak = 0;
      }
      wasUp = b.y > 0;
    }
    assert.equal(b.state, 'ko');
    assert.equal(b.bounces, 2);
    // the first arc is the fall itself, then two bounces, each lower than the one before
    assert.equal(peaks.length, 3);
    assert.ok(peaks[1] < peaks[0] && peaks[2] < peaks[1]);
    assert.equal(b.y, 0);
    assert.equal(b.vy, 0);
  });

  it('the next round restarts with full life', () => {
    const { match, b } = fightingMatch();
    b.hp = 5;
    placeClose(match);
    tap(match, 0, 'mp');
    run(match, KO_FRAMES + 20);
    assert.equal(match.round, 2);
    assert.equal(match.phase, 'intro');
    assert.equal(b.hp, b.maxHp);
  });

  it('whoever wins 2 rounds wins the fight', () => {
    const { match, a, b } = fightingMatch();
    for (let round = 0; round < 2; round++) {
      if (match.phase === 'intro') run(match, INTRO_FRAMES);
      b.hp = 1;
      placeClose(match);
      tap(match, 0, 'mp');
      run(match, KO_FRAMES + 20);
    }
    assert.equal(match.phase, 'end');
    assert.equal(match.matchWinner, a);
  });

  it('when time runs out, whoever has more life wins', () => {
    const { match, b } = fightingMatch({ roundTime: 1 });
    match.fighters[0].hp = 40;
    const events = run(match, 61);
    assert.equal(match.phase, 'ko');
    assert.equal(match.roundEndReason, 'time');
    assert.equal(match.roundWinner, b);
    assert.ok(types(events).includes('roundOver'));
  });

  it('time running out with equal life is a draw', () => {
    const { match, a, b } = fightingMatch({ roundTime: 1 });
    run(match, 61);
    assert.equal(match.roundWinner, null);
    assert.equal(a.roundsWon + b.roundsWon, 0);
  });
});
