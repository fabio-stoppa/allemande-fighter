import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Controls } from '../src/core/controls.ts';
import { JUMP_LANDING, JUMP_SQUAT } from '../src/core/config.ts';
import { INTRO_FRAMES, KO_FRAMES, Match } from '../src/core/match.ts';
import { fighter, fightingMatch, placeClose, run, tap, types } from './helpers.ts';

describe('início da luta', () => {
  it('ninguém se mexe durante o "ROUND 1"', () => {
    const match = new Match([fighter(), fighter()], [new Controls(), new Controls()]);
    const [a] = match.fighters;
    const startX = a.x;
    run(match, INTRO_FRAMES - 1, { right: true });
    assert.equal(match.phase, 'intro');
    assert.equal(a.x, startX);
  });

  it('libera os controles depois da introdução', () => {
    const { match, a } = fightingMatch();
    const startX = a.x;
    run(match, 10, { right: true });
    assert.equal(match.phase, 'fight');
    assert.ok(a.x > startX);
  });

  it('os lutadores começam virados um para o outro', () => {
    const { a, b } = fightingMatch();
    assert.equal(a.facing, 1);
    assert.equal(b.facing, -1);
  });
});

describe('golpes', () => {
  it('soco de perto tira o dano configurado', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    const events = tap(match, 0, 'mp').concat(run(match, 20));
    assert.equal(b.hp, 100 - 7);
    assert.ok(types(events).includes('hit'));
  });

  it('cada golpe acerta uma vez só', () => {
    const { match, b } = fightingMatch({ defs: [fighter({ attacks: { mp: { active: 10 } } }), fighter()] });
    placeClose(match);
    tap(match, 0, 'mp');
    run(match, 30);
    assert.equal(b.hp, 93);
  });

  it('golpe de longe não acerta', () => {
    const { match, b } = fightingMatch();
    placeClose(match, 120);
    tap(match, 0, 'mk');
    run(match, 30);
    assert.equal(b.hp, 100);
  });

  it('o golpe só vale depois do "startup"', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    run(match, 1, { mp: true });
    assert.equal(b.hp, 100); // ainda preparando
    run(match, 6);
    assert.equal(b.hp, 93);
  });

  it('quem apanha fica atordoado e é empurrado', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    const before = b.x;
    tap(match, 0, 'mk');
    run(match, 12);
    assert.equal(b.state, 'hit');
    assert.ok(b.x > before);
  });
});

describe('seis botões', () => {
  it('fraco é rápido e fraco, forte é lento e forte', () => {
    const { a } = fightingMatch();
    const { lp, mp, hp, lk, mk, hk } = a.def.attacks;
    assert.ok(lp.startup < mp.startup && mp.startup < hp.startup);
    assert.ok(lp.damage < mp.damage && mp.damage < hp.damage);
    assert.ok(lk.reach < mk.reach && mk.reach < hk.reach);
  });

  it('cada botão faz o seu golpe e tira o seu dano', () => {
    for (const name of ['lp', 'mp', 'hp', 'lk', 'mk', 'hk'] as const) {
      const { match, a, b } = fightingMatch();
      placeClose(match);
      run(match, 1, { [name]: true });
      assert.equal(a.attackName, name);
      assert.equal(a.pose, name);
      run(match, 40);
      assert.equal(b.hp, 100 - a.def.attacks[name].damage, name);
    }
  });

  it('o soco forte acerta de mais longe que o fraco', () => {
    const reachOf = (name: 'lp' | 'hp') => {
      const { match, b } = fightingMatch();
      placeClose(match, 52);
      tap(match, 0, name);
      run(match, 40);
      return b.hp < 100;
    };
    assert.equal(reachOf('lp'), false);
    assert.equal(reachOf('hp'), true);
  });

  it('apertando dois juntos, sai o mais forte', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { lp: true, hk: true });
    assert.equal(a.attackName, 'hk');
  });

  it('fighter.json antigo com "punch" e "kick" vira os seis golpes', () => {
    const f = fighter({ attacks: { punch: { damage: 10, reach: 40 }, kick: { damage: 20 } } });
    assert.equal(f.attacks.mp.damage, 10);
    assert.equal(f.attacks.mp.reach, 40);
    assert.ok(f.attacks.lp.damage < 10 && f.attacks.hp.damage > 10);
    assert.ok(f.attacks.hp.reach > 40);
    assert.equal(f.attacks.mk.damage, 20);
    assert.ok(!('punch' in f.attacks));
  });
});

describe('defesa', () => {
  it('segurar para trás defende e só passa um pouco de dano', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    // B está à direita, então "para trás" é a seta para a direita
    run(match, 1, { mk: true }, { right: true });
    const events = run(match, 12, {}, { right: true });
    assert.equal(b.state, 'block');
    assert.ok(b.hp >= 98 && b.hp < 100, `hp ficou ${b.hp}`);
    assert.ok(types(events).includes('block'));
    assert.ok(!types(events).includes('hit'));
  });

  it('defender nunca derruba', () => {
    const { match, b } = fightingMatch();
    b.hp = 1;
    placeClose(match);
    run(match, 1, { mk: true }, { right: true });
    run(match, 12, {}, { right: true });
    assert.equal(b.hp, 1);
    assert.equal(match.phase, 'fight');
  });

  it('não dá para defender no ar', () => {
    const { match, b } = fightingMatch();
    placeClose(match);
    b.y = 10;
    b.vy = 2;
    b.setState('jump');
    assert.equal(b.isBlocking(match.fighters[0].x), false);
  });
});

describe('golpe especial', () => {
  it('solta um projétil que atravessa a tela e acerta', () => {
    const { match, b } = fightingMatch();
    const events = tap(match, 0, 'special').concat(run(match, 120));
    assert.ok(types(events).includes('special'));
    assert.equal(b.hp, 100 - 12);
    assert.equal(match.projectiles.length, 0);
  });

  it('sai também com ↓ ↘ → + soco', () => {
    const { match, a } = fightingMatch();
    run(match, 2, { down: true });
    run(match, 2, { down: true, right: true });
    run(match, 1, { right: true });
    run(match, 1, { right: true, mp: true });
    assert.equal(a.state, 'special');
  });

  it('soco forte solta o especial mais rápido que o fraco', () => {
    const speed = (punch: 'lp' | 'hp') => {
      const { match } = fightingMatch();
      run(match, 2, { down: true });
      run(match, 2, { down: true, right: true });
      run(match, 1, { right: true });
      run(match, 1, { right: true, [punch]: true });
      run(match, 30);
      return Math.abs(match.projectiles[0].vx);
    };
    assert.ok(speed('hp') > speed('lp'));
  });

  it('tem tempo de recarga', () => {
    const { match, a } = fightingMatch();
    tap(match, 0, 'special');
    run(match, 40);
    assert.equal(a.state, 'idle');
    tap(match, 0, 'special');
    assert.notEqual(a.state, 'special');
    assert.ok(a.cooldown > 0);
  });

  it('dois projéteis de frente se anulam', () => {
    const { match, a, b } = fightingMatch();
    run(match, 1, { special: true }, { special: true });
    const events = run(match, 80);
    assert.ok(types(events).includes('clash'));
    assert.equal(a.hp, 100);
    assert.equal(b.hp, 100);
  });
});

describe('movimento', () => {
  it('não deixa um lutador atravessar o outro', () => {
    const { match, a, b } = fightingMatch();
    run(match, 200, { right: true }, { left: true });
    assert.ok(b.x - a.x >= a.def.width - 0.01, `distância ${b.x - a.x}`);
  });

  it('num cenário largo, os dois nunca ficam mais longe que a tela', () => {
    const { match, a, b } = fightingMatch({ width: 800, screen: 480 });
    run(match, 400, { left: true }, { right: true });
    assert.ok(b.x - a.x <= 480 - 40 + 0.01, `distância ${b.x - a.x}`);
    assert.ok(a.x >= 20 && b.x <= 780);
  });

  it('a borda da tela segura quem foge, sem arrastar quem está parado', () => {
    const { match, a, b } = fightingMatch({ width: 800, screen: 480 });
    const bx = b.x;
    run(match, 400, { left: true });
    assert.equal(b.x, bx);
    assert.ok(b.x - a.x <= 440 + 0.01);
  });

  it('começa no meio do cenário', () => {
    const { a, b } = fightingMatch({ width: 800, screen: 480 });
    assert.equal((a.x + b.x) / 2, 400);
  });

  it('não deixa sair da tela', () => {
    const { match, a } = fightingMatch();
    run(match, 300, { left: true });
    assert.ok(a.x >= 20);
  });

  it('pulando para a frente, passa por cima do outro e cai do outro lado', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 40);
    run(match, 1, { up: true, right: true });
    run(match, 80);
    assert.equal(a.y, 0);
    assert.ok(a.x > b.x, `a.x ${a.x}, b.x ${b.x}`);
    assert.ok(a.x - b.x >= (a.def.width + b.def.width) / 2 - 0.01);
  });

  it('no chão, continua sem atravessar quem está parado', () => {
    const { match, a, b } = fightingMatch();
    placeClose(match, 40);
    run(match, 120, { right: true });
    assert.ok(a.x < b.x);
  });

  it('agacha uns quadros antes de sair do chão', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { up: true });
    run(match, JUMP_SQUAT - 2);
    assert.equal(a.y, 0);
    assert.equal(a.state, 'jump');
    run(match, 3);
    assert.ok(a.y > 0);
  });

  it('ao cair, fica uns quadros parado antes de poder andar', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { up: true });
    while (a.y > 0 || a.state === 'jump') run(match, 1);
    const x = a.x;
    run(match, JUMP_LANDING - 1, { left: true });
    assert.equal(a.x, x);
    run(match, 3, { left: true });
    assert.ok(a.x < x);
  });

  it('pula e volta para o chão', () => {
    const { match, a } = fightingMatch();
    run(match, 1, { up: true });
    run(match, 5);
    assert.ok(a.y > 0);
    run(match, 60);
    assert.equal(a.y, 0);
    assert.equal(a.state, 'idle');
  });
});

describe('rounds', () => {
  it('K.O. encerra o round e conta vitória', () => {
    const { match, a, b } = fightingMatch();
    b.hp = 5;
    placeClose(match);
    const events = tap(match, 0, 'mp').concat(run(match, 20));
    assert.ok(types(events).includes('ko'));
    assert.equal(match.phase, 'ko');
    assert.equal(match.roundWinner, a);
    assert.equal(a.roundsWon, 1);
    assert.equal(match.roundEndReason, 'ko');
  });

  it('o próximo round recomeça com a vida cheia', () => {
    const { match, b } = fightingMatch();
    b.hp = 5;
    placeClose(match);
    tap(match, 0, 'mp');
    run(match, KO_FRAMES + 20);
    assert.equal(match.round, 2);
    assert.equal(match.phase, 'intro');
    assert.equal(b.hp, b.maxHp);
  });

  it('quem ganha 2 rounds ganha a luta', () => {
    const { match, a, b } = fightingMatch();
    for (let round = 0; round < 2; round++) {
      if (match.phase === 'intro') run(match, INTRO_FRAMES);
      b.hp = 1;
      placeClose(match);
      tap(match, 0, 'mp');
      run(match, KO_FRAMES + 20);
    }
    assert.equal(match.phase, 'end');
    assert.equal(match.matchWinner, a);
  });

  it('quando o tempo acaba, vence quem tem mais vida', () => {
    const { match, b } = fightingMatch({ roundTime: 1 });
    match.fighters[0].hp = 40;
    const events = run(match, 61);
    assert.equal(match.phase, 'ko');
    assert.equal(match.roundEndReason, 'time');
    assert.equal(match.roundWinner, b);
    assert.ok(types(events).includes('roundOver'));
  });

  it('tempo acabando com vida igual é empate', () => {
    const { match, a, b } = fightingMatch({ roundTime: 1 });
    run(match, 61);
    assert.equal(match.roundWinner, null);
    assert.equal(a.roundsWon + b.roundsWon, 0);
  });
});
