import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { MatchEvent } from '../src/core/match.ts';
import { FightStats } from '../src/core/stats.ts';
import { fightingMatch, placeClose, tap, run } from './helpers.ts';

test('a landed punch counts for the attacker, with the damage it did', () => {
  const { match, b } = fightingMatch();
  placeClose(match);
  const hp = b.hp;
  const events = [...tap(match, 0, 'lp'), ...run(match, 20)];
  const stats = new FightStats();
  stats.add(events, match.fighters);
  assert.equal(stats.sides[0].hits, 1);
  assert.equal(stats.sides[0].damage, hp - b.hp);
  assert.equal(stats.sides[0].bestCombo, 1);
  assert.equal(stats.sides[1].hits, 0);
});

test('the best combo is the longest run of hits before the target recovers, the K.O. blow included', () => {
  const { match, b } = fightingMatch();
  const stats = new FightStats();
  const hit: MatchEvent = { type: 'hit', target: b, x: 0, y: 0, damage: 5 };
  const land = (state: typeof b.state) => {
    b.state = state;
    stats.add([hit], match.fighters);
  };
  land('hit');
  land('hit');
  b.state = 'idle';
  stats.add([], match.fighters);
  land('hit');
  assert.equal(stats.sides[0].bestCombo, 2);
  land('knockdown');
  land('ko');
  assert.equal(stats.sides[0].bestCombo, 3);
  // the next round starts from zero
  land('hit');
  assert.equal(stats.sides[0].bestCombo, 3);
  assert.equal(stats.sides[0].hits, 6);
});

test('blocks and parries count for who defended; a MAX special counts once', () => {
  const { match, a, b } = fightingMatch();
  const stats = new FightStats();
  stats.add(
    [
      { type: 'block', target: b, x: 0, y: 0 },
      { type: 'parry', target: b, x: 0, y: 0 },
      { type: 'special', fighter: a, name: 'x' },
    ],
    match.fighters,
  );
  a.maxSpecial = true;
  stats.add(
    [
      { type: 'super', fighter: a, name: 'x' },
      { type: 'special', fighter: a, name: 'x' },
    ],
    match.fighters,
  );
  assert.equal(stats.sides[1].blocks, 1);
  assert.equal(stats.sides[1].parries, 1);
  assert.equal(stats.sides[0].specials, 2);
});
