// Fighter select, then stage select and the match rules (REGRAS). The stage cover flow, the rules
// panel, the live stage background and the logo-styled names live in ./select/.
import { inRect } from '../core/tap.ts';
import { PAD_LABELS } from '../core/controls.ts';
import { FIGHTER_SCALE, H, W } from '../core/config.ts';
import { KICKS, PUNCHES } from '../core/types.ts';
import { playSfx } from '../engine/audio.ts';
import { announce } from '../engine/announcer.ts';
import { blip, cancelHit, confirmHit, cue, menuFeedback } from '../engine/sfx.ts';
import { drawFighterSprite, drawText, textWidth } from '../engine/render.ts';
import { drawStage } from '../engine/stage.ts';
import {
  drawArt,
  drawBand,
  drawMenuTitle,
  drawShakenScene,
  drawMenuVideo,
  drawSlant,
  drawSlantPortrait,
  slantPath,
  drawTouchBack,
  touchedBack,
} from '../engine/ui.ts';
import { settings } from '../engine/settings.ts';
import { fillScreen, sideRoom, view } from '../engine/view.ts';
import type { Game, Scene } from './scene.ts';
import { drawCar } from '../engine/car.ts';
import { altArt } from '../engine/palette.ts';
import { CoverFlow, flowAt } from './select/cover-flow.ts';
import { SetupPanel } from './select/setup-panel.ts';
import { drawLiveStage, drawNoise } from './select/stage-backdrop.ts';
import { drawName, wrapText, type NameLook } from './select/text.ts';

const CARD = 34;
const GAP = 4;
/** columns of the portrait grid; with fewer teachers, the row is filled out with empty slots */
const COLS = 6;
/** vertical center of the grid */
const GRID_CY = 205;
/** most canvas pixels per game pixel for the backgrounds (see drawShakenScene): fighter select's is
 * 86% veiled, stage select shows the stage (its videos are at most ~3.3 per game pixel) */
const BG_SCALE_FIGHTERS = 2;
const BG_SCALE_STAGE = 4;
/** stage name, at the bottom */
const STAGE_TITLE_Y = 212;
const STAGE_TITLE_SIZE = 28;
/** paragraph with the stage's story (lore from stage.json), below the name */
const LORE_Y = 232;
const LORE_W = 320;
const LORE_SIZE = 7;
const LORE_LEAD = 10;
const LORE_LINES = 3;
const RANDOM_LORE = 'Não sabe onde lutar? Deixe a roleta escolher o palco.';
/** screen title, at the top */
const STAGE_HEAD_Y = 22;
const STAGE_HEAD_SIZE = 10;
/** random roulette: on which frame it stops on the pick and on which frame the fight starts */
const ROLL_LAND = 48;
const ROLL_END = 80;
/** center of each large art (distance from the screen edge) */
const ART_X = 112;
/** The screen's real edge on a side (menus are laid out in the centered W-wide area: see sideRoom). */
const edgeX = (p: 0 | 1): number => (p === 0 ? -sideRoom() : W + sideRoom());
/** `x` from the left for 1P, mirrored for 2P; on a wide screen, moved outward by half of the extra room. */
const artX = (p: 0 | 1, x: number): number => (p === 0 ? x - sideRoom() / 2 : W - x + sideRoom() / 2);
const COLORS = ['#ef4444', '#38bdf8'];
const TINTS = ['rgba(220,38,38,0.35)', 'rgba(37,99,235,0.35)'];

export class SelectScene implements Scene {
  private readonly game: Game;
  private cursor: [number, number];
  private locked: [boolean, boolean] = [false, false];
  /** setup: stage locked, picking the match options (rounds, CPU level) */
  private phase: 'fighters' | 'stage' | 'setup' = 'fighters';
  /** selected slot in the stage grid; the last one (= number of stages) is "random" */
  private stageIndex = 0;
  /** frames of the random-stage roulette after confirming; -1 = no roulette */
  private stageRoll = -1;
  /** stage picked by the roulette */
  private stageResult = 0;
  /** frames since the stage cursor changed (preview entry) */
  private stageT = 99;
  /** unwrapped position on the endless strip (stageIndex is it modulo the number of slots) */
  private stageGoal = 0;
  /** side of the last stage change (-1 left, 1 right): where the cover's shadow comes from */
  private stageDir = 1;
  /** stage the background is showing and for how many frames (for the zoom "punch" on change) */
  private lastShown = -1;
  private shownT = 99;
  /** the teacher each side confirmed (the random slot resolves to one on confirming) */
  private pick: [number, number] = [0, 0];
  private readyT = 0;
  private t = 0;
  /** frames left of the "NOVO DESAFIANTE!" notice */
  private challenger = 0;
  /** frames since each side's cursor changed teacher (art entry) */
  private artT: [number, number] = [99, 99];
  /** frames since each side confirmed (art flash) */
  private lockT: [number, number] = [99, 99];
  /** the match options (REGRAS), once the stage is locked */
  private readonly setup: SetupPanel;
  private readonly flow = new CoverFlow();

  constructor(game: Game) {
    this.game = game;
    this.setup = new SetupPanel(game);
    const n = game.content.fighters.length;
    this.cursor = [0, Math.min(1, n - 1)];
  }

  /** The bonus stage: only player 1 picks a teacher, and the car stands on the other side. */
  private get bonus(): boolean {
    return this.game.mode === 'bonus';
  }

  /** The sides that pick a teacher. */
  private get sides(): readonly (0 | 1)[] {
    return this.bonus ? [0] : [0, 1];
  }

  /** Everyone picked their teacher. */
  private get ready(): boolean {
    return this.sides.every(p => this.locked[p]);
  }

  private get count(): number {
    return this.game.content.fighters.length;
  }

  update(): void {
    this.t++;
    for (const p of [0, 1] as const) {
      this.artT[p]++;
      this.lockT[p]++;
    }
    this.stageT++;
    this.shownT++;
    this.setup.tick();
    if (this.challenger > 0) this.challenger--;
    // against the CPU, player 2 joins any time by pressing their START
    // (the same press can't also confirm their teacher, so the frame stops here)
    if (this.game.mode === 'cpu' && this.game.input.players[1].pressed('start')) return this.join();
    // the random slot shuffles through the teachers while the cursor sits on it
    for (const p of [0, 1] as const) if (this.isRandom(p) && !this.locked[p] && this.t % 8 === 0) this.artT[p] = 3;
    if (this.phase === 'fighters') this.updateFighters();
    else if (this.phase === 'stage') this.updateStage();
    else this.updateSetup();
  }

  private updateFighters(): void {
    const { input, mode } = this.game;
    if (mode !== 'versus') {
      // alone, player 1 picks their teacher and then the CPU's; kick steps back one pick
      const c = input.players[0];
      const side = this.locked[0] && !this.bonus ? 1 : 0;
      const back = c.pressedAny(KICKS) || touchedBack(input.tap);
      if (this.ready) {
        if (back) this.unlock(side);
      } else {
        if (c.pressed('left')) this.move(side, -1);
        if (c.pressed('right')) this.move(side, 1);
        if (this.touchCard(side) || c.pressedAny(PUNCHES) || c.pressed('start')) this.lock(side);
        else if (back) {
          if (side === 1) this.unlock(0);
          else return this.back();
        }
      }
    } else {
      for (const i of [0, 1] as const) {
        const c = input.players[i];
        // touch is player 1's
        const back = c.pressedAny(KICKS) || (i === 0 && touchedBack(input.tap));
        if (!this.locked[i]) {
          if (c.pressed('left')) this.move(i, -1);
          if (c.pressed('right')) this.move(i, 1);
          if ((i === 0 && this.touchCard(0)) || c.pressedAny(PUNCHES) || c.pressed('start')) this.lock(i);
          if (back && i === 0) return this.back();
        } else if (back) {
          this.unlock(i);
        }
      }
    }

    if (this.ready) {
      // both picked: VS shows for a moment, then the transition carries over to the stage pick
      if (++this.readyT === 40)
        this.game.transition(() => {
          this.phase = 'stage';
          this.readyT = 0;
        });
    } else {
      this.readyT = 0;
    }
  }

  /** A tap on a card moves the side's cursor there; true when it was already there (the second tap confirms). */
  private touchCard(side: 0 | 1): boolean {
    const { tap } = this.game.input;
    if (!tap) return false;
    const { n, cardXY } = this.grid();
    for (let i = 0; i < n; i++) {
      const [x, y] = cardXY(i);
      if (!inRect(tap, { x, y, w: CARD, h: CARD }, GAP / 2)) continue;
      if (this.cursor[side] === i) return true;
      this.move(side, i - this.cursor[side]);
      return false;
    }
    return false;
  }

  /** Player 2 takes the CPU's place: the right side is free for them to pick. */
  private join(): void {
    this.game.mode = 'versus';
    this.locked[1] = false;
    this.readyT = 0;
    this.phase = 'fighters';
    this.challenger = 100;
    cue('impact', 0.8);
    cue('slash', 0.4, 0.12);
  }

  /** Whether the side's cursor is on the random slot (the last one, after the teachers). */
  private isRandom(p: number): boolean {
    return this.cursor[p] === this.count;
  }

  /** The teacher shown on a side: the confirmed one, the cursor's, or, on random, one passing by. */
  private shown(p: number): number {
    if (this.locked[p]) return this.pick[p];
    if (this.isRandom(p)) return (Math.floor(this.t / 8) + p * 3) % this.count;
    return this.cursor[p];
  }

  /** On random and not yet confirmed: the teacher passing by is not the pick, so no name or stats. */
  private mystery(p: number): boolean {
    return this.isRandom(p) && !this.locked[p];
  }

  private move(player: number, delta: number): void {
    const slots = this.count + 1; // + random
    this.cursor[player] = (this.cursor[player] + delta + slots) % slots;
    this.artT[player] = 0;
    blip();
  }

  /** Kick on a picked teacher: drops the pick. */
  private unlock(player: number): void {
    this.locked[player] = false;
    cancelHit();
  }

  /** Kick with nothing picked: back to the title screen. */
  private back(): void {
    cancelHit();
    this.game.goTitle();
  }

  private lock(player: number): void {
    const random = this.isRandom(player);
    this.pick[player] = random ? Math.floor(Math.random() * this.count) : this.cursor[player];
    this.locked[player] = true;
    this.lockT[player] = 0;
    if (random) this.artT[player] = 0; // the drawn teacher's art arrives
    const f = this.game.content.fighters[this.pick[player]];
    if (f.nameVoice) {
      // the announcer says the teacher's name, with the arcade echo
      confirmHit();
      announce({ clip: f.nameVoice });
    } else {
      // the sound may be the teacher's own (custom file): the rumble happens either way
      menuFeedback('confirm');
      playSfx(f.audio, 'select', confirmHit);
    }
  }

  private updateStage(): void {
    const { input, content } = this.game;
    const n = content.stages.length;
    const slots = n + 1; // + random

    if (this.stageRoll >= 0) {
      // random roulette: spins, slows down, stops on the pick and goes to the fight
      this.stageRoll++;
      if (this.stageRoll === ROLL_LAND) {
        confirmHit();
        this.stageT = 0;
      } else if (this.stageRoll < ROLL_LAND && this.rollIndex(this.stageRoll) !== this.rollIndex(this.stageRoll - 1)) {
        blip();
      }
      if (this.stageRoll >= ROLL_END) this.toSetup();
      return;
    }

    // by touch: a swipe or a tap beside the front cover moves the strip, a tap on it confirms
    const touched = input.tap && !touchedBack(input.tap) ? flowAt(input.tap) : null;
    if (input.anyPressed('left') || touched === -1 || input.swipe === -1) {
      this.stageGoal--;
      this.stageDir = -1;
      this.stageIndex = (this.stageIndex - 1 + slots) % slots;
      this.stageT = 0;
      blip();
    }
    if (input.anyPressed('right') || touched === 1 || input.swipe === 1) {
      this.stageGoal++;
      this.stageDir = 1;
      this.stageIndex = (this.stageIndex + 1) % slots;
      this.stageT = 0;
      blip();
    }
    if (touchedBack(input.tap) || input.anyPressed(...KICKS)) {
      cancelHit();
      this.game.transition(() => {
        this.phase = 'fighters';
        this.locked = [false, false];
      });
    }
    if (touched === 0 || input.anyPressed(...PUNCHES, 'start')) {
      if (this.stageIndex < n) {
        confirmHit();
        // locked as if the roulette had landed on it
        this.stageResult = this.stageIndex;
        this.stageRoll = ROLL_END;
        this.toSetup();
      } else {
        this.stageResult = Math.floor(Math.random() * n);
        this.stageRoll = 0;
      }
    }
  }

  /** Stage locked: on to the match options (training and the bonus stage have none: straight to the fight). */
  private toSetup(): void {
    if (this.game.mode === 'training' || this.bonus) return this.fight(this.stageResult);
    this.phase = 'setup';
    this.setup.open();
  }

  /** The match options: punch or START fights, kick unlocks the stage. */
  private updateSetup(): void {
    const done = this.setup.update();
    if (done === 'fight') this.fight(this.stageResult);
    else if (done === 'back') {
      this.phase = 'stage';
      this.stageRoll = -1;
    }
  }

  private fight(stage: number): void {
    const { content } = this.game;
    const f = content.fighters;
    const mine = f[this.pick[0]];
    const other = f[this.pick[1]];
    const { mode } = this.game;
    if (mode === 'bonus') return this.game.goBonus(mine, content.stages[stage]);
    if (mode === 'training') return this.game.goFight([mine, other], content.stages[stage]);
    // CPU × 1P: player 1's teacher starts on the right
    const swap = mode === 'cpu' && settings.match.control === 'cpu-p1';
    this.game.goFight(swap ? [other, mine] : [mine, other], content.stages[stage], settings.match);
  }

  /** Which stage the roulette shows on a given frame: switches fast at first and slower and slower. */
  private rollIndex(frame: number): number {
    const n = this.game.content.stages.length;
    if (frame >= ROLL_LAND) return this.stageResult;
    const steps = Math.floor(Math.sqrt(Math.max(0, frame)) * 2.6);
    // ends exactly on the pick
    const total = Math.floor(Math.sqrt(ROLL_LAND) * 2.6);
    return (((this.stageResult - (total - steps)) % n) + n) % n;
  }

  /** The stage shown now: the cursor's, or, on random, one passing by (or the roulette's). */
  private shownStage(): number | null {
    const n = this.game.content.stages.length;
    if (this.stageRoll >= 0) return this.rollIndex(this.stageRoll);
    if (this.stageIndex < n) return this.stageIndex;
    return Math.floor(this.t / 40) % n;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    if (this.phase !== 'fighters') this.drawStagePick(ctx);
    else this.drawFighters(ctx);
    if (this.challenger > 0) this.drawChallenger(ctx);
  }

  /** "NOVO DESAFIANTE!" band crossing the screen when player 2 joins. */
  private drawChallenger(ctx: CanvasRenderingContext2D): void {
    const age = 100 - this.challenger;
    const open = Math.min(1, age / 8, this.challenger / 12);
    ctx.save();
    ctx.globalAlpha = open;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    fillScreen(ctx);
    ctx.restore();
    drawBand(ctx, 112, 40 * open, { color: '#38bdf8', alpha: 0.9, x: -sideRoom(), width: view.w });
    if (open < 0.6) return;
    const slide = Math.max(0, 1 - age / 10) * W;
    const flash = Math.floor(age / 4) % 2 === 0 ? '#fde047' : '#fb923c';
    drawText(ctx, 'NOVO DESAFIANTE!', W / 2 + slide, 106, { size: 16, color: flash, outline: '#111' });
    drawText(ctx, 'o jogador 2 entrou na luta', W / 2 - slide, 123, {
      size: 7,
      font: 'body',
      color: '#e5e5e5',
      shadow: false,
    });
  }

  private drawFighters(ctx: CanvasRenderingContext2D): void {
    const { fighters, stages, game: info, menuVideo } = this.game.content;
    const both = this.ready;

    // background: the title screen's video (or the first stage, without one) darkened, the 1P side
    // tinted red and the 2P side blue, split diagonally (all shaking like a tube TV)
    drawShakenScene(
      ctx,
      this.t,
      0,
      g => {
        if (menuVideo) drawMenuVideo(g, menuVideo, { veil: 0.55, t: this.t });
        else {
          g.save();
          g.translate(-sideRoom(), 0);
          drawStage(g, stages[0], this.t, undefined, false, view.w);
          g.restore();
        }
        g.fillStyle = `rgba(4,3,8,${menuVideo ? 0.5 : 0.86})`;
        fillScreen(g);
        for (const p of [0, 1] as const) {
          const tint = g.createLinearGradient(edgeX(p), 0, W / 2, 0);
          tint.addColorStop(0, TINTS[p]);
          tint.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = tint;
          this.halfPath(g, p);
          g.fill();
        }
        // light beam in the middle, behind the grid
        const beam = g.createLinearGradient(W / 2 - 46, 0, W / 2 + 46, 0);
        beam.addColorStop(0, 'rgba(147,197,253,0)');
        beam.addColorStop(0.5, 'rgba(191,219,254,0.09)');
        beam.addColorStop(1, 'rgba(147,197,253,0)');
        g.fillStyle = beam;
        g.fillRect(W / 2 - 46, 0, 92, H);
      },
      BG_SCALE_FIGHTERS,
    );

    // giant faded name behind each teacher, cut at their midpoint
    for (const p of this.sides) {
      const f = fighters[this.shown(p)];
      ctx.save();
      this.halfPath(ctx, p);
      ctx.clip();
      ctx.globalAlpha = 0.16;
      this.drawSideName(
        ctx,
        this.mystery(p) ? '???' : f.name.toUpperCase(),
        artX(p, W * 0.27),
        100,
        'center',
        p,
        72,
        this.locked[p] ? '#facc15' : COLORS[p],
      );
      ctx.restore();
    }

    // large art, still; all the motion is in the colored shadow behind it
    const hasArt: [boolean, boolean] = [false, false];
    for (const p of this.sides) {
      // the same teacher on both sides: player 2 shows the second color, as in the fight (made in
      // the background: the first colors stay up for the split second it takes)
      const same = p === 1 && this.shown(0) === this.shown(1);
      const f = (same && altArt(fighters[this.shown(p)])) || fighters[this.shown(p)];
      const x = artX(p, ART_X);
      const enter = 1 - (1 - Math.min(1, this.artT[p] / 6)) ** 2;
      const settle = 1 - (1 - Math.min(1, this.artT[p] / 14)) ** 3;
      const lockAge = this.lockT[p];
      const pulse = (Math.sin(this.t * 0.06 + p * 2) + 1) / 2;
      const glow = this.locked[p] ? 0.6 + Math.max(0, 1 - lockAge / 20) * 0.4 : 0.25 + pulse * 0.25;
      const sweepT = (this.t + p * 80) % 160;
      hasArt[p] = drawArt(ctx, f, x, H + 4, 246, {
        mirror: p === 1,
        alpha: enter,
        echo: this.locked[p] ? '#facc15' : COLORS[p],
        // on change, the shadow arrives from afar and settles behind the figure
        echoOffset: 5 + (1 - settle) * 22,
        glow,
        sweep: this.locked[p] ? Math.min(1, lockAge / 18) : sweepT / 50,
        flash: Math.max(0, 1 - lockAge / 10),
        shake: this.t,
        layer: p,
      });
      if (!hasArt[p]) {
        // no art.webp: the game sprite, bigger
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.beginPath();
        ctx.ellipse(x, 236, (f.width * 1.8) / FIGHTER_SCALE, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        drawFighterSprite(ctx, f, this.locked[p] ? 'win' : 'idle', x, 236, p === 0 ? 1 : -1, {
          t: this.t,
          scale: 1.6 / FIGHTER_SCALE,
          pixelArt: info.pixelArt,
        });
      }
    }

    // dark veil over everything (background and art); only the grid and text sit above it
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    fillScreen(ctx);
    const dark = ctx.createLinearGradient(0, 0, 0, H);
    dark.addColorStop(0, 'rgba(0,0,0,0.7)');
    dark.addColorStop(0.22, 'rgba(0,0,0,0)');
    dark.addColorStop(0.6, 'rgba(0,0,0,0)');
    dark.addColorStop(0.85, 'rgba(0,0,0,0.7)');
    dark.addColorStop(1, 'rgba(0,0,0,0.95)');
    ctx.fillStyle = dark;
    fillScreen(ctx);
    // and more at the edges, under the name and info (round, no hard line)
    for (const p of [0, 1] as const) {
      const cx = edgeX(p);
      const g = ctx.createRadialGradient(cx, 204, 0, cx, 204, 160);
      g.addColorStop(0, 'rgba(0,0,0,0.6)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.35)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(p === 0 ? cx : cx - 160, 30, 160, H - 30);
    }

    // over the veil: the car's tires are higher than the teachers' feet, and would fade out with the floor
    if (this.bonus) this.drawTarget(ctx);
    for (const p of this.sides) this.drawInfo(ctx, p);
    if (this.bonus) this.drawTargetInfo(ctx);

    if (this.game.mode === 'cpu' && !this.game.touch && !both && Math.floor(this.t / 24) % 2 === 0) {
      drawText(ctx, '2P: APERTE START', W / 2, 14, { size: 7, color: '#facc15' });
      const pad2 = this.game.input.padFamily(1);
      const how = pad2 ? `(${PAD_LABELS[pad2].start} no 2º controle)` : '(Backspace ou Enter do teclado numérico)';
      drawText(ctx, how, W / 2, 24, { size: 6, font: 'body', color: '#a1a1aa' });
    }

    this.drawGrid(ctx);
    if (this.game.touch) {
      drawTouchBack(ctx);
      if (!both) drawText(ctx, 'toque de novo para confirmar', W / 2, 14, { size: 7, font: 'body', color: '#facc15' });
    }

    // "PRONTO!" stamp on the chest of whoever confirmed
    for (const p of this.sides) {
      if (!this.locked[p]) continue;
      const pop = Math.max(0, 1 - this.lockT[p] / 6);
      ctx.save();
      ctx.translate(artX(p, ART_X + 36), 84);
      ctx.rotate(p === 0 ? -0.12 : 0.12);
      ctx.scale(1 + pop, 1 + pop);
      drawSlant(ctx, -34, -8, 68, 16, { skew: 4, fill: '#facc15', stroke: '#111', lineWidth: 1.5, drop: 2 });
      drawText(ctx, 'PRONTO!', 0, 0.5, { size: 8, color: '#111', shadow: false });
      ctx.restore();
    }

    // VS in the middle when both have picked
    if (both) {
      const pop = Math.max(0, 1 - this.readyT / 8);
      ctx.save();
      ctx.translate(W / 2, 100);
      ctx.scale(1 + pop, 1 + pop);
      ctx.globalAlpha = 1 - pop * 0.6;
      this.drawSideName(ctx, 'VS', 0, 0, 'center', 0, 34);
      ctx.restore();
    }
  }

  /** The bonus stage's right side: the car, still in one piece. */
  private drawTarget(ctx: CanvasRenderingContext2D): void {
    const { car, carArt } = this.game.content;
    const x = artX(1, ART_X);
    const pulse = (Math.sin(this.t * 0.06 + 2) + 1) / 2;
    // like the teachers' art, but higher: its license plate clears the portraits
    const drawn = drawArt(ctx, carArt, artX(1, ART_X + 19), 213, 159, {
      // the art already faces left (the teachers' faces right), so its shadow goes the other way
      echo: COLORS[1],
      echoOffset: -5,
      glow: 0.25 + pulse * 0.25,
      sweep: ((this.t + 80) % 160) / 50,
      shake: this.t,
      layer: 1,
    });
    if (drawn) return;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath();
    ctx.ellipse(x, 158, 92, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    if (car) drawCar(ctx, car, 0, x, 164);
  }

  /** The car's name and what to do with it, level with the teacher's name and nickname (see drawInfo). */
  private drawTargetInfo(ctx: CanvasRenderingContext2D): void {
    const edge = edgeX(1) - 12;
    this.drawSideName(ctx, 'CARRO', edge, 145, 'right', 1, 28);
    ['Destrua tudo antes', 'do tempo acabar'].forEach((line, i) => {
      const y = 165 + i * 10;
      // a dark strip, or the wheel behind would swallow the letters
      const w = textWidth(ctx, line, 7, 'body') + 8;
      drawSlant(ctx, edge + 4 - w, y - 5, w, 10, { skew: 2, fill: 'rgba(0,0,0,0.7)' });
      drawText(ctx, line, edge, y, { size: 7, font: 'body', align: 'right', color: '#e5e5e5' });
    });
  }

  /** Each player's half of the screen, split diagonally. */
  private halfPath(ctx: CanvasRenderingContext2D, p: 0 | 1): void {
    ctx.beginPath();
    if (p === 0) {
      ctx.moveTo(edgeX(0), 0);
      ctx.lineTo(W / 2 + 30, 0);
      ctx.lineTo(W / 2 - 30, H);
      ctx.lineTo(edgeX(0), H);
    } else {
      ctx.moveTo(edgeX(1), 0);
      ctx.lineTo(W / 2 + 30, 0);
      ctx.lineTo(W / 2 - 30, H);
      ctx.lineTo(edgeX(1), H);
    }
  }

  /** Teacher's name and stats on the outer edge: colored tags with the value below. */
  private drawInfo(ctx: CanvasRenderingContext2D, p: 0 | 1): void {
    const f = this.game.content.fighters[this.shown(p)];
    const left = p === 0;
    const edge = left ? edgeX(0) + 12 : edgeX(1) - 12;
    const align = left ? 'left' : 'right';
    const color = this.locked[p] ? '#facc15' : COLORS[p];
    const at = (w: number): number => (left ? edge : edge - w);

    const tag = p === 1 && this.game.mode !== 'versus' ? 'CPU' : `${p + 1}P`;
    drawSlant(ctx, at(30), 112, 30, 11, { skew: 4, fill: color, drop: 2 });
    drawText(ctx, tag, at(30) + 15, 118, { size: 7, color: this.locked[p] ? '#111' : '#fff', shadow: false });

    this.drawSideName(ctx, this.mystery(p) ? '???' : f.name.toUpperCase(), edge, 145, align, p, 28);
    if (f.nickname && !this.mystery(p)) {
      drawText(ctx, `"${f.nickname}"`, edge, 165, { size: 8, font: 'body', align, color: '#facc15' });
    }

    // the stats sit at the bottom: count the rows first so the last bar ends just above the edge
    const rows = this.mystery(p) ? 1 : (f.instrument ? 1 : 0) + (f.heightCm ? 1 : 0);
    const bars = this.mystery(p) ? 0 : 3;
    let y = H - 10 - (rows * 21 + bars * 18 - 4);
    const label = (text: string): void => {
      const w = textWidth(ctx, text, 6, 'body') + 10;
      drawSlant(ctx, at(w), y, w, 8, { skew: 2, fill: color });
      drawText(ctx, text, at(w) + w / 2, y + 4, {
        size: 6,
        font: 'body',
        color: this.locked[p] ? '#111' : '#fff',
        shadow: false,
      });
    };
    const row = (name: string, value: string): void => {
      label(name);
      drawText(ctx, value, edge, y + 14, { size: 7, font: 'body', align, color: '#e5e5e5' });
      y += 21;
    };
    const bar = (name: string, v: number): void => {
      label(name);
      const bw = 72;
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(at(bw), y + 11, bw, 3);
      ctx.fillStyle = color;
      const fw = bw * Math.max(0, Math.min(1, v));
      ctx.fillRect(left ? edge : edge - fw, y + 11, fw, 3);
      y += 18;
    };
    if (this.mystery(p)) {
      row('ALEATÓRIO', 'Sorteia um professor');
      return;
    }
    if (f.instrument) row('INSTRUMENTO', f.instrument);
    if (f.heightCm) row('ALTURA', `${f.heightCm} cm`);
    bar('VIDA', f.stats.hp / 120);
    bar('VELOCIDADE', f.stats.speed / 3);
    bar('PULO', f.stats.jump / Math.sqrt(FIGHTER_SCALE) / 9); // without the fight scale
  }

  /** Where the portrait grid's slots and cards go. */
  private grid() {
    const n = this.count + 1; // + the random card at the end
    const rows = Math.max(1, Math.ceil(n / COLS));
    const slots = rows * COLS;
    const gw = COLS * CARD + (COLS - 1) * GAP;
    const gh = rows * CARD + (rows - 1) * GAP;
    const x0 = (W - gw) / 2;
    const y0 = GRID_CY - gh / 2;
    const offset = n < COLS ? Math.floor((COLS - n) / 2) : 0;
    const slotXY = (s: number): [number, number] => [
      x0 + (s % COLS) * (CARD + GAP),
      y0 + Math.floor(s / COLS) * (CARD + GAP),
    ];
    const cardXY = (i: number): [number, number] => slotXY(i + offset);
    return { n, slots, gw, gh, x0, y0, offset, slotXY, cardXY };
  }

  /** Portrait grid in the center, over the art. */
  private drawGrid(ctx: CanvasRenderingContext2D): void {
    const { fighters, game: info } = this.game.content;
    const { n, slots, gw, gh, x0, y0, offset, slotXY, cardXY } = this.grid();

    drawSlant(ctx, x0 - 12, y0 - 6, gw + 24, gh + 12, { skew: 10, fill: 'rgba(0,0,0,0.55)' });
    // empty slots
    for (let s = 0; s < slots; s++) {
      if (s >= offset && s < offset + n) continue;
      const [x, y] = slotXY(s);
      slantPath(ctx, x, y, CARD, CARD, 8);
      const g = ctx.createLinearGradient(0, y, 0, y + CARD);
      g.addColorStop(0, 'rgba(40,40,58,0.85)');
      g.addColorStop(1, 'rgba(10,10,18,0.85)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    fighters.forEach((f, i) => {
      const [x, y] = cardXY(i);
      const picked = this.sides.some(p => this.cursor[p] === i);
      drawSlantPortrait(ctx, f, x, y, CARD, CARD, 8, {
        pixelArt: info.pixelArt,
        border: 1,
        stroke: picked ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.2)',
      });
      if (!picked) {
        slantPath(ctx, x, y, CARD, CARD, 8);
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fill();
      }
    });
    // random card: a question mark on a dark plate
    {
      const [x, y] = cardXY(fighters.length);
      const picked = this.sides.some(p => this.isRandom(p));
      slantPath(ctx, x, y, CARD, CARD, 8);
      const g = ctx.createLinearGradient(0, y, 0, y + CARD);
      g.addColorStop(0, picked ? 'rgba(88,70,20,0.95)' : 'rgba(40,40,58,0.95)');
      g.addColorStop(1, 'rgba(10,10,18,0.95)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = picked ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.2)';
      ctx.lineWidth = 1;
      ctx.stroke();
      const wobble = picked ? Math.sin(this.t * 0.2) * 1.5 : 0;
      drawText(ctx, '?', x + CARD / 2, y + CARD / 2 + wobble, { size: 16, color: picked ? '#facc15' : '#a1a1aa' });
    }
    for (const p of this.sides) {
      const [x, y] = cardXY(this.cursor[p]);
      const color = this.locked[p] ? '#facc15' : COLORS[p];
      const pulse = this.locked[p] ? 0 : (Math.sin(this.t * 0.25) + 1) * 0.8;
      const inset = !this.bonus && this.cursor[0] === this.cursor[1] ? p * 3 : 0;
      ctx.save();
      slantPath(
        ctx,
        x - 2 - pulse + inset,
        y - 2 - pulse + inset,
        CARD + 4 + pulse * 2 - inset * 2,
        CARD + 4 + pulse * 2 - inset * 2,
        8,
      );
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      // tag above the card: 1P on the left, 2P on the right
      const tag = p === 1 && this.game.mode !== 'versus' ? 'CPU' : `${p + 1}P`;
      const tx = x + CARD / 2 + (p === 0 ? -6 : 10);
      const ty = y - 8 + Math.sin(this.t * 0.15 + p * 2);
      drawSlant(ctx, tx - 12, ty - 5, 24, 10, { skew: 3, fill: color, drop: 1 });
      drawText(ctx, tag, tx, ty, { size: 5, color: this.locked[p] ? '#111' : '#fff', shadow: false });
    }
  }

  private drawStagePick(ctx: CanvasRenderingContext2D): void {
    const { stages } = this.game.content;
    const n = stages.length;
    const shown = this.shownStage();
    const stage = stages[shown ?? 0];
    const random = this.stageIndex === n;
    const landed = this.stageRoll >= ROLL_LAND;

    // background: the whole stage, with the same dark veil as fighter select
    if (shown !== this.lastShown) {
      this.lastShown = shown ?? -1;
      this.shownT = 0;
    }
    drawShakenScene(
      ctx,
      this.t,
      1,
      g => {
        drawLiveStage(g, stage, this.t, this.shownT);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        fillScreen(g);
        const dark = g.createLinearGradient(0, 0, 0, H);
        dark.addColorStop(0, 'rgba(0,0,0,0.8)');
        dark.addColorStop(0.2, 'rgba(0,0,0,0.1)');
        dark.addColorStop(0.5, 'rgba(0,0,0,0.45)');
        dark.addColorStop(0.68, 'rgba(0,0,0,0.15)');
        dark.addColorStop(0.8, 'rgba(0,0,0,0.75)');
        dark.addColorStop(1, 'rgba(0,0,0,0.95)');
        g.fillStyle = dark;
        fillScreen(g);
      },
      BG_SCALE_STAGE,
    );
    // stage change: a quick flash with TV noise
    const blink = Math.max(0, 1 - this.stageT / 8);
    if (random && this.stageRoll < 0 && this.t % 40 < 6) drawNoise(ctx, 0.5 * (1 - (this.t % 40) / 6), this.t);
    if (this.stageRoll >= 0 && !landed && this.rollIndex(this.stageRoll) !== this.rollIndex(this.stageRoll - 1))
      drawNoise(ctx, 0.45, this.t);
    if (blink > 0) {
      ctx.fillStyle = `rgba(255,255,255,${blink * (landed ? 0.6 : 0.25)})`;
      fillScreen(ctx);
    }

    const setup = this.phase === 'setup';
    drawMenuTitle(ctx, setup ? 'REGRAS DA LUTA' : 'ESCOLHA O CENÁRIO', STAGE_HEAD_Y, STAGE_HEAD_SIZE);

    // stage name and a paragraph with its story, sliding in from the side on each change
    const enter = 1 - (1 - Math.min(1, this.stageT / 10)) ** 3;
    const title = random && this.stageRoll < 0 ? '???' : stage.name.toUpperCase();
    ctx.save();
    ctx.globalAlpha = enter;
    if (!setup) this.drawSideName(ctx, title, W / 2 + (1 - enter) * 14, STAGE_TITLE_Y, 'center', 0, STAGE_TITLE_SIZE);
    const lore = random && !landed ? RANDOM_LORE : stage.lore;
    if (!setup && lore && !(random && this.stageRoll >= 0 && !landed)) {
      // the text arrives a little after the name
      const late = 1 - (1 - Math.max(0, Math.min(1, (this.stageT - 4) / 10))) ** 3;
      ctx.globalAlpha = late;
      wrapText(ctx, lore, LORE_W, LORE_SIZE)
        .slice(0, LORE_LINES)
        .forEach((line, n) => {
          drawText(ctx, line, W / 2 - (1 - late) * 10, LORE_Y + n * LORE_LEAD, {
            size: LORE_SIZE,
            font: 'body',
            color: '#d6d3e0',
          });
        });
    }
    ctx.restore();

    if (setup) this.setup.draw(ctx);
    else
      this.flow.draw(ctx, {
        stages,
        t: this.t,
        index: this.stageIndex,
        goal: this.stageGoal,
        dir: this.stageDir,
        since: this.stageT,
        locked: this.stageRoll >= 0,
        landed,
        shown,
        look: this.look(0),
      });
    if (!setup && this.game.touch && this.stageRoll < 0) drawTouchBack(ctx);
  }

  /** How side p's name is animated: with that side's art. */
  private look(p: 0 | 1): NameLook {
    return { t: this.t, locked: this.locked[p], artT: this.artT[p], lockT: this.lockT[p] };
  }

  /** A name in the logo's style (see drawName), animated like side p's art; `flat`: single-color, in that color. */
  private drawSideName(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    align: 'left' | 'right' | 'center',
    p: 0 | 1,
    size: number,
    flat?: string,
  ): void {
    drawName(ctx, text, x, y, { align, side: p, size, look: this.look(p), flat });
  }
}
