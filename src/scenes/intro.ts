// Abertura: "Escola de Música Allemande apresenta", depois o emblema se monta peça por peça —
// pauta, clave de sol desenhada como uma caneta, círculo, louros, faixa — e o FIGHTER cai
// com um tranco. Pronto, o emblema sobe um pouco e aparece o menu JOGAR / OPÇÕES
// (← → escolhe, soco/START confirma). Durante a montagem, qualquer botão pula direto para o jogo.
import { H, W } from '../core/config.ts';
import { PUNCHES } from '../core/types.ts';
import { audioReady, playMusic } from '../engine/audio.ts';
import { blip, crash, hit, riser, slash, stab, whoosh } from '../engine/sfx.ts';
import { drawText } from '../engine/render.ts';
import { drawEmblem, easeOut, PALETTE, type EmblemState } from '../engine/logo.ts';
import { drawMenuCard, drawMenuVideo } from '../engine/ui.ts';
import { drawSoundHint } from './help.ts';
import type { Game, Scene, TitleItem } from './scene.ts';

const MENU: { item: TitleItem; label: string }[] = [
  { item: 'play', label: 'JOGAR' },
  { item: 'options', label: 'OPÇÕES' },
];

// quadros (60 por segundo)
// SLOW estica a abertura toda (1 = o ritmo original, mais rápido); os clarões e o tranco não mudam.
const SLOW = 1.4;
/** "Escola de Música Allemande apresenta": sem efeitos, devagar, com tempo para ler. */
const PRESENTS = [0, 210] as const;
const PRESENTS_FADE = 40;
// o resto começa quando o "apresenta" já está sumindo (no ritmo antigo isso era no quadro 134)
const SHIFT = PRESENTS[1] - 6 - Math.round(96 * SLOW);
const at = (a: number, b: number) => [Math.round(a * SLOW) + SHIFT, Math.round(b * SLOW) + SHIFT] as const;
const STAFF = at(96, 130); // a pauta atravessa a tela
const CLEF = at(118, 182); // a clave se desenha
const BADGE = at(170, 192); // o círculo abre (com clarão)
const LAUREL = at(182, 236);
const BANNER = at(206, 232);
const SLAM = at(244, 256); // o FIGHTER cai
/** A partir daqui o emblema está pronto: sobe um pouco, o menu aparece e a abertura espera o START. */
const READY = SLAM[1] + 40;
const GLIDE = 30;

/** Posição e escala do emblema: grande no meio enquanto se monta, e menor no alto quando espera o START. */
const BIG = { x: W / 2, y: 112, scale: 0.78 };
const REST = { x: W / 2, y: 94, scale: 0.68 };

/** Notas (MIDI) das cinco linhas da pauta de clave de sol, uma oitava abaixo: mi, sol, si, ré, fá. */
const STAFF_CHORDS = [52, 55, 59, 62, 65];

const phase = (t: number, [a, b]: readonly [number, number]) => Math.max(0, Math.min(1, (t - a) / (b - a)));

export class IntroScene implements Scene {
  private readonly game: Game;
  private t = 0;
  private shake = 0;
  private done = false;
  /** o som ainda está bloqueado: o primeiro aperto (ou toque) liga o som e recomeça a abertura */
  private soundRetry = !audioReady();
  /** item escolhido no menu do título */
  private menu = 0;

  /** ready: começa já pronta, com o menu (ao voltar da escolha de professor ou das opções) */
  constructor(game: Game, o: { ready?: boolean; focus?: TitleItem } = {}) {
    this.game = game;
    this.menu = Math.max(
      0,
      MENU.findIndex(m => m.item === o.focus),
    );
    if (o.ready) {
      this.t = READY + GLIDE;
      this.soundRetry = false;
    }
    // a música do menu entra junto com o "Allemande apresenta" e segue na tela de título
    playMusic(game.content.menuMusic);
  }

  update(): void {
    if (this.done) return;
    const input = this.game.input;
    const pressed = input.anyPressed(...PUNCHES, 'start');
    // abertura muda (som bloqueado): o primeiro aperto liga o som e recomeça, em vez de pular.
    // depois que o emblema ficou pronto, o aperto segue normal.
    if (this.soundRetry && this.t >= READY) this.soundRetry = false;
    if (this.soundRetry && (pressed || audioReady())) {
      this.soundRetry = false;
      this.t = 0;
      this.shake = 0;
      return;
    }
    this.t++;
    const t = this.t;
    this.sounds(t);
    if (t === SLAM[1]) this.shake = 14;
    if (this.shake > 0) this.shake--;

    // pronto: ← → (ou ↑ ↓) escolhe no menu
    if (t >= READY) {
      const d = input.anyPressed('left', 'up') ? -1 : input.anyPressed('right', 'down') ? 1 : 0;
      if (d) {
        this.menu = (this.menu + d + MENU.length) % MENU.length;
        blip();
      }
    }
    // durante a montagem o botão pula direto para o jogo; no fim, confirma o item do menu.
    // JOGAR vai para a escolha de professor (1 jogador; o 2º entra lá apertando o START dele)
    if (pressed) {
      this.done = true;
      if (t >= READY && MENU[this.menu].item === 'options') this.game.goOptions();
      else this.game.goSelect({ newGame: true });
    }
  }

  /** Os sons, cada um no quadro em que a peça aparece. */
  private sounds(t: number): void {
    const sec = (frames: number) => frames / 60;
    // a pauta: cada linha é um acorde de guitarra distorcida, nas notas das linhas da clave de sol
    // (mi, sol, si, ré, fá), subindo como um riff; o último fica soando
    STAFF_CHORDS.forEach((n, i) => {
      if (t === STAFF[0] + Math.round(i * 5 * SLOW)) stab(n, 0.17, i === STAFF_CHORDS.length - 1 ? 1.1 : 0.32);
    });
    // a clave: tensão subindo enquanto a caneta desenha
    if (t === CLEF[0]) riser(sec(CLEF[1] - CLEF[0]), 0.12);
    // o círculo abre: pancada + acorde distorcido + lâmina
    if (t === BADGE[0]) {
      hit(0.7, true);
      stab(40, 0.18, 1.0);
      slash(0.1);
    }
    // os louros crescendo: vento subindo pelos dois lados
    if (t === LAUREL[0]) whoosh(sec(LAUREL[1] - LAUREL[0]) * 0.8, 400, 6000, 0.12);
    // a faixa abrindo: chicotada + lâmina
    if (t === BANNER[0]) {
      whoosh(0.3, 300, 4000, 0.2);
      slash(0.14);
    }
    // tensão até o FIGHTER bater
    if (t === BANNER[1]) riser(sec(SLAM[1] - BANNER[1]), 0.16);
    if (t === SLAM[0]) whoosh(0.22, 5000, 400, 0.18);
    if (t === SLAM[1]) {
      hit(0.95, true);
      crash(0.2, 2.2);
      stab(40, 0.26, 2.0);
    }
    // o brilho passando pelas letras: lâmina saindo da bainha
    if (t === SLAM[1] + 20) slash(0.2);
    if (t === READY) whoosh(0.5, 1800, 400, 0.06);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const t = this.t;
    ctx.save();
    if (this.shake > 0) {
      const k = this.shake / 14;
      ctx.translate((Math.random() - 0.5) * 8 * k, (Math.random() - 0.5) * 6 * k);
    }

    // fundo: preto; o vídeo da escola aparece junto com o emblema, com um brilho vinho por cima
    ctx.fillStyle = '#07040a';
    ctx.fillRect(-10, -10, W + 20, H + 20);
    const warm = phase(t, BADGE);
    drawMenuVideo(ctx, this.game.content.menuVideo, { alpha: warm, veil: 0.55, t });
    if (warm > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 260);
      g.addColorStop(0, `rgba(196,30,46,${0.38 * warm})`);
      g.addColorStop(1, 'rgba(196,30,46,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    this.drawPresents(ctx, t);
    this.drawStaff(ctx, t);

    // o emblema
    const glide = easeOut(phase(t, [READY, READY + GLIDE]));
    const x = BIG.x + (REST.x - BIG.x) * glide;
    const y = BIG.y + (REST.y - BIG.y) * glide;
    const scale = BIG.scale + (REST.scale - BIG.scale) * glide;
    const state: EmblemState = {
      t: Math.max(0, t - SLAM[1] - 20),
      clef: phase(t, CLEF),
      badge: phase(t, BADGE),
      laurel: phase(t, LAUREL),
      banner: phase(t, BANNER),
      title: phase(t, SLAM),
      flash: t >= BADGE[0] ? Math.max(0, 1 - (t - BADGE[0]) / 14) : 0,
    };
    drawEmblem(ctx, x, y, scale, state);

    // clarão do tranco
    if (t >= SLAM[1] && t < SLAM[1] + 16) {
      ctx.fillStyle = `rgba(255,246,230,${0.85 * (1 - (t - SLAM[1]) / 16)})`;
      ctx.fillRect(-10, -10, W + 20, H + 20);
    }
    ctx.restore();

    if (t >= READY) {
      const shown = phase(t, [READY + 10, READY + GLIDE + 10]);
      ctx.save();
      ctx.globalAlpha = shown;
      const sub = this.game.content.game.subtitle;
      if (sub)
        drawText(ctx, sub.toUpperCase(), W / 2, 172, { size: 7, font: 'body', color: PALETTE.cream, shadow: false });
      MENU.forEach((m, i) =>
        drawMenuCard(ctx, m.label, W / 2 + (i - (MENU.length - 1) / 2) * 110, 222, i === this.menu, t),
      );
      ctx.restore();
    } else if (this.soundRetry) {
      drawSoundHint(ctx, t, this.game.touch);
    } else if (t > 40 && t < SLAM[0]) {
      const blink = Math.floor(t / 30) % 2 === 0;
      if (blink)
        drawText(
          ctx,
          this.game.touch
            ? 'toque para pular'
            : this.game.input.padCount
              ? 'aperte A ou START para pular'
              : 'aperte start para pular',
          W - 8,
          H - 8,
          { size: 6, font: 'body', align: 'right', color: 'rgba(255,255,255,0.35)', shadow: false },
        );
    }
  }

  /** "Escola de Música Allemande / apresenta", acendendo e apagando. */
  private drawPresents(ctx: CanvasRenderingContext2D, t: number): void {
    const [a, b] = PRESENTS;
    if (t > b) return;
    const alpha = Math.min(1, (t - a) / PRESENTS_FADE, (b - t) / PRESENTS_FADE);
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    drawText(ctx, 'ESCOLA DE MÚSICA', W / 2, H / 2 - 12, { size: 7, font: 'body', color: '#a1a1aa', shadow: false });
    drawText(ctx, 'ALLEMANDE', W / 2, H / 2 + 2, { size: 12, color: PALETTE.cream, shadow: false });
    drawText(ctx, 'apresenta', W / 2, H / 2 + 18, { size: 7, font: 'body', color: '#a1a1aa', shadow: false });
    ctx.restore();
  }

  /** Cinco linhas de pauta que atravessam a tela e somem quando o círculo abre. */
  private drawStaff(ctx: CanvasRenderingContext2D, t: number): void {
    const p = phase(t, STAFF);
    if (p <= 0) return;
    const fade = 1 - phase(t, [BADGE[0], BADGE[0] + 14]);
    if (fade <= 0) return;
    const reach = easeOut(p) * (W + 40);
    ctx.save();
    ctx.globalAlpha = fade;
    const gap = 7 * BIG.scale * 1.3;
    const cy = BIG.y + 4;
    for (let i = -2; i <= 2; i++) {
      // cada linha sai um pouquinho depois da outra
      const r = Math.max(0, reach - (i + 2) * 18);
      ctx.fillStyle = PALETTE.cream;
      ctx.globalAlpha = fade * 0.75;
      ctx.fillRect(-20, cy + i * gap - 0.5, r, 1);
      // ponta brilhando
      if (r > 0 && r < W + 20) {
        ctx.globalAlpha = fade;
        ctx.fillStyle = '#fff';
        ctx.fillRect(r - 26, cy + i * gap - 1, 6, 2);
      }
    }
    ctx.restore();
  }
}
