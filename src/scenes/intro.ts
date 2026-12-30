// Intro: "Escola de Música Allemande apresenta", then the emblem assembles piece by piece —
// staff, treble clef drawn like a pen, circle, laurels, banner — and FIGHTER drops
// with a jolt. Once done, the emblem rises a bit and the JOGAR / TREINO / BÔNUS / OPÇÕES / CRÉDITOS menu appears
// (← → picks, punch/START confirms). During assembly, any button skips to that finished title menu.
import { inRect } from '../core/tap.ts';
import { H, W } from '../core/config.ts';
import { PAD_LABELS } from '../core/controls.ts';
import { PUNCHES } from '../core/types.ts';
import { audioBlocked, audioReady, playMusic } from '../engine/audio.ts';
import { blip, confirmHit, cue, riserTo, stab, whoosh } from '../engine/sfx.ts';
import { updateReady } from '../engine/pwa.ts';
import { drawText } from '../engine/render.ts';
import { drawEmblem, easeOut, PALETTE, type EmblemState } from '../engine/logo.ts';
import { fillScreen, sideRoom, view } from '../engine/view.ts';
import { drawMenuCard, drawMenuVideo, drawRichText } from '../engine/ui.ts';
import type { Game, Scene, TitleItem } from './scene.ts';

const MENU: { item: TitleItem; label: string }[] = [
  { item: 'play', label: 'JOGAR' },
  { item: 'training', label: 'TREINO' },
  { item: 'bonus', label: 'BÔNUS' },
  { item: 'options', label: 'OPÇÕES' },
  { item: 'credits', label: 'CRÉDITOS' },
];

// frames (60 per second)
// SLOW stretches the whole intro (1 = the original, faster pace); the flashes and the jolt don't change.
const SLOW = 1.4;
/** "Escola de Música Allemande apresenta": no effects, slow, with time to read. */
const PRESENTS = [0, 210] as const;
const PRESENTS_FADE = 40;
// the rest starts when "apresenta" is already fading (at the old pace this was frame 134)
const SHIFT = PRESENTS[1] - 6 - Math.round(96 * SLOW);
const at = (a: number, b: number) => [Math.round(a * SLOW) + SHIFT, Math.round(b * SLOW) + SHIFT] as const;
const STAFF = at(96, 130); // the staff crosses the screen
const CLEF = at(118, 182); // the clef draws itself
const BADGE = at(170, 192); // the circle opens (with a flash)
const LAUREL = at(182, 236);
const BANNER = at(206, 232);
const SLAM = at(244, 256); // FIGHTER drops
/** From here on the emblem is done: it rises a bit, the menu appears and the intro waits for START. */
const READY = SLAM[1] + 40;
const GLIDE = 30;
/**
 * The school's video: it cuts in close up on its sky when FIGHTER slams (hidden by the flash), holds there,
 * and once the emblem has shrunk it zooms out to the whole frame.
 */
const DROP = [READY + GLIDE, READY + GLIDE + 110] as const;
const SKY_ZOOM = 3.5;
/** rising light particles over the video (the other menus use 36) */
const INTRO_PARTICLES = 160;

/** Emblem position and scale: big in the middle while assembling, smaller at the top while waiting for START. */
const BIG = { x: W / 2, y: 112, scale: 0.78 };
const REST = { x: W / 2, y: 94, scale: 0.68 };

/** how far (in pixels) each staff line runs behind the one above it */
const STAFF_STAGGER = 18;
/** the menu's cards, side by side: their size and each one's corner */
const CARD = { w: 82, h: 20 };
const cardAt = (i: number) => ({
  x: W / 2 + (i - (MENU.length - 1) / 2) * 93 - CARD.w / 2,
  y: 222 - CARD.h / 2,
});
/** a repeatable 0..1 pseudo-random number for `n` (same n, same value every frame) */
const hash = (n: number): number => {
  const v = Math.sin(n * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};

const phase = (t: number, [a, b]: readonly [number, number]) => Math.max(0, Math.min(1, (t - a) / (b - a)));

export class IntroScene implements Scene {
  private readonly game: Game;
  private t = 0;
  private shake = 0;
  private done = false;
  /** sound is still blocked: the first press (or touch) turns sound on and restarts the intro */
  private soundRetry = !audioReady();
  /** item selected in the title menu */
  private menu = 0;

  /** ready: starts already done, with the menu (when returning from fighter select or options) */
  constructor(game: Game, o: { ready?: boolean; focus?: TitleItem } = {}) {
    this.game = game;
    this.menu = Math.max(
      0,
      MENU.findIndex(m => m.item === o.focus),
    );
    if (o.ready) {
      this.t = DROP[1];
      this.soundRetry = false;
    }
    // the menu music comes in with "Allemande apresenta" and continues on the title screen
    playMusic(game.content.menuMusic);
  }

  update(): void {
    if (this.done) return;
    const input = this.game.input;
    // a tap skips, too; with the menu up, it has to land on an item (and picks it)
    const { tap } = input;
    const touched = tap ? MENU.findIndex((_, i) => inRect(tap, { ...cardAt(i), ...CARD }, 6)) : -1;
    const menuUp = this.t >= READY;
    if (menuUp && touched >= 0) this.menu = touched;
    const pressed = input.anyPressed(...PUNCHES, 'start') || (menuUp ? touched >= 0 : !!tap);
    // silent intro (sound blocked): the first press turns sound on and restarts, instead of skipping.
    // once the emblem is done, the press works normally.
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

    // done: ← → (or ↑ ↓) picks in the menu
    if (t >= READY) {
      const d = input.anyPressed('left', 'up') ? -1 : input.anyPressed('right', 'down') ? 1 : 0;
      if (d) {
        this.menu = (this.menu + d + MENU.length) % MENU.length;
        blip();
      }
    }
    // during assembly the button skips to the finished title menu; once the menu is up, it confirms the item.
    // JOGAR goes to fighter select (1 player; the 2nd joins there by pressing their START); TREINO and BÔNUS too, alone
    if (pressed && t < READY) {
      // the screen transition covers the jump (this screen is frozen while the blades close)
      this.game.transition(() => {
        this.t = DROP[1];
        this.shake = 0;
      });
      return;
    }
    if (pressed) {
      this.done = true;
      confirmHit();
      const item = t >= READY ? MENU[this.menu].item : 'play';
      if (item === 'options') this.game.goOptions();
      else if (item === 'credits') this.game.goCredits();
      else this.game.goSelect({ newGame: true, training: item === 'training', bonus: item === 'bonus' });
    }
  }

  /** The sounds: one build-up and one payoff (a sound for every piece was too busy). */
  private sounds(t: number): void {
    const sec = (frames: number) => frames / 60;
    // the staff starts drawing: one guitar strum that rings while the lines appear
    if (t === STAFF[0]) stab(0, 0.45, 2.8);
    // one riser through the whole construction, cutting off as FIGHTER slams
    if (t === CLEF[0]) riserTo(sec(SLAM[1] - CLEF[0]), 0.4);
    if (t === SLAM[1]) cue('impact-big', 0.95);
    // the camera pulling back from the sky
    if (t === DROP[0]) whoosh(0.2);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const t = this.t;
    ctx.save();
    if (this.shake > 0) {
      const k = this.shake / 14;
      ctx.translate((Math.random() - 0.5) * 8 * k, (Math.random() - 0.5) * 6 * k);
    }

    // background: black with a wine glow from the moment the circle opens; the school's video
    // appears close up on its sky when FIGHTER slams and zooms out once the emblem has shrunk
    ctx.fillStyle = '#07040a';
    fillScreen(ctx, 10);
    const warm = phase(t, BADGE);
    const pull = phase(t, DROP);
    if (t >= SLAM[1]) {
      const ease = pull * pull * (3 - 2 * pull); // smoothstep: slow start, slow landing
      drawMenuVideo(ctx, this.game.content.menuVideo, {
        veil: 0.55,
        t,
        zoom: SKY_ZOOM + (1 - SKY_ZOOM) * ease,
        particles: INTRO_PARTICLES,
      });
    }
    if (warm > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 260);
      g.addColorStop(0, `rgba(196,30,46,${0.38 * warm})`);
      g.addColorStop(1, 'rgba(196,30,46,0)');
      ctx.fillStyle = g;
      fillScreen(ctx);
    }

    this.drawPresents(ctx, t);
    this.drawStaff(ctx, t);

    // the emblem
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

    // flash of the jolt
    if (t >= SLAM[1] && t < SLAM[1] + 16) {
      ctx.fillStyle = `rgba(255,246,230,${0.85 * (1 - (t - SLAM[1]) / 16)})`;
      fillScreen(ctx, 10);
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
        drawMenuCard(ctx, m.label, cardAt(i).x + CARD.w / 2, cardAt(i).y + CARD.h / 2, i === this.menu, t, CARD),
      );
      // the restart that installs it is in OPÇÕES (it can turn up while this screen is open)
      if (updateReady())
        drawText(ctx, 'NOVA VERSÃO DISPONÍVEL · VEJA EM OPÇÕES', W / 2, 246, {
          size: 6,
          font: 'body',
          color: '#facc15',
          shadow: false,
        });
      ctx.restore();
    } else if (t > 40 && t < SLAM[0] && !audioBlocked()) {
      // while sound is blocked, that corner holds the sound notice (main.ts) instead
      const blink = Math.floor(t / 30) % 2 === 0;
      if (blink)
        drawRichText(
          ctx,
          this.game.touch
            ? 'toque para pular'
            : this.game.input.padCount
              ? `aperte ${skipButtons(this.game)} para pular`
              : 'aperte start para pular',
          W + sideRoom() - 8,
          H - 8,
          { size: 6, font: 'body', align: 'right', color: 'rgba(255,255,255,0.35)', shadow: false },
        );
    }
  }

  /** "Escola de Música Allemande / apresenta", fading in and out. */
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

  /** Five staff lines that cross the screen and vanish when the circle opens. */
  private drawStaff(ctx: CanvasRenderingContext2D, t: number): void {
    const p = phase(t, STAFF);
    if (p <= 0) return;
    const fade = 1 - phase(t, [BADGE[0], BADGE[0] + 14]);
    if (fade <= 0) return;
    // each line comes out STAFF_STAGGER after the previous one, and every one goes all the way to the right edge
    const reach = easeOut(p) * (view.w + 40 + 4 * STAFF_STAGGER);
    ctx.save();
    ctx.translate(-sideRoom(), 0); // from here on, x = 0 is the screen's left edge
    const gap = 7 * BIG.scale * 1.3;
    const cy = BIG.y + 4;
    for (let i = -2; i <= 2; i++) {
      const y = cy + i * gap;
      const r = Math.max(0, reach - (i + 2) * STAFF_STAGGER);
      // the line, from off the left edge to x = r - 20
      const end = r - 20;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = PALETTE.cream;
      ctx.globalAlpha = fade * 0.75;
      ctx.fillRect(-20, y - 0.5, r, 1);
      // glowing tip while it's still running
      if (r > 0 && end < view.w) {
        ctx.globalAlpha = fade;
        ctx.fillStyle = '#fff';
        ctx.fillRect(end - 6, y - 1, 6, 2);
      }
      this.drawCurrent(ctx, t, i, y, end, fade);
    }
    ctx.restore();
  }

  /**
   * Electric current running along a staff line (up to x = `end`): bright pulses with a fading trail,
   * a soft glow around the line and sparkles twinkling on it. Additive, so it reads as light.
   */
  private drawCurrent(
    ctx: CanvasRenderingContext2D,
    t: number,
    line: number,
    y: number,
    end: number,
    fade: number,
  ): void {
    if (end <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.beginPath();
    ctx.rect(-20, y - 4, end + 20, 8);
    ctx.clip();
    // pulses: two per line, each at its own speed, wrapping around with room to fully leave the screen
    const loop = view.w + 140;
    for (let j = 0; j < 2; j++) {
      const speed = 5 + hash(line * 7 + j * 3) * 3;
      const head = ((t * speed + hash(line * 13 + j * 5) * loop) % loop) - 40;
      const trail = 70;
      const g = ctx.createLinearGradient(head - trail, 0, head, 0);
      g.addColorStop(0, 'rgba(250,204,21,0)');
      g.addColorStop(0.7, `rgba(253,224,71,${0.45 * fade})`);
      g.addColorStop(1, `rgba(255,255,255,${0.95 * fade})`);
      ctx.fillStyle = g;
      ctx.fillRect(head - trail, y - 0.5, trail, 1);
      // soft glow around the trail and a bright head
      ctx.globalAlpha = 0.35;
      ctx.fillRect(head - trail * 0.6, y - 1.5, trail * 0.6, 3);
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#fff';
      ctx.fillRect(head - 2, y - 1, 3, 2);
      ctx.globalAlpha = 0.5 * fade;
      ctx.fillStyle = '#fde047';
      ctx.fillRect(head - 1, y - 3, 1, 6);
      ctx.globalAlpha = 1;
    }
    // sparkles: little four-point stars that blink in and out along the line
    // (each one on its own 20-frame cycle, and it only moves while it's dark)
    for (let n = 0; n < 4; n++) {
      const st = t + n * 7;
      const sx = hash(line * 31 + n * 17 + Math.floor(st / 20) * 3) * view.w;
      if (sx > end) continue;
      const blink = Math.sin(((st % 20) / 20) * Math.PI);
      if (blink < 0.15) continue;
      const len = 1 + blink * 2.5;
      ctx.globalAlpha = blink * fade;
      ctx.fillStyle = n % 3 === 0 ? '#fde047' : '#fff';
      ctx.fillRect(sx - len, y - 0.5, len * 2 + 1, 1);
      ctx.fillRect(sx, y - 0.5 - len, 1, len * 2 + 1);
    }
    ctx.restore();
  }
}

/** "A ou START", with the names printed on the first gamepad (✕ ou OPTIONS on a PlayStation pad). */
function skipButtons(game: Game): string {
  const b = PAD_LABELS[game.input.padFamily(0) ?? 'xbox'];
  return `${b.a} ou ${b.start}`;
}
