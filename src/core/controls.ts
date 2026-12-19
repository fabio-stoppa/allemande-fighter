import type { Button, ButtonState } from './types.ts';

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
