// First screen: "INSIRA UMA FICHA" (insert coin). It exists because the browser only unlocks sound after a
// key or touch; that way the intros that follow already play with sound.
import { H, W } from '../core/config.ts';
import { KICKS, PUNCHES } from '../core/types.ts';
import { drawText } from '../engine/render.ts';
import { cue } from '../engine/sfx.ts';
import type { Game, Scene } from './scene.ts';

export class StartScene implements Scene {
  private readonly game: Game;
  private t = 0;
  private pressed = false;
  /** frames since the press (the screen blinks and fades before moving on) */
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
      // the press sound: waits for the browser to turn audio on (takes a moment after the touch)
      if (this.leaving === 2) cue('coin', 0.6);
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
    // after the press the text blinks fast and disappears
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
