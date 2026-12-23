import { PAD_LABELS } from '../core/controls.ts';
import { FIGHTER_SCALE, H, W } from '../core/config.ts';
import { DISPLAY, IMPACT } from '../engine/fonts.ts';
import { KICKS, PUNCHES } from '../core/types.ts';
import { playSfx } from '../engine/audio.ts';
import { announce } from '../engine/announcer.ts';
import { blip, cancelHit, confirmHit, cue, menuFeedback } from '../engine/sfx.ts';
import { drawFighterSprite, drawText, textWidth } from '../engine/render.ts';
import { cameraRange, drawStage } from '../engine/stage.ts';
import {
  drawArt,
  drawBlurredShadow,
  drawBand,
  drawFrameBack,
  drawFrameEdges,
  drawMenuRows,
  drawMenuTitle,
  drawShakenScene,
  drawMenuVideo,
  drawPicker,
  drawRichText,
  drawSegments,
  drawSlant,
  drawSlantPortrait,
  slantPath,
} from '../engine/ui.ts';
import type { LoadedStage } from '../content/loader.ts';
import {
  CONTROL_MODES,
  CPU_LEVELS,
  LIFE_CHOICES,
  METER_MODES,
  ROUND_CHOICES,
  TIME_CHOICES,
  type MatchSetup,
} from '../core/setup.ts';
import { settings, updateSettings } from '../engine/settings.ts';
import type { Game, Scene } from './scene.ts';
import { altColors } from '../engine/palette.ts';

const CARD = 34;
const GAP = 4;
/** columns of the portrait grid; with fewer teachers, the row is filled out with empty slots */
const COLS = 6;
/** vertical center of the grid */
const GRID_CY = 205;
/** stage cover flow: 16:9 covers; vertical center of the covers (middle of the screen) */
const FLOW_CW = 160;
const FLOW_CH = 90;
const FLOW_CY = 124;
/** distance from the center cover to the first one on the side, and between the following ones */
const FLOW_SIDE = 128;
const FLOW_STEP = 52;
/** how far the side covers recede (get smaller) and the "camera" distance */
const FLOW_DEPTH = 90;
const FLOW_EYE = 320;
/** how much further back each row after the first goes (fraction of FLOW_DEPTH) */
const FLOW_FARTHER = 0.8;
/** slant of the covers, like the plates and portraits in the rest of the interface */
const FLOW_SKEW = 14;
/** thickness of the covers' white outline */
const FLOW_BORDER = 3;
/** how many covers show on each side (the strip is endless: after the last comes the first) */
const FLOW_REACH = 3;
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
/**
 * Match options (REGRAS), once the stage is locked: a framed panel in the cover strip's place, laid
 * out like the pause menu: width, row pitch, the value column's width and the button hint at the bottom
 */
const SETUP_W = 236;
const SETUP_PITCH = 16;
const SETUP_VALUE_W = 100;
const SETUP_HINT_Y = H - 26;
/** the panel's middle, halfway between the screen title and the button hint (the stage name is hidden) */
const SETUP_CY = 136;
type SetupRow = 'control' | 'rounds' | 'time' | 'life0' | 'life1' | 'meter' | 'cpu' | 'go';
const SETUP_LABELS: Record<Exclude<SetupRow, 'life0' | 'life1'>, string> = {
  control: 'CONTROLE',
  rounds: 'RODADAS',
  time: 'TEMPO',
  meter: 'ESPECIAL',
  cpu: 'CPU',
  go: 'LUTAR!',
};
/** rows shown as side-by-side segments (short values); the rest are ◀ value ▶ pickers */
const SEGMENT_ROWS: readonly SetupRow[] = ['rounds'];
const setupBox = (n: number) => {
  const h = 18 + n * SETUP_PITCH + 6;
  return { x: (W - SETUP_W) / 2, y: SETUP_CY - h / 2, w: SETUP_W, h };
};
/** the last row (LUTAR!) sits apart, under a brighter line */
const setupRowY = (b: { y: number }, i: number, n: number) => b.y + 17 + i * SETUP_PITCH + (i === n - 1 ? 6 : 0);
/** screen title, at the top */
const STAGE_HEAD_Y = 22;
const STAGE_HEAD_SIZE = 10;
/** random roulette: on which frame it stops on the pick and on which frame the fight starts */
const ROLL_LAND = 48;
const ROLL_END = 80;
/** center of each large art (distance from the screen edge) */
const ART_X = 112;
const COLORS = ['#ef4444', '#38bdf8'];
const TINTS = ['rgba(220,38,38,0.35)', 'rgba(37,99,235,0.35)'];

export class SelectScene implements Scene {
  private readonly game: Game;
  private cursor: [number, number];
  private locked: [boolean, boolean] = [false, false];
  /** setup: stage locked, picking the match options (rounds, CPU level) */
  private phase: 'fighters' | 'stage' | 'setup' = 'fighters';
  /** row selected in the match options, and frames since they showed up */
  private setupRow = 0;
  private setupT = 99;
  /** the highlight band's height in the options panel (eased toward the selected row) */
  private setupHy = NaN;
  /** selected slot in the stage grid; the last one (= number of stages) is "random" */
  private stageIndex = 0;
  /** frames of the random-stage roulette after confirming; -1 = no roulette */
  private stageRoll = -1;
  /** stage picked by the roulette */
  private stageResult = 0;
  /** frames since the stage cursor changed (preview entry) */
  private stageT = 99;
  /** smoothed cursor position on the stage strip (slides between slots) */
  private stageCur = 0;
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

  constructor(game: Game) {
    this.game = game;
    const n = game.content.fighters.length;
    this.cursor = [0, Math.min(1, n - 1)];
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
    this.setupT++;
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
      const side = this.locked[0] ? 1 : 0;
      if (this.locked[1]) {
        if (c.pressedAny(KICKS)) this.unlock(1);
      } else {
        if (c.pressed('left')) this.move(side, -1);
        if (c.pressed('right')) this.move(side, 1);
        if (c.pressedAny(PUNCHES) || c.pressed('start')) this.lock(side);
        else if (c.pressedAny(KICKS)) {
          if (side === 1) this.unlock(0);
          else return this.back();
        }
      }
    } else {
      for (const i of [0, 1] as const) {
        const c = input.players[i];
        if (!this.locked[i]) {
          if (c.pressed('left')) this.move(i, -1);
          if (c.pressed('right')) this.move(i, 1);
          if (c.pressedAny(PUNCHES) || c.pressed('start')) this.lock(i);
          if (c.pressedAny(KICKS) && i === 0) return this.back();
        } else if (c.pressedAny(KICKS)) {
          this.unlock(i);
        }
      }
    }

    if (this.locked[0] && this.locked[1]) {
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

    if (input.anyPressed('left')) {
      this.stageGoal--;
      this.stageDir = -1;
      this.stageIndex = (this.stageIndex - 1 + slots) % slots;
      this.stageT = 0;
      blip();
    }
    if (input.anyPressed('right')) {
      this.stageGoal++;
      this.stageDir = 1;
      this.stageIndex = (this.stageIndex + 1) % slots;
      this.stageT = 0;
      blip();
    }
    if (input.anyPressed(...KICKS)) {
      cancelHit();
      this.game.transition(() => {
        this.phase = 'fighters';
        this.locked = [false, false];
      });
    }
    if (input.anyPressed(...PUNCHES, 'start')) {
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

  /** Stage locked: on to the match options (training has none: straight to the fight). */
  private toSetup(): void {
    if (this.game.mode === 'training') return this.fight(this.stageResult);
    this.phase = 'setup';
    // starts on LUTAR!: the options are the ones picked last time, so one press fights again
    this.setupRow = this.setupRows.length - 1;
    this.setupT = 0;
    this.setupHy = NaN;
  }

  /** The option rows: who controls each side and the CPU's level only against the CPU. */
  private get setupRows(): SetupRow[] {
    const cpu = this.game.mode === 'cpu';
    const rows: SetupRow[] = cpu ? ['control'] : [];
    rows.push('rounds', 'time', 'life0', 'life1', 'meter');
    if (cpu) rows.push('cpu');
    rows.push('go');
    return rows;
  }

  /** Who is on each side, for the VIDA rows: 1P, 2P or CPU. */
  private sideTags(): [string, string] {
    if (this.game.mode !== 'cpu') return ['1P', '2P'];
    const c = settings.match.control;
    return c === 'p1-cpu' ? ['1P', 'CPU'] : c === 'cpu-p1' ? ['CPU', '1P'] : ['CPU 1', 'CPU 2'];
  }

  private rowLabel(row: SetupRow): string {
    if (row === 'life0' || row === 'life1') return `VIDA ${this.sideTags()[row === 'life0' ? 0 : 1]}`;
    return SETUP_LABELS[row];
  }

  /** A row's choices (as shown) and which one is on. */
  private rowChoices(row: SetupRow): { labels: string[]; index: number } {
    const m = settings.match;
    switch (row) {
      case 'control':
        return { labels: CONTROL_MODES.map(c => c.label), index: CONTROL_MODES.findIndex(c => c.id === m.control) };
      case 'rounds':
        return { labels: ROUND_CHOICES.map(String), index: ROUND_CHOICES.indexOf(m.rounds) };
      case 'time':
        return { labels: TIME_CHOICES.map(t => (t ? `${t} SEG` : 'SEM LIMITE')), index: TIME_CHOICES.indexOf(m.time) };
      case 'life0':
      case 'life1':
        return { labels: LIFE_CHOICES.map(l => `${l}%`), index: LIFE_CHOICES.indexOf(m.life[row === 'life0' ? 0 : 1]) };
      case 'meter':
        return { labels: METER_MODES.map(c => c.label), index: METER_MODES.findIndex(c => c.id === m.meter) };
      case 'cpu':
        return { labels: CPU_LEVELS.map(c => c.label), index: CPU_LEVELS.findIndex(c => c.id === m.cpu) };
      case 'go':
        return { labels: [], index: 0 };
    }
  }

  /** Puts choice `i` on a row (saved with the options, for next time). */
  private setChoice(row: SetupRow, i: number): void {
    const m: MatchSetup = { ...settings.match, life: [...settings.match.life] };
    if (row === 'control') m.control = CONTROL_MODES[i].id;
    else if (row === 'rounds') m.rounds = ROUND_CHOICES[i];
    else if (row === 'time') m.time = TIME_CHOICES[i];
    else if (row === 'life0') m.life[0] = LIFE_CHOICES[i];
    else if (row === 'life1') m.life[1] = LIFE_CHOICES[i];
    else if (row === 'meter') m.meter = METER_MODES[i].id;
    else if (row === 'cpu') m.cpu = CPU_LEVELS[i].id;
    updateSettings({ match: m });
  }

  /** ↑ ↓ pick a row, ← → change it, punch or START fights (from any row), kick unlocks the stage. */
  private updateSetup(): void {
    const { input } = this.game;
    const rows = this.setupRows;
    const row = Math.min(this.setupRow, rows.length - 1);
    if (input.anyPressed('up')) {
      this.setupRow = (row - 1 + rows.length) % rows.length;
      blip();
    }
    if (input.anyPressed('down')) {
      this.setupRow = (row + 1) % rows.length;
      blip();
    }
    const delta = (input.anyPressed('right') ? 1 : 0) - (input.anyPressed('left') ? 1 : 0);
    const { labels, index } = this.rowChoices(rows[row]);
    const next = Math.max(0, Math.min(labels.length - 1, index + delta));
    if (delta && labels.length && next !== index) {
      this.setChoice(rows[row], next);
      blip();
    }
    if (input.anyPressed(...PUNCHES, 'start')) {
      confirmHit();
      this.fight(this.stageResult);
    } else if (input.anyPressed(...KICKS)) {
      cancelHit();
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
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    drawBand(ctx, 112, 40 * open, { color: '#38bdf8', alpha: 0.9 });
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
    const both = this.locked[0] && this.locked[1];

    // background: the title screen's video (or the first stage, without one) darkened, the 1P side
    // tinted red and the 2P side blue, split diagonally (all shaking like a tube TV)
    drawShakenScene(
      ctx,
      this.t,
      0,
      g => {
        if (menuVideo) drawMenuVideo(g, menuVideo, { veil: 0.55, t: this.t });
        else drawStage(g, stages[0], this.t);
        g.fillStyle = `rgba(4,3,8,${menuVideo ? 0.5 : 0.86})`;
        g.fillRect(0, 0, W, H);
        for (const p of [0, 1] as const) {
          const tint = g.createLinearGradient(p === 0 ? 0 : W, 0, W / 2, 0);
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
    for (const p of [0, 1] as const) {
      const f = fighters[this.shown(p)];
      ctx.save();
      this.halfPath(ctx, p);
      ctx.clip();
      ctx.globalAlpha = 0.16;
      this.drawName(
        ctx,
        this.mystery(p) ? '???' : f.name.toUpperCase(),
        p === 0 ? W * 0.27 : W * 0.73,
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
    for (const p of [0, 1] as const) {
      // the same teacher on both sides: player 2 shows the second color, as in the fight
      const same = p === 1 && this.shown(0) === this.shown(1);
      const f = same ? altColors(fighters[this.shown(p)]) : fighters[this.shown(p)];
      const x = p === 0 ? ART_X : W - ART_X;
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
    ctx.fillRect(0, 0, W, H);
    const dark = ctx.createLinearGradient(0, 0, 0, H);
    dark.addColorStop(0, 'rgba(0,0,0,0.7)');
    dark.addColorStop(0.22, 'rgba(0,0,0,0)');
    dark.addColorStop(0.6, 'rgba(0,0,0,0)');
    dark.addColorStop(0.85, 'rgba(0,0,0,0.7)');
    dark.addColorStop(1, 'rgba(0,0,0,0.95)');
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, W, H);
    // and more at the edges, under the name and info (round, no hard line)
    for (const p of [0, 1] as const) {
      const cx = p === 0 ? 0 : W;
      const g = ctx.createRadialGradient(cx, 204, 0, cx, 204, 160);
      g.addColorStop(0, 'rgba(0,0,0,0.6)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.35)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(p === 0 ? 0 : W - 160, 30, 160, H - 30);
    }

    for (const p of [0, 1] as const) this.drawInfo(ctx, p);

    if (this.game.mode === 'cpu' && !this.game.touch && !both && Math.floor(this.t / 24) % 2 === 0) {
      drawText(ctx, '2P: APERTE START', W / 2, 14, { size: 7, color: '#facc15' });
      const pad2 = this.game.input.padFamily(1);
      const how = pad2 ? `(${PAD_LABELS[pad2].start} no 2º controle)` : '(Backspace ou Enter do teclado numérico)';
      drawText(ctx, how, W / 2, 24, { size: 6, font: 'body', color: '#a1a1aa' });
    }

    this.drawGrid(ctx);

    // "PRONTO!" stamp on the chest of whoever confirmed
    for (const p of [0, 1] as const) {
      if (!this.locked[p]) continue;
      const pop = Math.max(0, 1 - this.lockT[p] / 6);
      ctx.save();
      ctx.translate(p === 0 ? ART_X + 36 : W - ART_X - 36, 84);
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
      this.drawName(ctx, 'VS', 0, 0, 'center', 0, 34);
      ctx.restore();
    }
  }

  /** Each player's half of the screen, split diagonally. */
  private halfPath(ctx: CanvasRenderingContext2D, p: 0 | 1): void {
    ctx.beginPath();
    if (p === 0) {
      ctx.moveTo(0, 0);
      ctx.lineTo(W / 2 + 30, 0);
      ctx.lineTo(W / 2 - 30, H);
      ctx.lineTo(0, H);
    } else {
      ctx.moveTo(W, 0);
      ctx.lineTo(W / 2 + 30, 0);
      ctx.lineTo(W / 2 - 30, H);
      ctx.lineTo(W, H);
    }
  }

  /** Teacher's name and stats on the outer edge: colored tags with the value below. */
  private drawInfo(ctx: CanvasRenderingContext2D, p: 0 | 1): void {
    const f = this.game.content.fighters[this.shown(p)];
    const left = p === 0;
    const edge = left ? 12 : W - 12;
    const align = left ? 'left' : 'right';
    const color = this.locked[p] ? '#facc15' : COLORS[p];
    const at = (w: number): number => (left ? edge : edge - w);

    const tag = p === 1 && this.game.mode !== 'versus' ? 'CPU' : `${p + 1}P`;
    drawSlant(ctx, at(30), 112, 30, 11, { skew: 4, fill: color, drop: 2 });
    drawText(ctx, tag, at(30) + 15, 118, { size: 7, color: this.locked[p] ? '#111' : '#fff', shadow: false });

    this.drawName(ctx, this.mystery(p) ? '???' : f.name.toUpperCase(), edge, 145, align, p, 28);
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

  /** Name styled like the logo's FIGHTER: italic, layered outlines and a shiny metal fill. */
  private drawName(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    align: 'left' | 'right' | 'center',
    p: 0 | 1,
    size: number,
    flat?: string,
    face = IMPACT,
  ): void {
    const k = size / 28;
    const dev = ctx.getTransform().a; // real pixels per game pixel (canvas blur counts in real pixels)
    ctx.save();
    ctx.translate(x, y);
    ctx.transform(1, 0, -0.2, 1, 0, 0); // italic
    ctx.scale(k, k);
    ctx.font = `28px ${face}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
    const w = ctx.measureText(text).width;
    const x0 = align === 'left' ? 0 : align === 'right' ? -w : -w / 2;
    if (flat) {
      // single-color version (the giant background name), with the same effects as the art shadow:
      // pulsing glow, copy offset behind (which arrives from afar on change) and light band
      const settle = 1 - (1 - Math.min(1, this.artT[p] / 14)) ** 3;
      const pulse = (Math.sin(this.t * 0.06 + p * 2) + 1) / 2;
      const glow = this.locked[p] ? 0.6 + Math.max(0, 1 - this.lockT[p] / 20) * 0.4 : 0.25 + pulse * 0.25;
      const back = ((p === 0 ? -1 : 1) * (5 + (1 - settle) * 22)) / k;
      ctx.save();
      ctx.globalAlpha *= 0.6;
      // the glow is blurred at low resolution: a full-resolution shadowBlur this size is slow at 4K
      drawBlurredShadow(ctx, { x: back + x0, y: -2 / k - 18, w, h: 36 }, flat, 14 * glow * dev, g => {
        g.font = ctx.font;
        g.textAlign = align;
        g.textBaseline = 'middle';
        if ('letterSpacing' in g) (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '1px';
        g.fillStyle = flat;
        g.fillText(text, back, -2 / k);
      });
      ctx.fillStyle = flat;
      ctx.fillText(text, back, -2 / k);
      ctx.restore();
      ctx.fillStyle = flat;
      ctx.fillText(text, 0, 0);
      const sweep = this.locked[p] ? Math.min(1, this.lockT[p] / 18) : ((this.t + p * 80) % 160) / 50;
      if (sweep <= 1) {
        const gx = x0 - 30 + sweep * (w + 60);
        const shine = ctx.createLinearGradient(gx - 12, -16, gx + 12, 16);
        shine.addColorStop(0, 'rgba(255,255,255,0)');
        shine.addColorStop(0.5, 'rgba(255,255,255,0.55)');
        shine.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = shine;
        ctx.fillText(text, back, -2 / k);
        ctx.fillText(text, 0, 0);
      }
      ctx.restore();
      return;
    }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0c0306';
    ctx.lineWidth = 6;
    ctx.strokeText(text, 1.5, 2);
    ctx.strokeText(text, 0, 0);
    ctx.strokeStyle = p === 0 ? '#5b0d16' : '#0c2a5b';
    ctx.lineWidth = 4;
    ctx.strokeText(text, 0, 0);
    ctx.strokeStyle = '#fdf2d6';
    ctx.lineWidth = 1.4;
    ctx.strokeText(text, 0, 0);
    const fill = ctx.createLinearGradient(0, -14, 0, 14);
    const stops =
      p === 0 || this.locked[p]
        ? ['#fff7d6', '#facc15', '#f97316', '#dc2626', '#7f1d1d']
        : ['#f0f9ff', '#bae6fd', '#38bdf8', '#2563eb', '#1e3a8a'];
    if (this.locked[p]) stops.splice(3, 2, '#ea580c', '#9a3412');
    [0, 0.3, 0.5, 0.52, 1].forEach((at, i) => fill.addColorStop(at, stops[i]));
    ctx.fillStyle = fill;
    ctx.fillText(text, 0, 0);
    // highlight sweeping across the letters
    const sweep = ((this.t + p * 120) % 240) / 45;
    if (sweep < 1) {
      const gx = x0 - 20 + sweep * (w + 40);
      const shine = ctx.createLinearGradient(gx - 10, -16, gx + 10, 16);
      shine.addColorStop(0, 'rgba(255,255,255,0)');
      shine.addColorStop(0.5, 'rgba(255,255,255,0.9)');
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = shine;
      ctx.fillText(text, 0, 0);
    }
    ctx.restore();
  }

  /** Portrait grid in the center, over the art. */
  private drawGrid(ctx: CanvasRenderingContext2D): void {
    const { fighters, game: info } = this.game.content;
    const n = fighters.length + 1; // + the random card at the end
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
      const picked = this.cursor[0] === i || this.cursor[1] === i;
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
      const picked = this.isRandom(0) || this.isRandom(1);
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
    for (const p of [0, 1] as const) {
      const [x, y] = cardXY(this.cursor[p]);
      const color = this.locked[p] ? '#facc15' : COLORS[p];
      const pulse = this.locked[p] ? 0 : (Math.sin(this.t * 0.25) + 1) * 0.8;
      const inset = this.cursor[0] === this.cursor[1] ? p * 3 : 0;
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
        this.drawLiveStage(g, stage);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(0, 0, W, H);
        const dark = g.createLinearGradient(0, 0, 0, H);
        dark.addColorStop(0, 'rgba(0,0,0,0.8)');
        dark.addColorStop(0.2, 'rgba(0,0,0,0.1)');
        dark.addColorStop(0.5, 'rgba(0,0,0,0.45)');
        dark.addColorStop(0.68, 'rgba(0,0,0,0.15)');
        dark.addColorStop(0.8, 'rgba(0,0,0,0.75)');
        dark.addColorStop(1, 'rgba(0,0,0,0.95)');
        g.fillStyle = dark;
        g.fillRect(0, 0, W, H);
      },
      BG_SCALE_STAGE,
    );
    // stage change: a quick flash with TV noise
    const blink = Math.max(0, 1 - this.stageT / 8);
    if (random && this.stageRoll < 0 && this.t % 40 < 6) this.drawStatic(ctx, 0.5 * (1 - (this.t % 40) / 6));
    if (this.stageRoll >= 0 && !landed && this.rollIndex(this.stageRoll) !== this.rollIndex(this.stageRoll - 1))
      this.drawStatic(ctx, 0.45);
    if (blink > 0) {
      ctx.fillStyle = `rgba(255,255,255,${blink * (landed ? 0.6 : 0.25)})`;
      ctx.fillRect(0, 0, W, H);
    }

    const setup = this.phase === 'setup';
    drawMenuTitle(ctx, setup ? 'REGRAS DA LUTA' : 'ESCOLHA O CENÁRIO', STAGE_HEAD_Y, STAGE_HEAD_SIZE);

    // stage name and a paragraph with its story, sliding in from the side on each change
    const enter = 1 - (1 - Math.min(1, this.stageT / 10)) ** 3;
    const title = random && this.stageRoll < 0 ? '???' : stage.name.toUpperCase();
    ctx.save();
    ctx.globalAlpha = enter;
    if (!setup) this.drawName(ctx, title, W / 2 + (1 - enter) * 14, STAGE_TITLE_Y, 'center', 0, STAGE_TITLE_SIZE);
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

    if (setup) this.drawSetup(ctx);
    else this.drawStageStrip(ctx, shown);
  }

  /** The match options panel: label on the left, value on the right, LUTAR! apart at the bottom. */
  private drawSetup(ctx: CanvasRenderingContext2D): void {
    const items = this.setupRows;
    const n = items.length;
    const sel = Math.min(this.setupRow, n - 1);
    const late = 1 - (1 - Math.min(1, this.setupT / 10)) ** 3;
    ctx.save();
    ctx.globalAlpha = late;
    ctx.translate(0, (1 - late) * 10);
    const box = setupBox(n);
    const rows = items.map((_, i) => setupRowY(box, i, n));
    drawFrameBack(ctx, box);
    const target = rows[sel];
    this.setupHy = Number.isNaN(this.setupHy) ? target : this.setupHy + (target - this.setupHy) * 0.35;
    if (Math.abs(target - this.setupHy) < 0.2) this.setupHy = target;
    drawMenuRows(ctx, box, this.setupHy, rows, SETUP_PITCH, true);
    drawFrameEdges(ctx, box);
    items.forEach((row, i) => {
      const y = rows[i];
      const selected = i === sel;
      const color = selected ? '#facc15' : '#a1a1aa';
      if (row === 'go') {
        drawText(ctx, SETUP_LABELS.go, W / 2, y, { size: 7, color, shadow: false });
        return;
      }
      drawText(ctx, this.rowLabel(row), box.x + 22 + (selected ? 3 : 0), y, {
        size: 7,
        align: 'left',
        color,
        shadow: false,
      });
      const x = box.x + box.w - 20 - SETUP_VALUE_W;
      const { labels, index } = this.rowChoices(row);
      if (SEGMENT_ROWS.includes(row)) drawSegments(ctx, x, SETUP_VALUE_W, y, labels, index, selected);
      else drawPicker(ctx, x, SETUP_VALUE_W, y, labels[index], index === 0, index === labels.length - 1, selected);
    });
    ctx.restore();
    drawRichText(ctx, '↑ ↓ escolhe · ◀ ▶ muda · {P} LUTAR · {K} volta', W / 2, SETUP_HINT_Y, {
      size: 6,
      color: '#a1a1aa',
    });
  }

  /**
   * The live background stage: the camera wanders side to side and the zoom breathes slowly;
   * on stage change, a zoom "punch"; every so often, a digital glitch
   * (image blocks jump sideways and red and cyan bands pass).
   */
  private drawLiveStage(g: CanvasRenderingContext2D, stage: LoadedStage): void {
    const t = this.t;
    // all slow: the camera takes ~40 s to go from one side to the other and back
    const punch = (1 - Math.min(1, this.shownT / 30)) ** 3;
    const zoom = 1.06 + Math.sin(t * 0.0035) * 0.015 + punch * 0.05;
    const camX = ((Math.sin(t * 0.0016) + 1) / 2) * cameraRange(stage);
    // the zoom point also wanders a bit
    const fx = W / 2 + Math.sin(t * 0.0022) * 16;
    const fy = H / 2 + Math.cos(t * 0.0018) * 6;
    g.save();
    g.translate(fx, fy);
    g.scale(zoom, zoom);
    g.translate(-fx, -fy);
    drawStage(g, stage, t, camX);
    g.restore();
    if (punch > 0.5) {
      g.fillStyle = `rgba(255,255,255,${(punch - 0.5) * 0.3})`;
      g.fillRect(0, 0, W, H);
    }

    // glitch: ~every 2.5 s, 8 frames
    const cycle = Math.floor(t / 150);
    const phase = t % 150;
    if (phase >= 8) return;
    const rnd = (n: number): number => {
      const v = Math.sin((cycle * 31 + Math.floor(t / 2) * 7 + n) * 12.9898) * 43758.5453;
      return v - Math.floor(v);
    };
    const k = g.getTransform().a;
    const src = g.canvas;
    for (let i = 0; i < 5; i++) {
      const by = rnd(i) * H;
      const bh = 3 + rnd(i + 10) * 18;
      const bx = rnd(i + 20) * W * 0.6;
      const bw = W * 0.3 + rnd(i + 30) * W * 0.7;
      const dx = (rnd(i + 40) - 0.5) * 36;
      g.drawImage(src, bx * k, by * k, Math.min(bw, W - bx) * k, bh * k, bx + dx, by, Math.min(bw, W - bx), bh);
    }
    g.save();
    g.globalCompositeOperation = 'screen';
    for (const [n, color] of [
      [50, 'rgba(255,40,80,0.22)'],
      [60, 'rgba(40,220,255,0.22)'],
    ] as const) {
      g.fillStyle = color;
      g.fillRect(0, rnd(n) * H, W, 2 + rnd(n + 1) * 10);
    }
    g.restore();
  }

  /** TV noise: light horizontal streaks scattered over the screen. */
  private drawStatic(ctx: CanvasRenderingContext2D, alpha: number): void {
    ctx.save();
    for (let i = 0; i < 60; i++) {
      const r = Math.sin((this.t + 1) * 91.7 + i * 12.9898) * 43758.5453;
      const v = r - Math.floor(r);
      const y = v * H;
      const w = 20 + ((v * 977) % 1) * 180;
      const x = ((v * 7919) % 1) * W - w / 2;
      ctx.fillStyle = `rgba(255,255,255,${alpha * (0.3 + ((v * 31) % 1) * 0.7)})`;
      ctx.fillRect(x, y, w, 1 + ((v * 13) % 1) * 1.5);
    }
    ctx.restore();
  }

  /**
   * Stage cover flow: the selected cover faces front, in the middle; the others also face front, smaller, on the
   * sides and further back, overlapping each other.
   * The smoothed cursor makes the covers slide on change.
   */
  private drawStageStrip(ctx: CanvasRenderingContext2D, shown: number | null): void {
    const { stages } = this.game.content;
    const n = stages.length;
    const count = n + 1;
    // the strip has no end: the cursor moves without wrapping and each position shows the slot modulo
    const goal = this.stageGoal;
    this.stageCur += (goal - this.stageCur) * 0.22;
    if (Math.abs(goal - this.stageCur) < 0.001) this.stageCur = goal;
    const dev = ctx.getTransform().a;

    // effects of the selected cover, like those of the portrait in fighter select:
    // on change, it does a little hop and the gold shadow arrives from the side it came from and settles behind;
    // the shadow glows pulsing, a light band passes every so often and the frame pulses.
    // Once confirmed (the roulette), everything stays steady and lit, with a flash when it stops on the pick.
    const locked = this.stageRoll >= 0;
    const landed = this.stageRoll >= ROLL_LAND;
    const settle = 1 - (1 - Math.min(1, this.stageT / 14)) ** 3;
    const pulse = (Math.sin(this.t * 0.06) + 1) / 2;
    const fx: FlowFx = {
      hi: 1,
      pop: 0.07 * (1 - Math.min(1, this.stageT / 10)) ** 3,
      echo: this.stageDir * (5 + (1 - settle) * 22),
      glow: locked ? 0.6 + (landed ? Math.max(0, 1 - this.stageT / 20) * 0.4 : 0) : 0.25 + pulse * 0.25,
      frame: locked ? 0 : (Math.sin(this.t * 0.25) + 1) * 0.8,
      sweep: landed ? Math.min(1, this.stageT / 18) : locked ? -1 : (this.t % 160) / 50,
      flash: landed ? Math.max(0, 1 - this.stageT / 10) : 0,
    };

    // back to front: the ones furthest from the cursor first
    const base = Math.round(this.stageCur);
    const slots: number[] = [];
    for (let j = base - FLOW_REACH; j <= base + FLOW_REACH; j++) slots.push(j);
    slots.sort((a, b) => Math.abs(b - this.stageCur) - Math.abs(a - this.stageCur));
    for (const j of slots) {
      const d = j - this.stageCur;
      if (Math.abs(d) > FLOW_REACH) continue;
      const near = Math.min(1, Math.abs(d));
      const ease = near * near * (3 - 2 * near);
      // the middle one gets the same effects as the portrait in fighter select
      const hi = j === base ? 1 - ease : 0;
      const face = this.flowFace(((j % count) + count) % count, dev, shown, ease, hi > 0 ? fx : null);
      ctx.save();
      // the ones at the ends fade in and out
      ctx.globalAlpha = Math.min(1, FLOW_REACH - Math.abs(d));
      this.drawFlowCard(ctx, face, d, ease, hi > 0 ? { ...fx, hi } : null);
      ctx.restore();
    }

    // arrows on the sides, over the covers
    const bob = Math.sin(this.t * 0.15) * 1.5;
    ctx.save();
    for (const [ax, dir] of [
      [12 - bob, -1],
      [W - 12 + bob, 1],
    ] as const) {
      const arrow = (g: CanvasRenderingContext2D) => {
        g.beginPath();
        g.moveTo(ax + dir * 4, FLOW_CY);
        g.lineTo(ax - dir * 2, FLOW_CY - 6);
        g.lineTo(ax - dir * 2, FLOW_CY + 6);
        g.closePath();
        g.fill();
      };
      // soft dark shadow, blurred at low resolution (a full-resolution shadowBlur grows with the screen)
      drawBlurredShadow(ctx, { x: ax - 2, y: FLOW_CY - 6, w: 6, h: 12 }, 'rgba(0,0,0,0.8)', 4 * dev, arrow);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      arrow(ctx);
    }
    ctx.restore();
  }

  /** cover canvases, reused frame to frame */
  private faces: HTMLCanvasElement[] = [];
  /** the side covers' picture (the stage's still image), per stage, redone when the scale changes */
  private stills: { dev: number; c: HTMLCanvasElement }[] = [];

  /** null for a stage with only a video (no still image): its cover keeps playing the video */
  private stillCover(idx: number, dev: number): HTMLCanvasElement | null {
    const stage = this.game.content.stages[idx];
    if (stage.backgroundVideo && !stage.background) return null;
    const hit = this.stills[idx];
    if (hit && hit.dev === dev) return hit.c;
    const c = document.createElement('canvas');
    c.width = Math.ceil(FLOW_CW * dev);
    c.height = Math.ceil(FLOW_CH * dev);
    const g = c.getContext('2d')!;
    const k = FLOW_CH / H;
    g.setTransform(dev, 0, 0, dev, 0, 0);
    g.translate((FLOW_CW - W * k) / 2, 0);
    g.scale(k, k);
    drawStage(g, stage, 0, undefined, true);
    this.stills[idx] = { dev, c };
    return c;
  }

  /** Draws cover `i` (stage or random) on a separate canvas. */
  private flowFace(i: number, dev: number, shown: number | null, dim: number, fx: FlowFx | null): HTMLCanvasElement {
    const { stages } = this.game.content;
    const n = stages.length;
    const pw = Math.ceil(FLOW_CW * dev);
    const ph = Math.ceil(FLOW_CH * dev);
    const face = (this.faces[i] ??= document.createElement('canvas'));
    if (face.width !== pw || face.height !== ph) {
      face.width = pw;
      face.height = ph;
    }
    const g = face.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pw, ph);
    g.setTransform(dev, 0, 0, dev, 0, 0);
    g.imageSmoothingEnabled = false;
    g.save();
    slantPath(g, 0, 0, FLOW_CW, FLOW_CH, FLOW_SKEW);
    g.clip();
    // only the cover in the middle plays its video; the others show the still image, drawn once
    const live = fx !== null;
    const thumb = (idx: number): void => {
      const still = live ? null : this.stillCover(idx, dev);
      if (still) {
        g.drawImage(still, 0, 0, FLOW_CW, FLOW_CH);
        return;
      }
      const k = FLOW_CH / H;
      g.save();
      g.translate((FLOW_CW - W * k) / 2, 0);
      g.scale(k, k);
      drawStage(g, stages[idx], this.t);
      g.restore();
    };
    if (i < n) {
      thumb(i);
    } else {
      // random: dark background and, when selected, the current stage passing behind
      if (i === this.stageIndex && shown !== null) {
        thumb(shown);
        g.fillStyle = 'rgba(0,0,0,0.6)';
      } else {
        const bg = g.createLinearGradient(0, 0, 0, FLOW_CH);
        bg.addColorStop(0, '#2a1f3d');
        bg.addColorStop(1, '#0c0a14');
        g.fillStyle = bg;
      }
      g.fillRect(0, 0, FLOW_CW, FLOW_CH);
      // in the pixel font (its letters fill the whole size: smaller than Anton's for the same height)
      this.drawName(g, '?', FLOW_CW / 2, FLOW_CH / 2 + 1, 'center', 0, FLOW_CH * 0.45, undefined, DISPLAY);
    }
    // glass highlight on top and veil on the side ones
    const gloss = g.createLinearGradient(0, 0, 0, FLOW_CH);
    gloss.addColorStop(0, 'rgba(255,255,255,0.16)');
    gloss.addColorStop(0.45, 'rgba(255,255,255,0)');
    g.fillStyle = gloss;
    g.fillRect(0, 0, FLOW_CW, FLOW_CH);
    if (fx && fx.sweep >= 0 && fx.sweep <= 1) {
      // diagonal light band crossing the cover
      const sx = -FLOW_CW * 0.4 + fx.sweep * FLOW_CW * 1.8;
      const band = g.createLinearGradient(sx - 26, 0, sx + 26, FLOW_CH);
      band.addColorStop(0, 'rgba(255,255,255,0)');
      band.addColorStop(0.5, 'rgba(255,255,255,0.4)');
      band.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = band;
      g.fillRect(0, 0, FLOW_CW, FLOW_CH);
    }
    if (fx && fx.flash > 0) {
      g.fillStyle = `rgba(255,255,255,${fx.flash * 0.8})`;
      g.fillRect(0, 0, FLOW_CW, FLOW_CH);
    }
    if (dim > 0) {
      g.fillStyle = `rgba(6,6,12,${0.55 * dim})`;
      g.fillRect(0, 0, FLOW_CW, FLOW_CH);
    }
    g.restore();
    g.strokeStyle = `rgba(255,255,255,${0.75 - 0.55 * dim})`;
    g.lineWidth = FLOW_BORDER;
    const inset = FLOW_BORDER / 2;
    slantPath(g, inset, inset, FLOW_CW - FLOW_BORDER, FLOW_CH - FLOW_BORDER, FLOW_SKEW - inset);
    g.stroke();
    return face;
  }

  /**
   * A cover `d` positions from the cursor: slides sideways and recedes (gets smaller),
   * always facing front, without rotating.
   */
  private drawFlowCard(
    ctx: CanvasRenderingContext2D,
    face: HTMLCanvasElement,
    d: number,
    ease: number,
    fx: FlowFx | null,
  ): void {
    const side = Math.sign(d);
    const off = Math.abs(d) <= 1 ? d * FLOW_SIDE : side * (FLOW_SIDE + (Math.abs(d) - 1) * FLOW_STEP);
    // each row further out recedes more, so it's smaller than the inner one
    const depth = FLOW_DEPTH * (ease + Math.max(0, Math.abs(d) - 1) * FLOW_FARTHER);
    const s = (FLOW_EYE / (FLOW_EYE + depth)) * (1 + (fx ? fx.pop * fx.hi : 0));
    const cw = FLOW_CW * s;
    const ch = FLOW_CH * s;
    const x = W / 2 + off - cw / 2;
    const y = FLOW_CY - ch / 2;
    if (fx) {
      // black shadow behind and a bit below, offset toward the side the cover came from
      ctx.save();
      ctx.globalAlpha *= 0.8 * fx.hi;
      const skew = FLOW_SKEW * s;
      const bounds = { x: x + fx.echo - skew, y: y + 4, w: cw + skew * 2, h: ch };
      drawBlurredShadow(ctx, bounds, '#000', 14 * fx.glow * ctx.getTransform().a, g => {
        g.fillStyle = '#000';
        slantPath(g, x + fx.echo, y + 4, cw, ch, skew);
        g.fill();
      });
      ctx.fillStyle = '#000';
      slantPath(ctx, x + fx.echo, y + 4, cw, ch, skew);
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(face, x, y, cw, ch);
    ctx.restore();
    if (fx) {
      // frame pulsing around it (steady once confirmed)
      const pad = 2 + fx.frame;
      ctx.save();
      ctx.globalAlpha *= fx.hi;
      slantPath(ctx, x - pad, y - pad, cw + pad * 2, ch + pad * 2, FLOW_SKEW * s);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  }
}

/** Effects of the selected cover in the stage cover flow. */
interface FlowFx {
  /** 0..1, how centered the cover is (the effects fade while it leaves) */
  hi: number;
  /** how much the cover grows in the change hop */
  pop: number;
  /** black shadow offset (signed: the side the cover came from) */
  echo: number;
  /** 0..1, shadow glow */
  glow: number;
  /** how much the frame opens on the pulse */
  frame: number;
  /** 0..1, light band position; outside that, no band */
  sweep: number;
  /** 0..1, white flash on top */
  flash: number;
}

/** Wraps text into lines of up to `maxW` game pixels, in the small body font. */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, size: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(ctx, next, size, 'body') > maxW) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}
