// The CPU juggles a falling opponent with a special (see juggleWith and Fighter.juggleable).
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CpuControls, heightIn, juggleWith } from '../src/core/ai.ts';
import { JUGGLE } from '../src/core/config.ts';
import { Controls } from '../src/core/controls.ts';
import { INTRO_FRAMES, Match, type MatchEvent } from '../src/core/match.ts';
import { fighter, placeClose, types } from './helpers.ts';

/** P1 knocked into the air right in front of the CPU (P2), from a hit that `juggle`s or not. */
function juggleSpot(level: number, roll: number, juggle = true) {
  const cpu = new CpuControls({ level, random: () => roll });
  const match = new Match([fighter(), fighter()], [new Controls(), cpu]);
  for (let i = 0; i < INTRO_FRAMES; i++) match.step();
  placeClose(match, 34);
  const [human, me] = match.fighters;
  human.knockDown(0, 4, juggle);
  human.y = 10;
  const step = (frames: number): MatchEvent[] => {
    const events: MatchEvent[] = [];
    for (let i = 0; i < frames; i++) {
      cpu.think(me, human, match);
      events.push(...match.step());
    }
    return events;
  };
  return { match, human, me, step };
}

describe('CPU juggles', () => {
  it('picks a special that catches a falling body in time', () => {
    const { human, me } = juggleSpot(1, 0);
    assert.ok(['rising', 'rush'].includes(juggleWith(me, human) ?? ''));
  });

  it("finds nothing when the fall can't be juggled, is used up, or is out of reach", () => {
    assert.equal(juggleWith(juggleSpot(1, 0, false).me, juggleSpot(1, 0, false).human), null);
    const used = juggleSpot(1, 0);
    used.human.juggleMoves = JUGGLE.moves;
    used.human.juggleSource = {};
    assert.equal(juggleWith(used.me, used.human), null);
    const far = juggleSpot(1, 0);
    far.human.x -= 200;
    assert.equal(juggleWith(far.me, far.human), null);
  });

  it('the hard CPU lands the juggle', () => {
    const { human, step } = juggleSpot(1, 0);
    assert.ok(types(step(30)).includes('hit'));
    assert.ok(human.juggleMoves >= 1);
  });

  it("the easy CPU doesn't try", () => {
    const { step } = juggleSpot(0, 0.5);
    assert.ok(!types(step(30)).includes('hit'));
  });

  it('the hard CPU cancels its uppercut into the MAX and juggles', () => {
    const { human, me, match, step } = juggleSpot(1, 0);
    human.knockDown(0, 0);
    human.y = 0;
    human.setState('idle');
    me.meter = 100;
    me.startRising(1, match);
    step(90);
    assert.ok(me.maxSpecial || me.meter === 0, 'used the MAX');
    assert.equal(human.juggleMoves, 1);
  });

  it('heightIn follows the fall down to the floor', () => {
    const { human } = juggleSpot(1, 0);
    assert.equal(heightIn(human, 0), 10);
    assert.ok(heightIn(human, 2) > 10);
    assert.equal(heightIn(human, 200), 0);
  });
});
