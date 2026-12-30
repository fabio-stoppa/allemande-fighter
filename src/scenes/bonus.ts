// The bonus stage (BÔNUS): the teacher wrecks a parked car before the clock runs out. Runs core/car.ts, turns its
// events into sound and effects, and draws it all with the fight's own pieces (HUD, pause, shouts, trails).
import { FLOOR, H, MAX, W } from '../core/config.ts';
import { CAR_INTRO_FRAMES, CarSmash, damageStage, type CarEvent } from '../core/car.ts';
import { sheetFrame, hasSpinFrames, shownPose } from '../core/animation.ts';
import { litColor, toRGB } from '../core/light.ts';
import type { ShoutMoment } from '../core/shouts.ts';
import { KICKS, PUNCHES, type Pose, type SoundKey } from '../core/types.ts';
import type { LoadedFighter, LoadedStage } from '../content/loader.ts';
import { announce, silenceAnnouncer } from '../engine/announcer.ts';
import { pauseMusic, placeFighter, playMusic, playSfx, stopMusic } from '../engine/audio.ts';
import { CAR_STAGES, drawCar, drawCarShadow } from '../engine/car.ts';
import { CLOUD_TONES, Effects } from '../engine/fx.ts';
import {
  drawFighterShadow,
  drawFighterSprite,
  drawProjectile,
  drawSpecialFx,
  drawText,
  type Rim,
} from '../engine/render.ts';
import { spawnRipple } from '../engine/ripple.ts';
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
  knockout,
  playFrom,
  punch,
  subDrop,
  swing,
} from '../engine/sfx.ts';
import { prepareSheet } from '../engine/sheets.ts';
import { cameraFor, drawStage, stageGlowAt, stageLightAt, stageRimAt } from '../engine/stage.ts';
import { drawBand, drawRichText, drawSlant, drawTouchBack, touchedBack } from '../engine/ui.ts';
import { sideRoom, view } from '../engine/view.ts';
import type { Game, Scene } from './scene.ts';
import { Banners, type Announcement, type BannerView } from './fight/banners.ts';
import { CUT_IN, drawSuperCutIn, inSuperFreeze, type CutIn } from './fight/cut-in.ts';
import { GhostTrails } from './fight/ghosts.ts';
import { Hud } from './fight/hud.ts';
import { PauseMenu } from './fight/pause.ts';
import { AFTERBLASTS, CarBlast } from './bonus/blast.ts';
import { burnOf, drawCarFire } from './bonus/fire.ts';
import { FightShouts } from './fight/shouts.ts';
import { specialColor, specialFx } from './fight/specials.ts';
import type { StatRow } from './fight/stats-panel.ts';
import {
  VICTORY_EASE,
  VICTORY_FOCUS,
  VICTORY_HUD_FADE,
  VictoryBackdrop,
  applyZoom,
  victorySideOf,
  victoryZoom,
  winnerLight,
  type VictoryZoom,
} from './fight/victory.ts';

/** Hit strength from 0 (light) to 1 (heavy), from the damage, so the sound matches. */
const power = (damage: number) => Math.max(0, Math.min(1, (damage - 4) / 10));
const HEAVY = 10;
const strength = (move: string): ShoutMoment =>
  move.at(-2) === 'h' ? 'heavy' : move.at(-2) === 'm' ? 'medium' : 'light';

const HIT_COLORS = ['#facc15', '#f97316', '#fff7d6'];
const GLASS_COLORS = ['#e0f2fe', '#a5f3fc', '#ffffff'];
const PAINT_COLORS = ['#5f3d68', '#3b2042', '#27272a'];
/** The explosion's light on the teacher's edge, and a rim that changes nothing (overlay with mid gray). */
const BLAST_RIM = 'rgb(255,150,60)';
const NO_RIM = 'rgb(128,128,128)';
const DUST_COLORS = ['#d8b48a', '#b88c64', '#ecd2b0'];
/** Rounds the stage's light, so the lit car and dust are remade only when it really changes. */
const LIGHT_STEP = 16;
/** The teacher's intro animation starts once the screen transition is out of the way. */
const INTRO_DELAY = 30;
/** Intro: when "DESTRUA O CARRO!" shows up. */
const TITLE_AT = 24;
/** Frames "VAI!" stays. */
const GO_LIFE = 45;
/** The wreck's slow motion: how long, and one step every this many screen frames. */
const SLOWMO_FRAMES = 84;
const SLOWMO_EVERY = 3;
/** Frames between the last blow and the explosion. */
const OVERLOAD = 20;
/** Frames after the end when the result (the fight's end screen) comes in: the explosion, or "TEMPO!", plays first. */
const RESULT_AT = 78;
/** Frames of the result before the buttons work (whoever is mashing doesn't skip it). */
const RESULT_WAIT = 60;
const seconds = (v: number) => `${v.toFixed(1).replace('.', ',')}s`;
const CAM_Y_MAX = 32;

export class BonusScene implements Scene {
  private readonly game: Game;
  private readonly def: LoadedFighter;
  private readonly stage: LoadedStage;
  private readonly smash: CarSmash;
  private readonly fx = new Effects();
  private readonly hud: Hud;
  private readonly ghosts = new GhostTrails();
  private readonly shouts = new FightShouts(0);
  private readonly banners = new Banners();
  private readonly backdrop = new VictoryBackdrop();
  /** 0 → 1: entry of the zoom and the blurred stage of the result, and the teacher's side of the screen in it */
  private victory = 0;
  private victorySide = 0;
  private superCut: CutIn = { side: 0, color: '#fff', life: 0 };
  private pause: PauseMenu | null = null;
  private leaving = false;
  private t = 0;
  private slowmo = 0;
  private camX: number;
  private camY = 0;
  private camW = view.w;
  private shake = 0;
  private kick = 0;
  private flash = 0;
  private dim = 0;
  /** impact frames left: the picture shows inverted */
  private invert = 0;
  /** frames until the car blows up (0: not about to) */
  private overload = 0;
  private blast: CarBlast | null = null;
  /** frames since it blew up */
  private blastT = 0;
  /** the damage drawing on screen */
  private carStage = 0;
  /** last clock second the announcer counted */
  private counted = 0;
  private before = { air: false, rushing: false, dashing: false };

  constructor(game: Game, def: LoadedFighter, stage: LoadedStage) {
    this.game = game;
    this.def = def;
    this.stage = stage;
    if (def.sheet && def.sheetImage) void prepareSheet(def.sheetImage, def.sheet, def.spriteHeight);
    this.smash = new CarSmash(def, game.input.players[0], { width: stage.width, screen: W });
    this.camX = this.cameraTarget();
    this.hud = new Hud([def.stats.hp, this.smash.car.maxHp]);
    playMusic(stage.musicAudio);
  }

  /** Paused or on the result: the gamepad uses the menu layout. */
  get inMenu(): boolean {
    return this.pause !== null || this.finished;
  }

  private get finished(): boolean {
    return this.resultT > RESULT_WAIT;
  }

  /** Frames since the result came in (0 or less: not yet). */
  private get resultT(): number {
    return this.smash.phase === 'over' ? this.smash.phaseT - RESULT_AT : 0;
  }

  private cameraTarget(): number {
    return cameraFor(this.stage, (this.smash.fighter.x + this.smash.car.x) / 2, view.w);
  }

  update(): void {
    if (this.leaving) return;
    if (this.pause) return this.pause.update();
    const { input } = this.game;
    const s = this.smash;
    if (s.phase !== 'over' && (input.anyPressed('start') || input.keyPressed('Escape'))) return this.openPause();
    this.t++;
    if (this.slowmo > 0) this.slowmo--;
    if (this.invert > 0) this.invert--;
    if (this.slowmo % SLOWMO_EVERY === 0) this.tick();
    this.countdown();
    this.camX += (this.cameraTarget() - this.camX) * 0.15;
    const f = s.fighter;
    const rise = Math.min(CAM_Y_MAX, Math.max(0, 4 - (FLOOR - f.y - f.def.spriteHeight * 0.9)));
    this.camY += (rise - this.camY) * 0.2;
    for (const who of [f, s.car]) placeFighter(who.side, ((who.x - this.camX) / view.w) * 2 - 1, who.y / H);
    if (this.resultT > 0) {
      this.victorySide ||= victorySideOf(f, s.car.x, this.cameraTarget());
      this.victory += (1 - this.victory) * VICTORY_EASE;
    }
    this.hud.update([f, s.car]);
    if (this.finished) this.updateResult();
  }

  /** The result: punch or START plays again, kick goes back to the select screen. */
  private updateResult(): void {
    const { input } = this.game;
    if (touchedBack(input.tap) || input.anyPressed(...KICKS) || input.keyPressed('Escape')) {
      cancelHit();
      this.quit();
      this.game.goSelect();
    } else if (input.tap || input.anyPressed(...PUNCHES, 'start')) {
      confirmHit();
      this.again();
    }
  }

  private quit(): void {
    this.leaving = true;
    stopMusic();
    silenceAnnouncer();
  }

  private again(): void {
    this.quit();
    this.game.goBonus(this.def, this.stage);
  }

  private openPause(): void {
    this.pause = new PauseMenu(this.game, false, [this.def, this.def], 0, {
      resume: () => {
        this.pause = null;
        pauseMusic(false, true);
        cancelHit();
      },
      leave: to => {
        if (to === 'restart') return this.again();
        this.quit();
        this.game.goTitle({ focus: 'bonus' });
      },
    });
    pauseMusic(true, true);
    silenceAnnouncer();
    blip();
  }

  /** One frame of the game: the rules, the effects, the shakes and flashes. */
  private tick(): void {
    for (const e of this.smash.step()) this.onEvent(e);
    this.moveEffects();
    this.burning();
    if (this.overload > 0 && --this.overload === 0) this.explode();
    if (this.blast) {
      this.blast.update();
      this.blastT++;
      for (const b of AFTERBLASTS) if (b.t === this.blastT) this.afterblast(b.dx, b.y);
    }
    this.fx.update();
    this.kick = Math.abs(this.kick) > 0.25 ? this.kick * -0.62 : 0;
    this.shake = this.shake > 0.3 ? this.shake * 0.82 : 0;
    this.flash = Math.max(0, this.flash - 0.08);
    this.dim = Math.max(0, this.dim - 1 / 26);
    const f = this.smash.fighter;
    if ((f.state === 'special' && f.maxSpecial) || this.smash.projectiles.some(p => p.max))
      this.dim = Math.max(this.dim, 1);
    if (this.superCut.life > 0) this.superCut.life--;
  }

  /** The announcer counts the last 3 seconds. */
  private countdown(): void {
    const sec = this.smash.phase === 'fight' ? this.smash.secondsLeft : 0;
    if (sec === this.counted) return;
    this.counted = sec;
    if (sec >= 1 && sec <= 3) announce({ clip: this.game.content.announcer[`contagem-${sec}`] });
  }

  private onEvent(e: CarEvent): void {
    const f = this.smash.fighter;
    const chest = FLOOR - f.y - f.def.height * 0.6;
    switch (e.type) {
      case 'start':
        fightHit();
        this.flash = 0.5;
        break;
      case 'attack':
        this.sound('attack', () => swing(power(f.attack?.damage ?? 8)));
        this.shout(strength(f.attackName), f.attack?.damage, f.attack?.startup);
        break;
      case 'meterFull':
        cue('meter-full', 0.55);
        this.hud.meterFull(0);
        break;
      case 'special': {
        const color = specialColor(f);
        this.sound('special', energy);
        if (!f.maxSpecial) this.shout(f.specialKind);
        this.dim = 0.7;
        this.fx.focusLines(f.x, chest, color, 18);
        this.fx.flare(f.x, chest, color, 56, 10);
        this.fx.embers(f.x, chest, color, 8, 20);
        this.fx.impact('charge', f.x, chest, 72, f.facing, 18, color, f.def.vfx);
        break;
      }
      case 'super': {
        const color = specialColor(f);
        this.sound(this.def.audio.super ? 'super' : 'special', energy);
        this.shout(f.specialKind, 0, 0, true);
        subDrop();
        comboImpact();
        this.dim = 1 + MAX.freeze / 26;
        this.flash = 0.45;
        this.shake = 5;
        this.game.input.rumble(0, 0.6, 220);
        this.fx.focusLines(f.x, chest, color, MAX.freeze);
        this.fx.flare(f.x, chest, color, 96, 18);
        this.fx.sparks(f.x, chest, [color, '#ffffff'], 36, 4.5);
        this.fx.impact('max', f.x, chest, 140, f.facing, 26, color, f.def.vfx);
        this.superCut = { side: 0, color, life: CUT_IN.life };
        break;
      }
      case 'shotLanded': {
        const { special, vfx } = this.def;
        const y = FLOOR - e.y;
        const dir = e.x < this.smash.car.x ? 1 : -1;
        this.fx.burst(e.x, y, special.color, special.size * (e.max ? 2.2 : 1.6), dir, e.max, vfx);
        this.fx.flare(e.x, y, special.color, e.max ? 70 : 48, 9);
        break;
      }
      case 'hit':
        this.carHit(e.x, e.y, e.damage);
        break;
      case 'wrecked':
        this.wreck();
        break;
      case 'timeUp':
        announce({ clip: this.game.content.announcer.tempo });
        break;
      case 'win':
        this.sound('win');
        cue('victory', 0.6);
        break;
    }
  }

  private sound(key: SoundKey, effect?: () => void, len?: number): void {
    playSfx(this.def.audio, key, effect && (() => playFrom(0, effect)), { side: 0, len });
  }

  private shout(moment: ShoutMoment, damage = 0, startup = 0, max = false): void {
    this.shouts.shout(this.def.audio, moment, damage, this.t, startup, max);
  }

  /** The blow lands: sparks where the fist or foot is drawn, glass and paint flying, a metal ring under heavy ones. */
  private carHit(x: number, height: number, damage: number): void {
    const f = this.smash.fighter;
    const heavy = damage >= HEAVY;
    let y = FLOOR - height;
    const { t, progress } = f.animTime;
    const { sheet, tips } = this.def;
    const tip = f.state === 'attack' && sheet ? tips[sheetFrame(sheet, f.pose, t, progress).frame] : undefined;
    if (tip) {
      x = f.x + f.facing * tip.ahead;
      y = FLOOR - f.y - tip.up;
    }
    const dir = x < this.smash.car.x ? 1 : -1;
    const back = -dir as -1 | 1;
    playFrom(1, () => punch(power(damage)));
    if (heavy) playFrom(1, () => clang(0.4));
    this.hud.shakeSide(1, Math.min(7, 2 + damage * 0.35));
    this.shake = Math.max(this.shake, heavy ? 5 : 2.5);
    this.kick = dir * (heavy ? 4 : 2);
    this.game.input.rumble(0, heavy ? 0.4 : 0.2, heavy ? 120 : 70);
    this.fx.flare(x, y, heavy ? '#fb923c' : '#facc15', heavy ? 48 : 32);
    this.fx.hitSpark(x, y, heavy ? 76 : 60, dir, heavy);
    this.fx.sparks(x, y, HIT_COLORS, heavy ? 12 : 7, 2.6, back);
    this.fx.sparks(x, y, PAINT_COLORS, heavy ? 8 : 4, 2.2, back);

    const { car } = this.smash;
    const next = damageStage(car.hp, car.maxHp, CAR_STAGES);
    if (next === this.carStage || this.smash.wrecked) return;
    // another piece gives way
    this.carStage = next;
    playFrom(1, () => clang(0.8));
    comboImpact(0.35);
    this.shake = Math.max(this.shake, 7);
    this.flash = Math.max(this.flash, 0.3);
    this.fx.sparks(car.x, FLOOR - 82, GLASS_COLORS, 22, 3.6);
    this.fx.sparks(car.x, FLOOR - 40, PAINT_COLORS, 14, 3.2);
    this.dust(car.x, 12, 1.3);
    if (burnOf(next)) this.fx.burst(car.x, FLOOR - 50, '#fb923c', 110, dir, false, 'glow');
  }

  /** The last blow: the car swells with light for a moment (OVERLOAD), then blows up (explode). */
  private wreck(): void {
    const { x } = this.smash.car;
    playFrom(1, knockout);
    this.game.input.rumble(0, 0.6, 250);
    this.overload = OVERLOAD;
    this.invert = 3;
    this.shake = 6;
    this.fx.focusLines(x, FLOOR - 60, '#ffffff', OVERLOAD);
    this.fx.embers(x, FLOOR - 60, '#fb923c', 14, 60);
  }

  private explode(): void {
    const { x } = this.smash.car;
    const y = FLOOR - 56;
    this.carStage = CAR_STAGES - 1;
    this.blast = new CarBlast(x, this.game.content.car);
    boom();
    subDrop();
    playFrom(1, () => clang(0.9));
    const { oloko, eita } = this.game.content.announcer;
    announce({ clip: oloko ?? eita, big: true });
    this.game.input.rumble(0, 1, 700);
    this.fx.flare(x, y, '#fb923c', 260, 16);
    this.fx.burst(x, y, '#fb923c', 220, 1, true, 'glow');
    this.fx.sparks(x, y, HIT_COLORS, 60, 7);
    this.fx.sparks(x, y, [...PAINT_COLORS, ...GLASS_COLORS], 40, 5.5);
    this.fx.embers(x, y, '#fb923c', 40, 80);
    for (const dir of [-1, 1] as const)
      this.fx.cloud('dash', x + dir * 60, FLOOR, 110, dir, 34, this.lit(x, CLOUD_TONES));
    this.dust(x, 30, 2.6);
    this.ripple(x, y);
    this.shake = 16;
    this.flash = 0.6;
    this.invert = 3;
    this.slowmo = SLOWMO_FRAMES;
  }

  /** The smaller blasts inside the big one. */
  private afterblast(dx: number, height: number): void {
    const x = this.smash.car.x + dx;
    playFrom(1, () => punch(1, 0.6));
    this.fx.flare(x, FLOOR - height, '#fdba74', 120, 10);
    this.fx.sparks(x, FLOOR - height, HIT_COLORS, 18, 4.5);
    this.ripple(x, FLOOR - height);
    this.shake = Math.max(this.shake, 9);
    this.flash = Math.max(this.flash, 0.35);
  }

  /** A liquid shockwave bending the picture (in screen pixels: past the camera's pan and rise). */
  private ripple(x: number, y: number): void {
    spawnRipple(x - Math.round(this.camX), y + Math.round(this.camY));
  }

  /** Embers rising from whatever burns, more as it gets worse. */
  private burning(): void {
    const burn = burnOf(this.carStage);
    // the explosion throws its own
    if (!burn || (this.blastT > 0 && this.resultT <= 0) || this.t % burn.ember) return;
    const from = burn.sources[Math.floor(Math.random() * burn.sources.length)];
    this.fx.embers(this.smash.car.x + from.x, FLOOR - from.y - 6, '#fb923c', 1, 16);
  }

  /** Colors as the stage lights them at x. */
  private lit(x: number, tones: readonly string[]): string[] {
    const at = x - Math.round(this.camX);
    const ambient = stageLightAt(this.stage, at, LIGHT_STEP);
    const glow = stageGlowAt(this.stage, at, LIGHT_STEP);
    return tones.map(c => litColor(c, ambient ? toRGB(ambient) : undefined, glow ? toRGB(glow) : undefined));
  }

  private dust(x: number, count: number, force = 1, dir: -1 | 0 | 1 = 0): void {
    this.fx.dust(x, FLOOR, this.lit(x, DUST_COLORS), count, dir, force);
  }

  /** Dust and sounds of the teacher jumping, landing, dashing and spinning, the shots' wakes and the trails. */
  private moveEffects(): void {
    const f = this.smash.fighter;
    const was = this.before;
    const now = { air: f.airborne, rushing: f.rushing, dashing: f.state === 'dash' };
    if (now.air && !was.air) {
      if (f.state === 'jump') playFrom(0, () => cue('jump', 0.3));
      this.dust(f.x, 6, 0.8);
    }
    if (!now.air && was.air) this.dust(f.x, 8);
    const behind = -f.facing as -1 | 1;
    if (now.dashing && !was.dashing) this.dust(f.x, 10, 1.1, (behind * f.dashDir) as -1 | 1);
    if (now.rushing && !was.rushing) {
      const len = f.rushDuration / 60 + 0.2;
      this.sound('rush', () => cue('spin', 0.5, 0, len), len);
      this.dust(f.x, 14, 1.4);
    }
    if (now.rushing && this.t % 3 === 0) this.dust(f.x, 3, 1.2, behind);
    this.before = now;
    this.ghosts.record(f, FLOOR - f.y, this.shownFacing());
    for (const p of this.smash.projectiles) {
      const dir = p.vx < 0 ? -1 : 1;
      const tail = p.x - dir * p.special.size * 0.4;
      this.fx.wake(tail, FLOOR - p.y, p.special.color, dir, p.special.size * 0.5, p.max ? 3 : 2);
    }
  }

  // ---------- drawing ----------

  draw(ctx: CanvasRenderingContext2D): void {
    if (this.pause) this.pause.draw(ctx, g => this.drawGame(g));
    else this.drawGame(ctx);
  }

  private drawGame(ctx: CanvasRenderingContext2D): void {
    if (this.camW !== view.w) {
      this.camW = view.w;
      this.camX = this.cameraTarget();
    }
    const s = this.smash;
    const still = this.pause !== null;
    const cam = Math.round(this.camX);
    const camY = Math.round(this.camY);
    const base = ctx.getTransform();
    ctx.save();
    const jolt = () => (still ? 0 : (Math.random() - 0.5) * this.shake);
    ctx.translate(jolt() + (still ? 0 : this.kick), jolt());
    if (camY > 0) {
      ctx.fillStyle = this.stage.colors.top;
      ctx.fillRect(-20, -20, view.w + 40, camY + 21);
      ctx.translate(0, camY);
    }
    const screen = ctx.getTransform();
    const zoomAt = (k: number) => victoryZoom(s.fighter, cam, k, this.victorySide);
    const zoom = zoomAt(this.victory);
    if (zoom) applyZoom(ctx, zoom);
    drawStage(ctx, this.stage, this.t, cam, false, view.w);
    if (this.dim > 0) {
      ctx.fillStyle = `rgba(6, 4, 16, ${Math.min(0.72, 0.5 * this.dim)})`;
      ctx.fillRect(-20, -20, view.w + 40, H + 40);
    }
    ctx.save();
    ctx.setTransform(screen);
    if (zoom) this.backdrop.draw(ctx, zoom, this.t, x => stageGlowAt(this.stage, x));
    drawSuperCutIn(ctx, this.superCut, this.def, s.fighter, cam);
    ctx.restore();
    // right over the stage, without the shake: the car, the teacher and the effects pass in front
    if (!zoom) this.drawHud(ctx, base);

    ctx.save();
    ctx.translate((zoom ? zoom.slide / zoom.z : 0) - cam, 0);
    this.drawTarget(ctx, cam);
    this.blast?.drawBack(ctx);
    this.drawTeacherShadow(ctx);
    // on the result, everything but the teacher goes under the plates and the numbers
    if (zoom) {
      this.blast?.drawFront(ctx);
      this.drawResult(ctx, base, screen, camY, zoom, () => zoomAt(1));
    }
    this.drawGo(ctx, screen, camY);
    this.drawTeacher(ctx, cam);
    for (const p of s.projectiles) drawProjectile(ctx, p, this.def, FLOOR - p.y);
    if (!zoom) this.blast?.drawFront(ctx);
    this.fx.draw(ctx);
    ctx.restore();
    this.blast?.drawPlate(ctx, s.car.x - cam);
    ctx.restore();

    ctx.save();
    ctx.translate(sideRoom(), 0);
    this.drawMessages(ctx);
    ctx.restore();
    if (this.invert > 0 && !still) {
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

  private drawHud(ctx: CanvasRenderingContext2D, base: DOMMatrix, alpha = 1): void {
    const s = this.smash;
    const { game, carArt } = this.game.content;
    ctx.save();
    ctx.setTransform(base);
    ctx.translate(sideRoom(), 0);
    const hud = {
      fighter: s.fighter,
      def: this.def,
      car: s.car,
      carArt,
      hits: s.hits,
      secondsLeft: s.secondsLeft,
      stage: this.stage,
      t: this.t,
      pixelArt: game.pixelArt,
    };
    this.hud.drawBonus(ctx, hud, alpha);
    ctx.restore();
  }

  /** "VAI!", where a fight calls "LUTEM!": mid-screen, behind the teacher (but over the car, which would hide half of it). */
  private drawGo(ctx: CanvasRenderingContext2D, screen: DOMMatrix, camY: number): void {
    const s = this.smash;
    if (s.phase !== 'fight' || s.phaseT >= GO_LIFE) return;
    const shown: Announcement = { text: 'VAI!', kind: 'fight' };
    ctx.save();
    ctx.setTransform(screen);
    ctx.translate(0, -camY);
    this.banners.tick(shown);
    this.banners.draw(ctx, shown, {
      winner: null,
      quote: '',
      zoom: null,
      endZoom: () => null,
      camY,
      winnerHeight: 0,
      rows: [],
    });
    ctx.restore();
  }

  /** The result, like the end of a fight: the scene dims, the HUD turns see-through, and the plates and numbers shoot out. */
  private drawResult(
    ctx: CanvasRenderingContext2D,
    base: DOMMatrix,
    screen: DOMMatrix,
    camY: number,
    zoom: VictoryZoom,
    endZoom: () => VictoryZoom | null,
  ): void {
    const s = this.smash;
    ctx.save();
    ctx.setTransform(base);
    ctx.fillStyle = `rgba(4, 3, 10, ${VICTORY_FOCUS * this.victory})`;
    ctx.fillRect(0, 0, view.w, H);
    this.drawHud(ctx, base, 1 - VICTORY_HUD_FADE * this.victory);
    ctx.setTransform(screen);
    ctx.translate(0, -camY);
    const shown: Announcement = { text: s.wrecked ? 'CARRO DESTRUÍDO!' : 'TEMPO ESGOTADO!', kind: 'end' };
    const done = Math.floor((1 - s.car.hp / s.car.maxHp) * 100);
    const shownView: BannerView = {
      winner: s.fighter,
      quote: s.wrecked ? `"${this.def.quotes.win}"` : `${done}% do carro destruído`,
      zoom,
      endZoom,
      camY,
      // still in the fighting stance when the time runs out: wider than the win pose
      winnerHeight: this.def.spriteHeight * (s.wrecked ? 1 : 1.15),
      rows: this.resultRows(),
    };
    this.banners.tick(shown);
    this.banners.draw(ctx, shown, shownView);
    this.banners.drawStats(ctx, shown, shownView);
    ctx.restore();
  }

  /** The result's numbers: the damage against the life the car had left, and the rest on their own. */
  private resultRows(): StatRow[] {
    const { car, hits, biggestHit, specials, elapsed } = this.smash;
    return [
      { label: 'DANO', inner: car.maxHp - car.hp, outer: car.hp },
      { label: 'TEMPO', inner: elapsed, format: seconds },
      { label: 'GOLPES', inner: hits },
      { label: 'MAIOR GOLPE', inner: biggestHit },
      { label: 'ESPECIAIS', inner: specials },
    ];
  }

  private drawTarget(ctx: CanvasRenderingContext2D, cam: number): void {
    const { car, hitstop } = this.smash;
    const img = this.game.content.car;
    if (!img) return;
    drawCarShadow(ctx, img, this.carStage, car.x, FLOOR);
    const swell = this.overload > 0 ? 1 - this.overload / OVERLOAD : 0;
    const jitter = (swell > 0 || (hitstop > 0 && car.flash > 0)) && !this.pause ? (this.t % 2 ? 2 : -2) : 0;
    const at = car.x - cam;
    drawCar(ctx, img, this.carStage, car.x + jitter, FLOOR, {
      light: stageLightAt(this.stage, at, LIGHT_STEP),
      rim: view.lite ? undefined : stageRimAt(this.stage, at, LIGHT_STEP),
      flash: Math.max(car.flash / 8, swell * 2),
    });
    drawCarFire(ctx, this.carStage, car.x + jitter, FLOOR, this.t);
  }

  /** The teacher's pose and where it is in its animation (the same for the sprite and the shadow). */
  private teacherPose(): { pose: Pose; timing: { t: number; progress: number } } {
    const f = this.smash.fighter;
    const frames = this.def.sheet?.frames;
    const pose = shownPose(f.pose, this.smash.phase === 'intro', p => frames?.[p] !== undefined);
    const timing = pose === 'intro' ? { t: Math.max(0, this.smash.phaseT - INTRO_DELAY), progress: 1 } : f.animTime;
    return { pose, timing };
  }

  private drawTeacherShadow(ctx: CanvasRenderingContext2D): void {
    const f = this.smash.fighter;
    const { pose, timing } = this.teacherPose();
    drawFighterShadow(ctx, this.def, pose, f.x, FLOOR, this.shownFacing(), { ...timing, air: f.y });
  }

  private drawTeacher(ctx: CanvasRenderingContext2D, cam: number): void {
    const f = this.smash.fighter;
    const { def } = this;
    const { pixelArt } = this.game.content.game;
    const { pose, timing } = this.teacherPose();
    const facing = this.shownFacing();
    const y = FLOOR - f.y;
    this.ghosts.draw(ctx, f, def, pixelArt);
    const fx = specialFx(f, def.spin);
    if (fx) drawSpecialFx(ctx, fx, f.x, y, f.facing, 'back');
    const charging = f.state === 'special' && f.specialKind === 'projectile';
    drawFighterSprite(ctx, def, pose, f.x, y, facing, {
      ...timing,
      glow: charging || inSuperFreeze(this.superCut, f) ? specialColor(f) : undefined,
      auraT: this.t,
      ambient: winnerLight(stageLightAt(this.stage, f.x - cam), this.victory),
      rim: this.rimFor(f.x, cam),
      pixelArt,
    });
    if (fx?.kind === 'rush') drawSpecialFx(ctx, fx, f.x, y, f.facing, 'front');
  }

  /** The stage's rim light on the teacher; the explosion lights the side facing it. */
  private rimFor(x: number, cam: number): Rim | undefined {
    const stage = stageRimAt(this.stage, x - cam);
    const glow = this.blast?.glow ?? 0;
    if (glow <= 0) return stage;
    const { left = NO_RIM, right = NO_RIM } = stage ?? {};
    return x < this.smash.car.x
      ? { left, right: BLAST_RIM, rightPower: glow }
      : { left: BLAST_RIM, right, leftPower: glow };
  }

  /** Without spin frames, the sprite flips back and forth during the spinning rush. */
  private shownFacing(): 1 | -1 {
    const f = this.smash.fighter;
    if (!f.rushing || hasSpinFrames(this.def.sheet)) return f.facing;
    return Math.floor(f.t / 5) % 2 === 1 ? (-f.facing as 1 | -1) : f.facing;
  }

  /** The banners: what to do, TEMPO!, and on the result what the buttons do (see drawGo and drawResult for the rest). */
  private drawMessages(ctx: CanvasRenderingContext2D): void {
    const s = this.smash;
    if (s.phase === 'intro') {
      if (s.phaseT > TITLE_AT && s.phaseT < CAR_INTRO_FRAMES) banner(ctx, 'DESTRUA O CARRO!', 22, s.phaseT - TITLE_AT);
    } else if (s.phase !== 'fight') {
      if (!s.wrecked && this.resultT <= 0) banner(ctx, 'TEMPO!', 30, s.phaseT);
      if (!this.finished || this.pause) return;
      if (this.game.touch) drawTouchBack(ctx);
      const hint = this.game.touch ? 'toque para jogar de novo' : '{P} joga de novo · {K} volta';
      drawSlant(ctx, W / 2 - 92, H - 26, 184, 16, { skew: 6, fill: 'rgba(0,0,0,0.8)' });
      drawRichText(ctx, hint, W / 2, H - 18, { size: 7, color: '#fff' });
    }
  }
}

/** A center-screen band with big text that comes in large and settles. */
function banner(ctx: CanvasRenderingContext2D, text: string, size: number, at: number): void {
  // above the teacher's head
  const cy = 78;
  const pop = Math.max(0, 1 - at / 8);
  drawBand(ctx, cy, 46, {
    color: '#facc15',
    reveal: Math.min(1, at / 6),
    x: -sideRoom(),
    width: view.w,
  });
  const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
  g.addColorStop(0, '#fef9c3');
  g.addColorStop(0.5, '#facc15');
  g.addColorStop(1, '#ea580c');
  ctx.save();
  ctx.globalAlpha = 1 - pop * 0.7;
  ctx.translate(W / 2, cy);
  ctx.scale(1 + pop * 0.9, 1 + pop * 0.9);
  drawText(ctx, text, 0, 0, { size, color: g, outline: '#111' });
  ctx.restore();
}
