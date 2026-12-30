// The bonus stage (BÔNUS in the main menu): one teacher against a parked car and the clock.
// Doesn't draw or play sound: reports what happened through `events`, like the match.
import { AIR_TUCK, FPS, MARGIN, MAX, METER, PARRY, W, fighterDefaults } from './config.ts';
import { Controls } from './controls.ts';
import { Fighter, type Arena } from './fighter.ts';
import { newProjectile, shotBox, type Projectile } from './match.ts';
import { overlaps, type AttackData, type Box, type FighterData } from './types.ts';

export const CAR = {
  hp: 400,
  /** seconds on the clock */
  time: 30,
  /** half of the width that stops whoever walks into it (the drawing reaches a little further) */
  solid: 70,
  /** height a jumper's tucked legs must clear to pass over */
  height: 106,
  /** most pixels per frame it pushes out whoever is inside it (landed on the roof: slides off) */
  push: 6,
} as const;

/** Where it can be hit, from its middle and the floor: the body, then the cabin on top. */
const CAR_BOXES: readonly Box[] = [
  { x1: -83, x2: 83, y1: 0, y2: 70 },
  { x1: -64, x2: 53, y1: 70, y2: 120 },
];

/** The announcement before the clock starts, and when the teacher celebrates after wrecking it. */
export const CAR_INTRO_FRAMES = 120;
export const CAR_WIN_FRAME = 60;
/** Freeze on each hit, and on the one that finishes it. */
const HITSTOP = 5;
const WRECK_STOP = 14;

export type CarEvent =
  /** the clock starts */
  | { type: 'start' }
  | { type: 'attack'; fighter: Fighter }
  | { type: 'special'; fighter: Fighter; name: string }
  | { type: 'super'; fighter: Fighter; name: string }
  | { type: 'meterFull'; fighter: Fighter }
  | { type: 'hit'; x: number; y: number; damage: number }
  | { type: 'shotLanded'; owner: Fighter; x: number; y: number; max: boolean }
  /** wrecked: nothing left of it */
  | { type: 'wrecked' }
  | { type: 'timeUp' }
  | { type: 'win'; fighter: Fighter };

/** Which of `count` drawings, from new to wreck, shows this damage: the last one only once it's destroyed. */
export function damageStage(hp: number, maxHp: number, count: number): number {
  if (hp <= 0) return count - 1;
  return Math.min(count - 2, Math.floor((1 - hp / maxHp) * (count - 1)));
}

export interface CarOptions {
  /** width of the whole stage */
  width?: number;
  /** screen width: the teacher starts inside it */
  screen?: number;
}

export class CarSmash implements Arena {
  readonly fighter: Fighter;
  /** the car, as a fighter nobody drives: it only stands there and takes the damage */
  readonly car: Fighter;
  readonly width: number;
  readonly parryWindow = PARRY.window;
  projectiles: Projectile[] = [];
  phase: 'intro' | 'fight' | 'over' = 'intro';
  phaseT = 0;
  /** frames left on the clock */
  time: number = CAR.time * FPS;
  hitstop = 0;
  /** hits landed so far */
  hits = 0;
  /** the strongest hit so far */
  biggestHit = 0;
  /** specials used, the MAX ones included */
  specials = 0;
  private events: CarEvent[] = [];

  constructor(def: FighterData, controls: Controls, options: CarOptions = {}) {
    this.width = options.width ?? W;
    this.fighter = new Fighter(def, controls, 0);
    const base = fighterDefaults({ name: 'Carro', width: CAR.solid * 2, height: CAR.height });
    this.car = new Fighter({ ...base, stats: { ...base.stats, hp: CAR.hp } }, new Controls(), 1);
    this.fighter.reset(this.width / 2 - Math.min(this.width, options.screen ?? W) * 0.32);
    this.car.reset(this.width / 2);
  }

  get locked(): boolean {
    return this.phase !== 'fight';
  }

  get secondsLeft(): number {
    return Math.ceil(this.time / FPS);
  }

  /** Seconds played so far (how long it took, once it's over). */
  get elapsed(): number {
    return CAR.time - this.time / FPS;
  }

  get wrecked(): boolean {
    return this.car.hp <= 0;
  }

  /** Advances one frame. Returns the events that happened in it. */
  step(): CarEvent[] {
    this.events = [];
    this.phaseT++;
    if (this.car.flash > 0) this.car.flash--;
    if (this.hitstop > 0) {
      this.hitstop--;
      this.fighter.readInput();
      return this.events;
    }
    const f = this.fighter;
    f.update(this.car, this);
    if (!f.airborne && (f.state === 'idle' || f.state === 'walk')) f.facing = f.x <= this.car.x ? 1 : -1;
    this.keepOut();
    this.updateProjectiles();
    this.updatePhase();
    return this.events;
  }

  /** The car's boxes in the world. */
  boxes(): Box[] {
    const { x } = this.car;
    return CAR_BOXES.map(b => ({ ...b, x1: x + b.x1, x2: x + b.x2 }));
  }

  // ---------- Arena (called by the fighter) ----------

  attackStarted(fighter: Fighter): void {
    this.events.push({ type: 'attack', fighter });
  }

  specialStarted(fighter: Fighter, name: string): void {
    this.special(fighter, name);
  }

  superStarted(fighter: Fighter, name: string): void {
    this.hitstop = MAX.freeze;
    this.specials++;
    this.events.push({ type: 'super', fighter, name });
  }

  spawnProjectile(owner: Fighter): void {
    this.projectiles.push(newProjectile(owner));
    this.special(owner, owner.specialName);
  }

  private special(fighter: Fighter, name: string): void {
    // a MAX one was already counted when it froze
    if (!fighter.maxSpecial) this.specials++;
    this.events.push({ type: 'special', fighter, name });
  }

  tryHit(attacker: Fighter, _target: Fighter, attack: AttackData): void {
    const box = attacker.hitbox(attack);
    const at = this.touch(box);
    if (!at) return;
    attacker.attackHit = true;
    this.damage(attack.damage, at.x, at.y, attacker);
  }

  /** Nobody grabs a car. */
  tryThrow(): boolean {
    return false;
  }

  throwTeched(): void {}

  throwLanded(): void {}

  // ---------- rules ----------

  /** The middle of what `box` overlaps of the car (null: it misses, or there's no car left). */
  private touch(box: Box): { x: number; y: number } | null {
    if (this.locked || this.wrecked) return null;
    const part = this.boxes().find(b => overlaps(box, b));
    if (!part) return null;
    return {
      x: (Math.max(box.x1, part.x1) + Math.min(box.x2, part.x2)) / 2,
      y: (Math.max(box.y1, part.y1) + Math.min(box.y2, part.y2)) / 2,
    };
  }

  /** `by`: whose meter the hit fills (a MAX shot fills nobody's). */
  private damage(damage: number, x: number, y: number, by?: Fighter): void {
    const { car } = this;
    car.hp = Math.max(0, car.hp - damage);
    car.flash = 8;
    this.hits++;
    this.biggestHit = Math.max(this.biggestHit, damage);
    this.hitstop = HITSTOP;
    this.events.push({ type: 'hit', x, y, damage });
    if (by) {
      const was = by.meterFull;
      by.gainMeter(damage * METER.hit);
      if (!was && by.meterFull) this.events.push({ type: 'meterFull', fighter: by });
    }
    if (!this.wrecked) return;
    this.hitstop = WRECK_STOP;
    this.events.push({ type: 'wrecked' });
    this.setPhase('over');
  }

  /** The stage's walls, and the car's body: pushed out to the nearer side, unless jumping over it. */
  private keepOut(): void {
    const f = this.fighter;
    const feet = f.y + (f.airborne ? f.def.height * AIR_TUCK : 0);
    const dx = f.x - this.car.x;
    const over = CAR.solid + f.def.width / 2 - Math.abs(dx);
    if (!this.wrecked && over > 0 && feet < CAR.height) {
      f.x += (dx !== 0 ? Math.sign(dx) : -f.facing) * Math.min(CAR.push, over);
    }
    f.x = Math.min(this.width - MARGIN, Math.max(MARGIN, f.x));
  }

  private updateProjectiles(): void {
    for (const p of this.projectiles) {
      if (p.wait > 0) p.wait--;
      else p.x += p.vx;
      p.t++;
      if (p.wait > 0 || !this.touch(shotBox(p))) continue;
      p.hits--;
      p.dead = p.hits <= 0;
      if (!p.dead) p.wait = MAX.projectile.rehit;
      this.damage(p.special.damage, p.x, p.y, p.max ? undefined : p.owner);
      this.events.push({ type: 'shotLanded', owner: p.owner, x: p.x, y: p.y, max: p.max });
    }
    this.projectiles = this.projectiles.filter(p => !p.dead && p.x > -30 && p.x < this.width + 30);
  }

  private updatePhase(): void {
    if (this.phase === 'intro') {
      if (this.phaseT < CAR_INTRO_FRAMES) return;
      this.setPhase('fight');
      this.events.push({ type: 'start' });
    } else if (this.phase === 'fight') {
      if (--this.time > 0) return;
      this.setPhase('over');
      this.events.push({ type: 'timeUp' });
    } else if (this.wrecked && this.phaseT >= CAR_WIN_FRAME && this.fighter.state === 'idle') {
      // once back on their feet from the last blow
      this.fighter.setState('win');
      this.events.push({ type: 'win', fighter: this.fighter });
    }
  }

  private setPhase(phase: CarSmash['phase']): void {
    this.phase = phase;
    this.phaseT = 0;
  }
}
