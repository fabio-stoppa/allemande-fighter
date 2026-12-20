// Os golpes do Street Fighter: agachar, golpes agachados e no ar, alturas da defesa,
// rasteira, agarrão e levantar do chão.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sheetFrame } from '../src/core/animation.ts';
import {
  CROUCH_HEIGHT,
  DEFAULT_SHEET,
  GETUP_FRAMES,
  KNOCKDOWN_FRAMES,
  THROW,
  withDefaults,
} from '../src/core/config.ts';
import { validateFighter } from '../src/content/validate.ts';
import { fighter, fightingMatch, placeClose, run, tap, types } from './helpers.ts';

describe('agachar', () => {
  it('segurando ↓ agacha, não anda e fica mais baixo', () => {
    const { match, a } = fightingMatch();
    const x = a.x;
    run(match, 5, { down: true, right: true });
    assert.equal(a.state, 'crouch');
    assert.equal(a.pose, 'crouch');
    assert.equal(a.x, x);
    assert.equal(a.hurtbox().y2, Math.round(a.def.height * CROUCH_HEIGHT));
    run(match, 1);
    assert.equal(a.state, 'idle');
    assert.equal(a.hurtbox().y2, a.def.height);
  });

  it('golpe alto passa por cima de quem está agachado', () => {
    const { match, b } = fightingMatch({ defs: [fighter({ attacks: { hp: { y: 60 } } }), fighter()] });
    placeClose(match);
    run(match, 1, { hp: true }, { down: true });
    run(match, 30, {}, { down: true });
    assert.equal(b.hp, 100);
  });
});

describe('golpes agachados e no ar', () => {
  it('↓ + botão faz o golpe agachado', () => {
    for (const name of ['lp', 'mp', 'hp', 'lk', 'mk', 'hk'] as const) {
      const { match, a } = fightingMatch();
      run(match, 1, { down: true, [name]: true });
      assert.equal(a.attackName, `c${name}`);
      assert.equal(a.pose, `c${name}`);
      assert.ok(a.crouching);
    }
  });

  it('depois do golpe agachado continua agachado se ainda segura ↓', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { down: true, lk: true });
    run(match, 30, { down: true });
    assert.equal(a.state, 'crouch');
  });

  it('no ar, o botão faz o golpe pulando', () => {
    const { match, a } = fightingMatch();
    run(match, 12, { up: true });
    assert.ok(a.airborne);
    tap(match, 0, 'hk');
    assert.equal(a.attackName, 'jhk');
    assert.equal(a.attack?.level, 'overhead');
  });

  it('soco forte agachado derruba quem vem pulando', () => {
    const { match, b } = fightingMatch();
    placeClose(match, 30);
    b.y = 30;
    b.vy = -1;
    b.setState('jump');
    run(match, 1, { down: true, hp: true });
    run(match, 8, { down: true });
    assert.ok(b.hp < 100);
    assert.equal(b.state, 'knockdown');
  });
});

describe('altura da defesa', () => {
  it('chute agachado é baixo: em pé não defende', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    run(match, 1, { down: true, mk: true }, { right: true });
    const events = run(match, 12, { down: true }, { right: true });
    assert.ok(types(events).includes('hit'));
    assert.equal(b.hp, 100 - b.def.attacks.cmk.damage);
  });

  it('agachado segurando para trás (↙) defende o golpe baixo', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    run(match, 1, { down: true, mk: true }, { right: true, down: true });
    const events = run(match, 12, { down: true }, { right: true, down: true });
    assert.ok(types(events).includes('block'));
    assert.equal(b.pose, 'crouchBlock');
  });

  it('golpe pulando só se defende em pé', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    b.controls.set({ right: true, down: true });
    assert.equal(b.isBlocking(a.x, 'overhead'), false);
    assert.equal(b.isBlocking(a.x, 'low'), true);
    assert.equal(b.isBlocking(a.x, 'mid'), true);
    b.controls.set({ right: true });
    assert.equal(b.isBlocking(a.x, 'overhead'), true);
    assert.equal(b.isBlocking(a.x, 'low'), false);
  });
});

describe('cair e levantar', () => {
  it('a rasteira derruba; caído não apanha; depois levanta', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    run(match, 1, { down: true, hk: true });
    run(match, 14, { down: true });
    assert.equal(b.state, 'knockdown');
    assert.ok(b.invulnerable);
    const hp = b.hp;
    run(match, 30);
    placeClose(match);
    tap(match, 0, 'lp');
    run(match, 8);
    assert.equal(b.hp, hp);
    run(match, KNOCKDOWN_FRAMES + GETUP_FRAMES + 20);
    assert.equal(b.state, 'idle');
    assert.ok(!b.invulnerable);
  });

  it('quem apanha no ar cai no chão', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    b.y = 20;
    b.vy = 1;
    b.setState('jump');
    match.applyHit(b, 5, 2, match.fighters[0].x, b.x, 40);
    assert.equal(b.state, 'knockdown');
  });
});

describe('agarrão', () => {
  /** P1 aperta soco fraco + chute fraco (segurando `hold`) e espera a mão chegar. */
  const grab = (match: Parameters<typeof run>[0], hold: object = {}, p2: object = {}) =>
    run(match, 1, { ...hold, lp: true, lk: true }, p2).concat(run(match, THROW.startup, hold, p2));

  it('soco fraco + chute fraco de perto agarra (não dá para defender)', () => {
    const { match, a, b } = fightingMatch();
    // bem perto: segurando para trás, B se afasta um pouco enquanto a mão chega
    placeClose(match, 30);
    const events = grab(match, {}, { right: true });
    assert.equal(a.state, 'throw');
    assert.ok(a.throwHit);
    assert.ok(types(events).includes('throw'));
    assert.equal(b.hp, 100 - THROW.damage);
    assert.equal(b.state, 'knockdown');
    run(match, 10);
    assert.ok(b.x > a.x);
  });

  it('dá para apertar os dois quase juntos (o segundo até 3 quadros depois)', () => {
    const { match, a } = fightingMatch();
    placeClose(match);
    run(match, 1, { lp: true });
    assert.equal(a.attackName, 'lp');
    run(match, 1, { lp: true });
    run(match, 1, { lp: true, lk: true });
    assert.equal(a.state, 'throw');
  });

  it('segurando para trás, joga o adversário para o outro lado', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    grab(match, { left: true });
    assert.ok(a.throwHit);
    run(match, 20);
    assert.ok(b.x < a.x);
  });

  it('de longe, erra e fica aberto um tempo', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 90);
    grab(match);
    assert.equal(a.state, 'throw');
    assert.ok(!a.throwHit);
    assert.equal(b.hp, 100);
    run(match, THROW.whiff - THROW.startup - 2);
    assert.equal(a.state, 'throw');
    run(match, 4);
    assert.equal(a.state, 'idle');
  });

  it('não agarra quem está apanhando', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    b.setState('hit');
    b.stun = 30;
    grab(match);
    assert.ok(!a.throwHit);
    assert.equal(b.state, 'hit');
  });

  it('os dois agarrando juntos se soltam, sem dano', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match);
    const events = run(match, 1, { lp: true, lk: true }, { lp: true, lk: true }).concat(run(match, THROW.startup));
    assert.ok(types(events).includes('tech'));
    assert.equal(a.hp, 100);
    assert.equal(b.hp, 100);
    run(match, 6);
    assert.ok(b.x - a.x > 40);
  });
});

describe('poses que faltam na folha', () => {
  const sheet = withDefaults({ frames: { idle: 0, mp: [3, 4], ko: 9, block: 6 } }, DEFAULT_SHEET);

  it('golpe agachado sem quadro usa o golpe em pé, achatado', () => {
    assert.deepEqual(sheetFrame(sheet, 'cmp', 0, 1), { frame: 4, used: 'mp', missing: false, squash: true });
    assert.equal(sheetFrame(sheet, 'crouch', 0).squash, true);
    assert.equal(sheetFrame(sheet, 'crouchBlock', 0).frame, 6);
  });

  it('golpe no ar sem quadro usa o em pé, sem achatar', () => {
    assert.deepEqual(sheetFrame(sheet, 'jmp', 0, 1), { frame: 4, used: 'mp', missing: false, squash: false });
  });

  it('caído sem quadro usa o do K.O.', () => {
    assert.equal(sheetFrame(sheet, 'knockdown', 0).frame, 9);
  });

  it('com quadro próprio, usa o próprio', () => {
    const own = withDefaults({ frames: { idle: 0, crouch: 7, chk: [10, 11] } }, DEFAULT_SHEET);
    assert.deepEqual(sheetFrame(own, 'chk', 0, 1), { frame: 11, used: 'chk', missing: false, squash: false });
    assert.equal(sheetFrame(own, 'crouch', 0).squash, false);
  });
});

describe('fighter.json com os golpes novos', () => {
  it('aceita golpes agachados e no ar, com altura e derrubada', () => {
    assert.deepEqual(
      validateFighter({
        name: 'X',
        attacks: { chk: { damage: 12, knockdown: true }, jhp: { y: -20, level: 'overhead' } },
      }),
      [],
    );
  });

  it('acusa altura que não existe', () => {
    const errors = validateFighter({ name: 'X', attacks: { cmk: { level: 'baixo' } } });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /level/);
  });

  it('rasteira derruba e chutes agachados são baixos, por padrão', () => {
    assert.ok(fighter().attacks.chk.knockdown);
    assert.equal(fighter().attacks.clk.level, 'low');
  });
});
