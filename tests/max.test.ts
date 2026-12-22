// Special meter and the MAX versions of the three specials.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CpuControls } from '../src/core/ai.ts';
import { eyesRect, MAX, METER, MAX_SPLIT, splitDamage } from '../src/core/config.ts';
import { Controls } from '../src/core/controls.ts';
import { INTRO_FRAMES, Match } from '../src/core/match.ts';
import type { ButtonState } from '../src/core/types.ts';
import { validateFighter } from '../src/content/validate.ts';
import { fighter, fightingMatch, motion, placeClose, QCB, QCF, run, tap, types } from './helpers.ts';

const QCF2 = [...QCF, ...QCF];
const QCB2 = [...QCB, ...QCB];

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
    run(match, 60);
    assert.ok(a.meter > 0 && b.meter > 0 && a.meter > b.meter);
  });

  it('emits meterFull once, on the hit that fills it', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max - 1;
    placeClose(match);
    const events = [...tap(match, 0, 'mp'), ...run(match, 10)];
    const full = events.filter(e => e.type === 'meterFull');
    assert.equal(full.length, 1);
    assert.equal(full[0].type === 'meterFull' && full[0].fighter, a);

    run(match, 60);
    placeClose(match);
    const again = [...tap(match, 0, 'mp'), ...run(match, 30)];
    assert.ok(again.some(e => e.type === 'hit'));
    assert.ok(!again.some(e => e.type === 'meterFull'));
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
  it('↓ ↘ → ↓ ↘ → + punch, meter full: MAX version, spends the meter and freezes the fight', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max;
    const events = motion(match, QCF2, { mp: true });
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
    const events = motion(match, QCF2, { mp: true });
    assert.equal(a.specialKind, 'projectile');
    assert.ok(!a.maxSpecial);
    assert.ok(!types(events).includes('super'));
  });

  it('hits several times and the last one knocks down', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 100);
    a.meter = METER.max;
    motion(match, QCF2, { hp: true });
    unfreeze(match);
    const events = run(match, 150);
    const hits = events.filter(e => e.type === 'hit');
    assert.equal(hits.length, MAX.projectile.hits * MAX_SPLIT);
    // every hit bursts on the target
    const landed = events.filter(e => e.type === 'shotLanded');
    assert.equal(landed.length, hits.length);
    assert.ok(landed.every(e => e.type === 'shotLanded' && e.max));
    const each = splitDamage(Math.round(a.def.special.damage * MAX.projectile.damage), true);
    assert.equal(b.hp, 100 - hits.length * each);
    assert.ok(['knockdown', 'getup'].includes(b.state));
    // its own hits don't refill the owner's meter
    assert.equal(a.meter, 0);
  });

  it('beats a normal projectile and keeps going', () => {
    const { match, a, b } = fightingMatch();
    a.meter = METER.max;
    motion(match, QCF2, { mp: true });
    unfreeze(match);
    run(match, 1, {}, { special: true });
    let clashed = false;
    for (let i = 0; i < 120 && !clashed; i++) clashed = types(run(match, 1)).includes('clash');
    assert.ok(clashed);
    assert.equal(match.projectiles.length, 1);
    assert.equal(match.projectiles[0].owner, a);
    assert.equal(match.projectiles[0].hits, (MAX.projectile.hits - 1) * MAX_SPLIT);
    assert.ok(b.hp === 100);
  });

  it('ignores the cooldown (the meter pays for it)', () => {
    const { match, a } = fightingMatch();
    a.meter = METER.max;
    run(match, 1, { special: true });
    // the first shot has already hit (its hitstop would swallow the inputs)
    run(match, 60);
    assert.ok(a.cooldown > 0 && match.projectiles.length === 0);
    a.meter = METER.max;
    motion(match, QCF2, { mp: true });
    assert.ok(a.maxSpecial);
  });
});

describe('MAX uppercut and spin', () => {
  it('↓ ↘ → ↓ ↘ → + kick: the MAX uppercut deals much more and is invincible all the way up', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    a.meter = METER.max;
    motion(match, QCF2, { mk: true });
    assert.equal(a.specialKind, 'rising');
    assert.ok(a.maxSpecial);
    unfreeze(match);
    const events = run(match, a.def.rising.startup + a.def.rising.invuln + 2);
    assert.ok(a.vy > 0 && a.invulnerable);
    events.push(...run(match, 30));
    // lands as MAX_SPLIT hits, splitting the damage; the last one knocks down
    const hits = events.filter(e => e.type === 'hit').length;
    assert.equal(hits, MAX_SPLIT);
    assert.equal(b.hp, 100 - hits * splitDamage(Math.round(a.def.rising.damage * MAX.rising.damage), true));
    assert.ok(['knockdown', 'getup'].includes(b.state));
  });

  it('↓ ↙ ← ↓ ↙ ← + kick: the MAX spin hits more times', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 40);
    a.meter = METER.max;
    motion(match, QCB2, { mk: true });
    assert.equal(a.specialKind, 'rush');
    assert.ok(a.maxSpecial);
    unfreeze(match);
    const hits = run(match, 120).filter(e => e.type === 'hit').length;
    assert.equal(hits, a.def.rush.hits * MAX_SPLIT * MAX.rush.hits);
    assert.equal(b.hp, 100 - hits * splitDamage(Math.round(a.def.rush.damage * MAX.rush.damage), true));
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
