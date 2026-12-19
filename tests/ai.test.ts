import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CpuControls } from '../src/core/ai.ts';
import { Controls } from '../src/core/controls.ts';
import { INTRO_FRAMES, Match } from '../src/core/match.ts';
import { fighter } from './helpers.ts';

/** Gerador "aleatório" previsível, para os testes darem sempre o mesmo resultado. */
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
  it('fica parada durante a introdução', () => {
    const { match, step } = cpuMatch();
    const x = match.fighters[1].x;
    step(INTRO_FRAMES - 1);
    assert.equal(match.fighters[1].x, x);
  });

  it('se aproxima ou ataca de longe', () => {
    const { match, step } = cpuMatch();
    const [human, cpu] = match.fighters;
    const startDist = cpu.x - human.x;
    step(INTRO_FRAMES + 120);
    const moved = cpu.x - human.x < startDist;
    assert.ok(moved || human.hp < 100, 'a CPU deveria ter chegado perto ou acertado um especial');
  });

  it('derrota um jogador parado em algum momento', () => {
    for (const seed of [1, 7, 42]) {
      const { match, step } = cpuMatch(seed);
      step(INTRO_FRAMES + 60 * 50);
      assert.ok(match.fighters[0].hp < 100, `seed ${seed}: a CPU não acertou nada`);
    }
  });

  it('não aperta nada depois de perder', () => {
    const { match, cpu, step } = cpuMatch();
    step(INTRO_FRAMES);
    match.fighters[1].hp = 0;
    cpu.think(match.fighters[1], match.fighters[0], match);
    assert.deepEqual(cpu.held, {});
  });
});
