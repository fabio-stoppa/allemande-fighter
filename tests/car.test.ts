// The bonus stage: a teacher wrecking a parked car against the clock.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CAR, CAR_INTRO_FRAMES, CarSmash, damageStage, type CarEvent } from '../src/core/car.ts';
import { FPS, MARGIN, METER } from '../src/core/config.ts';
import { Controls } from '../src/core/controls.ts';
import type { ButtonState } from '../src/core/types.ts';
import { fighter } from './helpers.ts';

/** A bonus stage with the clock running and the teacher `distance` away from the car's middle. */
function started(distance = CAR.solid + 20) {
  const controls = new Controls();
  const smash = new CarSmash(fighter({ name: 'A' }), controls, { width: 640 });
  const run = (frames: number, held: ButtonState = {}): CarEvent[] => {
    const events: CarEvent[] = [];
    for (let i = 0; i < frames; i++) {
      controls.set(held);
      events.push(...smash.step());
    }
    return events;
  };
  const intro = run(CAR_INTRO_FRAMES);
  smash.fighter.x = smash.car.x - distance;
  return { smash, run, intro, f: smash.fighter, car: smash.car };
}
const types = (events: CarEvent[]) => events.map(e => e.type);

describe('bonus stage: the car', () => {
  it('shows more damage as its life drops, and the wreck only once destroyed', () => {
    assert.equal(damageStage(100, 100, 9), 0);
    assert.equal(damageStage(50, 100, 9), 4);
    assert.equal(damageStage(1, 100, 9), 7);
    assert.equal(damageStage(0, 100, 9), 8);
  });

  it('nothing works before the clock starts', () => {
    const controls = new Controls();
    const smash = new CarSmash(fighter(), controls);
    controls.set({ hp: true });
    assert.deepEqual(smash.step(), []);
    assert.equal(smash.time, CAR.time * FPS);
    assert.deepEqual(types(started().intro), ['start']);
  });

  it('a punch hurts it once, stops the clock for an instant and fills the meter', () => {
    const { smash, run, f, car } = started();
    const events = run(1, { hp: true }).concat(run(40));
    assert.deepEqual(types(events), ['attack', 'hit']);
    assert.equal(car.hp, CAR.hp - f.def.attacks.hp.damage);
    assert.equal(smash.hits, 1);
    assert.equal(smash.biggestHit, f.def.attacks.hp.damage);
    assert.equal(smash.specials, 0);
    assert.ok(f.meter > 0);
  });

  it('a punch from far away misses', () => {
    const { run, car } = started(200);
    run(1, { hp: true });
    run(40);
    assert.equal(car.hp, CAR.hp);
  });

  it('says when the meter fills up, and a MAX shot hits several times without filling it', () => {
    const { smash, run, f } = started();
    f.meter = METER.max - 0.01;
    assert.ok(types(run(1, { lp: true }).concat(run(30))).includes('meterFull'));
    const before = smash.hits;
    const events = run(1, { special: true, hp: true }).concat(run(200));
    assert.ok(types(events).includes('super'));
    assert.ok(smash.hits - before > 1);
    assert.equal(smash.specials, 1);
    assert.equal(f.meter, 0);
  });

  it('the specials reach it: the shot from afar, the uppercut and the spin up close', () => {
    const shot = started(200);
    assert.ok(types(shot.run(1, { special: true }).concat(shot.run(90))).includes('shotLanded'));
    for (const hold of [{ down: true }, { right: true }]) {
      const { run, smash } = started();
      const events = run(1, { ...hold, special: true }).concat(run(90));
      assert.ok(types(events).includes('special'));
      assert.ok(smash.hits > 0);
      assert.equal(smash.specials, 1);
    }
  });

  it('cannot be walked through nor thrown', () => {
    const { run, f, car } = started();
    run(120, { right: true });
    assert.equal(f.x, car.x - CAR.solid - f.def.width / 2);
    run(1, { lp: true, lk: true });
    run(60);
    assert.equal(car.hp, CAR.hp);
  });

  it('whoever lands on the roof slides off to the nearer side', () => {
    const { run, f, car } = started();
    f.x = car.x + 10;
    run(60);
    assert.equal(f.x, car.x + CAR.solid + f.def.width / 2);
    assert.equal(f.facing, -1);
  });

  it('the walls stop the teacher', () => {
    const { run, f } = started();
    run(400, { left: true });
    assert.equal(f.x, MARGIN);
  });

  it('wrecked: the clock stops, the teacher celebrates and can walk over the scrap', () => {
    const { smash, run, f, car } = started();
    car.hp = 1;
    const events = run(1, { lp: true }).concat(run(200));
    assert.deepEqual(types(events), ['attack', 'hit', 'wrecked', 'win']);
    assert.equal(f.state, 'win');
    assert.equal(smash.phase, 'over');
    assert.ok(smash.elapsed > 0 && smash.elapsed < 1);
    f.x = car.x;
    run(5);
    assert.equal(f.x, car.x);
  });

  it('time runs out: over, without a celebration', () => {
    const { smash, run, f } = started();
    const events = run(CAR.time * FPS + 200);
    assert.deepEqual(types(events), ['timeUp']);
    assert.equal(smash.secondsLeft, 0);
    assert.equal(smash.wrecked, false);
    assert.equal(f.state, 'idle');
  });
});
