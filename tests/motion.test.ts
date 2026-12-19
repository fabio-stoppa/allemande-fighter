import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { directionFrom, MotionBuffer, type Direction } from '../src/core/motion.ts';

describe('directionFrom', () => {
  it('converte botões em direção relativa a quem está virado para a direita', () => {
    assert.equal(directionFrom({}, 1), 5);
    assert.equal(directionFrom({ right: true }, 1), 6);
    assert.equal(directionFrom({ left: true }, 1), 4);
    assert.equal(directionFrom({ down: true, right: true }, 1), 3);
    assert.equal(directionFrom({ up: true }, 1), 8);
  });

  it('inverte frente e trás quando o lutador está virado para a esquerda', () => {
    assert.equal(directionFrom({ left: true }, -1), 6);
    assert.equal(directionFrom({ down: true, left: true }, -1), 3);
    assert.equal(directionFrom({ right: true }, -1), 4);
  });

  it('esquerda e direita juntas se anulam', () => {
    assert.equal(directionFrom({ left: true, right: true }, 1), 5);
  });
});

function buffer(...codes: Direction[]): MotionBuffer {
  const b = new MotionBuffer();
  codes.forEach(c => b.push(c));
  return b;
}

describe('meia-lua para frente (↓ ↘ →)', () => {
  it('reconhece o comando completo', () => {
    assert.ok(buffer(5, 2, 2, 3, 6).quarterCircleForward());
  });

  it('aceita pular a diagonal (↓ →)', () => {
    assert.ok(buffer(2, 2, 5, 6).quarterCircleForward());
  });

  it('não aceita só ir para frente', () => {
    assert.ok(!buffer(5, 6, 6, 6).quarterCircleForward());
  });

  it('não aceita a ordem errada (→ ↓)', () => {
    assert.ok(!buffer(6, 5, 2).quarterCircleForward());
  });

  it('expira se o → foi há muito tempo', () => {
    assert.ok(!buffer(2, 3, 6, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5).quarterCircleForward());
  });

  it('esquece comandos antigos depois de clear()', () => {
    const b = buffer(2, 3, 6);
    b.clear();
    assert.ok(!b.quarterCircleForward());
  });
});
