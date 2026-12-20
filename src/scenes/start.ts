// Primeira tela: "INSIRA UMA FICHA". Existe porque o navegador só libera o som depois de uma
// tecla ou toque; assim as vinhetas que vêm depois já tocam com som.
import { H, W } from '../core/config.ts';
import { KICKS, PUNCHES } from '../core/types.ts';
import { drawText } from '../engine/render.ts';
import { hit } from '../engine/sfx.ts';
import type { Game, Scene } from './scene.ts';

export class StartScene implements Scene {
  private readonly game: Game;
  private t = 0;
  private pressed = false;
  /** quadros desde o aperto (a tela pisca e apaga antes de seguir) */
  private leaving = -1;
  private readonly onAny = () => {
    this.pressed = true;
  };

  constructor(game: Game) {
    this.game = game;
    addEventListener('keydown', this.onAny);
    addEventListener('pointerdown', this.onAny);
  }

  update(): void {
    this.t++;
    if (this.leaving >= 0) {
      // o som do aperto: espera o navegador ligar o áudio (leva um instante depois do toque)
      if (this.leaving === 2) hit(0.4);
      if (++this.leaving === 30) this.game.goSplash();
      return;
    }
    if (this.pressed || this.game.input.anyPressed(...PUNCHES, ...KICKS, 'start')) {
      removeEventListener('keydown', this.onAny);
      removeEventListener('pointerdown', this.onAny);
      this.leaving = 0;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const leaving = this.leaving >= 0;
    // depois do aperto o texto pisca rápido e some
    const on = leaving
      ? this.leaving < 20 && Math.floor(this.leaving / 3) % 2 === 0
      : Math.floor(this.t / 32) % 2 === 0;
    if (on) drawText(ctx, 'INSIRA UMA FICHA', W / 2, H / 2 - 6, { size: 10, color: '#facc15' });
    if (!leaving) {
      const hint = this.game.touch
        ? 'toque na tela'
        : this.game.input.padCount
          ? 'aperte qualquer botão'
          : 'aperte qualquer tecla';
      drawText(ctx, hint, W / 2, H / 2 + 12, { size: 7, font: 'body', color: '#71717a', shadow: false });
    }
  }
}
