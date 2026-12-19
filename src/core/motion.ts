// Comandos de golpe especial (ex.: ↓ ↘ → + SOCO).
// Direções no padrão "teclado numérico", sempre relativas a quem está virado para a direita:
//   7 8 9      ↖ ↑ ↗
//   4 5 6  =   ← · →     (6 = para frente, 4 = para trás)
//   1 2 3      ↙ ↓ ↘
import type { ButtonState } from './types.ts';

export type Direction = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export function directionFrom(held: ButtonState, facing: 1 | -1): Direction {
  const forward = facing === 1 ? held.right : held.left;
  const back = facing === 1 ? held.left : held.right;
  const h = forward && !back ? 1 : back && !forward ? -1 : 0;
  const v = held.up ? 1 : held.down ? -1 : 0;
  return (5 + h + v * 3) as Direction;
}

export class MotionBuffer {
  private codes: Direction[] = [];
  private readonly size: number;

  constructor(size = 24) {
    this.size = size;
  }

  push(direction: Direction): void {
    this.codes.push(direction);
    if (this.codes.length > this.size) this.codes.shift();
  }

  clear(): void {
    this.codes = [];
  }

  /**
   * ↓ ↘ → (meia-lua para frente). Aceita pular o ↘, que é difícil no teclado.
   * O → precisa ter sido feito nos últimos `recent` quadros.
   */
  quarterCircleForward(recent = 8): boolean {
    const c = this.codes;
    const forwardAt = c.lastIndexOf(6);
    if (forwardAt < 0 || c.length - 1 - forwardAt > recent) return false;
    for (let i = forwardAt - 1; i >= 0; i--) {
      if (c[i] === 2 || c[i] === 3) return true;
    }
    return false;
  }
}
