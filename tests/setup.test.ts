// Match options picked after the stage: rounds, clock, life, meter, CPU level and sides.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { METER, ROUND_TIME, ROUNDS_TO_WIN } from '../src/core/config.ts';
import { Match } from '../src/core/match.ts';
import { Fighter } from '../src/core/fighter.ts';
import { Controls } from '../src/core/controls.ts';
import {
  CPU_LEVELS,
  DEFAULT_SETUP,
  ROUND_CHOICES,
  cpuLevel,
  cpuSides,
  refillMeter,
  roundTime,
  roundsToWin,
  sanitizeSetup,
  startMeter,
  withLife,
} from '../src/core/setup.ts';
import { fighter } from './helpers.ts';

describe('match setup', () => {
  it('best of 1, 3 and 5 take 1, 2 and 3 round wins', () => {
    assert.deepEqual(
      ROUND_CHOICES.map(r => roundsToWin(r)),
      [1, 2, 3],
    );
  });

  it('the default is the fight as before: best of 3, 60 s, full life, CPU at 0.5 on the right', () => {
    assert.equal(roundsToWin(DEFAULT_SETUP.rounds), ROUNDS_TO_WIN);
    assert.equal(roundTime(DEFAULT_SETUP.time), ROUND_TIME);
    assert.equal(cpuLevel(DEFAULT_SETUP.cpu), 0.5);
    assert.deepEqual(cpuSides('cpu', DEFAULT_SETUP.control), [false, true]);
    assert.equal(startMeter(DEFAULT_SETUP.meter), 0);
    const def = fighter();
    assert.equal(withLife(def, 100), def);
  });

  it('CPU levels go from easy (0) to hard (1)', () => {
    assert.deepEqual(
      CPU_LEVELS.map(c => cpuLevel(c.id)),
      [0, 0.5, 1],
    );
  });

  it('the CPU takes the sides the control mode leaves free; versus has none, training the right', () => {
    assert.deepEqual(cpuSides('cpu', 'cpu-p1'), [true, false]);
    assert.deepEqual(cpuSides('cpu', 'cpu-cpu'), [true, true]);
    assert.deepEqual(cpuSides('versus', 'cpu-cpu'), [false, false]);
    assert.deepEqual(cpuSides('training', 'cpu-p1'), [false, true]);
  });

  it('with no clock (∞) the round never times out', () => {
    const match = new Match([fighter(), fighter()], [new Controls(), new Controls()], {
      roundTime: roundTime(0),
    });
    for (let i = 0; i < 200 * 60; i++) match.step();
    assert.equal(match.phase, 'fight');
  });

  it('life is a share of the teacher’s own, rounded, never below 1', () => {
    const def = fighter();
    assert.equal(withLife(def, 150).stats.hp, Math.round(def.stats.hp * 1.5));
    assert.equal(withLife(def, 50).stats.hp, Math.round(def.stats.hp / 2));
    assert.equal(withLife({ stats: { hp: 1 } }, 50).stats.hp, 1);
    // the original stays as it was
    assert.equal(fighter().stats.hp, def.stats.hp);
  });

  it('the meter starts full unless NORMAL, and INFINITO refills it (not during a MAX special)', () => {
    assert.equal(startMeter('full'), METER.max);
    assert.equal(startMeter('infinite'), METER.max);
    const f = new Fighter(fighter(), new Controls(), 0);
    refillMeter([f], 'full');
    assert.equal(f.meter, 0);
    refillMeter([f], 'infinite');
    assert.equal(f.meter, METER.max);
    f.meter = 0;
    f.state = 'special';
    f.maxSpecial = true;
    refillMeter([f], 'infinite');
    assert.equal(f.meter, 0);
  });

  it('a saved setup keeps what is valid and falls back to the default for the rest', () => {
    const good = { rounds: 1, time: 99, life: [75, 125], meter: 'full', cpu: 'easy', control: 'cpu-cpu' };
    assert.deepEqual(sanitizeSetup(good), good);
    assert.deepEqual(sanitizeSetup(null), DEFAULT_SETUP);
    assert.deepEqual(sanitizeSetup({ rounds: 2, time: 'x', life: 'full', meter: 1 }), DEFAULT_SETUP);
  });
});
