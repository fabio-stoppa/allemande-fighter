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

  /**
   * → ↓ ↘ (o "shoryuken"): termina em ↘, sem voltar para → depois (assim a meia-lua
   * para frente feita andando não vira gancho). O ↘ precisa ser recente.
   */
  dragonPunch(recent = 8): boolean {
    const c = this.codes;
    const end = c.lastIndexOf(3);
    if (end < 0 || c.length - 1 - end > recent) return false;
    if (c.slice(end + 1).includes(6)) return false;
    let i = end - 1;
    while (i >= 0 && c[i] !== 2 && c[i] !== 1) i--;
    if (i < 0) return false;
    for (i--; i >= 0; i--) if (c[i] === 6) return true;
    return false;
  }

  /** ↓ ↙ ← (meia-lua para trás). Aceita pular o ↙. */
  quarterCircleBack(recent = 8): boolean {
    const c = this.codes;
    const backAt = c.lastIndexOf(4);
    if (backAt < 0 || c.length - 1 - backAt > recent) return false;
    for (let i = backAt - 1; i >= 0; i--) {
      if (c[i] === 2 || c[i] === 1) return true;
    }
    return false;
  }
}
