// Vinheta "FABCOM", antes da abertura: o letreiro azul com contorno dourado aparece no preto,
// um brilho passa por ele, toca um sininho e tudo apaga. É uma brincadeira com as vinhetas
// das fabricantes de fliperama dos anos 90. Qualquer botão pula direto para o título —
// menos o primeiro aperto com o som ainda bloqueado: ele liga o som e recomeça a vinheta.
import { H, W } from '../core/config.ts';
import { PUNCHES } from '../core/types.ts';
import { audioReady } from '../engine/audio.ts';
import { chime, sparkle, whoosh } from '../engine/sfx.ts';
import { IMPACT } from '../engine/fonts.ts';
import { easeBack } from '../engine/logo.ts';
import { drawText } from '../engine/render.ts';
import { drawSoundHint } from './help.ts';
import type { Game, Scene } from './scene.ts';

const IN = [16, 46] as const; // o letreiro chega
const SHINE = [58, 92] as const; // brilho atravessa
const OUT = [150, 172] as const; // apaga
const END = 180;

const phase = (t: number, [a, b]: readonly [number, number]) => Math.max(0, Math.min(1, (t - a) / (b - a)));

export class SplashScene implements Scene {
  private readonly game: Game;
  private t = 0;
  private done = false;
  /** o som estava bloqueado ao abrir: o primeiro aperto (ou toque) liga o som e recomeça a vinheta */
  private soundRetry = !audioReady();

  constructor(game: Game) {
    this.game = game;
  }

  update(): void {
    if (this.done) return;
    const pressed = this.game.input.anyPressed(...PUNCHES, 'start');
    if (this.soundRetry && (pressed || audioReady())) {
      this.soundRetry = false;
      this.t = 0;
      return;
    }
    this.t++;
    if (this.t === IN[0]) whoosh(0.5, 300, 4000, 0.12);
    if (this.t === IN[1]) chime();
    if (this.t === SHINE[0]) sparkle([91, 95, 98, 103], 0.06, 0.035);
    if (this.t === OUT[0]) whoosh(0.4, 2500, 300, 0.05);
    if (pressed) {
      this.done = true;
      this.game.goTitle();
    } else if (this.t >= END) {
      this.done = true;
      this.game.goIntro();
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const t = this.t;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (this.soundRetry) drawSoundHint(ctx, t, this.game.touch);

    const arrive = phase(t, IN);
    const fade = 1 - phase(t, OUT);
    if (arrive <= 0 || fade <= 0) return;

    ctx.save();
    ctx.globalAlpha = Math.min(1, arrive * 2) * fade;
    ctx.translate(W / 2, H / 2 - 6);
    const zoom = 0.4 + 0.6 * easeBack(arrive);
    ctx.scale(zoom, zoom);
    drawFabcom(ctx, phase(t, SHINE));
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = phase(t, [IN[1], IN[1] + 20]) * fade;
    drawText(ctx, '© 2026 FABCOM', W / 2, H / 2 + 34, { size: 7, font: 'body', color: '#d4d4d8', shadow: false });
    ctx.restore();
  }
}

/** O letreiro FABCOM centrado em (0, 0). `shine` de 0 a 1: posição do brilho (0 ou 1 = fora). */
function drawFabcom(ctx: CanvasRenderingContext2D, shine: number): void {
  const text = 'FABCOM';
  ctx.save();
  ctx.transform(1, 0, -0.08, 1, 0, 0); // levemente inclinado
  ctx.font = `52px ${IMPACT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '3px';

  // contorno: azul-escuro grosso por fora, dourado por dentro
  ctx.strokeStyle = '#0b1640';
  ctx.lineWidth = 10;
  ctx.strokeText(text, 0, 0);
  const gold = ctx.createLinearGradient(0, -26, 0, 26);
  gold.addColorStop(0, '#fff3b0');
  gold.addColorStop(0.5, '#facc15');
  gold.addColorStop(1, '#b45309');
  ctx.strokeStyle = gold;
  ctx.lineWidth = 5;
  ctx.strokeText(text, 0, 0);

  // recheio azul, mais claro em cima
  const blue = ctx.createLinearGradient(0, -24, 0, 24);
  blue.addColorStop(0, '#7db3ff');
  blue.addColorStop(0.45, '#2563eb');
  blue.addColorStop(0.5, '#1d4ed8');
  blue.addColorStop(1, '#172b8f');
  ctx.fillStyle = blue;
  ctx.fillText(text, 0, 0);

  // brilho diagonal que atravessa as letras
  if (shine > 0 && shine < 1) {
    const w = ctx.measureText(text).width;
    const x = -w / 2 - 30 + shine * (w + 60);
    const g = ctx.createLinearGradient(x - 18, -30, x + 18, 30);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillText(text, 0, 0);
  }
  ctx.restore();
}
