// First screen: "INSIRA UMA FICHA" (insert coin). It exists because the browser only unlocks sound after a
// key, click or touch; it only moves on once sound is on, so the intros that follow always play with sound.
// A gamepad button doesn't count as interaction for the browser. When sound doesn't come on (a gamepad
// press, or a key/touch the browser didn't honor), a "JOGAR SEM SOM" button appears: the next press confirms it.
import { H, W } from '../core/config.ts';
import { KICKS, PUNCHES } from '../core/types.ts';
import { audioBlocked } from '../engine/audio.ts';
import { drawText, textWidth } from '../engine/render.ts';
import { cue } from '../engine/sfx.ts';
import { drawSlant } from '../engine/ui.ts';
import { isChromium } from './browser.ts';
import { fillScreen } from '../engine/view.ts';
import type { Game, Scene } from './scene.ts';

/** How long a key, click or touch waits for the browser to turn sound on before offering to play without it. */
const SOUND_WAIT = 60;

export class StartScene implements Scene {
  private readonly game: Game;
  private t = 0;
  /** a key, click or touch since the last update */
  private hit = false;
  /** frames since the first key, click or touch (-1: none yet) */
  private waiting = -1;
  /** frames since the "JOGAR SEM SOM" button appeared (-1: not shown) */
  private offer = -1;
  /** frames since the press (the screen blinks and fades before moving on) */
  private leaving = -1;
  private readonly onAny = () => {
    this.hit = true;
  };

  constructor(game: Game) {
    this.game = game;
    addEventListener('keydown', this.onAny);
    addEventListener('pointerdown', this.onAny);
  }

  update(): void {
    this.t++;
    if (this.leaving >= 0) {
      if (this.leaving === 0) cue('coin', 0.6);
      if (++this.leaving === 30) {
        if (isChromium()) this.game.goSplash();
        else this.game.goBrowserNotice();
      }
      return;
    }
    const hit = this.hit;
    this.hit = false;
    const pad = this.game.input.anyPressed(...PUNCHES, ...KICKS, 'start');
    if (hit && this.waiting < 0) this.waiting = 0;
    if (this.waiting >= 0) this.waiting++;
    if (!audioBlocked()) {
      // sound is on: a press (or the one still waiting for it) moves on
      if (hit || pad || this.waiting >= 0) this.leave();
    } else if (this.offer >= 0) {
      // the button is up: the next press confirms playing without sound
      this.offer++;
      if (hit || pad) this.leave();
    } else if (pad || this.waiting > SOUND_WAIT) {
      this.offer = 0;
    }
  }

  private leave(): void {
    removeEventListener('keydown', this.onAny);
    removeEventListener('pointerdown', this.onAny);
    this.leaving = 0;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#000';
    fillScreen(ctx);
    const leaving = this.leaving >= 0;
    // after the press the text blinks fast and disappears
    const on = leaving
      ? this.leaving < 20 && Math.floor(this.leaving / 3) % 2 === 0
      : Math.floor(this.t / 32) % 2 === 0;
    if (on) drawText(ctx, 'INSIRA UMA FICHA', W / 2, H / 2 - 6, { size: 10, color: '#facc15' });
    if (leaving) return;
    const { touch, input } = this.game;
    if (this.offer >= 0) {
      this.drawOffer(ctx);
    } else {
      // with sound blocked a gamepad button can't start (the browser ignores it), so don't offer it
      const hint = touch
        ? 'toque na tela'
        : input.padCount && !audioBlocked()
          ? 'aperte qualquer botão'
          : input.padCount
            ? 'aperte uma tecla ou clique'
            : 'aperte qualquer tecla';
      drawText(ctx, hint, W / 2, H / 2 + 12, { size: 7, font: 'body', color: '#71717a', shadow: false });
    }
    // why the press is needed (only while the browser still holds sound back)
    if (audioBlocked()) {
      const why = touch
        ? 'os navegadores só liberam o som depois de um toque na página'
        : 'os navegadores só liberam o som depois de uma tecla, clique ou toque na página';
      drawText(ctx, why, W / 2, H - 24, { size: 6, font: 'body', color: '#52525b', shadow: false });
    }
  }

  /** The "JOGAR SEM SOM" button, popping in under the title, with how to confirm it. */
  private drawOffer(ctx: CanvasRenderingContext2D): void {
    const label = 'JOGAR SEM SOM';
    const w = textWidth(ctx, label, 8) + 20;
    const y = H / 2 + 20;
    const pulse = 0.8 + 0.2 * Math.sin(this.offer / 8);
    ctx.save();
    ctx.globalAlpha = Math.min(1, this.offer / 8) * pulse;
    drawSlant(ctx, W / 2 - w / 2, y - 7, w, 14, { skew: 4, fill: '#18181b', stroke: '#facc15', drop: 2 });
    drawText(ctx, label, W / 2, y, { size: 8, color: '#facc15' });
    ctx.restore();
    const how = this.game.touch ? 'toque para confirmar' : 'aperte qualquer tecla ou botão para confirmar';
    drawText(ctx, 'o som não ligou', W / 2, H / 2 + 6, { size: 7, font: 'body', color: '#a1a1aa', shadow: false });
    drawText(ctx, how, W / 2, y + 16, { size: 6, font: 'body', color: '#71717a', shadow: false });
  }
}
