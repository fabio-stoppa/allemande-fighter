import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { BODY_PARTS, CROUCH_HEIGHT, LIMB_SHORTER } from '../src/core/config.ts';
import type { FighterData } from '../src/core/types.ts';
import { fighter, fightingMatch, placeClose, run, types } from './helpers.ts';

describe('hurtboxes', () => {
  it('are the legs, torso and head of the body box, the head narrower', () => {
    const { a } = fightingMatch();
    const [legs, torso, head] = a.hurtboxes();
    const half = a.def.width / 2;
    assert.deepEqual(torso, {
      x1: a.x - half,
      x2: a.x + half,
      y1: a.def.height * BODY_PARTS[1].from,
      y2: a.def.height * BODY_PARTS[1].to,
    });
    assert.equal(legs.y1, 0);
    assert.equal(head.y2, a.def.height);
    assert.ok(head.x2 - head.x1 < torso.x2 - torso.x1);
    assert.ok(legs.x2 - legs.x1 < torso.x2 - torso.x1);
  });

  it('shrink with the body when crouching', () => {
    const { match, a } = fightingMatch();
    run(match, 5, { down: true });
    assert.equal(a.hurtboxes()[2].y2, Math.round(a.def.height * CROUCH_HEIGHT));
  });

  it('a jab that only reaches the edge of the torso misses the narrower head', () => {
    const { a } = fightingMatch({ defs: [fighter(), fighter()] });
    const edge = a.x + a.def.width / 2 - 1;
    const atHead = { x1: edge, x2: edge + 10, y1: a.def.height * 0.9, y2: a.def.height };
    const atTorso = { x1: edge, x2: edge + 10, y1: a.def.height * 0.6, y2: a.def.height * 0.7 };
    assert.equal(a.hurtBy(atHead), undefined);
    assert.ok(a.hurtBy(atTorso));
  });

  it('lying down, there is one flat box', () => {
    const { a } = fightingMatch();
    a.setState('knockdown');
    assert.deepEqual(a.hurtboxes(), [a.hurtbox()]);
  });
});

describe('the attacking limb can be hit', () => {
  it('only once the attack is out', () => {
    const { match, a } = fightingMatch();
    const hk = a.def.attacks.hk;
    run(match, 1, { hk: true });
    let frames = 0;
    while (!a.limbBox() && frames < 60) {
      assert.equal(a.hurtboxes().length, BODY_PARTS.length);
      run(match, 1);
      frames++;
    }
    // out right after the windup, and over the attack's own area
    assert.equal(a.state, 'attack');
    assert.equal(a.t, hk.startup + 1);
    assert.deepEqual(a.limbBox(), { x1: a.x, x2: a.x + hk.reach - LIMB_SHORTER, y1: hk.y, y2: hk.y + hk.h });
    assert.equal(a.hurtboxes().length, BODY_PARTS.length + 1);
  });

  it('a whiffed heavy kick gets punished on the leg, out of reach of the body', () => {
    const { match, a, b } = fightingMatch();
    // the kick falls short of B, and B's jab can't reach A's body, only the leg
    const d = 90;
    placeClose(match, d);
    assert.ok(d - a.def.width / 2 > b.def.attacks.lp.reach);
    assert.ok(d - b.def.width / 2 > a.def.attacks.hk.reach);
    run(match, 1, { hk: true });
    run(match, a.def.attacks.hk.startup);
    const events = run(match, 8, {}, { lp: true });
    assert.ok(events.some(e => e.type === 'hit' && e.target === a));
    assert.ok(!events.some(e => e.type === 'hit' && e.target === b));
  });
});

describe('jumping attacks', () => {
  /** A jumps straight up next to B; once its feet are `feet` high, it's moved to `dx` before B and presses `button`. */
  function jumpAttack(dx: number, button: 'lp' | 'hk', feet = 60) {
    const { match, a, b } = fightingMatch();
    placeClose(match, 80);
    run(match, 3, { up: true });
    while (a.y < feet) run(match, 1);
    a.x = b.x - dx;
    const events = run(match, 1, { [button]: true }).concat(run(match, 12));
    return events.some(e => (e.type === 'hit' || e.type === 'block') && e.target === b);
  }

  it('hit an opponent in front of them (a jump-in kick)', () => {
    assert.ok(jumpAttack(28, 'hk'));
    assert.ok(jumpAttack(36, 'hk'));
  });

  it('miss an opponent right below or behind them', () => {
    assert.ok(!jumpAttack(0, 'lp'));
    assert.ok(!jumpAttack(-6, 'lp'));
    assert.ok(!jumpAttack(0, 'hk'));
  });
});

describe('jumping punches', () => {
  /** A jumps straight up right in front of B and punches once its feet are at `feet` (rising or falling). */
  function punchAt(button: 'lp' | 'mp' | 'hp', falling: boolean, feet: number) {
    const { match, a, b } = fightingMatch();
    placeClose(match, 34);
    run(match, 3, { up: true });
    while (!(a.airborne && (falling ? a.vy < 0 : true) && (falling ? a.y <= feet : a.y >= feet))) run(match, 1);
    const events = run(match, 1, { [button]: true }).concat(run(match, 10));
    return events.some(e => (e.type === 'hit' || e.type === 'block') && e.target === b);
  }

  it('go over a standing opponent at the top of the jump', () => {
    const { a } = fightingMatch();
    const apex = a.def.height * 0.85;
    for (const p of ['lp', 'mp', 'hp'] as const) assert.ok(!punchAt(p, false, apex), p);
  });

  it('land on the way down, at head height', () => {
    const { a } = fightingMatch();
    for (const p of ['lp', 'mp', 'hp'] as const) assert.ok(punchAt(p, true, a.def.height), p);
  });
});

describe('crouching under attacks', () => {
  /** p1 throws `move` from close while p2 crouches (holding down, not blocking): did it hit? */
  function hitsCrouching(defs: [FighterData, FighterData], move: 'lp' | 'hp' | 'mk'): boolean {
    const { match } = fightingMatch({ defs });
    placeClose(match);
    run(match, 6, {}, { down: true });
    const events = [...run(match, 1, { [move]: true }, { down: true }), ...run(match, 30, {}, { down: true })];
    return types(events).includes('hit');
  }

  it('standing punches hit a teacher with the default crouch', () => {
    assert.equal(fighter().crouch, CROUCH_HEIGHT);
    assert.ok(hitsCrouching([fighter(), fighter()], 'lp'));
    assert.ok(hitsCrouching([fighter(), fighter()], 'hp'));
  });

  it('a teacher who crouches low ducks under standing punches, not under kicks', () => {
    const low = fighter({ crouch: 0.55 });
    assert.equal(hitsCrouching([fighter(), low], 'lp'), false);
    assert.equal(hitsCrouching([fighter(), low], 'hp'), false);
    assert.ok(hitsCrouching([fighter(), low], 'mk'));
  });

  it('a move raised in fighter.json goes over a crouch the others still hit', () => {
    const tall = fighter({ attacks: { punch: {}, hp: { y: 56 } } });
    assert.equal(tall.attacks.hp.y, 56);
    assert.equal(hitsCrouching([tall, fighter()], 'hp'), false);
    assert.ok(hitsCrouching([tall, fighter()], 'lp'));
  });
});
