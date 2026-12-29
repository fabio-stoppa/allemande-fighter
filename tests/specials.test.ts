// The three specials: projectile (↓ ↘ →), rising uppercut (→ ↓ ↘) and spinning rush (↓ ↙ ←).
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { sheetFrame } from '../src/core/animation.ts';
import { DEFAULT_SHEET, METER, SHORTCUT_DAMAGE, withDefaults } from '../src/core/config.ts';
import { MotionBuffer, type Direction } from '../src/core/motion.ts';
import { validateFighter } from '../src/content/validate.ts';
import { fightingMatch, placeClose, run, types } from './helpers.ts';
import type { Match } from '../src/core/match.ts';
import type { ButtonState } from '../src/core/types.ts';

const buffer = (...codes: Direction[]) => {
  const m = new MotionBuffer();
  for (const c of codes) m.push(c);
  return m;
};

/** P1 (facing right) does → ↓ ↘ + button. */
function dragonPunch(match: Match, button: 'lp' | 'mp' | 'hp' | 'special' = 'mp') {
  run(match, 2, { right: true });
  run(match, 2, { down: true });
  run(match, 1, { down: true, right: true });
  return run(match, 1, { down: true, right: true, [button]: true });
}

/** P1 (facing right) does ↓ ↙ ← + kick. */
function quarterBack(match: Match, kick: 'lk' | 'mk' | 'hk' = 'mk') {
  run(match, 2, { down: true });
  run(match, 1, { down: true, left: true });
  run(match, 1, { left: true });
  return run(match, 1, { left: true, [kick]: true });
}

describe('commands', () => {
  it('→ ↓ ↘ is the uppercut; ↓ ↘ → is not', () => {
    assert.ok(buffer(6, 6, 2, 2, 3).dragonPunch());
    assert.ok(!buffer(2, 3, 6).dragonPunch());
  });

  it('quarter-circle forward while walking does not become an uppercut', () => {
    assert.ok(!buffer(6, 6, 2, 3, 6).dragonPunch());
    assert.ok(buffer(6, 6, 2, 3, 6).quarterCircleForward());
  });

  it('↓ ↙ ← is the quarter-circle back (the ↙ can be skipped)', () => {
    assert.ok(buffer(2, 1, 4).quarterCircleBack());
    assert.ok(buffer(2, 4).quarterCircleBack());
    assert.ok(!buffer(4, 4).quarterCircleBack());
  });
});

describe('rising uppercut', () => {
  it('comes out with → ↓ ↘ + punch, rises and reports the name', () => {
    const { match, a } = fightingMatch();
    const events = dragonPunch(match);
    assert.equal(a.state, 'special');
    assert.equal(a.specialKind, 'rising');
    assert.equal(a.pose, 'rising');
    assert.ok(types(events).includes('special'));
    run(match, 6);
    assert.ok(a.airborne);
  });

  it('is invincible at the start', () => {
    const { match, a } = fightingMatch();
    dragonPunch(match);
    assert.ok(a.invulnerable);
    run(match, a.def.rising.startup + a.def.rising.invuln + 1);
    assert.ok(!a.invulnerable);
  });

  it('hits while rising and knocks down', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    dragonPunch(match);
    run(match, 10);
    assert.equal(b.hp, 100 - b.def.rising.damage);
    assert.equal(b.state, 'knockdown');
  });

  it('whiffing leaves you stuck on landing, unable to block', () => {
    const { match, a, b } = fightingMatch();
    dragonPunch(match);
    let landed = false;
    for (let i = 0; i < 120 && !landed; i++) {
      run(match, 1, { left: true });
      landed = a.state === 'idle' && !a.airborne;
    }
    assert.ok(landed);
    assert.ok(a.landLag > 0);
    assert.equal(a.isBlocking(b.x), false);
  });

  it('heavy punch rises higher than light', () => {
    const peak = (button: 'lp' | 'hp') => {
      const { match, a } = fightingMatch();
      dragonPunch(match, button);
      let top = 0;
      for (let i = 0; i < 80; i++) {
        run(match, 1);
        top = Math.max(top, a.y);
      }
      return top;
    };
    assert.ok(peak('hp') > peak('lp'));
  });
});

describe('spinning rush', () => {
  it('comes out with ↓ ↙ ← + kick and moves forward', () => {
    const { match, a } = fightingMatch();
    const x = a.x;
    quarterBack(match);
    assert.equal(a.specialKind, 'rush');
    assert.equal(a.pose, 'rush');
    run(match, 20);
    assert.ok(a.x > x + 20);
  });

  it('hits several times and the last one knocks down', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 40);
    quarterBack(match);
    const events = run(match, 80);
    const hits = events.filter(e => e.type === 'hit').length;
    assert.equal(hits, a.def.rush.hits);
    assert.equal(b.hp, 100 - a.def.rush.hits * a.def.rush.damage);
    assert.ok(['knockdown', 'getup'].includes(b.state));
  });

  it('heavy kick goes further than light', () => {
    const dist = (kick: 'lk' | 'hk') => {
      const { match, a } = fightingMatch();
      const x = a.x;
      quarterBack(match, kick);
      run(match, 90);
      return a.x - x;
    };
    assert.ok(dist('hk') > dist('lk'));
  });
});

describe('ESP button', () => {
  it('alone fires the projectile; with ↓ the uppercut; with a side the spin', () => {
    const one = (held: object) => {
      const { match, a } = fightingMatch();
      run(match, 1, { ...held, special: true });
      return a.specialKind;
    };
    assert.equal(one({}), 'projectile');
    assert.equal(one({ down: true }), 'rising');
    assert.equal(one({ right: true }), 'rush');
  });

  it('deals 20% less than the command, MAX too', () => {
    const damage = (held: ButtonState, max = false) => {
      const { match, a, b } = fightingMatch();
      placeClose(match, 60);
      if (max) a.meter = METER.max;
      run(match, 1, { ...held, special: true, ...(max ? { hp: true } : {}) });
      const share = a.specialDamage;
      // the same special, done in full
      const full = fightingMatch();
      placeClose(full.match, 60);
      if (a.specialKind === 'projectile') full.a.startSpecial(1, full.match, max);
      else if (a.specialKind === 'rising') full.a.startRising(1, full.match, max);
      else full.a.startRush(1, full.match, max);
      run(match, 200);
      run(full.match, 200);
      return { share, ratio: (100 - b.hp) / (100 - full.b.hp) };
    };
    for (const held of [{}, { down: true }, { right: true }]) {
      for (const max of [false, true]) {
        const { share, ratio } = damage(held, max);
        assert.equal(share, SHORTCUT_DAMAGE);
        // whole points of damage per hit: not exactly 80%
        assert.ok(ratio >= 0.7 && ratio <= 0.86, `${JSON.stringify(held)} max ${max}: ${ratio}`);
      }
    }
  });

  it('the command deals full damage', () => {
    const { match, a } = fightingMatch();
    dragonPunch(match);
    assert.equal(a.specialDamage, 1);
  });

  it('each special has its own cooldown', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { special: true });
    run(match, 40);
    assert.ok(a.cooldown > 0);
    run(match, 1, { right: true, special: true });
    assert.equal(a.specialKind, 'rush');
  });
});

describe('drawing and fighter.json', () => {
  it('an uppercut without its own drawing uses the crouching heavy punch', () => {
    const sheet = withDefaults({ frames: { idle: 0, chp: [5, 6, 7], hk: [8, 9] } }, DEFAULT_SHEET);
    assert.equal(sheetFrame(sheet, 'rising', 0, 1).used, 'chp');
    assert.equal(sheetFrame(sheet, 'rush', 0, 1).frame, 9);
  });

  it('uppercut with 3 frames: windup, rising, falling', () => {
    const sheet = withDefaults({ frames: { idle: 0, rising: [4, 5, 6] } }, DEFAULT_SHEET);
    assert.deepEqual(
      [0, 0.5, 1].map(p => sheetFrame(sheet, 'rising', 10, p).frame),
      [4, 5, 6],
    );
  });

  it('spinning rush with 3 frames: windup and then spins through the other two', () => {
    const sheet = withDefaults({ frames: { idle: 0, rush: [4, 5, 6] } }, DEFAULT_SHEET);
    assert.equal(sheetFrame(sheet, 'rush', 0, 0).frame, 4);
    assert.deepEqual(
      [0, 4, 8, 12].map(t => sheetFrame(sheet, 'rush', t, 1).frame),
      [5, 6, 5, 6],
    );
  });

  it('accepts rising and rush, and flags a wrong number', () => {
    assert.deepEqual(
      validateFighter({ name: 'X', rising: { name: 'A', damage: 15 }, rush: { hits: 4, color: '#fff' } }),
      [],
    );
    assert.equal(validateFighter({ name: 'X', rush: { hits: 0 } }).length, 1);
  });
});
