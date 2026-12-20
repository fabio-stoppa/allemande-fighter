import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CpuControls } from '../src/core/ai.ts';
import { Controls } from '../src/core/controls.ts';
import { INTRO_FRAMES, Match } from '../src/core/match.ts';
import { fighter } from './helpers.ts';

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
