// The fight screen: runs the match, turns its events into sound and effects, and draws it all.
// The HUD, the pause menu, the banners, the victory backdrop and the trails live in ./fight/.
import { CpuControls, SpecialSpammer, type TrainingCpu } from '../core/ai.ts';
import { FLOOR, H, MAX, W } from '../core/config.ts';
import type { Fighter } from '../core/fighter.ts';
import type { ShoutMoment } from '../core/shouts.ts';
import type { Pose, SoundKey } from '../core/types.ts';
import { Match, type MatchEvent } from '../core/match.ts';
import { FightStats } from '../core/stats.ts';
import {
  DEFAULT_SETUP,
  cpuLevel,
  cpuSides,
  refillMeter,
  roundTime,
  roundsToWin,
  startMeter,
  withLife,
  type MatchSetup,
} from '../core/setup.ts';
import type { LoadedFighter, LoadedStage } from '../content/loader.ts';
import { pauseMusic, placeFighter, playMusic, playSfx, stopMusic } from '../engine/audio.ts';
import { silenceAnnouncer } from '../engine/announcer.ts';
import {
  blip,
  cancelHit,
  clang,
  comboImpact,
  cue,
  energy,
  guard,
  knockout,
  parryRing,
  playFrom,
  punch,
  subDrop,
  swing,
} from '../engine/sfx.ts';
import { spawnRipple } from '../engine/ripple.ts';
import { hasSpinFrames, sheetFrame, shownPose } from '../core/animation.ts';
import { drawFighterShadow, drawFighterSprite, drawProjectile, drawSpecialFx, type Rim } from '../engine/render.ts';
import { sideRoom, view } from '../engine/view.ts';
import { cameraFor, drawStage, stageGlowAt, stageLightAt, stageRimAt } from '../engine/stage.ts';
import { altColorsNow } from '../engine/palette.ts';
import { prepareSheet } from '../engine/sheets.ts';
import { CLOUD_TONES, Effects } from '../engine/fx.ts';
import { lightFromPowers, litColor, mixRGB, toRGB, type PowerLight, type SideLight } from '../core/light.ts';
import type { Game, Scene } from './scene.ts';
import { Banners, announcement, type BannerView } from './fight/banners.ts';
import { CUT_IN, drawSuperCutIn, inSuperFreeze, type CutIn } from './fight/cut-in.ts';
import { GhostTrails } from './fight/ghosts.ts';
import { Hud, MONSTER_COMBO } from './fight/hud.ts';
import { PauseMenu } from './fight/pause.ts';
import { Rehearsal } from './fight/rehearsal.ts';
import { lastSpinHit, specialColor, specialFx } from './fight/specials.ts';
import { drawBoxes, keepTraining, trainingSettings } from './fight/training.ts';
import {
  VICTORY_EASE,
  VICTORY_FOCUS,
  VICTORY_HUD_FADE,
  VictoryBackdrop,
  applyZoom,
  victoryZoom,
  type VictoryZoom,
} from './fight/victory.ts';
import { FightShouts } from './fight/shouts.ts';
import { FightVoice } from './fight/voice.ts';

/** Hit strength from 0 (light) to 1 (heavy), from the damage, so the sound matches. */
const power = (damage: number) => Math.max(0, Math.min(1, (damage - 4) / 10));

/** The attack's button strength, from the end of its name ("lp", "cmk", "jhp"). */
const strength = (move: string): ShoutMoment =>
  move.at(-2) === 'h' ? 'heavy' : move.at(-2) === 'm' ? 'medium' : 'light';

/** Knockout slow motion: screen frames it lasts, how long it holds at slowest, and the minimum speed. */
const SLOWMO_FRAMES = 120;
const SLOWMO_HOLD = 70;
const SLOWMO_RATE = 0.25;

/** How far (game pixels) a shot in flight and a special's column or whirlwind light the fighters' edges. */
const SHOT_LIGHT = 110;
const SPECIAL_LIGHT = 90;
/** A rim that changes nothing (overlay with mid gray): the base for a power's light where the stage has no rim. */
const NO_RIM = 'rgb(128,128,128)';
const HIT_COLORS = ['#facc15', '#f97316', '#fff7d6'];
const BLOCK_COLORS = ['#38bdf8', '#e0f2fe'];
const PARRY_COLORS = ['#ffffff', '#a5f3fc', '#e0f2fe'];
/** Frames the parrying fighter glows (halo and a brighter body). */
const PARRY_GLOW = 14;
/** Frames into the round before the fighters' intro animation starts (the screen transition covers the first 15). */
const INTRO_DELAY = 30;
/** The spinning rush whoosh: volume, and how long it rings past the end of the spin (s). */
const SPIN_VOL = 0.5;
const SPIN_TAIL = 0.2;
/** The spin's hits sound like blows of this much damage (its last hit, the heavier one). */
const SPIN_HIT_DAMAGE = 9;
const SPIN_LAST_DAMAGE = 16;
const JUMP_VOL = 0.3;
// warm dust, leaning toward the wood color: blends into the floor instead of looking like a glitch
const DUST_COLORS = ['#d8b48a', '#b88c64', '#ecd2b0'];
/** Color steps of the light read for dust, so nearby puffs share their cached sprites. */
const DUST_LIGHT_STEP = 8;
/** Frames the stage stays dark when a special comes out. */
const SPECIAL_DIM = 26;
/** How dark the stage gets: a normal special, and a MAX one (dark through the whole freeze). */
const DIM_ALPHA = 0.5;
const SUPER_DIM_ALPHA = 0.72;

/** The camera rises at most this much (game pixels) following a jump. */
const CAM_Y_MAX = 32;
/** Space the camera leaves between the jumper's head and the top of the screen. */
const CAM_Y_ROOM = 4;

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
  private readonly hud: Hud;
  private readonly ghosts = new GhostTrails();
  private readonly banners = new Banners();
  private readonly voice: FightVoice;
  /** each side's teacher shouting (attacks, hits taken, the K.O.) */
  private readonly shouts = [new FightShouts(0), new FightShouts(1)] as const;
  /** what each side did, for the end screen */
  private readonly stats = new FightStats();
  private readonly backdrop = new VictoryBackdrop();
  /** this frame's light sources from the powers (see gatherPowerLights) */
  private powerLights: PowerLight[] = [];
  /** zoom punch toward a heavy hit (k: strength, fading), in stage coordinates */
  private punchZoom = { k: 0, x: 0, y: 0 };
  /** the moves played out of sight during the first intro, so the fight doesn't hitch on their first use */
  private rehearsal: Rehearsal | null = null;
  /** sideways recoil of the screen, along the hit (flips sign and shrinks every frame, like a spring) */
  private kick = 0;
  /** impact frames left: the screen shows inverted, like in anime (K.O.) */
  private invert = 0;
  /** full-screen white flash (LUTEM!, K.O.) */
  private flash = 0;
  /** consecutive hits per side (without the other recovering) */
  private combo: [number, number] = [0, 0];
  private shake = 0;
  /** frames each side keeps glowing after a parry */
  private parryGlow: [number, number] = [0, 0];
  /** stage darkened when a special comes out (1 = start, fades to 0) */
  private dim = 0;
  /** the MAX special that just came out, its art across the screen */
  private superCut: CutIn = { side: 0, color: '#fff', life: 0 };
  /** how each fighter was in the previous frame (to kick up dust on jump, landing...) */
  private before: { state: string; air: boolean; bounces: number; rushing: boolean }[] = [];
  private t = 0;
  /** slow-motion frames left (knockout) */
  private slowmo = 0;
  /** 0 → 1: entry of the zoom and victory background at the end of the fight */
  private victory = 0;
  /** side of the screen where the winner sits at the end of the fight (-1 left, 1 right); the banner goes to the other */
  private victorySide = 0;
  /** fraction of a fight frame accumulated during slow motion */
  private slowAcc = 0;
  /** how far the camera has moved right, in game pixels */
  private camX = 0;
  /** how far the camera has risen (pixels): on a high jump, so the head stays on screen */
  private camY = 0;
  /** the picture's width the camera was placed for (it changes with the window and TELA LARGA) */
  private camW = view.w;
  /** pause menu open (the fight is frozen), or null */
  private pause: PauseMenu | null = null;
  /** already chose to leave the fight (waiting for the transition) */
  private leaving = false;

  /** rounds and CPU level picked after the stage (RECOMEÇAR keeps them) */
  private readonly setup: MatchSetup;

  constructor(game: Game, defs: [LoadedFighter, LoadedFighter], stage: LoadedStage, setup = DEFAULT_SETUP) {
    this.game = game;
    this.training = game.mode === 'training';
    // training has its own rules (no clock, life refilled): the match options don't apply
    this.setup = this.training ? DEFAULT_SETUP : setup;
    this.picked = defs;
    // mirror match: player 2 in the second color (sprites, portrait and the MAX cut-in art)
    const colored: [LoadedFighter, LoadedFighter] = defs[0].id === defs[1].id ? [defs[0], altColorsNow(defs[1])] : defs;
    // each side's life (VIDA), as a share of the teacher's own
    this.defs = [withLife(colored[0], this.setup.life[0]), withLife(colored[1], this.setup.life[1])];
    // already made while loading, unless the resolution changed since then or it's a second color
    for (const f of this.defs) if (f.sheet && f.sheetImage) void prepareSheet(f.sheetImage, f.sheet, f.spriteHeight);
    this.stage = stage;
    const level = cpuLevel(this.setup.cpu);
    const sides = cpuSides(game.mode, this.setup.control);
    this.cpus = [sides[0] ? new CpuControls({ level }) : null, sides[1] ? new CpuControls({ level }) : null];
    const players = game.input.players;
    const controls = ([0, 1] as const).map(i => this.cpus[i] ?? players[this.playerOf(i) ?? 0]);
    this.match = new Match(this.defs, [controls[0], controls[1]], {
      width: stage.width,
      // always W, however wide the picture is (view.w): the same distances on every screen
      screen: W,
      roundsToWin: roundsToWin(this.setup.rounds),
      roundTime: roundTime(this.setup.time),
    });
    for (const f of this.match.fighters) f.meter = startMeter(this.setup.meter);
    this.camX = this.cameraTarget();
    this.hud = new Hud([this.defs[0].stats.hp, this.defs[1].stats.hp]);
    // BAIXA quality: a slow computer has no time to spare during the intro
    if (!view.lite) this.rehearsal = new Rehearsal(this.defs, HIT_COLORS, game.content.game.pixelArt);
    this.voice = new FightVoice(game.content.announcer, () => (this.flash = 0.5));
    playMusic(stage.musicAudio);
  }

  /** Paused or at the end of the fight: the gamepad uses the menu layout (A confirms, B goes back). */
  get inMenu(): boolean {
    return this.paused || this.match.phase === 'end';
  }

  private get paused(): boolean {
    return this.pause !== null;
  }

  /**
   * The player (0 = 1P, 1 = 2P) on this side, or null for the CPU. Alone, player 1 is whichever side
   * isn't the CPU's (CPU × 1P puts them on the right).
   */
  private playerOf(side: 0 | 1): number | null {
    if (this.cpus[side]) return null;
    return this.game.mode === 'versus' ? side : 0;
  }

  /** Each side's tag in the HUD: 1P, 2P, CPU, or TREINO for the training CPU. */
  private tags(): [string, string] {
    const tag = (side: 0 | 1) => {
      const player = this.playerOf(side);
      return player === null ? (this.training ? 'TREINO' : 'CPU') : `${player + 1}P`;
    };
    return [tag(0), tag(1)];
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
    return cameraFor(this.stage, (a.x + b.x) / 2, view.w);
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
    if (this.pause) {
      if (!this.leaving) this.pause.update();
      return;
    }
    const m = this.match;
    const input = this.game.input;
    if (m.phase !== 'end' && !this.leaving && (input.anyPressed('start') || input.keyPressed('Escape'))) {
      const by = input.players[1].pressed('start') && !input.players[0].pressed('start') ? 1 : 0;
      return this.openPause(by);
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
    this.voice.speak(m, announcement(m, this.slowmo > 0), m.matchWinner ? this.loaded(m.matchWinner).id : undefined);
    this.voice.countdown(m);
    // follows with a little lag, so it doesn't jerk
    this.camX += (this.cameraTarget() - this.camX) * 0.15;
    if (Math.abs(this.cameraTarget() - this.camX) < 0.05) this.camX = this.cameraTarget();
    this.camY += (this.cameraTargetY() - this.camY) * 0.2;
    // the voices and effects come from where the fighters are on the screen
    for (const f of m.fighters) placeFighter(f.side, ((f.x - this.camX) / view.w) * 2 - 1, f.y / H);
    if (m.phase === 'end' && m.matchWinner) {
      // decide once: the winner stays on the side they were already on relative to the other, unless they're next
      // to the opposite wall (the other one lying behind them): then on that wall's side, or they'd cross the screen
      if (!this.victorySide) {
        const other = m.fighters.find(f => f !== m.matchWinner);
        this.victorySide = other && m.matchWinner.x > other.x ? 1 : -1;
        const end = victoryZoom(m.matchWinner, this.cameraTarget(), 1, this.victorySide);
        if (end) this.victorySide = end.ax - end.slide < view.w / 2 ? -1 : 1;
      }
      this.victory += (1 - this.victory) * VICTORY_EASE;
    }

    this.hud.update(m.fighters);
    m.fighters.forEach((f, i) => {
      // the combo ends when the one being hit recovers
      if (f.state !== 'hit' && f.state !== 'knockdown') this.combo[1 - i] = 0;
    });
    this.parryGlow = this.parryGlow.map(v => Math.max(0, v - 1)) as [number, number];

    if (m.phase === 'end' && m.phaseT > 40 && input.anyInput()) {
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
      const s = trainingSettings;
      if (this.spammerMode !== s.cpu) {
        this.spammerMode = s.cpu;
        const spams = s.cpu === 'specials' || s.cpu === 'max';
        this.spammer = spams ? new SpecialSpammer(s.cpu === 'max') : null;
      }
      dummy.level = cpuLevel(s.level);
      if (s.cpu === 'normal') dummy.think(m.fighters[1], m.fighters[0], m);
      else dummy.set(this.spammer ? this.spammer.buttons(m.fighters[1], m) : {});
      keepTraining(m);
    } else this.cpus.forEach((cpu, i) => cpu?.think(m.fighters[i], m.fighters[1 - i], m));
    const events = m.step();
    for (const e of events) this.onEvent(e);
    this.stats.add(events, m.fighters);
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

  /** START or Esc: the fight freezes under the pause menu (`by`: who pressed it). */
  private openPause(by: 0 | 1): void {
    this.pause = new PauseMenu(this.game, this.training, this.defs, by, {
      resume: () => this.resume(),
      leave: to => this.leave(to),
    });
    pauseMusic(true, true);
    // the announcer is cut a moment later, so its voice also rings into the pause reverb
    setTimeout(silenceAnnouncer, 120);
    blip();
  }

  private resume(): void {
    this.pause = null;
    pauseMusic(false, true);
    cancelHit();
  }

  /** RECOMEÇAR fights again with the same picks and rules; SAIR goes to the title. */
  private leave(to: 'restart' | 'title'): void {
    this.leaving = true;
    stopMusic();
    silenceAnnouncer();
    if (to === 'restart') this.game.goFight(this.picked, this.stage, this.setup);
    else this.game.goTitle();
  }

  private onEvent(e: MatchEvent): void {
    switch (e.type) {
      case 'round':
        this.hud.newRound([this.defs[0].stats.hp, this.defs[1].stats.hp]);
        this.combo = [0, 0];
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
        this.hud.meterFull(e.fighter.side);
        break;
      case 'attack':
        this.sound(e.fighter, 'attack', () => swing(power(e.fighter.attack?.damage ?? 8)));
        this.shout(e.fighter, strength(e.fighter.attackName), e.fighter.attack?.damage, e.fighter.attack?.startup);
        break;
      case 'special': {
        const f = e.fighter;
        this.sound(f, 'special', energy);
        // (a MAX shot already shouted when the fight froze)
        if (!f.maxSpecial) this.shout(f, f.specialKind);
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
        this.sound(f, this.loaded(f).audio.super ? 'super' : 'special', energy);
        this.shout(f, f.specialKind, 0, 0, true);
        subDrop();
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
        this.hud.shakeSide(e.target.side, Math.min(7, 2 + e.damage * 0.35));
        const heavy = e.damage >= 10;
        this.rumble(e.target.side, heavy ? 0.7 : 0.35, heavy ? 160 : 90);
        this.shake = Math.max(this.shake, heavy ? 6 : 3);
        // the spinning rush hits harder than its damage per hit says, its last hit most of all
        const by = this.match.fighters[1 - e.target.side];
        const spin = by.rushing && !heavy ? (lastSpinHit(by) ? 'last' : 'hit') : null;
        // was already being hit: it's a combo
        const attacker = (1 - e.target.side) as 0 | 1;
        this.combo[attacker] =
          this.combo[attacker] > 0 && ['hit', 'knockdown'].includes(e.target.state) ? this.combo[attacker] + 1 : 1;
        const n = this.combo[attacker];
        if (spin) this.spinHitEffects(by, e.target, x, y, spin === 'last');
        else this.hitEffects(x, y, heavy, n, this.awayFromAttacker(e.target));
        const force = spin === 'last' ? SPIN_LAST_DAMAGE : spin ? SPIN_HIT_DAMAGE : e.damage;
        this.sound(e.target, 'hit', () => punch(power(force)));
        // (the blow that knocks out gets the K.O. shout instead)
        if (e.target.hp > 0) this.shout(e.target, 'hit', force);
        // combo counter on the attacker's corner, like in modern games
        // it shakes with each hit, harder on the heavy ones and on a COMBO MONSTRO
        const shake = n % MONSTER_COMBO === 0 ? 7 : heavy ? 4.5 : 3;
        if (n >= 2) this.hud.showCombo(attacker, n, shake);
        // COMBO MONSTRO!: the announcer is amazed, again every MONSTER_COMBO hits (5, 10, 15...)
        if (n % MONSTER_COMBO === 0) {
          this.voice.monsterShout();
          // a short cinematic impact under the hit
          comboImpact();
        }
        break;
      }
      case 'block':
        this.hud.shakeSide(e.target.side, 1.2);
        playFrom(e.target.side, guard);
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
        this.hud.shakeSide(e.target.side, 2);
        this.parryGlow[e.target.side] = PARRY_GLOW;
        playFrom(e.target.side, parryRing);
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
        playFrom(e.target.side, () => punch(0.25, 0.5));
        const y = this.floorY(e.target) - e.target.def.height * 0.6;
        this.fx.flare(e.target.x, y, '#fb923c', 36);
        this.fx.hitSpark(e.target.x, y, 56);
        this.fx.sparks(e.target.x, y, HIT_COLORS, 12, 2.6);
        break;
      }
      case 'punish': {
        // caught recovering: the attacker's corner says so, with a short flash
        this.hud.showPunish(1 - e.target.side);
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
        this.sound(e.target, 'ko', knockout);
        this.shout(e.target, 'ko');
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
        this.sound(e.fighter, 'win');
        break;
      case 'roundOver':
        break;
    }
  }

  /** The teacher's own `key` sound, or the shared `effect`, from where the fighter stands. `len`: cut after this many s. */
  private sound(f: Fighter, key: SoundKey, effect?: () => void, len?: number): void {
    playSfx(this.loaded(f).audio, key, effect && (() => playFrom(f.side, effect)), { side: f.side, len });
  }

  private shout(f: Fighter, moment: ShoutMoment, damage = 0, startup = 0, max = false): void {
    this.shouts[f.side].shout(this.loaded(f).audio, moment, damage, this.t, startup, max);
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

  /**
   * A hit of the spinning rush: a slash in the special's color over the hit spark, with a shake and a
   * small zoom punch. The last one goes all out: the heavy spark, a burst in the
   * teacher's style, focus lines, a flash. The MAX one hits many times: each in-between hit is smaller.
   */
  private spinHitEffects(by: Fighter, target: Fighter, x: number, y: number, last: boolean): void {
    const dir = this.awayFromAttacker(target);
    const color = specialColor(by);
    const max = by.maxSpecial;
    this.fx.flare(x, y, color, last ? 84 : max ? 44 : 56, last ? 12 : 8);
    this.fx.hitSpark(x, y, last ? 112 : max ? 72 : 88, dir, last);
    this.fx.slash(x, y, color, last ? 150 : max ? 90 : 116, dir, last ? 14 : 11);
    this.fx.sparks(x, y, [color, '#ffffff'], last ? 24 : max ? 7 : 12, last ? 4.2 : 3.2, dir);
    this.kick = dir * (last ? 6 : max ? 2 : 3.5);
    this.shake = Math.max(this.shake, last ? 9 : max ? 3.5 : 5);
    this.punchZoom = { k: last ? 1.5 : max ? 0.35 : 0.6, x, y };
    this.dust(target.x, last ? 14 : 4, dir, last ? 1.5 : 1);
    if (!last) return;
    this.fx.burst(x, y, color, max ? 150 : 115, dir, max, by.def.vfx);
    this.fx.embers(x, y, color, 10, 18);
    this.fx.focusLines(x, y, '#ffffff', 12);
    this.cloud('ground', target.x, 70, 0, 24);
    this.flash = Math.max(this.flash, max ? 0.4 : 0.25);
    this.rumble(target.side, 0.8, 200);
    this.rumble(by.side, 0.4, 120);
  }

  /** Zoom punch: a quick push toward the hit point (screen coordinates, so after the camera offset is known). */
  private applyPunch(ctx: CanvasRenderingContext2D, cam: number): void {
    const p = this.punchZoom;
    if (p.k <= 0) return;
    const z = 1 + 0.045 * p.k;
    view.hitZoom = z; // the fighters keep their sheet copies through it
    ctx.translate(p.x - cam, p.y);
    ctx.scale(z, z);
    ctx.translate(cam - p.x, -p.y);
  }

  /**
   * Where a hit's effects go (stage x, screen y). For a punch or kick: the attacker's fist or foot
   * as drawn in the sheet (the attack box is a rough area, the sparks have to sit on the limb),
   * but not past the middle of the target. Otherwise (throws, specials, shots, no sheet): the
   * match's point, `x` and `height` above the floor. The spinning rush: as high as the drawn leg or
   * weapon that hits.
   */
  private hitPoint(target: Fighter, x: number, height: number): { x: number; y: number } {
    const fallback = { x, y: FLOOR - height };
    const a = this.match.fighters[1 - target.side];
    const lf = this.loaded(a);
    if (a.rushing && lf.spin) return { x, y: this.floorY(a) - lf.spin.front.up };
    const { t, progress } = a.animTime;
    const tip = a.state === 'attack' && lf.sheet ? lf.tips[sheetFrame(lf.sheet, a.pose, t, progress).frame] : undefined;
    if (!tip) return fallback;
    const facing = this.shownFacing(a);
    const reach = a.x + facing * tip.ahead;
    return { x: facing > 0 ? Math.min(reach, target.x) : Math.max(reach, target.x), y: this.floorY(a) - tip.up };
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
      const was = this.before[i] ?? { state: f.state, air: f.airborne, bounces: f.bounces, rushing: f.rushing };
      // a knocked-out body bouncing back up kicks no dust: the landing just before did
      if (!was.air && f.airborne && f.state !== 'ko') {
        // only a jump of their own, not being launched or an uppercut
        if (f.state === 'jump') playFrom(f.side, () => cue('jump', JUMP_VOL));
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
        this.dust(f.x, 10, behind, 1.1);
        this.cloud('dash', f.x, 56, behind, 20);
      }
      // and keeps scuffing the floor behind it while it slides
      if (f.state === 'dash' && !f.airborne && this.t % 3 === 0)
        this.dust(f.x, 2, (-f.facing * f.dashDir) as -1 | 1, 0.8);
      // the spin whooshes round as it starts advancing, cut to its length (the MAX one spins longer)
      if (f.rushing && !was.rushing) {
        const len = f.rushDuration / 60 + SPIN_TAIL;
        this.sound(f, 'rush', () => cue('spin', SPIN_VOL, 0, len), len);
        // it takes off with a gust: dust blown out to both sides and a kick to the screen
        this.dust(f.x, 14, 0, 1.4);
        this.cloud('ground', f.x, f.maxSpecial ? 100 : 76, 0, 24);
        this.cloud('dash', f.x, 64, -f.facing as -1 | 1, 20);
        this.shake = Math.max(this.shake, f.maxSpecial ? 5 : 3);
        this.rumble(f.side, 0.3, 100);
      }
      // the spin kicks up dust behind; the sweep, where the foot scrapes the floor
      if (f.rushing && this.t % 3 === 0) this.dust(f.x - f.facing * 10, 3, -f.facing as -1 | 1, 1.2);
      if (f.state === 'attack' && f.attackName === 'chk' && f.attack && f.t === f.attack.startup + 1) {
        this.dust(f.x + f.facing * f.attack.reach * 0.8, 10, f.facing, 1.2);
        this.cloud('dash', f.x + f.facing * f.attack.reach * 0.6, 48, f.facing, 18);
      }
      this.before[i] = { state: f.state, air: f.airborne, bounces: f.bounces, rushing: f.rushing };
      this.ghosts.record(f, this.floorY(f), this.shownFacing(f));
    });
  }

  // ---------- drawing ----------

  draw(ctx: CanvasRenderingContext2D): void {
    if (this.pause) this.pause.draw(ctx, g => this.drawFight(g));
    else this.drawFight(ctx);
  }

  /** The end-of-fight zoom as it is now, with the camera at `cam` (whole pixels). */
  private victoryZoom(cam: number): VictoryZoom | null {
    return victoryZoom(this.match.matchWinner, cam, this.victory, this.victorySide);
  }

  private drawFight(ctx: CanvasRenderingContext2D): void {
    const m = this.match;
    // the picture got wider or narrower (maybe while paused): straight to the new spot
    if (this.camW !== view.w) {
      this.camW = view.w;
      this.camX = this.cameraTarget();
    }
    const pixelArt = this.game.content.game.pixelArt;
    // the HUD is drawn in plain screen coordinates, without shake, camera or zoom
    const base = ctx.getTransform();
    // under the stage, which covers it
    if (this.rehearsal && !this.paused && (m.phase !== 'intro' || !this.rehearsal.step(ctx))) this.rehearsal = null;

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
      ctx.fillRect(-20, -20, view.w + 40, camY + 21);
      ctx.translate(0, camY);
    }
    // whatever stays fixed on screen (banner, victory bokeh) is left out of the zoom
    const screen = ctx.getTransform();
    const zoom = this.victoryZoom(cam);
    if (zoom) applyZoom(ctx, zoom);
    this.applyPunch(ctx, cam);
    drawStage(ctx, this.stage, this.t, cam, false, view.w);
    if (this.dim > 0) {
      ctx.fillStyle = `rgba(6, 4, 16, ${Math.min(SUPER_DIM_ALPHA, DIM_ALPHA * this.dim)})`;
      ctx.fillRect(-20, -20, view.w + 40, H + 40);
    }
    ctx.save();
    ctx.setTransform(screen);
    const winner = m.matchWinner;
    if (zoom) this.backdrop.draw(ctx, zoom, this.t, x => stageGlowAt(this.stage, x));
    const cut = this.superCut;
    drawSuperCutIn(ctx, cut, this.defs[cut.side], m.fighters[cut.side], cam);
    // the HUD goes right over the stage: the fighters (standing, jumping or in the victory zoom),
    // the banners and the effects all pass in front of the life bars and portraits
    const drawHud = (alpha = 1) => {
      ctx.setTransform(base);
      ctx.translate(sideRoom(), 0);
      const hud = { match: m, defs: this.defs, stage: this.stage, t: this.t, pixelArt, tags: this.tags() };
      this.hud.draw(ctx, hud, alpha);
    };
    const ending = this.victory > 0.001;
    if (!ending) drawHud();
    ctx.restore();
    // from here on, everything in stage coordinates (the camera offsets)
    ctx.save();
    ctx.translate((zoom ? zoom.slide / zoom.z : 0) - cam, 0);

    // shadows (shrink when the fighter jumps), starting at the soles on the floor
    for (const f of m.fighters) {
      drawFighterShadow(ctx, this.loaded(f), this.introPose(f), f.x, FLOOR, this.shownFacing(f), {
        ...this.poseTiming(f),
        air: f.y,
      });
    }

    this.gatherPowerLights();
    // whoever got knocked out goes behind the banner; whoever is standing, in front. At the end of the
    // fight both pass in front of it (the loser under the bars with the numbers, the winner over them)
    const down = (f: Fighter) => f.state === 'ko';
    const drawDown = () => m.fighters.filter(down).forEach(f => this.drawFighter(ctx, f, pixelArt));
    if (!ending) drawDown();
    // end of the fight: the stage dims (the loser too, in ambientFor), so the eye goes to
    // the winner and the banner, drawn next. The HUD comes after the dimming: it turns see-through instead
    if (ending) {
      ctx.save();
      ctx.setTransform(base);
      ctx.fillStyle = `rgba(4, 3, 10, ${VICTORY_FOCUS * this.victory})`;
      ctx.fillRect(0, 0, view.w, H);
      drawHud(1 - VICTORY_HUD_FADE * this.victory);
      ctx.restore();
    }

    // the banners stay in their usual screen spot (they only shake along)
    ctx.save();
    ctx.setTransform(screen);
    const shown = announcement(m, this.slowmo > 0);
    this.banners.tick(shown);
    ctx.translate(0, -camY);
    const banner: BannerView = {
      match: m,
      zoom,
      endZoom: () => victoryZoom(winner, cam, 1, this.victorySide),
      camY,
      stats: this.stats.sides,
      winnerHeight: winner ? this.loaded(winner).spriteHeight : 0,
    };
    this.banners.draw(ctx, shown, banner);
    ctx.restore();

    if (ending) {
      drawDown();
      ctx.save();
      ctx.setTransform(screen);
      ctx.translate(0, -camY);
      this.banners.drawStats(ctx, shown, banner);
      ctx.restore();
    }
    // whoever is attacking is drawn in front
    const front = (f: Fighter) => Number(f.state === 'attack' || f.state === 'throw');
    const order = m.fighters.filter(f => !down(f)).sort((a, b) => front(a) - front(b));
    for (const f of order) this.ghosts.draw(ctx, f, this.loaded(f), pixelArt);
    for (const f of order) this.drawFighter(ctx, f, pixelArt);

    for (const p of m.projectiles) drawProjectile(ctx, p, this.loaded(p.owner), FLOOR - p.y);
    this.fx.draw(ctx);
    if (this.training && trainingSettings.boxes) drawBoxes(ctx, m);
    ctx.restore();
    ctx.restore();
    view.hitZoom = 1;

    this.hud.drawCombos(ctx, this.paused);
    this.hud.drawPunish(ctx);
    if (this.invert > 0 && !this.paused) {
      // impact frame: one full-screen 'difference' fill inverts everything
      ctx.save();
      ctx.globalCompositeOperation = 'difference';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, view.w, H);
      ctx.restore();
    }
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${this.flash * 0.6})`;
      ctx.fillRect(0, 0, view.w, H);
    }
  }

  /**
   * Just parried and still standing or crouching free: drawn in the guard pose (only the drawing; the
   * fighter can already act, and any attack, jump or special shows at once).
   */
  private parryGuard(f: Fighter): boolean {
    const free = f.state === 'idle' || f.state === 'walk' || f.state === 'crouch';
    return this.parryGlow[f.side] > 0 && free && !f.airborne;
  }

  /** Where in the animation the fighter is (the same for the sprite and the shadow). */
  private poseTiming(f: Fighter): { t: number; progress: number } {
    // the intro holds its first frame until the screen transition is out of the way, then plays
    if (this.introPose(f) === 'intro') return { t: Math.max(0, this.match.phaseT - INTRO_DELAY), progress: 1 };
    // the same timing the hit boxes are picked with, so what's drawn is what gets hit
    return f.animTime;
  }

  /** The fighter's pose, or its intro while the round is announced (if the sheet draws one). */
  private introPose(f: Fighter): Pose {
    const frames = this.loaded(f).sheet?.frames;
    return shownPose(f.pose, this.match.phase === 'intro', p => frames?.[p] !== undefined);
  }

  private drawFighter(ctx: CanvasRenderingContext2D, f: Fighter, pixelArt: boolean): void {
    const fx = specialFx(f, this.loaded(f).spin);
    // whoever just got hit shakes during the hitstop
    const jitter = this.match.hitstop > 0 && f.flash > 0 ? (this.t % 2 ? 2 : -2) : 0;
    // the uppercut leaves the trail behind the body; the rush ring wraps around it (far half behind)
    if (fx) drawSpecialFx(ctx, fx, f.x, this.floorY(f), f.facing, 'back');
    const guarding = this.parryGuard(f);
    const pose = guarding ? (f.crouching ? 'crouchBlock' : 'block') : this.introPose(f);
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
        (f.state === 'special' && f.specialKind === 'projectile') || inSuperFreeze(this.superCut, f)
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
      const fx = specialFx(f);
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

  /**
   * Stage light on a fighter; on the winner it fades away during the victory zoom, and on the loser on the
   * floor it goes down with the stage.
   */
  private ambientFor(f: Fighter): string | undefined {
    const light = stageLightAt(this.stage, f.x - Math.round(this.camX));
    if (light && f.state === 'ko' && this.victory > 0.001) {
      const dim = 1 - VICTORY_FOCUS * this.victory;
      return `rgba(${toRGB(light)
        .map(v => Math.round(v * dim))
        .join(',')},1)`;
    }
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
}
