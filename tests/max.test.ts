// Special meter and the MAX versions of the three specials.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CpuControls } from '../src/core/ai.ts';
import { eyesRect, MAX, METER } from '../src/core/config.ts';
import { Controls } from '../src/core/controls.ts';
import { INTRO_FRAMES, Match } from '../src/core/match.ts';
import type { ButtonState } from '../src/core/types.ts';
import { validateFighter } from '../src/content/validate.ts';
import { fighter, fightingMatch, placeClose, run, tap, types } from './helpers.ts';

/** P1 (facing right) does a motion, then presses `press` (holding `hold` on that frame too). */
function motion(match: Match, steps: ButtonState[], press: ButtonState) {
  for (const s of steps) run(match, 1, s);
  const last = steps[steps.length - 1];
  return run(match, 1, { ...last, ...press });
}
const QCF = [{ down: true }, { down: true }, { down: true, right: true }, { right: true }];
const DP = [{ right: true }, { right: true }, { down: true }, { down: true }, { down: true, right: true }];
const QCB = [{ down: true }, { down: true }, { down: true, left: true }, { left: true }];

/** Waits out the freeze of a MAX special. */
const unfreeze = (match: Match) => run(match, MAX.freeze);

describe('special meter', () => {
  it('fills for both on a hit, the attacker more; less on a block', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    tap(match, 0, 'mp');
    run(match, 10);
    const dmg = a.def.attacks.mp.damage;
    assert.equal(a.meter, dmg * METER.hit);
    assert.equal(b.meter, dmg * METER.taken);

    const blocked = fightingMatch();
    placeClose(blocked.match);
    run(blocked.match, 1, {}, { right: true });
    run(blocked.match, 1, { mp: true }, { right: true });
    run(blocked.match, 10, {}, { right: true });
    assert.equal(blocked.b.state, 'block');
    assert.equal(blocked.a.meter, dmg * METER.block);
    assert.equal(blocked.b.meter, dmg * METER.guarded);
  });

  it('a throw fills it too', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    run(match, 1, { lp: true, lk: true });
    run(match, 10);
    assert.ok(a.meter > 0 && b.meter > 0 && a.meter > b.meter);
  });

  it('stops at the maximum and carries over to the next round', () => {
    const { a } = fightingMatch();
    a.gainMeter(500);
    assert.equal(a.meter, METER.max);
    assert.ok(a.meterFull);
    a.reset(100);
    assert.equal(a.meter, METER.max);
  });
});

describe('MAX projectile', () => {
  it('↓ ↘ → + punch and kick, meter full: MAX version, spends the meter and freezes the fight', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max;
    const events = motion(match, QCF, { mp: true, mk: true });
    assert.equal(a.specialKind, 'projectile');
    assert.ok(a.maxSpecial);
    assert.equal(a.meter, 0);
    const sup = events.find(e => e.type === 'super');
    assert.ok(sup && sup.type === 'super' && sup.name === `${a.def.special.name} MAX`);
    assert.equal(match.hitstop, MAX.freeze);
  });

  it('without a full meter, the same command is the normal projectile', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max - 1;
    const events = motion(match, QCF, { mp: true, mk: true });
    assert.equal(a.specialKind, 'projectile');
    assert.ok(!a.maxSpecial);
    assert.ok(!types(events).includes('super'));
  });

  it('hits several times and the last one knocks down', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 100);
    a.meter = METER.max;
    motion(match, QCF, { hp: true, hk: true });
    unfreeze(match);
    const events = run(match, 90);
    const hits = events.filter(e => e.type === 'hit');
    assert.equal(hits.length, MAX.projectile.hits);
    const each = Math.round(a.def.special.damage * MAX.projectile.damage);
    assert.equal(b.hp, 100 - MAX.projectile.hits * each);
    assert.ok(['knockdown', 'getup'].includes(b.state));
    // its own hits don't refill the owner's meter
    assert.equal(a.meter, 0);
  });

  it('beats a normal projectile and keeps going', () => {
    const { match, a, b } = fightingMatch();
    a.meter = METER.max;
    motion(match, QCF, { mp: true, mk: true });
    unfreeze(match);
    run(match, 1, {}, { special: true });
    let clashed = false;
    for (let i = 0; i < 120 && !clashed; i++) clashed = types(run(match, 1)).includes('clash');
    assert.ok(clashed);
    assert.equal(match.projectiles.length, 1);
    assert.equal(match.projectiles[0].owner, a);
    assert.equal(match.projectiles[0].hits, MAX.projectile.hits - 1);
    assert.ok(b.hp === 100);
  });

  it('pressing the kick right after the punch still makes it MAX', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max;
    motion(match, QCF, { mp: true });
    assert.ok(!a.maxSpecial);
    const events = run(match, 1, { mp: true, mk: true });
    assert.ok(a.maxSpecial);
    assert.ok(types(events).includes('super'));
  });

  it('too late, it stays normal', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max;
    motion(match, QCF, { mp: true });
    run(match, METER.window, { mp: true });
    run(match, 1, { mp: true, mk: true });
    assert.ok(!a.maxSpecial);
    assert.equal(a.meter, METER.max);
  });

  it('ignores the cooldown (the meter pays for it)', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max;
    run(match, 1, { special: true });
    run(match, 40);
    assert.ok(a.cooldown > 0);
    a.meter = METER.max;
    motion(match, QCF, { mp: true, mk: true });
    assert.ok(a.maxSpecial);
  });
});

describe('MAX uppercut and spin', () => {
  it('the MAX uppercut deals much more and is invincible all the way up', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    a.meter = METER.max;
    motion(match, DP, { mp: true, mk: true });
    assert.equal(a.specialKind, 'rising');
    assert.ok(a.maxSpecial);
    unfreeze(match);
    run(match, a.def.rising.startup + a.def.rising.invuln + 2);
    assert.ok(a.vy > 0 && a.invulnerable);
    run(match, 4);
    assert.equal(b.hp, 100 - Math.round(a.def.rising.damage * MAX.rising.damage));
  });

  it('the MAX spin hits more times', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 40);
    a.meter = METER.max;
    motion(match, QCB, { mk: true, mp: true });
    assert.equal(a.specialKind, 'rush');
    assert.ok(a.maxSpecial);
    unfreeze(match);
    const hits = run(match, 120).filter(e => e.type === 'hit').length;
    assert.equal(hits, a.def.rush.hits * MAX.rush.hits);
    assert.equal(b.hp, 100 - hits * Math.round(a.def.rush.damage * MAX.rush.damage));
  });

  it('the spin becomes MAX when the punch comes right after the kick', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max;
    motion(match, QCB, { mk: true });
    run(match, 1, { mk: true, lp: true });
    assert.ok(a.maxSpecial);
  });

  it('the uppercut also accepts the kick right after', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max;
    motion(match, DP, { hp: true });
    run(match, 1, { hp: true, lk: true });
    assert.ok(a.maxSpecial);
    assert.equal(a.specialKind, 'rising');
  });
});

describe('ESP button + attack (touch and CPU)', () => {
  it('with the meter full makes each special MAX', () => {
    const one = (held: ButtonState) => {
      const { match, a } = fightingMatch();
      a.meter = METER.max;
      run(match, 1, { ...held, special: true, hp: true });
      return [a.specialKind, a.maxSpecial];
    };
    assert.deepEqual(one({}), ['projectile', true]);
    assert.deepEqual(one({ down: true }), ['rising', true]);
    assert.deepEqual(one({ right: true }), ['rush', true]);
  });

  it('an attack button right after ESP also makes it MAX', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max;
    tap(match, 0, 'special');
    run(match, 1, { lk: true });
    assert.ok(a.maxSpecial);
  });
});

describe('MAX in the CPU and in fighter.json', () => {
  it('the CPU spends a full meter', () => {
    const human = new Controls();
    const cpu = new CpuControls({ level: 1, random: () => 0.05 });
    const match = new Match([fighter(), fighter()], [human, cpu]);
    for (let i = 0; i < INTRO_FRAMES; i++) match.step();
    const [a, b] = match.fighters;
    a.x = 60;
    b.x = 400;
    b.meter = METER.max;
    let spent = false;
    for (let i = 0; i < 60 && !spent; i++) {
      human.set({});
      cpu.think(b, a, match);
      spent = match.step().some(e => e.type === 'super');
    }
    assert.ok(spent);
    assert.equal(b.meter, 0);
  });

  it('maxName names the MAX version and must be a text', () => {
    const { match, a } = fightingMatch({ defs: [fighter({ rush: { maxName: 'Furacão Final' } }), fighter()] });
    a.meter = METER.max;
    run(match, 1, { right: true, special: true, mk: true });
    assert.equal(a.specialName, 'Furacão Final');
    assert.deepEqual(validateFighter({ name: 'X', special: { maxName: 'Grande' } }), []);
    assert.equal(validateFighter({ name: 'X', rising: { maxName: 3 } }).length, 1);
  });

  it('the cut-in eyes come from "eyes", or else from a band of hudFace', () => {
    const eyes = { x: 1, y: 2, w: 30, h: 10 };
    assert.deepEqual(eyesRect(fighter({ eyes })), eyes);
    assert.deepEqual(eyesRect(fighter({ hudFace: { x: 10, y: 20, size: 100 } })), { x: 10, y: 32, w: 100, h: 30 });
    assert.equal(eyesRect(fighter()), null);
    assert.deepEqual(validateFighter({ name: 'X', eyes }), []);
    assert.equal(validateFighter({ name: 'X', eyes: { x: 0, y: 0, w: 0, h: 5 } }).length, 1);
  });
});
