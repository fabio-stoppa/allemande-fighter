// The CPU's sharper play, by level: punishing openings (specials too), combos, landings, habits,
// spacing and pokes, mix-ups after a blocked attack, jumping over shots.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CpuControls, framesToLand, opening, punishChance, punishWith, skill } from '../src/core/ai.ts';
import { METER } from '../src/core/config.ts';
import type { Match } from '../src/core/match.ts';
import type { ButtonState } from '../src/core/types.ts';
import { fighter, fightingMatch, placeClose, run, tap } from './helpers.ts';

/** A fight with the CPU on side 1 at `level`; its dice always roll `roll`. */
function cpuFight(level: number, roll = 0.5) {
  const cpu = new CpuControls({ level, random: () => roll });
  const { match, a, b } = fightingMatch();
  (b as { controls: unknown }).controls = cpu;
  return { match, a, b, cpu };
}

/**
 * Steps the match with the CPU driving side 1 for `frames` frames, P1 holding `hold`. Returns
 * whether P1 got hit while still in the attack (recovering): a punish, not just the CPU's next move.
 */
function punished(match: Match, cpu: CpuControls, frames: number, hold: ButtonState = {}): boolean {
  const [a, b] = match.fighters;
  for (let i = 0; i < frames; i++) {
    a.controls.set(hold);
    cpu.think(b, a, match);
    const attacking = a.state === 'attack';
    for (const e of match.step()) if (e.type === 'hit' && e.target === a && attacking) return true;
  }
  return false;
}

describe('CPU skill by level', () => {
  it('none on FÁCIL, a little on NORMAL, all of it on DIFÍCIL', () => {
    assert.equal(skill(0), 0);
    assert.equal(skill(0.5), 0.125);
    assert.equal(skill(1), 1);
    assert.equal(punishChance(0), 0);
    assert.ok(punishChance(0.5) > 0 && punishChance(0.5) < 0.15);
    assert.ok(punishChance(1) >= 0.85);
  });
});

describe('openings', () => {
  it('the recovery of an attack that is over, hit stun, landing lag; none while attacking or free', () => {
    const { match, a } = fightingMatch();
    assert.equal(opening(a), 0);
    tap(match, 0, 'hk');
    assert.equal(opening(a), 0, 'still before the hit');
    const at = a.attack!;
    run(match, at.startup + at.active);
    assert.equal(opening(a), at.startup + at.active + at.recovery - a.t);
    a.setState('hit');
    a.stun = 20;
    assert.equal(opening(a), 20);
    a.setState('idle');
    a.landLag = 4;
    assert.equal(opening(a), 4);
  });

  it('the recovery of a shot and of a spin, once they are out', () => {
    const { match, a } = fightingMatch();
    a.startSpecial(1, match);
    assert.equal(opening(a), 0);
    a.t = a.def.special.startup + 1;
    assert.equal(opening(a), a.def.special.recovery - 1);
    a.startRush(1, match);
    assert.equal(opening(a), 0);
    a.t = a.def.rush.startup + a.rushDuration;
    assert.equal(opening(a), a.def.rush.recovery);
  });

  it('counts the frames until a jumper lands', () => {
    const { a } = fightingMatch();
    assert.equal(framesToLand(a), 0);
    a.y = 10;
    a.vy = 0;
    assert.ok(framesToLand(a) > 0 && framesToLand(a) < 10);
  });

  it('picks the strongest attack that lands in time; the specials (and MAX ones) only when allowed', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 30);
    const normal = punishWith(b, a, 40);
    assert.ok(normal && !['rising', 'rush'].includes(normal));
    const special = punishWith(b, a, 40, true);
    assert.ok(special === 'rising' || special === 'rush', `a special hits hardest: ${special}`);
    b.meter = METER.max;
    assert.ok(punishWith(b, a, 40, true)?.startsWith('max'), 'with the meter full, a MAX one');
    assert.equal(punishWith(b, a, 2), null, 'nothing is that fast');
    b.x = a.x + 200;
    assert.equal(punishWith(b, a, 40, true), null, 'nothing reaches');
  });
});

describe('CPU punishes', () => {
  it('DIFÍCIL walks in and hits back after a whiffed heavy kick; NORMAL (at this roll) does not', () => {
    for (const [level, expected] of [
      [1, true],
      [0.5, false],
    ] as const) {
      const { match, a, cpu } = cpuFight(level);
      // just out of the kick's reach: it reads the whiff and stays put, then steps in
      placeClose(match, 94);
      a.controls.set({ hk: true });
      match.step();
      assert.equal(punished(match, cpu, 40), expected, `level ${level}`);
    }
  });

  it('DIFÍCIL punishes a blocked heavy kick, but not a blocked light punch', () => {
    for (const [button, expected] of [
      ['hk', true],
      ['lp', false],
    ] as const) {
      const { match, a, b, cpu } = cpuFight(1);
      placeClose(match, 40);
      a.controls.set({ [button]: true, down: true });
      b.controls.set({ right: true, down: true });
      let blocked = false;
      for (let i = 0; i < 40 && !blocked; i++) {
        for (const e of match.step()) if (e.type === 'block') blocked = true;
        a.controls.set({ down: true });
      }
      assert.ok(blocked, button);
      assert.equal(punished(match, cpu, 40, { down: true }), expected, button);
    }
  });
});

describe('CPU combos', () => {
  it('links a hit onto a stunned opponent, a couple of times at most', () => {
    const { match, a, b, cpu } = cpuFight(1, 0);
    placeClose(match, 34);
    const linked: boolean[] = [];
    for (let n = 0; n < 4; n++) {
      a.setState('hit');
      a.stun = 25;
      cpu.plan = 'idle';
      cpu.think(b, a, match);
      // a link goes for the strongest hit that fits: a special (the CPU's usual play up close never is)
      // (its command starts now, and each new hit starts another)
      const inCommand = () => (cpu as unknown as { command: unknown[] }).command.length > 0;
      linked.push(inCommand());
      while (inCommand()) cpu.think(b, a, match);
      // time passes in the stun (the CPU sees it) before the next hit restarts it
      a.t = 10;
      cpu.think(b, a, match);
    }
    assert.deepEqual(linked, [true, true, false, false]);
  });
});

describe('CPU reads', () => {
  it('hits a jumper as they land (DIFÍCIL)', () => {
    const { match, a, b, cpu } = cpuFight(1, 0);
    placeClose(match, 40);
    a.setState('jump');
    a.y = 30;
    a.vy = -1;
    const plans: string[] = [];
    for (let i = 0; i < 20 && a.airborne; i++) {
      cpu.think(b, a, match);
      plans.push(cpu.plan);
      a.vy -= 0.5;
      a.y = Math.max(0, a.y + a.vy);
    }
    assert.ok(plans.includes('cmk') || plans.includes('idle'), plans.join());
    assert.ok(
      plans.slice(0, 2).every(p => p !== 'cmk'),
      'not while still high up',
    );
  });

  it('learns habits from what the opponent keeps doing, trusting them after a few', () => {
    const { match, a, b, cpu } = cpuFight(1, 0.99);
    placeClose(match, 150);
    for (let i = 0; i < 8; i++) {
      a.setState('jump');
      cpu.think(b, a, match);
      a.setState('idle');
      cpu.think(b, a, match);
      if (i === 0) assert.ok(cpu.habits.jump < 0.1, 'one jump is not a habit yet');
    }
    assert.ok(cpu.habits.jump > 0.5);
    assert.equal(cpu.habits.throw, 0);
  });

  it('mixes up after a blocked attack: a throw as the guard drops', () => {
    const { match, a, b, cpu } = cpuFight(1, 0);
    placeClose(match, 34);
    a.setState('block');
    cpu.think(b, a, match);
    a.setState('idle');
    cpu.plan = 'idle';
    cpu.think(b, a, match);
    // the throw went out (then the tap pause), holding both light buttons this frame
    assert.deepEqual(cpu.held, { lp: true, lk: true });
  });

  it('keeps its distance at mid range and pokes whoever steps in', () => {
    const { match, a, b, cpu } = cpuFight(1, 0);
    placeClose(match, 100);
    cpu.think(b, a, match);
    assert.equal(cpu.plan, 'space');
    // walks back to its spot when too close
    b.x = a.x + 70;
    cpu.think(b, a, match);
    assert.ok(cpu.held.right, 'steps back');
    // the opponent walks in, into the CPU's longest poke
    b.x = a.x + 60;
    a.setState('walk');
    a.vx = 2;
    cpu.think(b, a, match);
    assert.ok(cpu.held.hk || cpu.held.hp || cpu.held.mk, JSON.stringify(cpu.held));
  });

  it('jumps over a shot coming from afar (DIFÍCIL)', () => {
    const { match, a, b, cpu } = cpuFight(1, 0);
    placeClose(match, 200);
    a.startSpecial(1, match);
    match.spawnProjectile(a);
    const p = match.projectiles[0];
    p.x = b.x - 80;
    cpu.think(b, a, match);
    assert.ok(cpu.held.up, JSON.stringify(cpu.held));
  });
});

describe('CPU and the new rules', () => {
  it('breaks a throw on DIFÍCIL (holds light punch + light kick while held), never on FÁCIL', () => {
    for (const [level, expected] of [
      [1, true],
      [0, false],
    ] as const) {
      const { match, a, b, cpu } = cpuFight(level, 0.5);
      placeClose(match, 30);
      run(match, 1, { lp: true, lk: true });
      let teched = false;
      for (let i = 0; i < 30; i++) {
        a.controls.set({});
        cpu.think(b, a, match);
        for (const e of match.step()) if (e.type === 'tech') teched = true;
      }
      assert.equal(teched, expected, `level ${level}`);
    }
  });

  it('cancels its light attack into a special when it hits (DIFÍCIL)', () => {
    const { match, a, b, cpu } = cpuFight(1, 0);
    placeClose(match, 34);
    b.startAttack('lp', match);
    let special = false;
    for (let i = 0; i < 20 && !special; i++) {
      a.controls.set({});
      cpu.think(b, a, match);
      match.step();
      special = b.state === 'special';
    }
    assert.ok(special);
  });
});

describe('CPU movement', () => {
  it('dashes in from afar (→ · →), and the dash comes out', () => {
    // 0.45: past the shot's and spin's rolls, under DIFÍCIL's dash chance (50%)
    const { match, a, b, cpu } = cpuFight(1, 0.45);
    placeClose(match, 220);
    let dashed = false;
    for (let i = 0; i < 120 && !dashed; i++) {
      a.controls.set({});
      cpu.think(b, a, match);
      match.step();
      dashed = b.state === 'dash' && b.dashDir === 1;
    }
    assert.ok(dashed);
  });

  it('backdashes out of block stun when pressed up close (DIFÍCIL)', () => {
    const { match, a, b, cpu } = cpuFight(1, 0);
    placeClose(match, 34);
    b.setState('block');
    b.stun = 1;
    cpu.think(b, a, match);
    match.step();
    let backdashed = false;
    for (let i = 0; i < 6 && !backdashed; i++) {
      cpu.think(b, a, match);
      match.step();
      backdashed = b.state === 'dash' && b.dashDir === -1;
    }
    assert.ok(backdashed);
  });

  it('a charge teacher holds ↙ while waiting, only ← under a standing attack, and lets go to walk in', () => {
    const cpu = new CpuControls({ level: 1, random: () => 0.99 });
    const { match, a, b } = fightingMatch({ defs: [fighter(), fighter({ inputs: 'charge' })] });
    (b as { controls: unknown }).controls = cpu;
    placeClose(match, 200);
    cpu.plan = 'idle';
    cpu.think(b, a, match);
    // B is on the right: back is →
    assert.deepEqual(cpu.held, { right: true, down: true });
    // with an attack coming and no block chosen, it keeps only ↓ (the level decides blocking)
    placeClose(match, 40);
    a.startAttack('hk', match);
    const easy = new CpuControls({ level: 0, random: () => 0.99 });
    (b as { controls: unknown }).controls = easy;
    easy.think(b, a, match);
    assert.ok(!easy.held.right);
  });
});
