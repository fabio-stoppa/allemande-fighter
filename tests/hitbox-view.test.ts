// The boxes the training HITBOX view draws: the body (cyan), the attack's limb (purple) and
// whatever hits this frame (red), projectiles included.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { THROW } from '../src/core/config.ts';
import { shotBox } from '../src/core/match.ts';
import { fightingMatch, motion, placeClose, QCB, QCF, run, tap } from './helpers.ts';

describe('HITBOX view boxes', () => {
  it('nothing hits while standing; the body is legs, torso and head', () => {
    const { a } = fightingMatch();
    assert.equal(a.activeHitbox, null);
    assert.equal(a.bodyBoxes().length, 3);
    assert.deepEqual(a.hurtboxes(), a.bodyBoxes());
  });

  it('a normal is red only in its active frames; its limb stays hittable through recovery', () => {
    const { match, a } = fightingMatch();
    placeClose(match, 200);
    tap(match, 0, 'mp');
    const atk = a.attack!;
    assert.equal(a.activeHitbox, null); // still winding up
    assert.equal(a.limbBox(), null);
    run(match, atk.startup - a.t + 1);
    assert.deepEqual(a.activeHitbox, a.hitbox(atk));
    assert.ok(a.limbBox());
    assert.equal(a.hurtboxes().length, a.bodyBoxes().length + 1);
    run(match, atk.active);
    assert.equal(a.state, 'attack');
    assert.equal(a.activeHitbox, null);
    assert.ok(a.limbBox());
  });

  it('a throw shows its reach while the hand goes out', () => {
    const { match, a } = fightingMatch();
    placeClose(match, 200); // too far: whiffs
    run(match, 1, { lp: true, lk: true });
    const box = a.activeHitbox!;
    assert.equal(box.x2 - box.x1, a.def.width + THROW.range);
    assert.equal(box.x1, a.x);
    run(match, THROW.startup + 1);
    assert.equal(a.activeHitbox, null);
  });

  it('the spin is red while spinning, the uppercut while it rises', () => {
    const spin = fightingMatch();
    placeClose(spin.match, 200);
    motion(spin.match, QCB, { mk: true });
    assert.equal(spin.a.specialKind, 'rush');
    assert.equal(spin.a.activeHitbox, null);
    run(spin.match, spin.a.def.rush.startup + 2);
    assert.ok(spin.a.rushing);
    assert.ok(spin.a.activeHitbox);

    const up = fightingMatch();
    placeClose(up.match, 200);
    motion(up.match, [{ right: true }, { down: true }, { down: true, right: true }], { mp: true }); // → ↓ ↘ + punch
    assert.equal(up.a.specialKind, 'rising');
    run(up.match, up.a.def.rising.startup + 1);
    assert.ok(up.a.vy > 0);
    assert.ok(up.a.activeHitbox);
    run(up.match, 120);
    assert.equal(up.a.activeHitbox, null);
  });

  it('a projectile special shows nothing on the thrower; the shot has its own box', () => {
    const { match, a } = fightingMatch();
    placeClose(match, 200);
    motion(match, QCF, { mp: true });
    assert.equal(a.state, 'special');
    assert.equal(a.activeHitbox, null);
    run(match, a.def.special.startup + 2);
    const p = match.projectiles[0];
    const box = shotBox(p);
    assert.ok(Math.abs(box.x2 - box.x1 - p.special.size * 0.6) < 1e-9);
    assert.ok(box.x1 < p.x && p.x < box.x2 && box.y1 < p.y && p.y < box.y2);
  });

  it('knocked down, the body is one flat box', () => {
    const { a } = fightingMatch();
    a.setState('knockdown');
    assert.deepEqual(a.bodyBoxes(), [a.hurtbox()]);
  });
});
