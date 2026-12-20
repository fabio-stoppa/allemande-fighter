// Charge commands (hold ← then → + button, as Street Fighter's Guile) and double motions.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CpuControls } from '../src/core/ai.ts';
import { MAX, METER } from '../src/core/config.ts';
import { Controls } from '../src/core/controls.ts';
import { INTRO_FRAMES, Match } from '../src/core/match.ts';
import { CHARGE, MotionBuffer, type Direction } from '../src/core/motion.ts';
import { moveList } from '../src/core/movelist.ts';
import type { ButtonState } from '../src/core/types.ts';
import { validateFighter } from '../src/content/validate.ts';
import { fighter, fightingMatch, motion, QCF, run } from './helpers.ts';

const buffer = (...runs: [Direction, number][]) => {
  const m = new MotionBuffer();
  for (const [d, n] of runs) for (let i = 0; i < n; i++) m.push(d);
  return m;
};
const FULL = CHARGE.frames;

describe('charge commands', () => {
  it('[←] → needs the full charge', () => {
    assert.ok(buffer([4, FULL], [6, 1]).chargeBackForward());
    assert.ok(!buffer([4, FULL - 5], [6, 1]).chargeBackForward());
    // down-back charges both
    assert.ok(buffer([1, FULL], [6, 1]).chargeBackForward());
    assert.ok(buffer([1, FULL], [8, 1]).chargeDownUp());
  });

  it('the charge survives a short pause, not a long one', () => {
    assert.ok(buffer([4, FULL], [5, CHARGE.buffer - 2], [6, 1]).chargeBackForward());
    assert.ok(!buffer([4, FULL], [5, CHARGE.buffer + 2], [6, 1]).chargeBackForward());
  });

  it('[←] → ← → and [↙] ↘ ↙ ↗ are the MAX commands', () => {
    assert.ok(buffer([4, FULL], [6, 2], [4, 2], [6, 1]).chargeBackSuper());
    assert.ok(!buffer([4, FULL], [6, 1]).chargeBackSuper());
    assert.ok(!buffer([5, FULL], [6, 2], [4, 2], [6, 1]).chargeBackSuper());
    assert.ok(buffer([1, FULL], [3, 2], [1, 2], [9, 1]).chargeDownSuper());
    assert.ok(!buffer([1, FULL], [3, 2], [9, 1]).chargeDownSuper());
  });

  it('clearing forgets the charge', () => {
    const m = buffer([4, FULL]);
    m.clear();
    m.push(6);
    assert.ok(!m.chargeBackForward());
  });
});

describe('double motions', () => {
  it('↓ ↘ → ↓ ↘ → and ↓ ↙ ← ↓ ↙ ←; a single one is not enough', () => {
    assert.ok(buffer([2, 1], [3, 1], [6, 1], [2, 1], [3, 1], [6, 1]).doubleQuarterCircleForward());
    assert.ok(!buffer([2, 1], [3, 1], [6, 1]).doubleQuarterCircleForward());
    assert.ok(buffer([2, 1], [4, 1], [2, 1], [4, 1]).doubleQuarterCircleBack());
    assert.ok(!buffer([2, 1], [4, 1]).doubleQuarterCircleBack());
  });

  it('must be done quickly', () => {
    assert.ok(!buffer([2, 1], [6, 1], [5, 30], [2, 1], [6, 1]).doubleQuarterCircleForward());
  });
});

/** A fight where P1 is a charge teacher. */
const chargeMatch = () => fightingMatch({ defs: [fighter({ inputs: 'charge' }), fighter()] });
const hold = (dir: ButtonState, frames = FULL): ButtonState[] => Array<ButtonState>(frames).fill(dir);

describe('charge teacher in the fight', () => {
  it('[←] → + punch fires the shot; → + punch alone is a normal punch', () => {
    const { match, a } = chargeMatch();
    motion(match, [...hold({ left: true }), { right: true }], { mp: true });
    assert.equal(a.state, 'special');
    assert.equal(a.specialKind, 'projectile');

    const plain = chargeMatch();
    motion(plain.match, [{ right: true }], { mp: true });
    assert.equal(plain.a.state, 'attack');
  });

  it('ignores the motion commands', () => {
    const { match, a } = chargeMatch();
    motion(match, QCF, { mp: true });
    assert.equal(a.state, 'attack');
  });

  it('[←] → + kick is the spin; [↓] ↑ + kick is the uppercut', () => {
    const spin = chargeMatch();
    motion(spin.match, [...hold({ left: true }), { right: true }], { mk: true });
    assert.equal(spin.a.specialKind, 'rush');

    const { match, a } = chargeMatch();
    motion(match, [...hold({ down: true }), { up: true }], { hk: true });
    assert.equal(a.state, 'special');
    assert.equal(a.specialKind, 'rising');
  });

  it('pressing ↑ a frame before the kick still gives the uppercut, not a jump', () => {
    const { match, a } = chargeMatch();
    motion(match, [...hold({ down: true }), { up: true }, { up: true }], { mk: true });
    assert.equal(a.state, 'special');
    assert.equal(a.specialKind, 'rising');
  });

  it('the MAX versions: [←] → ← → + punch or kick, [↙] ↘ ↙ ↗ + kick', () => {
    const back = [...hold({ left: true }), { right: true }, { right: true }, { left: true }, { right: true }];
    const shot = chargeMatch();
    shot.a.meter = METER.max;
    motion(shot.match, back, { hp: true });
    assert.deepEqual([shot.a.specialKind, shot.a.maxSpecial], ['projectile', true]);

    const spin = chargeMatch();
    spin.a.meter = METER.max;
    motion(spin.match, back, { hk: true });
    assert.deepEqual([spin.a.specialKind, spin.a.maxSpecial], ['rush', true]);

    const up = chargeMatch();
    up.a.meter = METER.max;
    const down = [
      ...hold({ down: true, left: true }),
      { down: true, right: true },
      { down: true, left: true },
      { up: true, right: true },
    ];
    const events = motion(up.match, down, { hk: true });
    assert.deepEqual([up.a.specialKind, up.a.maxSpecial], ['rising', true]);
    assert.ok(events.some(e => e.type === 'super'));
    assert.equal(up.match.hitstop, MAX.freeze);
  });

  it('the ESP button also needs the charge', () => {
    const { match, a } = chargeMatch();
    run(match, 1, { special: true });
    assert.notEqual(a.state, 'special');
    run(match, FULL, { left: true });
    run(match, 1, { special: true });
    assert.equal(a.specialKind, 'projectile');
    assert.equal(a.state, 'special');
  });

  it('the ESP uppercut needs the down charge', () => {
    const { match, a } = chargeMatch();
    run(match, 1, { down: true, special: true });
    assert.notEqual(a.state, 'special');
    run(match, FULL, { down: true });
    run(match, 1, { down: true, special: true });
    assert.equal(a.specialKind, 'rising');
  });
});

describe('charge teacher: CPU and fighter.json', () => {
  it('the CPU charges and then fires', () => {
    const human = new Controls();
    const cpu = new CpuControls({ level: 1, random: () => 0.05 });
    const match = new Match([fighter(), fighter({ inputs: 'charge' })], [human, cpu]);
    for (let i = 0; i < INTRO_FRAMES; i++) match.step();
    const [a, b] = match.fighters;
    a.x = 60;
    b.x = 400;
    let charged = false;
    let fired = false;
    for (let i = 0; i < 200 && !fired; i++) {
      human.set({});
      cpu.think(b, a, match);
      charged ||= cpu.plan === 'charge';
      match.step();
      fired = b.state === 'special';
    }
    assert.ok(charged);
    assert.ok(fired);
  });

  it('"inputs" is "motion" or "charge"', () => {
    assert.deepEqual(validateFighter({ name: 'X', inputs: 'charge' }), []);
    assert.equal(validateFighter({ name: 'X', inputs: 'segurar' }).length, 1);
    assert.equal(fighter().inputs, 'motion');
  });
});

describe('move list (pause → GOLPES)', () => {
  it('lists the three specials and their MAX versions in the teacher’s input style', () => {
    const motionList = moveList(fighter({ special: { name: 'Tiro', maxName: 'Tiro Final' } }));
    assert.equal(motionList.length, 6);
    assert.deepEqual(motionList[0], { name: 'Tiro', command: '↓ ↘ → + {P}', max: false });
    assert.deepEqual(motionList[3], { name: 'Tiro Final', command: '↓ ↘ → ↓ ↘ → + {P}', max: true });
    assert.equal(motionList[5].name, `${fighter().rush.name} MAX`);

    const chargeList = moveList(fighter({ inputs: 'charge' }));
    assert.equal(chargeList[0].command, '[←] → + {P}');
    assert.equal(chargeList[1].command, '[↓] ↑ + {K}');
    assert.equal(chargeList[4].command, '[↙] ↘ ↙ ↗ + {K}');
  });
});
