import { CpuControls, SpecialSpammer, TRAINING_CPU, type TrainingCpu } from '../core/ai.ts';
import { KICKS, PUNCHES, type Pose } from '../core/types.ts';
import { FLOOR, FPS, H, MAX, METER, THROW, W } from '../core/config.ts';
import type { Fighter } from '../core/fighter.ts';
import { INTRO_FRAMES, Match, WIN_POSE_FRAME, shotBox, type MatchEvent } from '../core/match.ts';
import { moveList } from '../core/movelist.ts';
import {
  CPU_LEVELS,
  DEFAULT_SETUP,
  cpuLevel,
  cpuSides,
  refillMeter,
  roundTime,
  roundsToWin,
  startMeter,
  withLife,
  type CpuLevel,
  type MatchSetup,
} from '../core/setup.ts';
import type { LoadedFighter, LoadedStage } from '../content/loader.ts';
import { pauseMusic, playMusic, playSfx, stopMusic } from '../engine/audio.ts';
import { announce, roundCall, silenceAnnouncer, type Call } from '../engine/announcer.ts';
import {
  blip,
  boom,
  cancelHit,
  clang,
  comboImpact,
  confirmHit,
  cue,
  energy,
  fightHit,
  guard,
  knockout,
  parryRing,
  punch,
  swing,
} from '../engine/sfx.ts';
import { spawnRipple } from '../engine/ripple.ts';
import { hasSpinFrames, sheetFrame } from '../core/animation.ts';
import {
  drawFighterShadow,
  drawFighterSprite,
  drawProjectile,
  drawSpecialFx,
  drawText,
  textWidth,
  type Rim,
  type SpecialFx,
} from '../engine/render.ts';
import { cameraFor, drawStage, stageGlowAt, stageLightAt, stageRimAt } from '../engine/stage.ts';
import { SLAB } from '../engine/fonts.ts';
import { altColors } from '../engine/palette.ts';
import { PALETTE } from '../engine/logo.ts';
import {
  drawBand,
  drawFrameBack,
  drawFrameEdges,
  drawMenuRows,
  drawMenuTitle,
  drawRichText,
  drawShakenScene,
  drawPicker,
  drawSlant,
  drawSegments,
  drawSlantPortrait,
  slantPath,
} from '../engine/ui.ts';
import { CLOUD_TONES, Effects, texture } from '../engine/fx.ts';
import { lightFromPowers, litColor, mixRGB, toRGB, type PowerLight, type SideLight } from '../core/light.ts';
import { view } from '../engine/view.ts';
import { OptionsScene } from './options.ts';
import type { Game, Scene } from './scene.ts';

/** A past position of the fighter, for the special-move trails (ghost images). */
interface Ghost {
  x: number;
  y: number;
  pose: Pose;
  t: number;
  progress: number;
  facing: 1 | -1;
}
interface ComboShow {
  hits: number;
  life: number;
  /** shake strength (px), kicked by each hit and dying out */
  shake: number;
}
type AnnounceKind = 'round' | 'fight' | 'ko' | 'winner' | 'end';

// Pause menu (START or Esc during the fight); the CPU and HITBOX rows only in training
const PAUSE_ITEMS = ['continue', 'moves', 'dummy', 'level', 'boxes', 'restart', 'options', 'title'] as const;
type PauseItem = (typeof PAUSE_ITEMS)[number];
/** rows only in training */
const TRAINING_ITEMS: readonly PauseItem[] = ['dummy', 'level', 'boxes'];
const PAUSE_LABELS: Record<Exclude<PauseItem, 'dummy' | 'level' | 'boxes'>, string> = {
  continue: 'CONTINUAR',
  restart: 'RECOMEÇAR',
  moves: 'GOLPES',
  options: 'OPÇÕES',
  title: 'SAIR',
};
/** pause panel, laid out like the options screen's (narrower): width and row pitch */
const PAUSE_W = 184;
/** the panel without the training rows' value column: only the labels, so it can be thinner */
const PAUSE_W_PLAIN = 132;
const PAUSE_PITCH = 22;
/** the training rows' value column (CPU ◀ value ▶, HITBOX NÃO/SIM): ESPECIAIS fits between the arrows */
const PAUSE_VALUE_W = 88;
const DUMMY_LABELS: Record<TrainingCpu, string> = {
  still: 'PARADO',
  normal: 'NORMAL',
  specials: 'ESPECIAIS',
  max: 'MAX',
};
/** the last row (SAIR) sits apart, under a brighter line, like VOLTAR in the options */
const pauseBox = (n: number, w = PAUSE_W) => {
  const h = 18 + n * PAUSE_PITCH;
  return { x: (W - w) / 2, y: (H - h) / 2 + 6, w, h };
};
const pauseRowY = (b: { y: number }, i: number, n: number) => b.y + 17 + i * PAUSE_PITCH + (i === n - 1 ? 8 : 0);
/**
 * Training (TREINO in the main menu): against a CPU that stands still pressing nothing, fights as
 * usual, or fires its specials in turn, normal or MAX, to watch their animations (pause → CPU). Both life bars refill
 * whenever the fighter is back on their feet, and the clock doesn't run. For trying moves and
 * checking the hit boxes (pause → HITBOX). Both settings are kept for the next training fights.
 */
let trainingCpu: TrainingCpu = 'still';
/** Training: how well the CPU fights when set to NORMAL (pause → NÍVEL), kept like the rest. */
let trainingLevel: CpuLevel = 'normal';
/** Training: the hit boxes drawn over the fight (pause → HITBOX). */
let showBoxes = false;
/** Move list (pause → GOLPES): the panel and the height of each row. */
const MOVES_PANEL = { w: 380, h: 176 };
const MOVES_ROW = 13;
/** blur of the fight behind the menu, in game pixels */
const PAUSE_BLUR = 2.5;
/** tag color of whoever paused (1P red, 2P blue, as in fighter select) */
const PAUSE_COLORS = ['#ef4444', '#38bdf8'];
/** Button hints at the bottom of the menus (small gray text with the punch/kick icons). */
const HINT = { size: 6, color: '#71717a', shadow: false } as const;

/** Hit strength from 0 (light) to 1 (heavy), from the damage, so the sound matches. */
const power = (damage: number) => Math.max(0, Math.min(1, (damage - 4) / 10));

/** Knockout slow motion: screen frames it lasts, how long it holds at slowest, and the minimum speed. */
const SLOWMO_FRAMES = 120;
const SLOWMO_HOLD = 70;
const SLOWMO_RATE = 0.25;

// HUD
const BAR_H = 12;
const BAR_SKEW = 5;
/** slant of the bars (sideways shift per pixel upward); the portrait uses the same */
const SLOPE = BAR_SKEW / BAR_H;
const PORTRAIT = 34;
/** how far the top HUD (portraits, life bars, names, rounds, clock) sits below the screen edge */
const HUD_DROP = 6;
/**
 * HUD lighting: the stage's light colors are rounded to multiples of this, so the lit portraits are
 * rebuilt only when the light really changes (the camera pans). The edge light is overlaid like the
 * sprites' rim light: its strength and line width (game px).
 */
const HUD_LIGHT_STEP = 16;
/** How far (game pixels) a shot in flight and a special's column or whirlwind light the fighters' edges. */
const SHOT_LIGHT = 110;
const SPECIAL_LIGHT = 90;
/** A rim that changes nothing (overlay with mid gray): the base for a power's light where the stage has no rim. */
const NO_RIM = 'rgb(128,128,128)';
const HUD_GLOW_ALPHA = 0.8;
const HUD_GLOW_WIDTH = 1.5;
const PORTRAIT_W = 46;
const PORTRAIT_SKEW = PORTRAIT * SLOPE;
/** how far the portrait frame drops so the head pokes out over the top */
const PORTRAIT_POP = 8;
/** how far the portrait moves toward the screen center inside the frame */
const PORTRAIT_SHIFT = 6;
// the bar starts right after the portrait, with an equal gap top to bottom (both edges are parallel)
const BAR_X = 6 + PORTRAIT_W + 4 - (9 - 6) * SLOPE - BAR_SKEW;
const BAR_W = 216 - BAR_X;
const METER_W = 104;
/** how far the clock shield's hard black drop shadow sits below it */
const CLOCK_DROP = 2;
/** how far that shadow is turned (radians) */
const CLOCK_TILT = (6 * Math.PI) / 180;
/** the clock digits' width at their top and bottom (1 = unchanged): the perspective */
const CLOCK_TEXT_TOP = 0.6;
const CLOCK_TEXT_BOTTOM = 1.25;
/** resolution of the digits' offscreen copy (canvas px per game px) */
const CLOCK_TEXT_RES = 6;
const SIDE_COLORS = ['#ef4444', '#38bdf8'];
/** special meter while charging (the same for both sides): a dull purple; full (MAX) turns bright blue */
const METER_COLOR = ['#8b72b8', '#5a4387'];
/** frames the special meter shakes, flashes and glows after it fills up */
const METER_POP = 36;
/** how far it shakes at the start (px), and how big the blue glow around it gets (px) */
const METER_POP_SHAKE = 3;
const METER_POP_GLOW = 14;
const COMBO_LIFE = 70;
/** frames the "PUNIÇÃO!" plate stays (a hit on someone recovering), under the combo counter */
const PUNISH_LIFE = 60;
const PUNISH_Y = 100;
/** combo count from which "COMBO MONSTRO!" shows up; the announcer shouts at every multiple of it */
const MONSTER_COMBO = 5;
/** announcer recordings for the monster combo (public/announcer/announcer.json) */
const MONSTER_SHOUTS = ['eita', 'oloko'];
const HIT_COLORS = ['#facc15', '#f97316', '#fff7d6'];
const BLOCK_COLORS = ['#38bdf8', '#e0f2fe'];
const PARRY_COLORS = ['#ffffff', '#a5f3fc', '#e0f2fe'];
/** Frames the parrying fighter glows (halo and a brighter body). */
const PARRY_GLOW = 14;
// warm dust, leaning toward the wood color: blends into the floor instead of looking like a glitch
const DUST_COLORS = ['#d8b48a', '#b88c64', '#ecd2b0'];
/** Color steps of the light read for dust, so nearby puffs share their cached sprites. */
const DUST_LIGHT_STEP = 8;
/** Special-move trail: how many ghosts, and how many frames apart. */
const GHOSTS = 6;
/** The MAX specials' trail: more ghosts, stronger, and they linger longer. */
const MAX_GHOSTS = 9;
const MAX_GHOST_LINGER = 50;
/** Frames the ghosts take to fade out after the special (or throw) ends. */
const GHOST_LINGER = 24;
/**
 * Opacity of the ghost closest to the body, and how much of it the last one loses. The MAX
 * ones are nearly solid, washed in the special's color, fading gently (the arcade afterimage look).
 */
const GHOST_ALPHA = 0.5;
const GHOST_FALLOFF = 1;
const MAX_GHOST_ALPHA = 0.9;
const MAX_GHOST_FALLOFF = 0.65;
/** End of the fight: how far the camera zooms in on the winner (1 = none) and how fast it gets there. */
const VICTORY_ZOOM = 1.4;
const VICTORY_EASE = 0.05;
/** Rays spinning behind the winner, in the color of their special. */
const VICTORY_RAYS = 14;
/** Victory background: how much it darkens, how much it tints with the winner's color, the wobble (px) and the static. */
const VICTORY_DARK = 0.55;
const VICTORY_TINT = 0.6;
const VICTORY_WOBBLE = 3;
const VICTORY_STATIC = 0.14;
/** how much everything behind the winner and the banner (stage, rays, HUD, the loser) dims at the end */
const VICTORY_FOCUS = 0.5;
/** Static resolution (scaled up without smoothing, giving that old-TV grain). */
const STATIC_W = 160;
const STATIC_H = 90;
/**
 * Most canvas pixels per game pixel for the wobbling copy of the stage: it is tinted, darkened and
 * under static, so it has no detail to lose, and at 4K a full-size copy costs two full-screen passes.
 */
const WOBBLE_RES = 2;
const GHOST_STEP = 3;
/** Frames the stage stays dark when a special comes out. */
const SPECIAL_DIM = 26;
/** How dark the stage gets: a normal special, and a MAX one (dark through the whole freeze). */
const DIM_ALPHA = 0.5;
const SUPER_DIM_ALPHA = 0.72;
/**
 * MAX special cut-in: a big slanted panel with the attacker's art, behind the fighters during the
 * freeze. Top, height, width of each row, how far the top leans, how long it stays (frames), and how
 * far behind the attacker its middle is.
 */
const CUT_IN = { y: 24, h: 200, w: 210, skew: 70, life: MAX.freeze + 8, behind: 30 } as const;

/** The camera rises at most this much (game pixels) following a jump. */
const CAM_Y_MAX = 32;
/** Space the camera leaves between the jumper's head and the top of the screen. */
const CAM_Y_ROOM = 4;

/**
 * Victory background: tints the w×h area at (x, y) with the winner's special color and darkens it,
 * at strength k. Leaves `g` blending normally at full alpha.
 */
function shadeVictory(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  k: number,
): void {
  g.globalCompositeOperation = 'color';
  g.globalAlpha = VICTORY_TINT * k;
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.fillStyle = `rgba(6, 4, 16, ${VICTORY_DARK * k})`;
  g.fillRect(x, y, w, h);
}

export class FightScene implements Scene {
  private readonly game: Game;
  private readonly stage: LoadedStage;
  private readonly defs: [LoadedFighter, LoadedFighter];
  private readonly match: Match;
  /** the CPU driving each side, or null where a player is */
  private readonly cpus: [CpuControls | null, CpuControls | null];
  /** the teachers as picked (RECOMEÇAR starts from these: the life and colors are applied again) */
  private readonly picked: [LoadedFighter, LoadedFighter];
  /** training mode (TREINO in the main menu) */
  private readonly training: boolean;
  /** the training CPU firing its specials (null: it stands still or fights as usual); remade when the setting changes */
  private spammer: SpecialSpammer | null = null;
  private spammerMode: TrainingCpu = 'still';
  /** sparks, dust, rings and flares */
  private fx = new Effects();
  /** this frame's light sources from the powers (see gatherPowerLights) */
  private powerLights: PowerLight[] = [];
  /** zoom punch toward a heavy hit (k: strength, fading), in stage coordinates */
  private punchZoom = { k: 0, x: 0, y: 0 };
  /** sideways recoil of the screen, along the hit (flips sign and shrinks every frame, like a spring) */
  private kick = 0;
  /** impact frames left: the screen shows inverted, like in anime (K.O.) */
  private invert = 0;
  private comboShow: [ComboShow, ComboShow] = [
    { hits: 0, life: 0, shake: 0 },
    { hits: 0, life: 0, shake: 0 },
  ];
  /** frames left of each side's "PUNIÇÃO!" plate (that side landed a punish counter) */
  private punishShow: [number, number] = [0, 0];
  /** full-screen white flash (LUTEM!, K.O.) */
  private flash = 0;
  /** consecutive hits per side (without the other recovering) */
  private combo: [number, number] = [0, 0];
  private shake = 0;
  /** shake of each side's life bar and portrait when that fighter gets hit */
  private hudShake: [number, number] = [0, 0];
  /** frames each side keeps glowing after a parry */
  private parryGlow: [number, number] = [0, 0];
  /** frames left of each side's "meter full" shake and glow (METER_POP down to 0) */
  private meterPop: [number, number] = [0, 0];
  /** stage darkened when a special comes out (1 = start, fades to 0) */
  private dim = 0;
  /** name of the MAX special that just came out, across the screen */
  private superCut = { side: 0, color: '#fff', life: 0 };
  /** recent positions of each fighter (for the special-move ghosts) */
  private trails: [Ghost[], Ghost[]] = [[], []];
  /** each fighter's ghost strength (1 during the move, fading after it) and color */
  private ghostFade = [0, 0];
  private ghostColor = ['#ffffff', '#ffffff'];
  /** was the move leaving the ghosts a MAX special? */
  private ghostMax = [false, false];
  /** did a special leave them? (those are washed in its color; a throw's aren't) */
  private ghostSpecial = [false, false];
  /** how each fighter was in the previous frame (to kick up dust on jump, landing...) */
  private before: { state: string; air: boolean; bounces: number }[] = [];
  private shownHp: [number, number];
  private announced = '';
  private announcedT = 0;
  /** the last line the announcer said (so each one is said only once) */
  private spoken = '';
  /** last clock second the announcer counted ("three, two, one") */
  private counted = 0;
  private t = 0;
  /** slow-motion frames left (knockout) */
  private slowmo = 0;
  /** 0 → 1: entry of the zoom and victory background at the end of the fight */
  private victory = 0;
  /** side of the screen where the winner sits at the end of the fight (-1 left, 1 right); the banner goes to the other */
  private victorySide = 0;
  /** screen half the end banner goes to (-1 left, 1 right): opposite to where the winner lands after the zoom */
  private bannerSide = 0;
  /** copy of the screen for the wobble, and the static */
  private wobbleBuf: CanvasRenderingContext2D | null = null;
  private staticBuf: CanvasRenderingContext2D | null = null;
  /** the static's pixels, refilled in place (no new image every 2 frames) */
  private staticImg: ImageData | null = null;
  /** fraction of a fight frame accumulated during slow motion */
  private slowAcc = 0;
  /** how far the camera has moved right, in game pixels */
  private camX = 0;
  /** how far the camera has risen (pixels): on a high jump, so the head stays on screen */
  private camY = 0;
  /** pause menu open: the fight is frozen */
  private paused = false;
  private pauseRow = 0;
  /** height of the pause menu's highlight band (slides toward the selected row) */
  private pauseHy = NaN;
  /** frames since pausing (animates the menu arrows) */
  private pauseT = 0;
  /** who pressed START (0 = 1P, 1 = 2P); Esc counts as 1P */
  private pausedBy: 0 | 1 = 0;
  /** whose move list is open in the pause (null: the menu) */
  private movesOf: 0 | 1 | null = null;
  /** already chose to leave the fight (waiting for the transition) */
  private leaving = false;
  /** options screen open on top of the pause menu */
  private options: OptionsScene | null = null;
  /** the frozen, blurred fight, made once on pause (the fight doesn't advance) */
  private frozen: HTMLCanvasElement | null = null;

  /** rounds and CPU level picked after the stage (RECOMEÇAR keeps them) */
  private readonly setup: MatchSetup;

  constructor(game: Game, defs: [LoadedFighter, LoadedFighter], stage: LoadedStage, setup = DEFAULT_SETUP) {
    this.game = game;
    this.training = game.mode === 'training';
    // training has its own rules (no clock, life refilled): the match options don't apply
    this.setup = this.training ? DEFAULT_SETUP : setup;
    this.picked = defs;
    // mirror match: player 2 in the second color (sprites, portrait and the MAX cut-in art)
    const colored: [LoadedFighter, LoadedFighter] = defs[0].id === defs[1].id ? [defs[0], altColors(defs[1])] : defs;
    // each side's life (VIDA), as a share of the teacher's own
    this.defs = [withLife(colored[0], this.setup.life[0]), withLife(colored[1], this.setup.life[1])];
    this.stage = stage;
    const level = cpuLevel(this.setup.cpu);
    const sides = cpuSides(game.mode, this.setup.control);
    this.cpus = [sides[0] ? new CpuControls({ level }) : null, sides[1] ? new CpuControls({ level }) : null];
    const players = game.input.players;
    const controls = ([0, 1] as const).map(i => this.cpus[i] ?? players[this.playerOf(i) ?? 0]);
    this.match = new Match(this.defs, [controls[0], controls[1]], {
      width: stage.width,
      screen: W,
      roundsToWin: roundsToWin(this.setup.rounds),
      roundTime: roundTime(this.setup.time),
    });
    for (const f of this.match.fighters) f.meter = startMeter(this.setup.meter);
    this.camX = this.cameraTarget();
    this.shownHp = [this.defs[0].stats.hp, this.defs[1].stats.hp];
    playMusic(stage.musicAudio);
  }

  /** Paused or at the end of the fight: the gamepad uses the menu layout (A confirms, B goes back). */
  get inMenu(): boolean {
    return this.paused || this.match.phase === 'end';
  }

  /**
   * The player (0 = 1P, 1 = 2P) on this side, or null for the CPU. Alone, player 1 is whichever side
   * isn't the CPU's (CPU × 1P puts them on the right).
   */
  private playerOf(side: 0 | 1): number | null {
    if (this.cpus[side]) return null;
    return this.game.mode === 'versus' ? side : 0;
  }

  /** Rumbles the gamepad of whoever is on this side (the CPU has no gamepad). */
  private rumble(side: 0 | 1, strength: number, ms: number): void {
    const player = this.playerOf(side);
    if (player !== null) this.game.input.rumble(player, strength, ms);
  }

  private loaded(f: Fighter): LoadedFighter {
    return this.defs[f.side];
  }

  /** The camera aims at the point between the two fighters. */
  private cameraTarget(): number {
    const [a, b] = this.match.fighters;
    return cameraFor(this.stage, (a.x + b.x) / 2);
  }

  /** Raises the camera just enough for a high jumper's head to fit on screen. */
  private cameraTargetY(): number {
    const tops = this.match.fighters.map(f => this.floorY(f) - f.def.spriteHeight * 0.9);
    return Math.min(CAM_Y_MAX, Math.max(0, CAM_Y_ROOM - Math.min(...tops)));
  }

  private floorY(f: { y: number }): number {
    return FLOOR - f.y;
  }

  update(): void {
    if (this.paused) return this.updatePause();
    const m = this.match;
    if (
      m.phase !== 'end' &&
      !this.leaving &&
      (this.game.input.anyPressed('start') || this.game.input.keyPressed('Escape'))
    ) {
      this.pausedBy =
        this.game.input.players[1].pressed('start') && !this.game.input.players[0].pressed('start') ? 1 : 0;
      return this.setPaused(true);
    }
    this.t++;
    if (this.invert > 0) this.invert--;
    // in slow motion the fight (and its effects) advances only a fraction of a frame per screen frame
    let ticks = 1;
    if (this.slowmo > 0) {
      this.slowAcc += this.slowmoRate();
      this.slowmo--;
      ticks = Math.floor(this.slowAcc);
      this.slowAcc -= ticks;
    }
    for (let i = 0; i < ticks; i++) {
      // the K.O. banner and announcer wait for the slow motion (and the knocked-out groan) to finish
      m.holdPhase = this.slowmo > 0;
      this.tick();
    }
    this.speak();
    this.countdown();
    // follows with a little lag, so it doesn't jerk
    this.camX += (this.cameraTarget() - this.camX) * 0.15;
    if (Math.abs(this.cameraTarget() - this.camX) < 0.05) this.camX = this.cameraTarget();
    this.camY += (this.cameraTargetY() - this.camY) * 0.2;
    if (m.phase === 'end' && m.matchWinner) {
      // decide once: the winner stays on the side they were already on relative to the other
      if (!this.victorySide) {
        const other = m.fighters.find(f => f !== m.matchWinner);
        this.victorySide = other && m.matchWinner.x > other.x ? 1 : -1;
      }
      this.victory += (1 - this.victory) * VICTORY_EASE;
    }

    m.fighters.forEach((f, i) => {
      const diff = this.shownHp[i] - f.hp;
      if (f.flash === 0 && diff > 0) this.shownHp[i] -= Math.max(0.4, diff * 0.08);
      if (this.shownHp[i] < f.hp) this.shownHp[i] = f.hp;
      // the combo ends when the one being hit recovers
      if (f.state !== 'hit' && f.state !== 'knockdown') this.combo[1 - i] = 0;
    });
    this.hudShake = this.hudShake.map(v => (v > 0.3 ? v * 0.85 : 0)) as [number, number];
    this.parryGlow = this.parryGlow.map(v => Math.max(0, v - 1)) as [number, number];
    this.meterPop = this.meterPop.map(v => Math.max(0, v - 1)) as [number, number];
    for (const c of this.comboShow) {
      if (c.life > 0) c.life--;
      c.shake = c.shake > 0.3 ? c.shake * 0.85 : 0;
    }
    for (const i of [0, 1] as const) if (this.punishShow[i] > 0) this.punishShow[i]--;

    if (m.phase === 'end' && m.phaseT > 40 && this.game.input.anyInput()) {
      stopMusic();
      silenceAnnouncer();
      this.game.goSelect();
    }
  }

  /** Current fight speed (1 = normal): holds at slowest, then eases back. */
  private slowmoRate(): number {
    const ramp = SLOWMO_FRAMES - SLOWMO_HOLD;
    if (this.slowmo > ramp) return SLOWMO_RATE;
    const k = 1 - this.slowmo / ramp;
    return SLOWMO_RATE + (1 - SLOWMO_RATE) * k * k;
  }

  /** Flame wisps peeling off every shot in flight (more off the MAX one). */
  private projectileWakes(): void {
    for (const p of this.match.projectiles) {
      const dir = p.vx < 0 ? -1 : 1;
      const tail = p.x - dir * p.special.size * 0.4;
      this.fx.wake(tail, FLOOR - p.y, p.special.color, dir, p.special.size * 0.5, p.max ? 3 : 2);
    }
  }

  /** One fight frame: fighters, particles, shakes and flashes. */
  private tick(): void {
    const m = this.match;
    const dummy = this.cpus[1];
    if (dummy && this.training) {
      if (this.spammerMode !== trainingCpu) {
        this.spammerMode = trainingCpu;
        const spams = trainingCpu === 'specials' || trainingCpu === 'max';
        this.spammer = spams ? new SpecialSpammer(trainingCpu === 'max') : null;
      }
      dummy.level = cpuLevel(trainingLevel);
      if (trainingCpu === 'normal') dummy.think(m.fighters[1], m.fighters[0], m);
      else dummy.set(this.spammer ? this.spammer.buttons(m.fighters[1], m) : {});
      this.keepTraining();
    } else this.cpus.forEach((cpu, i) => cpu?.think(m.fighters[i], m.fighters[1 - i], m));
    for (const e of m.step()) this.onEvent(e);
    // ESPECIAL INFINITO: the meter fills back up after every frame
    refillMeter(m.fighters, this.setup.meter);
    this.fighterEffects();
    this.projectileWakes();

    this.fx.update();
    this.punchZoom.k = this.punchZoom.k > 0.02 ? this.punchZoom.k * 0.78 : 0;
    this.kick = Math.abs(this.kick) > 0.25 ? this.kick * -0.62 : 0;
    if (this.dim > 0) this.dim = Math.max(0, this.dim - 1 / SPECIAL_DIM);
    // a MAX special keeps the stage dark until it's over (the move, and its shot still flying)
    if (this.maxGoing()) this.dim = Math.max(this.dim, SUPER_DIM_ALPHA / DIM_ALPHA);
    if (this.superCut.life > 0) this.superCut.life--;
    if (this.flash > 0) this.flash = Math.max(0, this.flash - 0.08);
    this.shake = this.shake > 0.3 ? this.shake * 0.82 : 0;
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    this.pauseRow = 0;
    this.pauseT = 0;
    // the highlight starts on the first row (NaN: placed there on the first draw)
    this.pauseHy = NaN;
    this.options = null;
    this.movesOf = null;
    this.frozen = null;
    pauseMusic(paused, true);
    // the announcer is cut a moment later, so its voice also rings into the pause reverb
    if (paused) setTimeout(silenceAnnouncer, 120);
    if (paused) blip();
    else cancelHit();
  }

  /** ↑ ↓ picks, punch/START confirms, kick or Esc returns to the fight. */
  private updatePause(): void {
    if (this.leaving) return;
    this.pauseT++;
    const input = this.game.input;
    if (this.options) {
      if (input.keyPressed('Escape')) return this.closeOptions();
      return this.options.update();
    }
    // move list: ◀ ▶ shows the other fighter's, any attack button (or Esc) goes back to the menu
    if (this.movesOf !== null) {
      if (input.keyPressed('Escape') || input.anyPressed(...PUNCHES, ...KICKS, 'start')) {
        this.movesOf = null;
        cancelHit();
      } else if (input.anyPressed('left', 'right')) {
        this.movesOf = this.movesOf === 0 ? 1 : 0;
        blip();
      }
      return;
    }
    if (input.keyPressed('Escape') || input.anyPressed(...KICKS)) return this.setPaused(false);
    if (input.anyPressed('up')) this.movePause(-1);
    if (input.anyPressed('down')) this.movePause(1);
    const side = input.anyPressed('left') ? false : input.anyPressed('right') ? true : null;
    // ← → flip the HITBOX switch, like the options' NÃO/SIM rows
    if (side !== null && this.pauseItems[this.pauseRow] === 'boxes' && showBoxes !== side) {
      showBoxes = side;
      blip();
    }
    // ← → pick what the training CPU does
    if (side !== null && this.pauseItems[this.pauseRow] === 'dummy') {
      const i = TRAINING_CPU.indexOf(trainingCpu) + (side ? 1 : -1);
      if (i >= 0 && i < TRAINING_CPU.length) {
        trainingCpu = TRAINING_CPU[i];
        blip();
      }
    }
    // ← → the training CPU's level
    if (side !== null && this.pauseItems[this.pauseRow] === 'level') {
      const i = CPU_LEVELS.findIndex(c => c.id === trainingLevel) + (side ? 1 : -1);
      if (i >= 0 && i < CPU_LEVELS.length) {
        trainingLevel = CPU_LEVELS[i].id;
        blip();
      }
    }
    if (input.anyPressed(...PUNCHES, 'start')) this.choosePause(this.pauseItems[this.pauseRow]);
  }

  /** The pause menu's rows: the CPU and HITBOX rows only in training. */
  private get pauseItems(): readonly PauseItem[] {
    return this.training ? PAUSE_ITEMS : PAUSE_ITEMS.filter(i => !TRAINING_ITEMS.includes(i));
  }

  private movePause(d: number): void {
    const n = this.pauseItems.length;
    this.pauseRow = (this.pauseRow + d + n) % n;
    blip();
  }

  private closeOptions(): void {
    this.options = null;
    cancelHit();
  }

  private choosePause(item: PauseItem): void {
    if (item === 'continue') return this.setPaused(false);
    if (item === 'dummy') {
      trainingCpu = TRAINING_CPU[(TRAINING_CPU.indexOf(trainingCpu) + 1) % TRAINING_CPU.length];
      confirmHit(0.3);
      return;
    }
    if (item === 'level') {
      trainingLevel = CPU_LEVELS[(CPU_LEVELS.findIndex(c => c.id === trainingLevel) + 1) % CPU_LEVELS.length].id;
      confirmHit(0.3);
      return;
    }
    if (item === 'boxes') {
      showBoxes = !showBoxes;
      confirmHit(0.3);
      return;
    }
    if (item === 'moves') {
      confirmHit(0.3);
      this.movesOf = this.pausedBy;
      return;
    }
    if (item === 'options') {
      confirmHit(0.3);
      this.options = new OptionsScene(this.game, { overlay: true, onBack: () => (this.options = null) });
      return;
    }
    confirmHit(0.3);
    this.leaving = true;
    stopMusic();
    silenceAnnouncer();
    if (item === 'restart') this.game.goFight(this.picked, this.stage, this.setup);
    else this.game.goTitle();
  }

  /**
   * The paused, blurred fight. The snapshot is taken on the first pause frame and redone
   * if the canvas size changes (window, or 16-BIT/HD GRAPHICS in the options).
   */
  private drawFrozen(ctx: CanvasRenderingContext2D): void {
    const src = ctx.canvas;
    if (!this.frozen || this.frozen.width !== src.width || this.frozen.height !== src.height) {
      this.drawFight(ctx);
      this.frozen = blurred(src, (PAUSE_BLUR * src.width) / W);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.frozen, 0, 0);
    ctx.restore();
  }

  private drawPause(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(4,3,8,0.5)';
    ctx.fillRect(0, 0, W, H);
    if (this.options) return this.options.draw(ctx);
    // same look as the title and options: slanted frame, cards and the tube-TV shake
    const side = this.movesOf;
    if (side !== null) return drawShakenScene(ctx, this.pauseT, 0, g => this.drawMoveList(g, side));
    drawShakenScene(ctx, this.pauseT, 0, g => this.drawPauseUI(g));
  }

  /** The pause panel, in the options screen's look: labels on the left, a highlight band that slides. */
  private drawPauseUI(ctx: CanvasRenderingContext2D): void {
    const items = this.pauseItems;
    const box = pauseBox(items.length, this.training ? PAUSE_W : PAUSE_W_PLAIN);
    const rows = items.map((_, i) => pauseRowY(box, i, items.length));
    drawMenuTitle(ctx, 'PAUSA', box.y - 20);
    drawFrameBack(ctx, box);
    const target = rows[this.pauseRow];
    this.pauseHy = Number.isNaN(this.pauseHy) ? target : this.pauseHy + (target - this.pauseHy) * 0.35;
    if (Math.abs(target - this.pauseHy) < 0.2) this.pauseHy = target;
    drawMenuRows(ctx, box, this.pauseHy, rows, PAUSE_PITCH, true);
    drawFrameEdges(ctx, box);
    items.forEach((item, i) => {
      const y = rows[i];
      const selected = i === this.pauseRow;
      const color = selected ? '#facc15' : '#a1a1aa';
      if (i === items.length - 1) {
        drawText(ctx, PAUSE_LABELS.title, W / 2, y, { size: 7, color, shadow: false });
        return;
      }
      const label =
        item === 'dummy' ? 'CPU' : item === 'level' ? 'NÍVEL' : item === 'boxes' ? 'HITBOX' : PAUSE_LABELS[item];
      drawText(ctx, label, box.x + 24 + (selected ? 3 : 0), y, { size: 7, align: 'left', color, shadow: false });
      const right = box.x + box.w - 22;
      if (item === 'dummy') {
        const i = TRAINING_CPU.indexOf(trainingCpu);
        const last = i === TRAINING_CPU.length - 1;
        drawPicker(ctx, right - PAUSE_VALUE_W, PAUSE_VALUE_W, y, DUMMY_LABELS[trainingCpu], i === 0, last, selected);
      }
      if (item === 'level') {
        const i = CPU_LEVELS.findIndex(c => c.id === trainingLevel);
        const last = i === CPU_LEVELS.length - 1;
        drawPicker(ctx, right - PAUSE_VALUE_W, PAUSE_VALUE_W, y, CPU_LEVELS[i].label, i === 0, last, selected);
      }
      if (item === 'boxes') {
        drawSegments(ctx, right - PAUSE_VALUE_W, PAUSE_VALUE_W, y, ['NÃO', 'SIM'], showBoxes ? 1 : 0, selected);
      }
    });
  }

  /**
   * A fighter's move list: the three specials and, below, their MAX versions (full meter),
   * each with its command in the teacher's style (motion or charge) and the punch/kick icons.
   */
  private drawMoveList(ctx: CanvasRenderingContext2D, side: 0 | 1): void {
    const def = this.defs[side];
    const { w, h } = MOVES_PANEL;
    const box = { x: (W - w) / 2, y: (H - h) / 2 + 8, w, h };
    drawMenuTitle(ctx, 'GOLPES', box.y - 15);
    drawFrameBack(ctx, box);
    drawFrameEdges(ctx, box);
    const color = PAUSE_COLORS[side];
    const left = box.x + 18;
    const right = box.x + w - 18;
    // whose list: the name, with arrows to see the other one
    let y = box.y + 16;
    drawRichText(ctx, `◀  ${def.name.toUpperCase()}  ▶`, W / 2, y, { size: 9, color, font: 'arcade' });
    const moves = moveList(def);
    const section = (title: string, list: typeof moves) => {
      y += 16;
      drawText(ctx, title, left, y, { size: 6, color: '#facc15', align: 'left', shadow: false });
      for (const m of list) {
        y += MOVES_ROW;
        drawText(ctx, m.name, left, y, { size: 7, font: 'body', color: '#f4f4f5', align: 'left', shadow: false });
        drawRichText(ctx, m.command, right, y, { size: 7, color: '#d4d4d8', align: 'right', shadow: false });
      }
    };
    section(
      'ESPECIAIS',
      moves.filter(m => !m.max),
    );
    section(
      'MAX · BARRA CHEIA',
      moves.filter(m => m.max),
    );
    y += 16;
    drawText(ctx, 'Agarrão', left, y, { size: 7, font: 'body', color: '#f4f4f5', align: 'left', shadow: false });
    drawRichText(ctx, 'de perto: {P} + {K} fracos', right, y, {
      size: 7,
      color: '#d4d4d8',
      align: 'right',
      shadow: false,
    });
    // the parry: same for everyone
    y += MOVES_ROW;
    drawText(ctx, 'Aparar', left, y, { size: 7, font: 'body', color: '#f4f4f5', align: 'left', shadow: false });
    drawRichText(ctx, 'toque → na hora do golpe (↘ contra baixo)', right, y, {
      size: 7,
      color: '#d4d4d8',
      align: 'right',
      shadow: false,
    });
    if (def.inputs === 'charge') {
      drawRichText(ctx, '[←] = segure ← antes, até carregar', W / 2, box.y + h - 10, HINT);
    }
    drawRichText(ctx, '◀ ▶ troca de lutador · {P} ou {K} volta', W / 2, H - 14, HINT);
  }

  private onEvent(e: MatchEvent): void {
    switch (e.type) {
      case 'round':
        this.shownHp = [this.defs[0].stats.hp, this.defs[1].stats.hp];
        this.combo = [0, 0];
        this.comboShow = [
          { hits: 0, life: 0, shake: 0 },
          { hits: 0, life: 0, shake: 0 },
        ];
        this.camX = this.cameraTarget();
        break;
      case 'shotLanded': {
        // a burst in the special's color and the teacher's style (MAX: bigger), with sparks
        const def = this.loaded(e.owner);
        const y = FLOOR - e.y;
        const size = def.special.size * (e.max ? 2.2 : 1.6);
        this.fx.burst(e.x, y, def.special.color, size, e.owner.facing, e.max, def.vfx);
        this.fx.flare(e.x, y, def.special.color, e.max ? 70 : 48, 9);
        this.fx.sparks(e.x, y, [def.special.color, '#ffffff'], e.max ? 14 : 9, e.max ? 3 : 2.4, e.owner.facing);
        break;
      }
      case 'meterFull':
        cue('meter-full', 0.55);
        this.meterPop[e.fighter.side] = METER_POP;
        break;
      case 'attack':
        playSfx(this.loaded(e.fighter).audio, 'attack', () => swing(power(e.fighter.attack?.damage ?? 8)));
        break;
      case 'special': {
        const f = e.fighter;
        playSfx(this.loaded(f).audio, 'special', () => energy());
        // the stage darkens for a moment and the fighter glows in the special's color
        this.dim = 1;
        const chest = this.floorY(f) - f.def.height * 0.6;
        this.fx.focusLines(f.x, chest, specialColor(f), 18);
        this.fx.flare(f.x, chest, specialColor(f), 56, 10);
        this.fx.embers(f.x, chest, specialColor(f), 8, 20);
        this.fx.sparks(f.x, chest, [specialColor(f), '#ffffff'], 18, 3);
        this.fx.impact('charge', f.x, chest, 72, f.facing, 18, specialColor(f), f.def.vfx);
        if (f.specialKind === 'projectile') {
          // muzzle blast where the shot leaves the hands
          const hand = f.x + f.facing * 24;
          const color = specialColor(f);
          this.fx.flare(hand, chest, color, f.maxSpecial ? 64 : 44, 9);
          this.fx.sparks(hand, chest, [color, '#ffffff'], 12, 3.5, f.facing);
          this.fx.impact('charge', hand, chest, f.maxSpecial ? 56 : 44, f.facing, 10, color, f.def.vfx);
          this.shake = Math.max(this.shake, f.maxSpecial ? 5 : 2.5);
          this.rumble(f.side, 0.3, 90);
        }
        break;
      }
      case 'super': {
        // MAX special: the fight freezes (in the core), the stage goes dark for the whole freeze,
        // the fighter flares up in the special's color and their art fills a panel behind the fight
        const f = e.fighter;
        const color = specialColor(f);
        playSfx(this.loaded(f).audio, 'special', () => energy());
        comboImpact();
        this.dim = (SUPER_DIM_ALPHA / DIM_ALPHA) * (1 + MAX.freeze / SPECIAL_DIM);
        this.flash = Math.max(this.flash, 0.45);
        this.shake = Math.max(this.shake, 5);
        this.rumble(f.side, 0.6, 220);
        const chest = this.floorY(f) - f.def.height * 0.6;
        this.fx.focusLines(f.x, chest, color, MAX.freeze);
        this.fx.flare(f.x, chest, color, 96, 18);
        this.fx.embers(f.x, chest, color, 18, 28);
        this.fx.sparks(f.x, chest, [color, '#ffffff'], 36, 4.5);
        this.fx.impact('max', f.x, chest, 140, f.facing, 26, color, f.def.vfx);
        this.superCut = { side: f.side, color, life: CUT_IN.life };
        break;
      }
      case 'hit': {
        const { x, y } = this.hitPoint(e.target, e.x, e.y);
        // the life bar of whoever got hit shakes (more on a heavy hit)
        this.hudShake[e.target.side] = Math.max(this.hudShake[e.target.side], Math.min(7, 2 + e.damage * 0.35));
        const heavy = e.damage >= 10;
        this.rumble(e.target.side, heavy ? 0.7 : 0.35, heavy ? 160 : 90);
        this.shake = Math.max(this.shake, heavy ? 6 : 3);
        // was already being hit: it's a combo
        const attacker = (1 - e.target.side) as 0 | 1;
        this.combo[attacker] =
          this.combo[attacker] > 0 && ['hit', 'knockdown'].includes(e.target.state) ? this.combo[attacker] + 1 : 1;
        const n = this.combo[attacker];
        this.hitEffects(x, y, heavy, n, this.awayFromAttacker(e.target));
        playSfx(this.loaded(e.target).audio, 'hit', () => punch(power(e.damage)));
        // combo counter on the attacker's corner, like in modern games
        // it shakes with each hit, harder on the heavy ones and on a COMBO MONSTRO
        const shake = n % MONSTER_COMBO === 0 ? 7 : heavy ? 4.5 : 3;
        if (n >= 2) this.comboShow[attacker] = { hits: n, life: COMBO_LIFE, shake };
        // COMBO MONSTRO!: the announcer is amazed, again every MONSTER_COMBO hits (5, 10, 15...)
        if (n % MONSTER_COMBO === 0) {
          this.monsterShout();
          // a short cinematic impact under the hit
          comboImpact();
        }
        break;
      }
      case 'block':
        this.hudShake[e.target.side] = Math.max(this.hudShake[e.target.side], 1.2);
        guard();
        this.rumble(e.target.side, 0.15, 60);
        {
          const { x, y } = this.hitPoint(e.target, e.x, e.y);
          const dir = this.awayFromAttacker(e.target);
          // the blow splashes on the defender's guard; sparks bounce back off it
          this.fx.guardSpark(x + dir * 6, y, 90, dir);
          this.fx.flare(x, y, '#38bdf8', 24, 6);
          this.fx.sparks(x, y, BLOCK_COLORS, 7, 1.8, -dir as -1 | 1);
          this.kick = dir;
          break;
        }
      case 'parry': {
        // caught on time: a glassy ring, a white flash and a liquid shockwave bending the screen
        this.hudShake[e.target.side] = Math.max(this.hudShake[e.target.side], 2);
        this.parryGlow[e.target.side] = PARRY_GLOW;
        parryRing();
        this.rumble(e.target.side, 0.35, 90);
        const { x, y } = this.hitPoint(e.target, e.x, e.y);
        const dir = this.awayFromAttacker(e.target);
        this.fx.flare(x, y, '#ffffff', 40, 9);
        this.fx.flare(x, y, '#67e8f9', 26, 12);
        this.fx.sparks(x, y, PARRY_COLORS, 10, 2.4, -dir as -1 | 1);
        // the ripple works in screen pixels: past the camera's pan and rise
        spawnRipple(x - Math.round(this.camX), y + Math.round(this.camY));
        break;
      }
      case 'throw': {
        // grab: impact on the grabbed fighter's chest, no text (the hit comes with the slam)
        punch(0.25, 0.5);
        const y = this.floorY(e.target) - e.target.def.height * 0.6;
        this.fx.flare(e.target.x, y, '#fb923c', 36);
        this.fx.hitSpark(e.target.x, y, 56);
        this.fx.sparks(e.target.x, y, HIT_COLORS, 12, 2.6);
        break;
      }
      case 'punish': {
        // caught recovering: the attacker's corner says so, with a short flash
        this.punishShow[1 - e.target.side] = PUNISH_LIFE;
        this.flash = Math.max(this.flash, 0.2);
        break;
      }
      case 'tech':
        // the throw broke (both grabbed at once, or the grabbed one held light punch + light kick)
        clang();
        this.fx.flare(e.x, FLOOR - e.y, '#e0f2fe', 34);
        this.fx.guardSpark(e.x, FLOOR - e.y, 80);
        this.fx.sparks(e.x, FLOOR - e.y, ['#ffffff', '#e0f2fe'], 10, 2.4);
        break;
      case 'clash':
        clang();
        this.fx.flare(e.x, FLOOR - e.y, '#facc15', 38);
        this.fx.hitSpark(e.x, FLOOR - e.y, 56);
        this.fx.sparks(e.x, FLOOR - e.y, ['#ffffff', '#facc15'], 14, 2.8);
        break;
      case 'ko': {
        playSfx(this.loaded(e.target).audio, 'ko', knockout);
        this.rumble(e.target.side, 1, 500);
        this.rumble((1 - e.target.side) as 0 | 1, 0.5, 300);
        const y = this.floorY(e.target) - e.target.def.height / 2;
        this.fx.flare(e.target.x, y, '#f97316', 80, 14);
        this.fx.sparks(e.target.x, y, ['#ef4444', '#facc15', '#ffffff'], 26, 4, this.awayFromAttacker(e.target));
        this.fx.hitSpark(e.target.x, y, 96, this.awayFromAttacker(e.target), true);
        this.fx.focusLines(e.target.x, y, '#ffffff', 30);
        this.fx.embers(e.target.x, y, '#fb923c', 16, 24);
        this.cloud('ground', e.target.x, 90, 0, 30);
        this.punchZoom = { k: 1.4, x: e.target.x, y };
        this.invert = 4;
        this.shake = 11;
        this.flash = 0.8;
        this.slowmo = SLOWMO_FRAMES;
        this.slowAcc = 0;
        break;
      }
      case 'win':
        playSfx(this.loaded(e.fighter).audio, 'win');
        break;
      case 'roundOver':
        break;
    }
  }

  /**
   * Hit spark layers: glow, the impact animation (the crescent one for heavy hits), sparks; heavy
   * hits add embers, focus lines and the zoom punch. The impact grows along a combo.
   */
  private hitEffects(x: number, y: number, heavy: boolean, combo: number, dir: -1 | 1): void {
    const grow = 1 + Math.min(combo - 1, 6) * 0.08;
    this.fx.flare(x, y, heavy ? '#fb923c' : '#facc15', (heavy ? 48 : 32) * grow);
    this.fx.hitSpark(x, y, (heavy ? 76 : 60) * grow, dir, heavy);
    this.fx.sparks(x, y, HIT_COLORS, heavy ? 16 : 9, heavy ? 3.2 : 2.4, dir);
    this.kick = dir * (heavy ? 4 : 2);
    if (!heavy) return;
    this.fx.embers(x, y, '#fb923c', 6);
    this.fx.focusLines(x, y, '#ffffff', 8);
    this.punchZoom = { k: 1, x, y };
  }

  /** Zoom punch: a quick push toward the hit point (screen coordinates, so after the camera offset is known). */
  private applyPunch(ctx: CanvasRenderingContext2D, cam: number): void {
    const p = this.punchZoom;
    if (p.k <= 0) return;
    const z = 1 + 0.045 * p.k;
    ctx.translate(p.x - cam, p.y);
    ctx.scale(z, z);
    ctx.translate(cam - p.x, -p.y);
  }

  /**
   * Where a hit's effects go (stage x, screen y). For a punch or kick: the attacker's fist or foot
   * as drawn in the sheet (the attack box is a rough area, the sparks have to sit on the limb),
   * but not past the middle of the target. Otherwise (throws, specials, shots, no sheet): the
   * match's point, `x` and `height` above the floor.
   */
  private hitPoint(target: Fighter, x: number, height: number): { x: number; y: number } {
    const fallback = { x, y: FLOOR - height };
    const a = this.match.fighters[1 - target.side];
    const lf = this.loaded(a);
    const { t, progress } = a.animTime;
    const tip = a.state === 'attack' && lf.sheet ? lf.tips[sheetFrame(lf.sheet, a.pose, t, progress).frame] : undefined;
    if (!tip) return fallback;
    const facing = this.shownFacing(a);
    const reach = a.x + facing * tip.ahead;
    return { x: facing > 0 ? Math.min(reach, target.x) : Math.max(reach, target.x), y: this.floorY(a) - tip.up };
  }

  /** Training view (pause → HITBOX): where each fighter can be hit (cyan) and their attack while it's active (red). */
  private drawBoxes(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.lineWidth = 1;
    const box = (b: { x1: number; x2: number; y1: number; y2: number }) =>
      ctx.strokeRect(b.x1, FLOOR - b.y2, b.x2 - b.x1, b.y2 - b.y1);
    for (const f of this.match.fighters) {
      // cyan: the body (can be hit); purple: the attack's arm or leg while it's out (can be hit too)
      ctx.strokeStyle = '#22d3ee';
      for (const b of f.bodyBoxes()) box(b);
      const limb = f.limbBox();
      if (limb) {
        ctx.strokeStyle = '#c084fc';
        box(limb);
      }
      // red: what hits now (attacks, the uppercut and the spin, the throw's reach)
      const hit = f.activeHitbox;
      if (hit) {
        ctx.strokeStyle = '#ef4444';
        box(hit);
      }
    }
    ctx.strokeStyle = '#ef4444';
    for (const p of this.match.projectiles) if (!p.dead) box(shotBox(p));
    ctx.restore();
  }

  /** Which way the hit pushes the target (the sparks fly that way). */
  private awayFromAttacker(target: Fighter): -1 | 1 {
    const attacker = this.match.fighters[1 - target.side];
    return (Math.sign(target.x - attacker.x) || -target.facing) as -1 | 1;
  }

  /** Floor dust (dir: which way it goes, 0 = both ways). */
  private dust(x: number, count: number, dir: -1 | 0 | 1 = 0, power = 1): void {
    this.fx.dust(x, FLOOR, this.litTones(x, DUST_COLORS), count, dir, power);
  }

  /** A dust or smoke cloud on the floor at x, lit by the stage there (see Effects.cloud). */
  private cloud(kind: 'ground' | 'dash' | 'smoke', x: number, size: number, dir: -1 | 0 | 1, life: number): void {
    this.fx.cloud(kind, x, FLOOR, size, dir, life, this.litTones(x, CLOUD_TONES));
  }

  /**
   * Dust colors as the stage lights them at x (stage coordinates): multiplied by the room's light
   * there, like the fighters, with a touch of its light sources. Read once, when the dust appears.
   */
  private litTones(x: number, tones: readonly string[]): string[] {
    const at = x - Math.round(this.camX);
    const ambient = stageLightAt(this.stage, at, DUST_LIGHT_STEP);
    const glow = stageGlowAt(this.stage, at, DUST_LIGHT_STEP);
    return tones.map(c => litColor(c, ambient ? toRGB(ambient) : undefined, glow ? toRGB(glow) : undefined));
  }

  /** Effects that depend on how the fighter changed: jumping, landing, getting up, spinning, trails. */
  private fighterEffects(): void {
    this.match.fighters.forEach((f, i) => {
      const was = this.before[i] ?? { state: f.state, air: f.airborne, bounces: f.bounces };
      // a knocked-out body bouncing back up kicks no dust: the landing just before did
      if (!was.air && f.airborne && f.state !== 'ko') {
        const away = (-Math.sign(f.vx) || 0) as -1 | 0 | 1;
        this.dust(f.x, 6, away, 0.8);
        // a running jump kicks a streak of dust back
        if (away) this.cloud('dash', f.x, 40, away, 18);
      }
      if (was.air && !f.airborne) {
        // the knocked-out body's bounces land softer and softer
        const rebound = f.state === 'ko' && was.bounces > 0;
        const hard = (f.state === 'knockdown' || f.state === 'ko') && !rebound;
        if (rebound) {
          this.dust(f.x, was.bounces === 1 ? 10 : 6, 0, 1.1);
          this.shake = Math.max(this.shake, was.bounces === 1 ? 3 : 1.5);
        } else this.dust(f.x, hard ? 18 : 8, 0, hard ? 1.6 : 1);
        if (hard) {
          this.shake = Math.max(this.shake, 5);
          this.cloud('ground', f.x, 64, 0, 24);
          // the knocked-out body hits the floor: a cloud of smoke rolls the way it was flying
          if (f.state === 'ko') this.cloud('smoke', f.x, 100, (Math.sign(f.vx) || 0) as -1 | 0 | 1, 40);
        }
      }
      if (f.state === 'getup' && was.state !== 'getup') this.dust(f.x, 6, 0, 0.7);
      // a dash kicks dust and a streak back from where it pushes off
      if (f.state === 'dash' && was.state !== 'dash') {
        const behind = (-f.facing * f.dashDir) as -1 | 1;
        this.dust(f.x, 6, behind, 0.9);
        this.cloud('dash', f.x, 40, behind, 16);
      }
      // the spin kicks up dust behind; the sweep, where the foot scrapes the floor
      if (f.rushing && this.t % 4 === 0) this.dust(f.x - f.facing * 10, 2, -f.facing as -1 | 1, 0.9);
      if (f.state === 'attack' && f.attackName === 'chk' && f.attack && f.t === f.attack.startup + 1) {
        this.dust(f.x + f.facing * f.attack.reach * 0.8, 10, f.facing, 1.2);
        this.cloud('dash', f.x + f.facing * f.attack.reach * 0.6, 48, f.facing, 18);
      }
      this.before[i] = { state: f.state, air: f.airborne, bounces: f.bounces };

      const trail = this.trails[i];
      trail.unshift({ x: f.x, y: this.floorY(f), pose: f.pose, ...this.poseTiming(f), facing: this.shownFacing(f) });
      trail.length = Math.min(trail.length, MAX_GHOSTS * GHOST_STEP + 1);
      // full while the move lasts, then fades out (the trail catches up with the body meanwhile)
      if (this.hasGhosts(f)) {
        this.ghostFade[i] = 1;
        this.ghostColor[i] = f.state === 'special' ? specialColor(f) : '#ffffff';
        this.ghostMax[i] = f.state === 'special' && f.maxSpecial;
        this.ghostSpecial[i] = f.state === 'special';
      } else {
        const linger = this.ghostMax[i] ? MAX_GHOST_LINGER : GHOST_LINGER;
        this.ghostFade[i] = Math.max(0, this.ghostFade[i] - 1 / linger);
      }
    });
  }

  /** Ghosts show up on the uppercut, the spin, the grab and the thrown body's flight. */
  private hasGhosts(f: Fighter): boolean {
    return (
      (f.state === 'special' && f.specialKind !== 'projectile' && f.t > 2) ||
      (f.state === 'throw' && f.throwPhase !== 'done') ||
      (f.state === 'thrown' && f.t > THROW.hold)
    );
  }

  // ---------- drawing ----------

  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.paused) return this.drawFight(ctx);
    this.drawFrozen(ctx);
    this.drawPause(ctx);
  }

  private drawFight(ctx: CanvasRenderingContext2D): void {
    const m = this.match;
    const pixelArt = this.game.content.game.pixelArt;
    // the HUD is drawn in plain screen coordinates, without shake, camera or zoom
    const base = ctx.getTransform();

    ctx.save();
    // the same shake applies to the stage and to whatever passes over the life bars
    // when paused, the screen stops shaking
    const shaking = this.shake > 0 && !this.paused;
    const shakeX = (shaking ? (Math.random() - 0.5) * this.shake : 0) + (this.paused ? 0 : this.kick);
    const shakeY = shaking ? (Math.random() - 0.5) * this.shake : 0;
    ctx.translate(shakeX, shakeY);
    // in whole pixels, like in the arcades: the pixel art stays crisp
    const cam = Math.round(this.camX);
    // camera rising: everything moves down, and the strip left at the top (behind the life bars) goes dark
    const camY = Math.round(this.camY);
    if (camY > 0) {
      ctx.fillStyle = this.stage.colors.top;
      ctx.fillRect(-20, -20, W + 40, camY + 21);
      ctx.translate(0, camY);
    }
    // whatever stays fixed on screen (banner, victory rays) is left out of the zoom
    const screen = ctx.getTransform();
    const zoom = this.victoryZoom(cam);
    if (zoom) this.applyZoom(ctx, zoom);
    this.applyPunch(ctx, cam);
    drawStage(ctx, this.stage, this.t, cam);
    if (this.dim > 0) {
      ctx.fillStyle = `rgba(6, 4, 16, ${Math.min(SUPER_DIM_ALPHA, DIM_ALPHA * this.dim)})`;
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }
    ctx.save();
    ctx.setTransform(screen);
    if (zoom) this.drawVictoryBackdrop(ctx, zoom);
    this.drawSuperCutIn(ctx);
    // the HUD goes right over the stage: the fighters (standing, jumping or in the victory zoom),
    // the banners and the effects all pass in front of the life bars and portraits
    ctx.setTransform(base);
    this.drawHud(ctx);
    ctx.restore();
    // from here on, everything in stage coordinates (the camera offsets)
    ctx.save();
    ctx.translate(-cam, 0);

    // shadows (shrink when the fighter jumps), starting at the soles on the floor
    for (const f of m.fighters) {
      drawFighterShadow(ctx, this.loaded(f), f.pose, f.x, FLOOR, this.shownFacing(f), {
        ...this.poseTiming(f),
        air: f.y,
      });
    }

    this.gatherPowerLights();
    // whoever got knocked out goes behind the banner; whoever is standing, in front
    const down = (f: Fighter) => f.state === 'ko';
    for (const f of m.fighters.filter(down)) this.drawFighter(ctx, f, pixelArt);
    // end of the fight: everything drawn so far (stage, rays, HUD, the loser) dims, so the eye goes
    // to the winner and the banner, drawn next
    if (this.victory > 0.001) {
      ctx.save();
      ctx.setTransform(base);
      ctx.fillStyle = `rgba(4, 3, 10, ${VICTORY_FOCUS * this.victory})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    // the banners stay in their usual screen spot (they only shake along)
    ctx.save();
    ctx.setTransform(screen);
    this.tickAnnouncer();
    ctx.translate(0, -camY);
    this.drawAnnouncer(ctx);
    ctx.restore();

    // whoever is attacking is drawn in front
    const front = (f: Fighter) => Number(f.state === 'attack' || f.state === 'throw');
    const order = m.fighters.filter(f => !down(f)).sort((a, b) => front(a) - front(b));
    for (const f of order) this.drawGhosts(ctx, f, pixelArt);
    for (const f of order) this.drawFighter(ctx, f, pixelArt);

    for (const p of m.projectiles) drawProjectile(ctx, p, this.loaded(p.owner), FLOOR - p.y);
    this.fx.draw(ctx);
    if (this.training && showBoxes) this.drawBoxes(ctx);
    ctx.restore();
    ctx.restore();

    this.drawCombos(ctx);
    this.drawPunish(ctx);
    if (this.invert > 0 && !this.paused) {
      // impact frame: one full-screen 'difference' fill inverts everything
      ctx.save();
      ctx.globalCompositeOperation = 'difference';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${this.flash * 0.6})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /**
   * End-of-fight zoom, centered on the winner: `f` is the winner's point on the unzoomed screen,
   * `a` where it ends up (near the middle, but without showing past the stage edges).
   */
  private victoryZoom(
    cam: number,
    k = this.victory,
  ): { k: number; z: number; fx: number; fy: number; ax: number; ay: number } | null {
    const w = this.match.matchWinner;
    if (!w || k < 0.001) return null;
    const z = 1 + (VICTORY_ZOOM - 1) * k;
    const fx = w.x - cam;
    const fy = this.floorY(w) - w.def.height * 0.55;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    // the visible part of the stage, [f - a/z, f + (screen - a)/z], must fit in the original screen
    // the winner goes to one side of the screen; the banner stays on the other
    const tx = W / 2 + this.victorySide * W * 0.22;
    const ax = clamp(fx + (tx - fx) * k, W - z * (W - fx), z * fx);
    const ay = clamp(fy + (H * 0.5 - fy) * k, H - z * (H - fy), z * fy);
    return { k, z, fx, fy, ax, ay };
  }

  private applyZoom(
    ctx: CanvasRenderingContext2D,
    zoom: { z: number; fx: number; fy: number; ax: number; ay: number },
  ): void {
    ctx.translate(zoom.ax, zoom.ay);
    ctx.scale(zoom.z, zoom.z);
    ctx.translate(-zoom.fx, -zoom.fy);
  }

  /** Victory background: wobbling stage, tinted with the winner's color, spinning rays, static and dark edges. */
  private drawVictoryBackdrop(ctx: CanvasRenderingContext2D, zoom: { k: number; ax: number; ay: number }): void {
    const w = this.match.matchWinner;
    if (!w) return;
    const { k, ax, ay } = zoom;
    // BAIXA quality: no wobble (a copy of the screen and ~135 strips) and no static (a new noise image every 2 frames).
    // The wobble tints and darkens its low-resolution copy; without it, that's done over the full screen.
    if (view.lite) {
      ctx.save();
      shadeVictory(ctx, -20, -20, W + 40, H + 40, w.def.special.color, k);
      ctx.restore();
    } else this.wobble(ctx, k, w.def.special.color);
    ctx.save();

    const reach = Math.hypot(W, H);
    this.drawVictoryRays(ctx, ax, ay, k, w.def.special.color, reach);
    ctx.restore();

    // dark edges, drawing the eye to the winner
    ctx.save();
    const vignette = ctx.createRadialGradient(ax, ay, H * 0.35, ax, ay, reach * 0.65);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, `rgba(0,0,0,${0.6 * k})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(-20, -20, W + 40, H + 40);
    ctx.restore();
    if (!view.lite) this.drawStatic(ctx, k);
  }

  /**
   * Rays spinning behind the winner, in layers, each a single path: the main rays glowing from a
   * white heart, bands of light flowing outward along them, the same grain as the hit effects,
   * bright edges, and thin rays turning the other way for depth.
   */
  private drawVictoryRays(
    ctx: CanvasRenderingContext2D,
    ax: number,
    ay: number,
    k: number,
    color: string,
    reach: number,
  ): void {
    const rays = (n: number, half: number, spin: number) => {
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + spin;
        ctx.moveTo(ax, ay);
        ctx.arc(ax, ay, reach, a - half, a + half);
        ctx.closePath();
      }
    };
    const half = Math.PI / VICTORY_RAYS / 2;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // main rays: white at the heart, the color, fading out toward the edges
    rays(VICTORY_RAYS, half, this.t * 0.004);
    const glow = ctx.createRadialGradient(ax, ay, 0, ax, ay, reach * 0.65);
    glow.addColorStop(0, '#ffffff');
    glow.addColorStop(0.12, color);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.globalAlpha = 0.42 * k;
    ctx.fill();

    // bands of light flowing outward (the inner radius moves by one band and loops)
    const band = 26;
    const phase = ((this.t * 0.6) % band) / band;
    const bands = ctx.createRadialGradient(ax, ay, phase * band, ax, ay, reach + phase * band);
    const n = Math.ceil(reach / band);
    for (let j = 0; j < n; j++) {
      bands.addColorStop(j / n, color);
      bands.addColorStop((j + 0.5) / n, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = bands;
    ctx.globalAlpha = 0.22 * k;
    ctx.fill();

    // grain, drifting along the rays, and bright edges
    texture(ctx, ax, ay, this.t * 0.004, this.t * 0.02, 0.5 * k);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.35 * k;
    ctx.stroke();

    // thin rays turning the other way, a layer behind
    rays(VICTORY_RAYS - 4, half * 0.3, -this.t * 0.007 + 0.2);
    ctx.fillStyle = glow;
    ctx.globalAlpha = 0.25 * k;
    ctx.fill();
    ctx.restore();
  }

  /**
   * The already-drawn stage wobbles sideways, strip by strip, like a badly tuned TV picture, tinted
   * with `color` and darkened. The copy is made at no more than WOBBLE_RES canvas pixels per game
   * pixel, and the tint and darkening are done on it, so they don't cost full-screen passes.
   */
  private wobble(ctx: CanvasRenderingContext2D, k: number, color: string): void {
    const c = ctx.canvas;
    const px = c.width / W;
    const q = Math.min(px, WOBBLE_RES);
    const bw = Math.max(1, Math.round(W * q));
    const bh = Math.max(1, Math.round(H * q));
    let b = this.wobbleBuf;
    if (!b || b.canvas.width !== bw || b.canvas.height !== bh) {
      const canvas = document.createElement('canvas');
      canvas.width = bw;
      canvas.height = bh;
      b = this.wobbleBuf = canvas.getContext('2d', { alpha: false });
      if (!b) return;
    }
    b.setTransform(1, 0, 0, 1, 0, 0);
    b.imageSmoothingEnabled = true;
    b.drawImage(c, 0, 0, bw, bh);
    shadeVictory(b, 0, 0, bw, bh, color, k);
    const band = Math.max(1, Math.round(2 * px));
    // each strip is drawn a little wider than the screen, so its shift never leaves a gap at the sides
    const margin = Math.ceil(VICTORY_WOBBLE * 1.35 * px * k) + 1;
    const sy = bh / c.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true; // the copy is smaller than the screen: scale it up smoothly
    for (let y = 0; y < c.height; y += band) {
      const v = y / c.height;
      const dx =
        Math.sin(v * Math.PI * 5 + this.t * 0.1) * VICTORY_WOBBLE * px * k +
        Math.sin(v * Math.PI * 17 - this.t * 0.23) * VICTORY_WOBBLE * 0.35 * px * k;
      const h = Math.min(band, c.height - y);
      ctx.drawImage(b.canvas, 0, y * sy, bw, h * sy, Math.round(dx) - margin, y, c.width + margin * 2, h);
    }
    ctx.restore();
  }

  /** TV static over the background (renewed every 2 frames), with scanlines. */
  private drawStatic(ctx: CanvasRenderingContext2D, k: number): void {
    if (!this.staticBuf) {
      const canvas = document.createElement('canvas');
      canvas.width = STATIC_W;
      canvas.height = STATIC_H;
      this.staticBuf = canvas.getContext('2d', { alpha: false });
    }
    const sctx = this.staticBuf;
    if (!sctx) return;
    if (this.t % 2 === 0) {
      const img = (this.staticImg ??= sctx.createImageData(STATIC_W, STATIC_H));
      const data = img.data;
      for (let i = 0; i < data.length; i += 4) {
        const v = Math.random() * 255;
        data[i] = data[i + 1] = data[i + 2] = v;
        data[i + 3] = 255;
      }
      sctx.putImageData(img, 0, 0);
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = VICTORY_STATIC * k;
    ctx.globalCompositeOperation = 'overlay';
    ctx.drawImage(sctx.canvas, 0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    // scanlines scrolling down slowly: one path, one fill
    ctx.globalAlpha = 0.18 * k;
    ctx.fillStyle = '#000';
    const off = (this.t * 0.5) % 3;
    ctx.beginPath();
    for (let y = off; y < H; y += 3) ctx.rect(0, y, W, 1);
    ctx.fill();
    ctx.restore();
  }

  /** Where in the animation the fighter is (the same for the sprite and the shadow). */
  /**
   * Just parried and still standing or crouching free: drawn in the guard pose (only the drawing; the
   * fighter can already act, and any attack, jump or special shows at once).
   */
  private parryGuard(f: Fighter): boolean {
    const free = f.state === 'idle' || f.state === 'walk' || f.state === 'crouch';
    return this.parryGlow[f.side] > 0 && free && !f.airborne;
  }

  private poseTiming(f: Fighter): { t: number; progress: number } {
    // the same timing the hit boxes are picked with, so what's drawn is what gets hit
    return f.animTime;
  }

  /** Ghost images behind the fighter, in the special's color, fading out. */
  private drawGhosts(ctx: CanvasRenderingContext2D, f: Fighter, pixelArt: boolean): void {
    const fade = this.ghostFade[f.side];
    if (fade <= 0) return;
    const color = this.ghostColor[f.side];
    const trail = this.trails[f.side];
    const max = this.ghostMax[f.side];
    const count = max ? MAX_GHOSTS : GHOSTS;
    for (let k = count; k >= 1; k--) {
      const g = trail[k * GHOST_STEP];
      if (!g) continue;
      drawFighterSprite(ctx, this.loaded(f), g.pose, g.x, g.y, g.facing, {
        t: g.t,
        progress: g.progress,
        pixelArt,
        alpha:
          (max ? MAX_GHOST_ALPHA : GHOST_ALPHA) *
          fade *
          (1 - (max ? MAX_GHOST_FALLOFF : GHOST_FALLOFF) * ((k - 1) / count)),
        tint: this.ghostSpecial[f.side] ? color : undefined,
        brightness: 1.4,
        halo: color,
      });
    }
  }

  private drawFighter(ctx: CanvasRenderingContext2D, f: Fighter, pixelArt: boolean): void {
    const fx = this.specialFx(f);
    // whoever just got hit shakes during the hitstop
    const jitter = this.match.hitstop > 0 && f.flash > 0 ? (this.t % 2 ? 2 : -2) : 0;
    // the uppercut leaves the trail behind the body; the rush ring wraps around it (far half behind)
    if (fx) drawSpecialFx(ctx, fx, f.x, this.floorY(f), f.facing, 'back');
    const guarding = this.parryGuard(f);
    const pose = guarding ? (f.crouching ? 'crouchBlock' : 'block') : f.pose;
    drawFighterSprite(ctx, this.loaded(f), pose, f.x + jitter, this.floorY(f), this.shownFacing(f), {
      // the parry's guard plays from its start
      ...(guarding ? { t: PARRY_GLOW - this.parryGlow[f.side], progress: 1 } : this.poseTiming(f)),
      flash: f.flash > 0 && f.flash % 4 < 2,
      // just parried: a cool halo and a brighter body, fading
      ...(this.parryGlow[f.side] > 0
        ? { halo: '#a5f3fc', brightness: 1 + 0.5 * (this.parryGlow[f.side] / PARRY_GLOW) }
        : {}),
      // the glow behind the body: gathering a shot, and through a MAX special's freeze
      // (the uppercut and spin have their own effects)
      glow:
        (f.state === 'special' && f.specialKind === 'projectile') || this.inSuperFreeze(f)
          ? specialColor(f)
          : undefined,
      // the aura keeps burning while the fight (and the pose's clock) is frozen
      auraT: this.t,
      // the background's color right behind the fighter (on screen), so the light changes as they walk
      // (the winner loses it as the victory zoom comes in: they stand out, lit, from the dimmed scene)
      ambient: this.ambientFor(f),
      // and the light from each side catching the edges of the body
      // (and the powers nearby: shots, specials and hit flares light the side facing them)
      rim: this.rimFor(f),
      pixelArt,
    });
    if (fx?.kind === 'rush') drawSpecialFx(ctx, fx, f.x, this.floorY(f), f.facing, 'front');
  }

  /** This frame's light sources from the powers, for the fighters' rims (stage coordinates). */
  private gatherPowerLights(): void {
    const out = this.powerLights;
    out.length = 0;
    this.fx.lights(out);
    for (const p of this.match.projectiles) {
      const color = toRGB(p.special.color);
      out.push({ x: p.x, y: FLOOR - p.y, color, strength: p.max ? 1 : 0.8, reach: SHOT_LIGHT * (p.max ? 1.3 : 1) });
    }
    for (const f of this.match.fighters) {
      const middle = this.floorY(f) - f.def.height * 0.5;
      const fx = this.specialFx(f);
      // the uppercut column and the whirlwind light the fighter inside them (both sides) and whoever is near
      if (fx) out.push({ x: f.x, y: middle, color: toRGB(fx.color), strength: fx.alpha * 0.9, reach: SPECIAL_LIGHT });
      // gathering a shot: the glow in the hands lights the front
      else if (f.state === 'special' && f.specialKind === 'projectile') {
        const color = toRGB(specialColor(f));
        out.push({ x: f.x + f.facing * 24, y: middle, color, strength: 0.6, reach: SPECIAL_LIGHT });
      }
    }
  }

  /** The stage's rim light on a fighter, with the powers' light mixed in on the side facing each one. */
  private rimFor(f: Fighter): Rim | undefined {
    const stage = stageRimAt(this.stage, f.x - Math.round(this.camX));
    const { left, right } = lightFromPowers(f.x, this.floorY(f) - f.def.height * 0.5, this.powerLights);
    if (!left.power && !right.power) return stage;
    // overlay with mid gray changes nothing: the base for a side with no stage rim
    const side = (base: string | undefined, l: SideLight) =>
      l.power ? `rgb(${mixRGB(toRGB(base ?? NO_RIM), l.color, l.power).join(',')})` : (base ?? NO_RIM);
    return {
      left: side(stage?.left, left),
      right: side(stage?.right, right),
      leftPower: left.power,
      rightPower: right.power,
    };
  }

  /** Training: the clock stays put and whoever is back on their feet gets their life back. */
  private keepTraining(): void {
    const m = this.match;
    m.time = m.roundTime * FPS;
    for (const f of m.fighters) if (f.canAct) f.hp = f.maxHp;
  }

  /** Stage light on a fighter; on the winner it fades away during the victory zoom. */
  private ambientFor(f: Fighter): string | undefined {
    const light = stageLightAt(this.stage, f.x - Math.round(this.camX));
    if (!light || f !== this.match.matchWinner || this.victory < 0.001) return light;
    if (this.victory > 0.98) return undefined;
    // rgba(r,g,b,a): scale the strength
    return light.replace(/,([\d.]+)\)$/, (_, a: string) => `,${(Number(a) * (1 - this.victory)).toFixed(2)})`);
  }

  /** During the spinning rush, the sprite flips back and forth: it looks like it's spinning. */
  private shownFacing(f: Fighter): 1 | -1 {
    if (!f.rushing || hasSpinFrames(this.loaded(f).sheet)) return f.facing;
    return Math.floor(f.t / 5) % 2 === 1 ? (-f.facing as 1 | -1) : f.facing;
  }

  /** Is a MAX special still going: someone in a MAX special, or a MAX shot still flying? */
  private maxGoing(): boolean {
    const m = this.match;
    return m.fighters.some(f => f.state === 'special' && f.maxSpecial) || m.projectiles.some(p => p.max);
  }

  /** The uppercut effect (rising and a bit after) or the spinning rush effect (while advancing). */
  private specialFx(f: Fighter): SpecialFx | null {
    if (f.state !== 'special') return null;
    const base = {
      color: specialColor(f),
      height: f.def.height,
      air: f.y,
      max: f.maxSpecial,
      style: f.def.vfx,
    };
    if (f.specialKind === 'rising') {
      const t = f.t - f.def.rising.startup;
      if (t < 0) return null;
      // strong while rising, fades on the way down
      const alpha = f.vy > 0 ? 1 : Math.max(0, 1 + f.vy / 4);
      return { ...base, kind: 'rising', t, reach: f.def.rising.reach, alpha };
    }
    if (f.specialKind === 'rush' && f.rushing) {
      // the ring is the attack box: reach to each side, from its y up to y + h
      const box = f.attack ?? f.def.rush;
      const t = f.t - f.def.rush.startup;
      return { ...base, kind: 'rush', t, reach: box.reach, boxY: box.y, boxH: box.h, alpha: 1 };
    }
    return null;
  }

  private drawHud(ctx: CanvasRenderingContext2D): void {
    const m = this.match;
    const pixelArt = this.game.content.game.pixelArt;
    m.fighters.forEach((f, i) => {
      const left = i === 0;
      const def = this.defs[i];
      // the right side is the left one mirrored
      const X = (x: number, w: number) => (left ? x : W - x - w);
      const sk = (k: number) => (left ? k : -k);

      // shake of whoever got hit: portrait, bar, name and rounds (the special meter stays still)
      const shake = this.hudShake[i];
      ctx.save();
      ctx.translate(0, HUD_DROP);
      if (shake > 0)
        ctx.translate(Math.round((Math.random() - 0.5) * 2 * shake), Math.round((Math.random() - 0.5) * shake));

      // slanted portrait (the right one faces the center)
      // the frame starts PORTRAIT_POP lower and the head pokes out over it
      // solid black shadow, like the bars': the frame's shape, 4px bigger and turned a little behind it
      const frameH = PORTRAIT - PORTRAIT_POP;
      const px = X(6, PORTRAIT_W);
      const py = 6 + PORTRAIT_POP;
      tiltedShadow(ctx, px + PORTRAIT_W / 2, py + frameH / 2, left, () =>
        grownSlant(ctx, px, py, PORTRAIT_W, frameH, sk(frameH * SLOPE), 4),
      );
      drawSlantPortrait(ctx, def, X(6, PORTRAIT_W), 6, PORTRAIT_W, PORTRAIT, sk(PORTRAIT_SKEW), {
        mirror: !left,
        pixelArt,
        stroke: '#facc15',
        border: 1.5,
        popOut: PORTRAIT_POP,
        // same size as the frame, shifted PORTRAIT_SHIFT toward the screen center
        image: { x: X(6 + PORTRAIT_SHIFT, PORTRAIT_W), y: 6, w: PORTRAIT_W, h: PORTRAIT },
        light: this.hudLight(X(6, PORTRAIT_W) + PORTRAIT_W / 2),
      });

      // life
      const bx = X(BAR_X, BAR_W);
      const by = 9;
      this.drawLifeBar(ctx, f, bx, by, left);

      // name on a tab below the bar, with the player tag
      const name = def.name.toUpperCase();
      const player = this.playerOf(i as 0 | 1);
      const tag = player === null ? (this.training ? 'TREINO' : 'CPU') : `${player + 1}P`;
      const tagW = textWidth(ctx, tag, 5) + 8;
      const nameW = textWidth(ctx, name, 7) + 14;
      const tabW = tagW + nameW;
      const tx = X(BAR_X + 2, tabW);
      drawSlant(ctx, tx, by + BAR_H + 2, tabW, 11, { skew: sk(-4), fill: 'rgba(0,0,0,0.75)' });
      const tagX = left ? tx + 3 : tx + tabW - 3 - tagW;
      drawSlant(ctx, tagX, by + BAR_H + 4, tagW, 7, { skew: sk(-2), fill: SIDE_COLORS[i] });
      drawText(ctx, tag, tagX + tagW / 2, by + BAR_H + 7.5, { size: 5, shadow: false });
      drawText(ctx, name, left ? tagX + tagW + 5 : tagX - 5, by + BAR_H + 7.5, {
        size: 7,
        align: left ? 'left' : 'right',
      });

      // rounds won: diamonds next to the clock
      for (let r = 0; r < m.roundsToWin; r++) {
        const cx = left ? BAR_X + BAR_W - 6 - r * 11 : W - BAR_X - BAR_W + 6 + r * 11;
        drawDiamond(ctx, cx, by + BAR_H + 7, 4, r < f.roundsWon, left);
      }

      ctx.restore();

      // special meter, at the bottom
      this.drawMeter(ctx, f, X(10, METER_W), H - 13, left);
    });

    // clock in a shield styled after the logo's ALLEMANDE banner: red, cream trim and numbers
    // in the heavy serif, cream with a wine shadow
    const secs = m.secondsLeft;
    const low = secs <= 10;
    const blink = low && this.t % 20 < 10;
    const cx = W / 2;
    ctx.save();
    ctx.translate(0, HUD_DROP);
    const shield = (inset: number) => {
      ctx.beginPath();
      ctx.moveTo(cx - 20 + inset, 4 + inset);
      ctx.lineTo(cx + 20 - inset, 4 + inset);
      ctx.lineTo(cx + 20 - inset, 26 - inset * 0.4);
      ctx.lineTo(cx, 37 - inset * 1.1);
      ctx.lineTo(cx - 20 + inset, 26 - inset * 0.4);
      ctx.closePath();
    };
    ctx.save();
    // black drop shadow: the shield's own size, moved down and turned a little (like the bars')
    tiltedShadow(
      ctx,
      cx,
      20 + CLOCK_DROP,
      true,
      () => {
        ctx.save();
        ctx.translate(0, CLOCK_DROP);
        shield(0);
        ctx.restore();
      },
      CLOCK_TILT,
    );
    // 1px black outline, like the bars'
    trueOutline(ctx, () => shield(0));
    // no dark-red rim: the red fills the whole shield
    shield(0);
    const g = ctx.createLinearGradient(0, 5, 0, 36);
    g.addColorStop(0, blink ? '#f87171' : '#e0303f');
    g.addColorStop(0.5, PALETTE.red);
    g.addColorStop(1, '#a3172a');
    ctx.fillStyle = g;
    ctx.fill();
    // top highlight
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(cx - 20, 4, 40, 9);
    ctx.restore();
    ctx.save();
    shield(3.2);
    ctx.strokeStyle = PALETTE.cream;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    // numbers, in perspective: narrower at the top, as if the plate tilted back
    // no clock (TEMPO ∞): the shield shows the sign instead of the seconds
    const text = secs === Infinity ? '∞' : String(secs).padStart(2, '0');
    drawPerspectiveText(ctx, text, cx, 19.5, low ? PALETTE.gold : PALETTE.cream);
    ctx.restore();
    ctx.restore();
  }

  /** Slanted life bar: dark empty part, recent damage in red, life in yellow; drains toward the clock. */
  private drawLifeBar(ctx: CanvasRenderingContext2D, f: Fighter, x: number, y: number, left: boolean): void {
    const skew = left ? BAR_SKEW : -BAR_SKEW;
    const shown = Math.max(0, this.shownHp[f.side] / f.maxHp) * BAR_W;
    const real = Math.max(0, f.hp / f.maxHp) * BAR_W;
    const danger = f.hp / f.maxHp <= 0.25;

    // black shadow: the bar's shape, 4px bigger and turned a little behind it
    tiltedShadow(ctx, x + BAR_W / 2, y + BAR_H / 2, left, () => grownSlant(ctx, x, y, BAR_W, BAR_H, skew, 4));
    trueOutline(ctx, () => slantPath(ctx, x, y, BAR_W, BAR_H, skew));

    ctx.save();
    slantPath(ctx, x, y, BAR_W, BAR_H, skew);
    ctx.clip();
    const empty = ctx.createLinearGradient(0, y, 0, y + BAR_H);
    empty.addColorStop(0, '#3b0a0a');
    empty.addColorStop(1, '#1c0505');
    ctx.fillStyle = empty;
    ctx.fillRect(x - 10, y, BAR_W + 20, BAR_H);
    // recent damage (fades slowly); the bar is wider than the box because of the slant
    const over = BAR_SKEW;
    const fill = (w: number) => (left ? [x + BAR_W - w, w + over] : [x - over, w + over]);
    if (shown > real) {
      const [sx, sw] = fill(shown);
      ctx.fillStyle = f.flash > 0 ? '#fff' : '#ef4444';
      ctx.fillRect(sx, y, sw, BAR_H);
    }
    if (real > 0) {
      const life = ctx.createLinearGradient(0, y, 0, y + BAR_H);
      if (danger) {
        const pulse = (Math.sin(this.t * 0.3) + 1) / 2;
        life.addColorStop(0, pulse > 0.5 ? '#fca5a5' : '#f87171');
        life.addColorStop(1, '#b91c1c');
      } else {
        life.addColorStop(0, '#fef08a');
        life.addColorStop(0.5, '#facc15');
        life.addColorStop(1, '#ea580c');
      }
      ctx.fillStyle = life;
      const [rx, rw] = fill(real);
      ctx.fillRect(rx, y, rw, BAR_H);
    }
    // top highlight
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x - 10, y + 1, BAR_W + 20, 2);
    ctx.restore();

    slantPath(ctx, x, y, BAR_W, BAR_H, skew);
    ctx.strokeStyle = '#e5e5e5';
    ctx.lineWidth = 1;
    ctx.stroke();
    // the stage's light catching the plate's edge
    this.edgeGlow(ctx, x + BAR_W / 2, () => slantPath(ctx, x, y, BAR_W, BAR_H, skew));
  }

  /** Stage light for a HUD portrait centered at screen x (colors rounded, so the lit copy is reused). */
  private hudLight(x: number): { ambient: string; rim?: { left: string; right: string } } | undefined {
    const ambient = stageLightAt(this.stage, x, HUD_LIGHT_STEP);
    return ambient ? { ambient, rim: stageRimAt(this.stage, x, HUD_LIGHT_STEP) } : undefined;
  }

  /**
   * The stage's light (color at screen x) overlaid along the edge of the shape `path` traces, like the
   * sprites' rim light: tints the bright parts under it and keeps their shading (does little on dark plates).
   */
  private edgeGlow(ctx: CanvasRenderingContext2D, x: number, path: () => void): void {
    const color = stageGlowAt(this.stage, x, HUD_LIGHT_STEP);
    if (!color) return;
    ctx.save();
    path();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = HUD_GLOW_ALPHA;
    ctx.strokeStyle = color;
    ctx.lineWidth = HUD_GLOW_WIDTH;
    ctx.stroke();
    ctx.restore();
  }

  /** Special meter: fills by fighting; when full, blinks "MAX" and glows (a MAX special is ready). */
  private drawMeter(ctx: CanvasRenderingContext2D, f: Fighter, x: number, y: number, left: boolean): void {
    const charge = Math.max(0, Math.min(1, f.meter / METER.max));
    const full = charge >= 1;
    const skew = left ? 3 : -3;
    const h = 7;
    // just filled up: it shakes, flashes white and glows blue, all dying out over METER_POP frames
    const pop = this.meterPop[f.side] / METER_POP;
    ctx.save();
    if (pop > 0) {
      const amp = METER_POP_SHAKE * pop;
      ctx.translate(Math.round((Math.random() - 0.5) * 2 * amp), Math.round((Math.random() - 0.5) * amp));
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.shadowColor = '#38bdf8';
      ctx.shadowBlur = METER_POP_GLOW * pop;
      ctx.fillStyle = `rgba(56,189,248,${0.8 * pop})`;
      grownSlant(ctx, x, y, METER_W, h, skew, 2 + 3 * pop);
      ctx.fill();
      ctx.restore();
    }
    // black shadow: the meter's shape, 3.5px bigger and turned a little behind it (like the life bars')
    tiltedShadow(ctx, x + METER_W / 2, y + h / 2, left, () => grownSlant(ctx, x, y, METER_W, h, skew, 3.5));
    trueOutline(ctx, () => slantPath(ctx, x, y, METER_W, h, skew));
    ctx.save();
    slantPath(ctx, x, y, METER_W, h, skew);
    ctx.clip();
    ctx.fillStyle = '#18181b';
    ctx.fillRect(x - 5, y, METER_W + 10, h);
    const w = METER_W * charge;
    // full (MAX): electric blue, flickering
    const [c0, c1] = full ? (this.t % 10 < 5 ? ['#7dd3fc', '#2563eb'] : ['#e0f2fe', '#3b82f6']) : METER_COLOR;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    ctx.fillStyle = g;
    ctx.fillRect(left ? x - 5 : x + METER_W - w, y, w + 5, h);
    // little arrows running inside the full bar
    if (full) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      const dir = left ? 1 : -1;
      for (let k = -1; k < METER_W / 10 + 1; k++) {
        const ax = x + ((((k * 10 + dir * this.t * 0.6) % (METER_W + 10)) + METER_W + 10) % (METER_W + 10)) - 5;
        ctx.beginPath();
        ctx.moveTo(ax, y);
        ctx.lineTo(ax + 3 * dir, y + h / 2);
        ctx.lineTo(ax, y + h);
        ctx.lineTo(ax + 2 * dir, y + h);
        ctx.lineTo(ax + 5 * dir, y + h / 2);
        ctx.lineTo(ax + 2 * dir, y);
        ctx.fill();
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(x - 5, y + 1, METER_W + 10, 1);
    if (pop > 0) {
      ctx.fillStyle = `rgba(255,255,255,${0.85 * pop ** 2})`;
      ctx.fillRect(x - 5, y, METER_W + 10, h);
    }
    ctx.restore();
    slantPath(ctx, x, y, METER_W, h, skew);
    ctx.strokeStyle = full ? '#38bdf8' : '#71717a';
    ctx.lineWidth = 0.75;
    ctx.stroke();
    const lx = left ? x + METER_W + 6 : x - 6;
    const align = left ? 'left' : 'right';
    if (full) drawText(ctx, 'MAX', lx, y + h / 2, { size: 7, color: this.t % 20 < 10 ? '#38bdf8' : '#fff', align });
    else drawText(ctx, 'ESPECIAL', lx, y + h / 2, { size: 6, color: '#a1a1aa', align, font: 'body', shadow: false });
    ctx.restore();
  }

  /** Whoever fired the MAX special, while the fight is frozen for it. */
  private inSuperFreeze(f: Fighter): boolean {
    const c = this.superCut;
    return c.life > 0 && c.side === f.side && CUT_IN.life - c.life < MAX.freeze;
  }

  /**
   * The art of whoever fired the MAX special, in a big slanted panel behind the fighters during the
   * freeze: right behind the attacker (kept on screen), facing where they face. It shoots in from
   * their back, drifts slowly toward where they face, and shuts like a blade at the end.
   */
  private drawSuperCutIn(ctx: CanvasRenderingContext2D): void {
    const c = this.superCut;
    if (c.life <= 0) return;
    const def = this.defs[c.side];
    const art = def.images.art;
    if (!art) return;
    const age = CUT_IN.life - c.life;
    const f = this.match.fighters[c.side];
    // it comes in from the attacker's back
    const from = -f.facing;
    const slide = 1 - (1 - Math.min(1, age / 7)) ** 3;
    const shut = Math.min(1, c.life / 6);
    // the top leans away from the attacker; the box is wider than a row by the lean
    const skew = -from * CUT_IN.skew;
    const bw = CUT_IN.w * shut + CUT_IN.skew;
    // centered a little behind the attacker on screen, all of it inside the screen
    const at = f.x - Math.round(this.camX) + from * CUT_IN.behind;
    const half = (CUT_IN.w + CUT_IN.skew) / 2;
    const cx = Math.min(W - half, Math.max(half, at)) + from * (1 - slide) * W * 0.8;
    const x = cx - bw / 2;
    const { y, h } = CUT_IN;
    ctx.save();
    // tilted hard shadow, like the menu frames
    drawSlant(ctx, x + 6, y + 6, bw, h, { skew, fill: 'rgba(0,0,0,0.85)' });
    slantPath(ctx, x, y, bw, h, skew);
    ctx.save();
    ctx.clip();
    // background: dark, glowing in the special's color from the attacker's side
    ctx.fillStyle = '#0b0712';
    ctx.fillRect(x, y, bw, h);
    const glow = ctx.createLinearGradient(from < 0 ? x : x + bw, 0, from < 0 ? x + bw : x, 0);
    glow.addColorStop(0, c.color);
    glow.addColorStop(1, 'rgba(11,7,18,0)');
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, bw, h);
    // streaks running away from the attacker's side
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = c.color;
    for (let k = 0; k < 18; k++) {
      const ly = y + ((k * 41) % h);
      const len = 30 + ((k * 53) % 80);
      const span = bw + len;
      const lx = x + ((((k * 97 - from * age * 12) % span) + span) % span) - len;
      ctx.fillRect(lx, ly, len, 1);
    }
    ctx.globalAlpha = 1;
    // the art, big: the face in the upper part of the panel, drifting slowly toward the opponent
    // hudFace is in art.png pixels; images.art may be the half-size copy
    const k = def.artScale;
    const face = def.hudFace
      ? { x: def.hudFace.x * k, y: def.hudFace.y * k, size: def.hudFace.size * k }
      : { x: art.width * 0.3, y: 0, size: art.width * 0.4 };
    const s = (h * 0.5) / face.size;
    ctx.save();
    ctx.translate(cx - from * age * 0.5, y + h * 0.36);
    // the art faces right: mirrored when the attacker faces left
    if (f.facing < 0) ctx.scale(-1, 1);
    ctx.imageSmoothingEnabled = true;
    const fx = face.x + face.size / 2;
    const fy = face.y + face.size / 2;
    ctx.drawImage(art, -fx * s, -fy * s, art.width * s, art.height * s);
    ctx.restore();
    // the body melts into the dark toward the bottom
    const fade = ctx.createLinearGradient(0, y + h * 0.55, 0, y + h);
    fade.addColorStop(0, 'rgba(11,7,18,0)');
    fade.addColorStop(1, 'rgba(11,7,18,0.95)');
    ctx.fillStyle = fade;
    ctx.fillRect(x, y, bw, h);
    // white flash as it lands
    if (age < 5) {
      ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - age / 5)})`;
      ctx.fillRect(x, y, bw, h);
    }
    ctx.restore();
    // edges: the special's color on the outline, and a thin echo of it a bit further out
    ctx.strokeStyle = c.color;
    ctx.lineWidth = 2;
    slantPath(ctx, x, y, bw, h, skew);
    ctx.stroke();
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1;
    slantPath(ctx, x - 7, y - 7, bw + 14, h + 14, skew);
    ctx.stroke();
    ctx.restore();
  }

  /** Combo counter that slides in from the attacker's side. */
  /** "PUNIÇÃO!" on a slanted plate in the corner of whoever landed the punish counter, under the combo counter. */
  private drawPunish(ctx: CanvasRenderingContext2D): void {
    this.punishShow.forEach((life, i) => {
      if (life <= 0) return;
      const left = i === 0;
      const age = PUNISH_LIFE - life;
      const slide = 1 - (1 - Math.min(1, age / 6)) ** 3;
      ctx.save();
      ctx.globalAlpha = Math.min(1, life / 12);
      ctx.translate((1 - slide) * 50 * (left ? -1 : 1), 0);
      const bw = 86;
      const bx = left ? -10 : W - bw + 10;
      drawSlant(ctx, bx, PUNISH_Y - 8, bw, 16, { skew: left ? 6 : -6, fill: '#b91c1c' });
      ctx.fillStyle = SIDE_COLORS[i];
      ctx.fillRect(left ? 0 : W - 3, PUNISH_Y - 8, 3, 16);
      const pop = age < 4 ? 1 + (4 - age) * 0.1 : 1;
      ctx.translate(left ? 10 : W - 10, PUNISH_Y);
      ctx.scale(pop, pop);
      drawText(ctx, 'PUNIÇÃO!', 0, 0, { size: 8, color: '#fff7ed', outline: '#111', align: left ? 'left' : 'right' });
      ctx.restore();
    });
  }

  private drawCombos(ctx: CanvasRenderingContext2D): void {
    this.comboShow.forEach((c, i) => {
      if (c.life <= 0) return;
      const left = i === 0;
      const age = COMBO_LIFE - c.life;
      const slide = Math.min(1, age / 6);
      const fade = Math.min(1, c.life / 12);
      const off = (1 - slide) * 60 * (left ? -1 : 1);
      const pop = age < 4 ? 1 + (4 - age) * 0.08 : 1;
      const y = 74;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(off, 0);
      if (c.shake > 0 && !this.paused)
        ctx.translate(Math.round((Math.random() - 0.5) * 2 * c.shake), Math.round((Math.random() - 0.5) * c.shake));
      const bw = 96;
      const bx = left ? -10 : W - bw + 10;
      const g = ctx.createLinearGradient(left ? bx : bx + bw, 0, left ? bx + bw : bx, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.75)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      drawSlant(ctx, bx, y - 14, bw, 30, { skew: left ? 8 : -8, fill: g });
      ctx.fillStyle = SIDE_COLORS[i];
      ctx.fillRect(left ? 0 : W - 3, y - 14, 3, 30);
      const nx = left ? 10 : W - 10;
      ctx.save();
      ctx.translate(nx, y - 2);
      ctx.scale(pop, pop);
      const num = ctx.createLinearGradient(0, -9, 0, 9);
      num.addColorStop(0, '#fef08a');
      num.addColorStop(1, '#f97316');
      drawText(ctx, String(c.hits), 0, 0, { size: 18, color: num, outline: '#111', align: left ? 'left' : 'right' });
      ctx.restore();
      const digits = textWidth(ctx, String(c.hits), 18) + 4;
      drawText(ctx, 'HITS', left ? nx + digits : nx - digits, y + 3, {
        size: 8,
        color: '#fff',
        align: left ? 'left' : 'right',
      });
      if (c.hits >= MONSTER_COMBO)
        drawText(ctx, 'COMBO MONSTRO!', nx, y + 13, {
          size: 7,
          color: '#facc15',
          align: left ? 'left' : 'right',
          font: 'body',
        });
      ctx.restore();
    });
  }

  /** What the center-screen banner shows now (empty: nothing). */
  /**
   * End of the fight: "X VENCEU!" on a tilted yellow plate (the same stamp as PRONTO! on the select
   * screen), slapped in big and settling, with a shine passing over it now and then; the win quote
   * on a dark plate under it, sliding in. All of it next to the winner,
   * following the zoom: the text stops just outside their body and only the plates' ends tuck behind
   * it (the banners are drawn before the standing fighters, so the winner stays in front).
   */
  private drawWinBanner(ctx: CanvasRenderingContext2D, text: string, at: number): void {
    const m = this.match;
    const winner = m.matchWinner;
    // side: from the winner toward the banner
    const side = this.bannerSide;
    const zoom = this.victoryZoom(Math.round(this.camX));
    const ax = zoom?.ax ?? W / 2;
    const ay = (zoom?.ay ?? H / 2) + Math.round(this.camY);
    const body = winner ? this.loaded(winner).spriteHeight * WIN_BODY * (zoom?.z ?? 1) : 0;
    // where the text may start: just outside the body
    const start = ax + side * (body + WIN_GAP);
    const room = Math.max(80, side > 0 ? W - 8 - start : start - 8);
    // a position measured from `start`, away from the winner
    const along = (u: number) => start + side * u;
    const tilt = -side * WIN_TILT;
    const pop = Math.max(0, 1 - at / 7);

    const pad = 12;
    const size = Math.min(16, (16 * (room - pad * 2)) / textWidth(ctx, text, 16));
    const tw = textWidth(ctx, text, size);
    const h = size + 12;
    const y = ay - 12;
    // the plate runs from WIN_TUCK behind the body's edge to past the text
    const w = WIN_TUCK + tw + pad * 2;
    const plateX = along((tw + pad * 2 - WIN_TUCK) / 2);
    const textX = along(pad + tw / 2);

    if (winner) {
      // quote: slides out from under the plate
      const slide = easeOutBack(Math.min(1, Math.max(0, (at - 6) / 12)));
      if (slide > 0) {
        const quote = `"${winner.def.quotes.win}"`;
        const qPad = 8;
        const qSize = Math.min(8, (8 * (room - qPad * 2)) / textWidth(ctx, quote, 8, 'body'));
        const qtw = textWidth(ctx, quote, qSize, 'body');
        const qh = qSize + 9;
        const qTuck = WIN_TUCK * 0.6;
        const qw = qTuck + qtw + qPad * 2;
        ctx.save();
        ctx.translate(along((qtw + qPad * 2 - qTuck) / 2), y + h / 2 + 4 + slide * (qh / 2 + 2));
        ctx.rotate(tilt * 0.6);
        ctx.globalAlpha = Math.min(1, slide * 1.5);
        drawSlant(ctx, -qw / 2, -qh / 2, qw, qh, { skew: 5, stroke: '#facc15', lineWidth: 1, drop: 2 });
        drawText(ctx, quote, side * (qTuck / 2), 0.5, { size: qSize, font: 'body', shadow: false });
        ctx.restore();
      }
    }

    ctx.save();
    ctx.translate(plateX, y);
    ctx.rotate(tilt);
    ctx.scale(1 + pop * 1.2, 1 + pop * 1.2);
    ctx.globalAlpha = 1 - pop * 0.6;
    const fill = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    fill.addColorStop(0, '#fef08a');
    fill.addColorStop(0.5, '#facc15');
    fill.addColorStop(1, '#eab308');
    drawSlant(ctx, -w / 2, -h / 2, w, h, { skew: 7, fill, stroke: '#111', lineWidth: 1.5, drop: 3 });
    slantPath(ctx, -w / 2, -h / 2, w, h, 7);
    plateShine(ctx, w, h, at);
    drawText(ctx, text, textX - plateX, 0.5, { size, color: '#111', shadow: false });
    ctx.restore();
  }

  private announcement(): { text: string; kind: AnnounceKind } {
    const m = this.match;
    if (m.phase === 'intro') {
      if (m.phaseT < INTRO_FRAMES - 45) return { text: `ROUND ${m.round}`, kind: 'round' };
      return { text: 'LUTEM!', kind: 'fight' };
    }
    if (m.phase === 'ko') {
      if (this.slowmo > 0) return { text: '', kind: 'ko' };
      const text = m.roundEndReason === 'ko' ? 'K.O.' : 'TEMPO!';
      if (m.phaseT < WIN_POSE_FRAME) return { text, kind: 'ko' };
      // in the win pose: "PERFEITO!" if the winner took no hits; otherwise the K.O./TEMPO! stays
      const w = m.roundWinner;
      return { text: w && w.hp >= w.maxHp ? 'PERFEITO!' : text, kind: 'winner' };
    }
    if (m.phase === 'end' && m.matchWinner)
      return { text: `${m.matchWinner.def.name.toUpperCase()} VENCEU!`, kind: 'end' };
    return { text: '', kind: 'round' };
  }

  /** Last 3 seconds on the clock: the announcer counts "three, two, one" (recordings only). */
  private countdown(): void {
    const m = this.match;
    const sec = m.phase === 'fight' ? m.secondsLeft : 0;
    if (sec === this.counted) return;
    this.counted = sec;
    const clip = sec >= 1 && sec <= 3 ? this.game.content.announcer[`contagem-${sec}`] : undefined;
    if (clip) announce({ clip });
  }

  /** "Eita!" or "Oloko!" (picked at random among the recordings that exist). */
  private monsterShout(): void {
    const clips = this.game.content.announcer;
    const options = MONSTER_SHOUTS.map(k => clips[k]).filter(c => c !== undefined);
    const clip = options[Math.floor(Math.random() * options.length)];
    if (clip) announce({ clip });
  }

  /** The announcer calls out each new banner the moment it appears. */
  private speak(): void {
    const { text, kind } = this.announcement();
    // the K.O. and the win pose show the same text: what changes is the voice line
    const key = `${kind}:${text}`;
    if (key === this.spoken) return;
    this.spoken = key;
    // banner gone (fight going on, K.O. slow motion): nothing to say
    if (!text) return;
    const m = this.match;
    const clips = this.game.content.announcer;
    const calls: Call[] = [];
    switch (kind) {
      case 'round': {
        // final round: both are one win away from taking the fight
        const final = m.fighters.every(f => f.roundsWon === m.roundsToWin - 1);
        calls.push(roundCall(m.round, final, clips));
        break;
      }
      case 'fight':
        // the impact and the flash land with the voice (all start as the banner shows)
        fightHit();
        this.flash = 0.5;
        calls.push({ clip: clips.lutem });
        break;
      case 'ko':
        calls.push(m.roundEndReason === 'ko' ? { clip: clips.nocaute, big: true } : { clip: clips.tempo });
        break;
      case 'winner': {
        const w = m.roundWinner;
        if (!w) {
          calls.push({ clip: clips.empate });
          break;
        }
        // won without taking a single hit
        if (w.hp >= w.maxHp) {
          boom();
          calls.push({ clip: clips.perfeito });
        }
        break;
      }
      case 'end': {
        // end of the fight: recorded "So-and-so wins!" over the victory jingle
        const clip = m.matchWinner ? clips[`venceu-${this.loaded(m.matchWinner).id}`] : undefined;
        if (m.matchWinner) cue('victory', 0.6);
        if (clip) calls.push({ clip });
        break;
      }
    }
    if (calls.length) announce(...calls);
  }

  /** Counts how many frames the current banner has been on screen (once per frame). */
  private tickAnnouncer(): void {
    const { text } = this.announcement();
    if (text !== this.announced) {
      this.announced = text;
      this.announcedT = 0;
    }
    this.announcedT++;
  }

  /** Center-screen banner, behind the fighters. */
  private drawAnnouncer(ctx: CanvasRenderingContext2D): void {
    const { text, kind: shown } = this.announcement();
    if (!text) return;
    // in the win pose without "PERFEITO!", the banner stays the K.O. one
    const kind = shown === 'winner' && text !== 'PERFEITO!' ? 'ko' : shown;
    const at = this.announcedT;
    const reveal = Math.min(1, at / 6);
    const cy = H / 2 - 12;
    // end of the fight: the banner goes on the winner's side facing the middle of the screen.
    // Decided from where the zoom will leave the winner: next to a wall the zoom can't push them across
    // the middle, so the side they were on relative to the loser isn't enough
    if (kind === 'end' && !this.bannerSide) {
      const end = this.victoryZoom(Math.round(this.camX), 1);
      this.bannerSide = end && end.ax < W / 2 ? 1 : -1;
    }
    const cx = W / 2;
    const room = W - 40;

    if (kind === 'end') return this.drawWinBanner(ctx, text, at);
    const lineColor = kind === 'ko' ? '#ef4444' : '#facc15';
    drawBand(ctx, cy, kind === 'round' ? 34 : 50, { color: lineColor, reveal });

    // comes in big and shrinks, as in the arcades
    const pop = Math.max(0, 1 - at / 8);
    const scale = 1 + pop * 0.9;
    const base = kind === 'fight' || kind === 'winner' ? 30 : kind === 'ko' ? 36 : kind === 'round' ? 18 : 16;
    const size = Math.min(base, room / text.length);
    const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
    if (kind === 'ko') {
      g.addColorStop(0, '#fecaca');
      g.addColorStop(0.5, '#ef4444');
      g.addColorStop(1, '#7f1d1d');
    } else if (kind === 'round') {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#a1a1aa');
    } else {
      g.addColorStop(0, '#fef9c3');
      g.addColorStop(0.5, '#facc15');
      g.addColorStop(1, '#ea580c');
    }
    // K.O. shakes a little
    const jitter = kind === 'ko' && at < 20 ? (Math.random() - 0.5) * 3 : 0;
    ctx.save();
    ctx.globalAlpha = 1 - pop * 0.7;
    ctx.translate(cx + jitter, cy + jitter);
    ctx.scale(scale, scale);
    drawText(ctx, text, 0, 0, { size, color: g, outline: '#111' });
    ctx.restore();
  }
}

const WIN_TILT = 0.1;
/** half the winner's width on screen, as a fraction of their sprite height (arms and cape included) */
const WIN_BODY = 0.3;
/** gap between the winner's body and the banner text, and how far the plate's end tucks behind them */
const WIN_GAP = 6;
const WIN_TUCK = 18;

/** Overshoots a little past 1 and settles back (the quote plate sliding in). */
function easeOutBack(k: number): number {
  const c = 1.7;
  return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2;
}

/** A shine sweeping across a plate: a slanted white strip, clipped to the plate's path (current path). */
function plateShine(ctx: CanvasRenderingContext2D, w: number, h: number, at: number): void {
  const pass = ((at % 150) / 40) * (w + 40) - w / 2 - 20;
  if (pass > w / 2 + 20) return;
  ctx.save();
  ctx.clip();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(pass, -h);
  ctx.lineTo(pass + 10, -h);
  ctx.lineTo(pass - 4, h);
  ctx.lineTo(pass - 14, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Thickness of the black outline around the life bars and the special meter. */
const BAR_OUTLINE = 1;

/** How far the life bars' and the special meter's black shadows are turned (radians; mirrored on the right). */
const BAR_TILT = (1.5 * Math.PI) / 180;

/** The slanted shape slantPath traces, `g` bigger on every side (its slanted ends stay parallel). */
function grownSlant(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  skew: number,
  g: number,
): void {
  slantPath(ctx, x - g, y - g, w + 2 * g, h + 2 * g, (skew * (h + 2 * g)) / h);
}

/**
 * A black outline BAR_OUTLINE thick all around the shape `path` traces, following it exactly (the
 * inner half of the stroke is covered by the bar drawn on top).
 */
function trueOutline(ctx: CanvasRenderingContext2D, path: () => void): void {
  ctx.save();
  path();
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = BAR_OUTLINE * 2;
  ctx.stroke();
  ctx.restore();
}

/** A black copy of the shape `path` traces, turned `tilt` around (cx, cy): a sleek shadow peeking out at the ends. */
function tiltedShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  left: boolean,
  path: () => void,
  tilt = BAR_TILT,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(left ? tilt : -tilt);
  ctx.translate(-cx, -cy);
  path();
  ctx.fillStyle = '#000';
  ctx.fill();
  ctx.restore();
}

const perspectiveCache = new Map<string, HTMLCanvasElement>();

/**
 * Clock digits (heavy serif, wine shadow) centered at (cx, cy), narrower at the top than at the bottom
 * like a plate tilted back: drawn once at CLOCK_TEXT_RES, then copied a row at a time, each row
 * a little wider than the one above.
 */
function drawPerspectiveText(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, color: string): void {
  const k = CLOCK_TEXT_RES;
  const font = `${18 * k}px ${SLAB}`;
  const key = `${text}|${color}`;
  let c = perspectiveCache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    const g0 = c.getContext('2d')!;
    g0.font = font;
    c.width = Math.ceil(g0.measureText(text).width + 6 * k);
    c.height = 26 * k;
    const g = c.getContext('2d')!;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = PALETTE.wine;
    g.fillText(text, c.width / 2 + 1.2 * k, c.height / 2 + 1.6 * k);
    g.fillStyle = color;
    g.fillText(text, c.width / 2, c.height / 2);
    // a fallback font isn't worth keeping: draw it again once the real one has loaded
    if (document.fonts.check(font)) perspectiveCache.set(key, c);
  }
  // rows get taller with their width too (the top recedes), keeping the same total height
  const scale = (r: number) => CLOCK_TEXT_TOP + ((CLOCK_TEXT_BOTTOM - CLOCK_TEXT_TOP) * r) / c.height;
  const mean = (CLOCK_TEXT_TOP + CLOCK_TEXT_BOTTOM) / 2;
  let y = cy - c.height / k / 2;
  for (let r = 0; r < c.height; r++) {
    const s = scale(r);
    const w = (c.width / k) * s;
    const h = s / mean / k;
    // a hair taller than the row, so no seams show between rows
    ctx.drawImage(c, 0, r, c.width, 1, cx - w / 2, y, w, h + 0.05);
    y += h;
  }
}

/** How far the round diamonds' black shadows are turned (more than the bars: a small shape hardly shows a small turn). */
const DIAMOND_TILT = (10 * Math.PI) / 180;

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, on: boolean, left: boolean): void {
  const path = (r: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
  };
  ctx.save();
  // black shadow like the life bars': the diamond 1.5px bigger on every side (its corners sit √2
  // times farther out), turned a little behind it
  tiltedShadow(ctx, x, y, left, () => path(r + 1.5 * Math.SQRT2), DIAMOND_TILT);
  path(r);
  ctx.fillStyle = on ? '#facc15' : 'rgba(0,0,0,0.7)';
  // BAIXA quality: no glow (a blurred shadow per diamond, every frame)
  if (on && !view.lite) {
    ctx.shadowColor = '#facc15';
    ctx.shadowBlur = 6;
  }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = on ? '#fff7d6' : '#fff';
  ctx.lineWidth = 0.75;
  ctx.stroke();
  ctx.restore();
}

/**
 * Blurred copy of a canvas (radius in canvas pixels). Uses the canvas filter;
 * without it (old browsers), shrinks and scales back up, which gives a similar blur.
 */
function blurred(src: HTMLCanvasElement, radius: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const g = out.getContext('2d')!;
  // dark background: the blurred edge darkens instead of going transparent
  g.fillStyle = '#000';
  g.fillRect(0, 0, out.width, out.height);
  // Safari only has the canvas filter from version 18 on
  if (typeof (g as { filter?: unknown }).filter === 'string') {
    g.filter = `blur(${radius}px)`;
    g.drawImage(src, 0, 0);
    g.filter = 'none';
    return out;
  }
  const k = Math.max(1, radius * 1.5);
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(src.width / k));
  small.height = Math.max(1, Math.round(src.height / k));
  const sg = small.getContext('2d')!;
  sg.imageSmoothingEnabled = true;
  sg.drawImage(src, 0, 0, small.width, small.height);
  g.imageSmoothingEnabled = true;
  g.drawImage(small, 0, 0, out.width, out.height);
  return out;
}

/** The color of the special the fighter is doing (projectile, uppercut or spinning rush). */
function specialColor(f: Fighter): string {
  if (f.specialKind === 'rising') return f.def.rising.color;
  if (f.specialKind === 'rush') return f.def.rush.color;
  return f.def.special.color;
}
