import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CpuControls, SpecialSpammer } from '../src/core/ai.ts';
import { Controls } from '../src/core/controls.ts';
import { INTRO_FRAMES, Match, type MatchEvent } from '../src/core/match.ts';
import type { ButtonState } from '../src/core/types.ts';
import { fighter, fightingMatch, types } from './helpers.ts';

/** A die roll that blocks but doesn't parry at level 1 (block chance 0.7, parry 0.25). */
const BLOCK_ROLL = 0.3;

/** Predictable "random" generator, so the tests always give the same result. */
function seeded(seed = 1): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function cpuMatch(seed = 1) {
  const human = new Controls();
  const cpu = new CpuControls({ random: seeded(seed) });
  const match = new Match([fighter(), fighter()], [human, cpu]);
  const step = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      human.set({});
      cpu.think(match.fighters[1], match.fighters[0], match);
      match.step();
    }
  };
  return { match, cpu, step };
}

describe('CPU', () => {
  it('stays still during the intro', () => {
    const { match, step } = cpuMatch();
    const x = match.fighters[1].x;
    step(INTRO_FRAMES - 1);
    assert.equal(match.fighters[1].x, x);
  });

  it('approaches or attacks from afar', () => {
    const { match, step } = cpuMatch();
    const [human, cpu] = match.fighters;
    const startDist = cpu.x - human.x;
    step(INTRO_FRAMES + 120);
    const moved = cpu.x - human.x < startDist;
    assert.ok(moved || human.hp < 100, 'the CPU should have closed in or landed a special');
  });

  it('eventually beats a player who stands still', () => {
    for (const seed of [1, 7, 42]) {
      const { match, step } = cpuMatch(seed);
      step(INTRO_FRAMES + 60 * 50);
      assert.ok(match.fighters[0].hp < 100, `seed ${seed}: the CPU landed nothing`);
    }
  });

  it('presses nothing after losing', () => {
    const { match, cpu, step } = cpuMatch();
    step(INTRO_FRAMES);
    match.fighters[1].hp = 0;
    cpu.think(match.fighters[1], match.fighters[0], match);
    assert.deepEqual(cpu.held, {});
  });
});

describe('CPU reactions', () => {
  /**
   * A CPU whose dice always roll `roll`: 0 takes every reaction (parries first); BLOCK_ROLL blocks.
   */
  function alwaysMatch(roll = 0) {
    const human = new Controls();
    const cpu = new CpuControls({ level: 1, random: () => roll });
    const match = new Match([fighter(), fighter()], [human, cpu]);
    for (let i = 0; i < INTRO_FRAMES; i++) match.step();
    const [p, c] = match.fighters;
    p.x = 220;
    c.x = 270;
    p.facing = 1;
    c.facing = -1;
    return { match, cpu, p, c, human };
  }

  it('blocks standing against a nearby attack', () => {
    const { match, cpu, p, c, human } = alwaysMatch(BLOCK_ROLL);
    human.set({ mp: true });
    match.step();
    assert.equal(p.state, 'attack');
    cpu.think(c, p, match);
    assert.equal(cpu.plan, 'block');
    assert.deepEqual(cpu.held, { right: true });
  });

  it('blocks low against a low attack', () => {
    const { match, cpu, p, c, human } = alwaysMatch(BLOCK_ROLL);
    human.set({ down: true, lk: true });
    match.step();
    assert.equal(p.attack?.level, 'low');
    cpu.think(c, p, match);
    assert.equal(cpu.plan, 'lowBlock');
    assert.deepEqual(cpu.held, { right: true, down: true });
  });

  it('parries: lets go of the stick, then taps forward just before the attack lands', () => {
    const { match, cpu, p, c, human } = alwaysMatch();
    human.set({ hk: true });
    match.step();
    cpu.think(c, p, match);
    assert.deepEqual(cpu.held, {}, 'waits with the stick released');
    const events: MatchEvent[] = [];
    for (let i = 0; i < 20 && p.state === 'attack'; i++) {
      human.set({});
      cpu.think(c, p, match);
      events.push(...match.step());
    }
    assert.ok(types(events).includes('parry'));
    assert.equal(c.hp, 100);
  });

  it('parries a low attack with ↘', () => {
    const { match, cpu, p, c, human } = alwaysMatch();
    human.set({ down: true, mk: true });
    match.step();
    const held: ButtonState[] = [];
    for (let i = 0; i < 20 && p.state === 'attack'; i++) {
      human.set({ down: true });
      cpu.think(c, p, match);
      held.push(cpu.held);
      match.step();
    }
    assert.ok(
      held.some(h => h.left && h.down),
      'tapped ↘ (forward is ← for the CPU on the right)',
    );
    assert.equal(c.hp, 100);
  });

  it('never parries while holding a charge', () => {
    const { match, cpu, p, c, human } = alwaysMatch();
    cpu.plan = 'charge';
    human.set({ mp: true });
    match.step();
    cpu.think(c, p, match);
    assert.equal(cpu.plan, 'block');
  });

  it('anti-airs an incoming jump', () => {
    const { match, cpu, p, c } = alwaysMatch();
    p.y = 40; // airborne
    p.vy = -2; // falling toward the CPU
    cpu.think(c, p, match);
    // rising uppercut (ESP + ↓) or crouching heavy punch (↓ + hp); the plan itself already went back to idle
    const h = cpu.held;
    assert.ok(h.down && (h.special || h.hp), `buttons were ${JSON.stringify(h)}`);
  });
});

describe('training dummy that spams specials', () => {
  /** The specials B starts while the spammer drives it (A just stands there, life refilled). */
  const spam = (max: boolean, inputs?: 'charge') => {
    const defs = [fighter({ name: 'A' }), fighter({ name: 'B', ...(inputs ? { inputs } : {}) })] as const;
    const { match, a, b, c2 } = fightingMatch({ defs: [...defs] });
    const dummy = new SpecialSpammer(max);
    const started: string[] = [];
    let was = false;
    for (let i = 0; i < 2000 && started.length < 4; i++) {
      c2.set(dummy.buttons(b, match));
      match.fighters[0].controls.set({});
      match.step();
      a.hp = a.maxHp;
      const now = b.state === 'special';
      if (now && !was) started.push(`${b.specialKind}${b.maxSpecial ? '+max' : ''}`);
      was = now;
    }
    return started;
  };

  it('fires the three specials in turn', () => {
    assert.deepEqual(spam(false), ['projectile', 'rising', 'rush', 'projectile']);
  });

  it('fires the MAX ones, filling the meter itself', () => {
    assert.deepEqual(spam(true), ['projectile+max', 'rising+max', 'rush+max', 'projectile+max']);
  });

  it('charges first for a charge teacher', () => {
    assert.deepEqual(spam(false, 'charge'), ['projectile', 'rising', 'rush', 'projectile']);
    assert.deepEqual(spam(true, 'charge').slice(0, 3), ['projectile+max', 'rising+max', 'rush+max']);
  });
});
