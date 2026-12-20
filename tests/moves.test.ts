// Street Fighter moves: crouching, crouching and air attacks, block heights,
// sweep, throw and getting up from the floor.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sheetFrame } from '../src/core/animation.ts';
import {
  CROUCH_HEIGHT,
  DEFAULT_SHEET,
  GETUP_FRAMES,
  KNOCKDOWN_FRAMES,
  THROW,
  withDefaults,
} from '../src/core/config.ts';
import { validateFighter } from '../src/content/validate.ts';
import { fighter, fightingMatch, placeClose, run, tap, types } from './helpers.ts';

describe('crouching', () => {
  it('holding ↓ crouches, does not walk and is lower', () => {
    const { match, a } = fightingMatch();
    const x = a.x;
    run(match, 5, { down: true, right: true });
    assert.equal(a.state, 'crouch');
    assert.equal(a.pose, 'crouch');
    assert.equal(a.x, x);
    assert.equal(a.hurtbox().y2, Math.round(a.def.height * CROUCH_HEIGHT));
    run(match, 1);
    assert.equal(a.state, 'idle');
    assert.equal(a.hurtbox().y2, a.def.height);
  });

  it('a high attack goes over whoever is crouching', () => {
    const { match, b } = fightingMatch({ defs: [fighter({ attacks: { hp: { y: 60 } } }), fighter()] });
    placeClose(match);
    run(match, 1, { hp: true }, { down: true });
    run(match, 30, {}, { down: true });
    assert.equal(b.hp, 100);
  });
});

describe('crouching and air attacks', () => {
  it('↓ + button does the crouching attack', () => {
    for (const name of ['lp', 'mp', 'hp', 'lk', 'mk', 'hk'] as const) {
      const { match, a } = fightingMatch();
      run(match, 1, { down: true, [name]: true });
      assert.equal(a.attackName, `c${name}`);
      assert.equal(a.pose, `c${name}`);
      assert.ok(a.crouching);
    }
  });

  it('after the crouching attack stays crouched if still holding ↓', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { down: true, lk: true });
    run(match, 30, { down: true });
    assert.equal(a.state, 'crouch');
  });

  it('in the air, the button does the jumping attack', () => {
    const { match, a } = fightingMatch();
    run(match, 12, { up: true });
    assert.ok(a.airborne);
    tap(match, 0, 'hk');
    assert.equal(a.attackName, 'jhk');
    assert.equal(a.attack?.level, 'overhead');
  });

  it('crouching heavy punch knocks down whoever comes jumping', () => {
    const { match, b } = fightingMatch();
    placeClose(match, 30);
    b.y = 30;
    b.vy = -1;
    b.setState('jump');
    run(match, 1, { down: true, hp: true });
    run(match, 8, { down: true });
    assert.ok(b.hp < 100);
    assert.equal(b.state, 'knockdown');
  });
});

describe('block height', () => {
  it('crouching kick is low: cannot be blocked standing', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    run(match, 1, { down: true, mk: true }, { right: true });
    const events = run(match, 12, { down: true }, { right: true });
    assert.ok(types(events).includes('hit'));
    assert.equal(b.hp, 100 - b.def.attacks.cmk.damage);
  });

  it('crouching while holding back (↙) blocks the low attack', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    run(match, 1, { down: true, mk: true }, { right: true, down: true });
    const events = run(match, 12, { down: true }, { right: true, down: true });
    assert.ok(types(events).includes('block'));
    assert.equal(b.pose, 'crouchBlock');
  });

  it('a jumping attack can only be blocked standing', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    b.controls.set({ right: true, down: true });
    assert.equal(b.isBlocking(a.x, 'overhead'), false);
    assert.equal(b.isBlocking(a.x, 'low'), true);
    assert.equal(b.isBlocking(a.x, 'mid'), true);
    b.controls.set({ right: true });
    assert.equal(b.isBlocking(a.x, 'overhead'), true);
    assert.equal(b.isBlocking(a.x, 'low'), false);
  });
});

describe('falling and getting up', () => {
  it('the sweep knocks down; while down cannot be hit; then gets up', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    run(match, 1, { down: true, hk: true });
    run(match, 14, { down: true });
    assert.equal(b.state, 'knockdown');
    assert.ok(b.invulnerable);
    const hp = b.hp;
    run(match, 30);
    placeClose(match);
    tap(match, 0, 'lp');
    run(match, 8);
    assert.equal(b.hp, hp);
    run(match, KNOCKDOWN_FRAMES + GETUP_FRAMES + 20);
    assert.equal(b.state, 'idle');
    assert.ok(!b.invulnerable);
  });

  it('whoever gets hit in the air falls to the ground', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    b.y = 20;
    b.vy = 1;
    b.setState('jump');
    match.applyHit(b, 5, 2, match.fighters[0].x, b.x, 40);
    assert.equal(b.state, 'knockdown');
  });
});

describe('throw', () => {
  /** P1 presses light punch + light kick (holding `hold`) and waits for the hand to arrive. */
  const grab = (match: Parameters<typeof run>[0], hold: object = {}, p2: object = {}) =>
    run(match, 1, { ...hold, lp: true, lk: true }, p2).concat(run(match, THROW.startup, hold, p2));

  it('light punch + light kick up close throws (cannot be blocked)', () => {
    const { match, a, b } = fightingMatch();
    // very close: holding back, B moves away a bit while the hand arrives
    placeClose(match, 30);
    const events = grab(match, {}, { right: true });
    assert.equal(a.state, 'throw');
    assert.ok(a.throwHit);
    assert.ok(types(events).includes('throw'));
    assert.equal(b.hp, 100 - THROW.damage);
    assert.equal(b.state, 'knockdown');
    run(match, 10);
    assert.ok(b.x > a.x);
  });

  it('the two can be pressed almost together (the second up to 3 frames later)', () => {
    const { match, a } = fightingMatch();
    placeClose(match);
    run(match, 1, { lp: true });
    assert.equal(a.attackName, 'lp');
    run(match, 1, { lp: true });
    run(match, 1, { lp: true, lk: true });
    assert.equal(a.state, 'throw');
  });

  it('holding back, throws the opponent to the other side', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    grab(match, { left: true });
    assert.ok(a.throwHit);
    run(match, 20);
    assert.ok(b.x < a.x);
  });

  it('from afar, whiffs and stays open for a while', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 90);
    grab(match);
    assert.equal(a.state, 'throw');
    assert.ok(!a.throwHit);
    assert.equal(b.hp, 100);
    run(match, THROW.whiff - THROW.startup - 2);
    assert.equal(a.state, 'throw');
    run(match, 4);
    assert.equal(a.state, 'idle');
  });

  it('does not throw whoever is getting hit', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    b.setState('hit');
    b.stun = 30;
    grab(match);
    assert.ok(!a.throwHit);
    assert.equal(b.state, 'hit');
  });

  it('both throwing together break free, without damage', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    const events = run(match, 1, { lp: true, lk: true }, { lp: true, lk: true }).concat(run(match, THROW.startup));
    assert.ok(types(events).includes('tech'));
    assert.equal(a.hp, 100);
    assert.equal(b.hp, 100);
    run(match, 6);
    assert.ok(b.x - a.x > 40);
  });
});

describe('poses missing from the sheet', () => {
  const sheet = withDefaults({ frames: { idle: 0, mp: [3, 4], ko: 9, block: 6 } }, DEFAULT_SHEET);

  it('a crouching attack without a frame uses the standing one, squashed', () => {
    assert.deepEqual(sheetFrame(sheet, 'cmp', 0, 1), { frame: 4, used: 'mp', missing: false, squash: true });
    assert.equal(sheetFrame(sheet, 'crouch', 0).squash, true);
    assert.equal(sheetFrame(sheet, 'crouchBlock', 0).frame, 6);
  });

  it('an air attack without a frame uses the standing one, not squashed', () => {
    assert.deepEqual(sheetFrame(sheet, 'jmp', 0, 1), { frame: 4, used: 'mp', missing: false, squash: false });
  });

  it('down without a frame uses the K.O. one', () => {
    assert.equal(sheetFrame(sheet, 'knockdown', 0).frame, 9);
  });

  it('with its own frame, uses its own', () => {
    const own = withDefaults({ frames: { idle: 0, crouch: 7, chk: [10, 11] } }, DEFAULT_SHEET);
    assert.deepEqual(sheetFrame(own, 'chk', 0, 1), { frame: 11, used: 'chk', missing: false, squash: false });
    assert.equal(sheetFrame(own, 'crouch', 0).squash, false);
  });
});

describe('fighter.json with the new attacks', () => {
  it('accepts crouching and air attacks, with height and knockdown', () => {
    assert.deepEqual(
      validateFighter({
        name: 'X',
        attacks: { chk: { damage: 12, knockdown: true }, jhp: { y: -20, level: 'overhead' } },
      }),
      [],
    );
  });

  it('flags a height that does not exist', () => {
    const errors = validateFighter({ name: 'X', attacks: { cmk: { level: 'baixo' } } });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /level/);
  });

  it('sweep knocks down and crouching kicks are low, by default', () => {
    assert.ok(fighter().attacks.chk.knockdown);
    assert.equal(fighter().attacks.clk.level, 'low');
  });
});
