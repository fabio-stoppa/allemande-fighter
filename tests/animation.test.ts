import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sheetFrame } from '../src/core/animation.ts';
import { DEFAULT_SHEET, withDefaults } from '../src/core/config.ts';

// 6 fps = um quadro novo a cada 10 quadros do jogo
const sheet = withDefaults(
  { fps: 6, frames: { idle: 0, walk: [1, 2, 3, 2], punch: [8, 9], kick: 10, ko: [13, 14] } },
  DEFAULT_SHEET,
);
const frame = (...args: Parameters<typeof sheetFrame> extends [unknown, ...infer R] ? R : never) =>
  sheetFrame(sheet, ...args).frame;

describe('sheetFrame', () => {
  it('usa o quadro fixo de uma pose', () => {
    assert.equal(frame('idle', 0), 0);
    assert.equal(frame('kick', 99), 10);
  });

  it('repete a animação de andar', () => {
    assert.deepEqual(
      [0, 10, 20, 30, 40, 50].map(t => frame('walk', t)),
      [1, 2, 3, 2, 1, 2],
    );
  });

  it('no pulo, o quadro segue a fase do pulo, não o relógio', () => {
    const jumpSheet = withDefaults({ frames: { idle: 0, jump: [11, 12, 13] } }, DEFAULT_SHEET);
    const jf = (progress: number) => sheetFrame(jumpSheet, 'jump', 99, progress).frame;
    assert.deepEqual([0, 0.2, 0.3, 0.5, 0.75, 0.85, 1].map(jf), [11, 11, 12, 12, 12, 13, 13]);
  });

  it('no golpe, mostra o preparo e depois o quadro que acerta', () => {
    assert.equal(frame('punch', 0, 0), 8);
    assert.equal(frame('punch', 30, 0), 8);
    assert.equal(frame('punch', 2, 1), 9);
  });

  it('poses que não repetem ficam paradas no último quadro', () => {
    assert.deepEqual(
      [0, 10, 200].map(t => frame('ko', t)),
      [13, 14, 14],
    );
  });

  it('pose sem quadro usa o da pose parada e avisa', () => {
    assert.deepEqual(sheetFrame(sheet, 'win', 0), { frame: 0, used: 'idle', missing: true, squash: false });
    assert.equal(sheetFrame(sheet, 'walk', 0).missing, false);
  });

  it('soco fraco/médio/forte sem quadros próprios usam os de "punch"', () => {
    assert.deepEqual(sheetFrame(sheet, 'hp', 2, 1), { frame: 9, used: 'punch', missing: false, squash: false });
    assert.equal(frame('lk', 0, 0), 10);
    const own = withDefaults({ frames: { idle: 0, punch: [8, 9], hp: [4, 5, 6] } }, DEFAULT_SHEET);
    assert.equal(sheetFrame(own, 'hp', 0, 1).frame, 6);
    assert.equal(sheetFrame(own, 'lp', 0, 1).frame, 9);
  });
});
