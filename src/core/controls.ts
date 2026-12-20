import type { Button, ButtonState } from './types.ts';

/** Analógico: abaixo disto conta como solto. */
const DEADZONE = 0.4;

/** O analógico em 8 direções (setores de 45°), para a diagonal sair fácil. */
export function stickDirections(x: number, y: number): ButtonState {
  if (Math.hypot(x, y) < DEADZONE) return {};
  const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4)); // -4..4, 0 = direita, 2 = baixo
  const s = ((sector % 8) + 8) % 8;
  return { right: s === 7 || s === 0 || s === 1, down: s >= 1 && s <= 3, left: s >= 3 && s <= 5, up: s >= 5 && s <= 7 };
}

/** Estado dos botões de um jogador, seja humano ou CPU. */
export class Controls {
  held: ButtonState = {};
  prev: ButtonState = {};

  /** Chamado uma vez por quadro com os botões apertados agora. */
  set(next: ButtonState): void {
    this.prev = this.held;
    this.held = next;
  }

  /** Verdadeiro só no quadro em que o botão foi apertado. */
  pressed(button: Button): boolean {
    return !!this.held[button] && !this.prev[button];
  }

  /** Algum destes botões foi apertado neste quadro? */
  pressedAny(buttons: readonly Button[]): boolean {
    return buttons.some(b => this.pressed(b));
  }
}
