import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_FIGHTER, fighterDefaults, scaleFighter, sizeFromHeight, withDefaults } from '../src/core/config.ts';

describe('withDefaults', () => {
  it('mantém os valores padrão do que não foi informado', () => {
    const f = withDefaults({ name: 'Chamy' }, DEFAULT_FIGHTER);
    assert.equal(f.name, 'Chamy');
    assert.equal(f.stats.hp, DEFAULT_FIGHTER.stats.hp);
    assert.deepEqual(f.attacks.mk, DEFAULT_FIGHTER.attacks.mk);
  });

  it('junta objetos aninhados campo a campo', () => {
    const f = withDefaults({ stats: { hp: 150 }, attacks: { mp: { damage: 9 } } }, DEFAULT_FIGHTER);
    assert.equal(f.stats.hp, 150);
    assert.equal(f.stats.speed, DEFAULT_FIGHTER.stats.speed);
    assert.equal(f.attacks.mp.damage, 9);
    assert.equal(f.attacks.mp.reach, DEFAULT_FIGHTER.attacks.mp.reach);
  });

  it('não altera os valores padrão originais', () => {
    withDefaults({ stats: { hp: 1 } }, DEFAULT_FIGHTER);
    assert.equal(DEFAULT_FIGHTER.stats.hp, 100);
  });

  it('ignora dados que não são objeto', () => {
    assert.equal(withDefaults(null, DEFAULT_FIGHTER), DEFAULT_FIGHTER);
    assert.equal(withDefaults([1, 2], DEFAULT_FIGHTER), DEFAULT_FIGHTER);
  });
});

describe('sizeFromHeight', () => {
  it('quem é mais alto fica mais alto na tela, não importa o tamanho do desenho', () => {
    const tall = sizeFromHeight(190, 0.6); // desenho pequeno na célula
    const short = sizeFromHeight(160, 0.95); // desenho enchendo a célula
    const figure = (s: { spriteHeight: number }, fraction: number) => s.spriteHeight * fraction;
    assert.ok(figure(tall, 0.6) > figure(short, 0.95));
    assert.ok(Math.abs(figure(tall, 0.6) / figure(short, 0.95) - 190 / 160) < 0.02);
    assert.ok(tall.height > short.height);
  });

  it('limita alturas absurdas', () => {
    assert.deepEqual(sizeFromHeight(500, 0.9), sizeFromHeight(230, 0.9));
  });
});

describe('scaleFighter', () => {
  it('aumenta o desenho, o corpo e o alcance dos golpes juntos', () => {
    const f = fighterDefaults({ name: 'X' });
    scaleFighter(f, 1.5);
    assert.equal(f.spriteHeight, Math.round(DEFAULT_FIGHTER.spriteHeight * 1.5));
    assert.equal(f.height, Math.round(DEFAULT_FIGHTER.height * 1.5));
    assert.equal(f.width, Math.round(DEFAULT_FIGHTER.width * 1.5));
    assert.equal(f.attacks.hk.reach, Math.round(DEFAULT_FIGHTER.attacks.hk.reach * 1.5));
    assert.equal(f.special.size, Math.round(DEFAULT_FIGHTER.special.size * 1.5));
    const jumpHeight = (v: number) => v * v;
    assert.ok(Math.abs(jumpHeight(f.stats.jump) / jumpHeight(DEFAULT_FIGHTER.stats.jump) - 1.5) < 1e-9);
  });

  it('não altera os valores padrão originais', () => {
    scaleFighter(fighterDefaults({ name: 'X' }), 2);
    assert.equal(DEFAULT_FIGHTER.attacks.lp.reach, 30);
    assert.equal(DEFAULT_FIGHTER.special.size, 28);
  });
});
