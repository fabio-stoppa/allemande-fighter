// A fighter: states, movement and attacks. Draws nothing.
import {
  BODY_PARTS,
  CANCEL,
  DASH,
  LIMB_SHORTER,
  GETUP_FRAMES,
  GRAVITY,
  JUMP_BOOST,
  JUMP_FORWARD,
  JUMP_LANDING,
  JUMP_SQUAT,
  JUGGLE,
  FALL_BODY,
  KNOCKDOWN_FRAMES,
  SUPER_CANCEL,
  KO_BOUNCE,
  MAX,
  METER,
  PARRY,
  RISING_POWER,
  RUSH_LENGTH,
  SHORTCUT_DAMAGE,
  SPECIAL_SPEED,
  THROW,
  THROW_TECH,
  hitSplit,
  splitDamage,
  SPLIT_REHIT,
} from './config.ts';
import type { Controls } from './controls.ts';
import { directionFrom, MotionBuffer } from './motion.ts';
import { maxNameOf } from './movelist.ts';
import {
  ATTACKS,
  KICKS,
  PUNCHES,
  type AttackData,
  type AttackName,
  type Button,
  type Box,
  type FighterData,
  type HitLevel,
  type MoveName,
  type Pose,
  type SpecialKind,
  overlaps,
} from './types.ts';

export type FighterState =
  | 'idle'
  | 'walk'
  | 'dash'
  | 'jump'
  | 'crouch'
  | 'attack'
  | 'special'
  | 'throw'
  | 'thrown'
  | 'hit'
  | 'block'
  | 'knockdown'
  | 'getup'
  | 'ko'
  | 'win';
export type Side = 0 | 1;

/** What the fighter needs from the fight (implemented by Match). */
export interface Arena {
  readonly locked: boolean;
  /** frames a forward tap keeps the parry window open (PARRY.window; wider in easy training) */
  readonly parryWindow: number;
  tryHit(attacker: Fighter, target: Fighter, attack: AttackData): void;
  spawnProjectile(owner: Fighter): void;
  attackStarted(fighter: Fighter): void;
  /** the uppercut or the spinning rush started (the projectile reports via spawnProjectile) */
  specialStarted(fighter: Fighter, name: string): void;
  /** a MAX special started (the meter was spent): the fight freezes for a moment */
  superStarted(fighter: Fighter, name: string): void;
  /** grabbed, it held light punch + light kick in time: the throw breaks */
  throwTeched(target: Fighter): void;
  /** the throw's hand arrived: grabs (true), whiffs or gets broken (false) */
  tryThrow(attacker: Fighter, target: Fighter, dir: 1 | -1): boolean;
  /** the thrown fighter hit the floor at the end of the arc: the throw's damage lands now */
  throwLanded(target: Fighter, dir: 1 | -1): void;
}

/** The arc a thrown fighter follows: held at `from`, lands at `to` (x in the world). */
export interface ThrowPath {
  from: number;
  to: number;
  /** height of the arc's top (feet above the floor) */
  peak: number;
  /** which way it flies (and slides on landing) */
  dir: 1 | -1;
}

const HEAVY_FIRST: readonly AttackName[] = ['hp', 'hk', 'mp', 'mk', 'lp', 'lk'];
const FREE_STATES: readonly FighterState[] = ['idle', 'walk', 'jump', 'crouch'];
/** States in which blocking is possible (holding back). */
const GUARD_STATES: readonly FighterState[] = ['idle', 'walk', 'crouch', 'block'];
/** States in which a forward tap opens a parry window (and the window counts). */
const PARRY_STATES: readonly FighterState[] = ['idle', 'walk', 'crouch'];
/** States that drop a pending stagger (got hit: the parried attack is over). */
const STAGGER_ENDS: readonly FighterState[] = ['hit', 'knockdown', 'ko', 'thrown'];

/** A special the buttons asked for; `shortcut`: with the ESP button, not its command. */
interface PickedSpecial {
  kind: SpecialKind;
  power: number;
  max: boolean;
  shortcut?: boolean;
}

export class Fighter {
  readonly def: FighterData;
  readonly controls: Controls;
  readonly side: Side;
  readonly motion = new MotionBuffer();
  roundsWon = 0;

  x = 0;
  /** height above the floor (0 = on the floor) */
  y = 0;
  vx = 0;
  vy = 0;
  facing: 1 | -1 = 1;
  hp = 0;
  state: FighterState = 'idle';
  /** frames since entering the current state */
  t = 0;
  attack: AttackData | null = null;
  attackName: MoveName = 'mp';
  /** crouching (idle, blocking, getting hit or in a crouching attack): the body is lower */
  crouching = false;
  /** speed of the current special (light punch = slow, heavy = fast) */
  specialSpeed = 1;
  /** which of the three specials is being done */
  specialKind: SpecialKind = 'projectile';
  /** uppercut strength / rush length (depends on the button: light, medium, heavy) */
  specialPower = 1;
  /** the current special's share of its damage: SHORTCUT_DAMAGE when done with the shortcut button, else 1 */
  specialDamage = 1;
  /** the current special is the MAX version (spent the full meter) */
  maxSpecial = false;
  /** special meter, 0 to METER.max; carries over between rounds */
  meter = 0;
  /** how many times the spinning rush has already hit */
  rushHits = 0;
  /** how many times the uppercut has already hit, and when the last one landed */
  risingHits = 0;
  private risingHitAt = 0;
  /** frame (of the rush) its last hit connected */
  private rushHitAt = 0;
  /** cooldown of the uppercut and the spinning rush (the projectile's is "cooldown") */
  cooldowns = { rising: 0, rush: 0 };
  attackHit = false;
  stun = 0;
  cooldown = 0;
  /** "flash" frames after getting hit (visual only) */
  flash = 0;
  /** current jump direction: -1 left, 0 straight up, 1 right */
  jumpDir: -1 | 0 | 1 = 0;
  /** speed when leaving the ground (to know which part of the jump it's in) */
  private jumpV0 = 0;
  /** frames standing still after landing from a jump */
  landLag = 0;
  /** knocked into the air by a hit that allows juggles (not a sweep or a throw): see JUGGLE */
  juggleOpen = false;
  /** moves that juggled it during this fall, and the last move that hit it */
  juggleMoves = 0;
  juggleSource: object | undefined = undefined;
  /** times the knocked-out body has bounced off the floor */
  bounces = 0;
  /** frames left in which a parryable hit is parried (opened by tapping forward) */
  parryWindow = 0;
  /** frames before a forward tap can open a new parry window */
  parryLock = 0;
  /** the parry was tapped with ↓ held (↘): only that one parries low attacks */
  parryLow = false;
  /** extra landing lag owed for a parried attack in the air (spent when it lands) */
  stagger = 0;
  /** the dash's direction: 1 forward, -1 back (the backdash) */
  dashDir: 1 | -1 = 1;
  /** the current attack got parried: it can't be canceled out of its stagger */
  private parriedNow = false;
  /** frames counted by the input buffer (also during the hit's freeze) and when each button was last pressed */
  private inputClock = 0;
  private pressedAt: Partial<Record<Button, number>> = {};

  constructor(def: FighterData, controls: Controls, side: Side) {
    this.def = def;
    this.controls = controls;
    this.side = side;
  }

  get maxHp(): number {
    return this.def.stats.hp;
  }

  get meterFull(): boolean {
    return this.meter >= METER.max;
  }

  /** Fills the meter (not during a MAX special: it can't pay for the next one). */
  gainMeter(amount: number): void {
    if (this.state === 'special' && this.maxSpecial) return;
    this.meter = Math.min(METER.max, this.meter + Math.max(0, amount));
  }

  get airborne(): boolean {
    return this.y > 0;
  }

  get canAct(): boolean {
    return FREE_STATES.includes(this.state);
  }

  get pose(): Pose {
    switch (this.state) {
      case 'attack':
        return this.attackName;
      case 'special':
        return this.specialKind === 'projectile' ? 'special' : this.specialKind;
      case 'block':
        return this.crouching ? 'crouchBlock' : 'block';
      case 'hit':
        return this.crouching ? 'crouchHit' : 'hit';
      // the body is out of the thrower's hands: the thrower recovers
      // a quick burst of steps
      case 'dash':
        return 'walk';
      case 'throw':
        return this.throwPhase === 'done' ? 'idle' : 'throw';
      // held: hurt; flying: the falling body
      case 'thrown':
        return this.t <= THROW.hold ? 'hit' : 'knockdown';
      default:
        return this.state;
    }
  }

  /**
   * Falling from a hit that allows juggles: `source` (a special's or a MAX's move) can still hit,
   * if it's the move already hitting or the fall hasn't used up its JUGGLE.moves.
   */
  juggleable(source: object): boolean {
    if (this.state !== 'knockdown' || !this.airborne || !this.juggleOpen) return false;
    return source === this.juggleSource || this.juggleMoves < JUGGLE.moves;
  }

  /** Down or getting up: nothing hits (as in Street Fighter; only a juggle, see juggleable, reaches a falling body). */
  get invulnerable(): boolean {
    if (this.state === 'special' && this.specialKind === 'rising') {
      // the MAX uppercut is invincible the whole way up
      if (this.maxSpecial && this.vy > 0) return true;
      return this.t <= this.def.rising.startup + this.def.rising.invuln;
    }
    // the backdash's first frames slip out of everything
    if (this.state === 'dash' && this.dashDir === -1) return this.t <= DASH.back.invuln;
    // in the thrower's hands and in the air: nothing else hits
    return this.state === 'knockdown' || this.state === 'getup' || this.state === 'thrown';
  }

  /** Frames the spinning rush lasts (heavy kick goes further). */
  get rushDuration(): number {
    return Math.round(this.def.rush.duration * this.specialPower * (this.maxSpecial ? MAX.rush.length : 1));
  }

  /** How many times the spinning rush hits (the MAX one, more). */
  get rushHitCount(): number {
    return this.def.rush.hits * hitSplit(this.maxSpecial) * (this.maxSpecial ? MAX.rush.hits : 1);
  }

  /** The name of the current special (the MAX version has its own). */
  get specialName(): string {
    const data = this.specialKind === 'projectile' ? this.def.special : this.def[this.specialKind];
    return this.maxSpecial ? maxNameOf(data) : data.name;
  }

  /** Is the spinning rush advancing (and hitting) now? */
  get rushing(): boolean {
    const r = this.def.rush;
    return (
      this.state === 'special' &&
      this.specialKind === 'rush' &&
      this.t > r.startup &&
      this.t <= r.startup + this.rushDuration
    );
  }

  /** Which part of the jump it's in: 0 crouching to take off, 0.5 at the top, 1 landing. */
  get jumpProgress(): number {
    if (!this.airborne || this.jumpV0 <= 0) return 0;
    return Math.min(1, Math.max(0, (this.jumpV0 - this.vy) / (2 * this.jumpV0)));
  }

  /** 0 during the attack's "windup", 1 once it's active. */
  get attackProgress(): number {
    if (this.state === 'attack' && this.attack) return this.t > this.attack.startup ? 1 : 0;
    // throw: reaching out (0); if it grabbed, the grip while holding (0.5) and the heave (1)
    if (this.state === 'throw') return this.throwPhase === 'reach' ? 0 : this.throwPhase === 'hold' ? 0.5 : 1;
    if (this.state === 'special') {
      switch (this.specialKind) {
        case 'projectile':
          return this.t >= this.def.special.startup ? 1 : 0;
        // uppercut: winding up on the ground, rising, falling
        case 'rising':
          return this.t < this.def.rising.startup ? 0 : this.vy > 0 ? 0.5 : 1;
        case 'rush':
          return this.rushing ? 1 : 0;
      }
    }
    return 1;
  }

  reset(x: number): void {
    this.x = x;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.facing = this.side === 0 ? 1 : -1;
    this.hp = this.maxHp;
    this.attack = null;
    this.attackHit = false;
    this.stun = 0;
    this.cooldown = 0;
    this.cooldowns = { rising: 0, rush: 0 };
    this.flash = 0;
    this.jumpDir = 0;
    this.jumpV0 = 0;
    this.landLag = 0;
    this.crouching = false;
    this.throwPath = null;
    this.parryWindow = 0;
    this.parryLock = 0;
    this.parryLow = false;
    this.stagger = 0;
    this.motion.clear();
    this.setState('idle');
  }

  setState(state: FighterState): void {
    this.state = state;
    this.t = 0;
    this.bounces = 0;
    if (STAGGER_ENDS.includes(state)) this.stagger = 0;
  }

  /**
   * Time and progress the sheet animation is picked with (the scene draws with them): the looping
   * poses run out of step between the two sides, so the two fighters don't breathe in sync.
   */
  get animTime(): { t: number; progress: number } {
    // thrown, knocked down or KO'd: the pose stays on its first (falling) frame while flying,
    // and lies down from the first touch of the floor (a KO's bounces afterward stay lying)
    const falling = (this.state === 'knockdown' || this.state === 'ko') && this.airborne && this.bounces === 0;
    if (this.state === 'thrown' || falling) return { t: 0, progress: 1 };
    return { t: this.t + this.side * 17, progress: this.state === 'jump' ? this.jumpProgress : this.attackProgress };
  }

  /** The attack's arm or leg, hittable while it's out (after the windup, until it's pulled back). */
  limbBox(): Box | null {
    const a = this.state === 'attack' ? this.attack : null;
    if (!a || this.t <= a.startup) return null;
    return this.placed({ x1: 0, x2: Math.max(1, a.reach - LIMB_SHORTER), y1: a.y, y2: a.y + a.h });
  }

  /** A box written facing right (x from the fighter's position, y up from the feet) placed in the world. */
  private placed(b: Box): Box {
    const x1 = this.facing === 1 ? this.x + b.x1 : this.x - b.x2;
    return { x1, x2: x1 + (b.x2 - b.x1), y1: this.y + b.y1, y2: this.y + b.y2 };
  }

  /**
   * Where it can be hit now: legs, torso and head (BODY_PARTS of the body box, standing or
   * crouching; lying down, the one flat box), plus an attack's arm or leg while it's out.
   */
  hurtboxes(): Box[] {
    const boxes = this.bodyBoxes();
    const limb = this.limbBox();
    if (limb) boxes.push(limb);
    return boxes;
  }

  /** The body's parts where it can be hit (without the attack's limb): legs, torso, head, or lying down. */
  bodyBoxes(): Box[] {
    const body = this.hurtbox();
    const down = this.state === 'ko' || this.state === 'knockdown';
    const tall = body.y2 - body.y1;
    if (down) return [body];
    return BODY_PARTS.map(p => {
      const half = (this.def.width / 2) * p.half;
      return { x1: this.x - half, x2: this.x + half, y1: body.y1 + tall * p.from, y2: body.y1 + tall * p.to };
    });
  }

  /**
   * What hits this frame (for the HITBOX view): an attack in its active frames, the uppercut while it
   * can still hit, the spin while spinning, or the throw's reach while the hand goes out. null: nothing.
   */
  get activeHitbox(): Box | null {
    const a = this.attack;
    if (this.state === 'attack' && a)
      return this.t > a.startup && this.t <= a.startup + a.active ? this.hitbox(a) : null;
    if (this.state === 'throw' && this.t <= THROW.startup && !this.throwHit) {
      const reach = this.def.width + THROW.range;
      const x1 = this.facing === 1 ? this.x : this.x - reach;
      return { x1, x2: x1 + reach, y1: this.y, y2: this.y + this.def.height * 0.8 };
    }
    if (this.state !== 'special' || !a) return null;
    if (this.specialKind === 'rush') return this.rushing ? this.hitbox(a) : null;
    if (this.specialKind === 'rising') {
      const split = hitSplit(this.maxSpecial);
      const window = this.risingHits === 0 ? this.vy > 0 : this.risingHits < split && this.airborne;
      return this.t >= this.def.rising.startup && window ? this.hitbox(a) : null;
    }
    return null;
  }

  /** Is any part of it inside `box`? Returns the part hit. */
  hurtBy(box: Box): Box | undefined {
    return this.hurtboxes().find(b => overlaps(box, b));
  }

  /** The single body box: the whole height standing, shorter crouching or lying down. */
  hurtbox(): Box {
    const half = this.def.width / 2;
    const down = this.state === 'ko' || this.state === 'knockdown';
    const lying = this.airborne ? Math.round(this.def.height * FALL_BODY) : 20;
    const height = down ? lying : this.crouching ? Math.round(this.def.height * this.def.crouch) : this.def.height;
    return { x1: this.x - half, x2: this.x + half, y1: this.y, y2: this.y + height };
  }

  /**
   * The current attack's area in the world: from the fighter's middle out to `reach`. In the air it
   * starts at the front of the body instead, since a jumping attack reaches down below the feet:
   * right above (or past) the opponent, a punch or kick thrown forward must not hit them.
   */
  hitbox(attack: AttackData): Box {
    const from = this.airborne ? Math.min(this.def.width / 2, attack.reach - 1) : 0;
    const x1 = this.facing === 1 ? this.x + from : this.x - attack.reach;
    return { x1, x2: x1 + attack.reach - from, y1: this.y + attack.y, y2: this.y + attack.y + attack.h };
  }

  /**
   * Is it holding back relative to the attacker, at the right height?
   * A low attack can only be blocked crouching (↙); a high one (jumping) only standing.
   */
  isBlocking(attackerX: number, level: HitLevel = 'mid'): boolean {
    if (this.airborne || this.landLag > 0 || !GUARD_STATES.includes(this.state)) return false;
    const held = this.controls.held;
    const back = attackerX > this.x ? !!held.left && !held.right : !!held.right && !held.left;
    if (!back) return false;
    if (level === 'low') return !!held.down;
    if (level === 'overhead') return !held.down;
    return true;
  }

  /**
   * Is a parry window open against this hit? On the ground, free, the attacker in front, at the right
   * height: a low attack needs the ↘ tap; a high one (jumping) a standing tap; the rest, either.
   */
  isParrying(attackerX: number, level: HitLevel = 'mid'): boolean {
    if (this.parryWindow <= 0 || this.airborne || this.landLag > 0 || !PARRY_STATES.includes(this.state)) return false;
    if (attackerX !== this.x && Math.sign(attackerX - this.x) !== this.facing) return false;
    if (level === 'low') return this.parryLow;
    if (level === 'overhead') return !this.parryLow;
    return true;
  }

  /** Can the hit it's landing now be parried? Normals and the plain uppercut; not the rush or any MAX. */
  get parryableHit(): boolean {
    if (this.state === 'attack') return true;
    return this.state === 'special' && this.specialKind === 'rising' && !this.maxSpecial;
  }

  /** Parried the opponent's hit: the window closes and the lockout clears (the next hit can be parried too). */
  parried(): void {
    this.parryWindow = 0;
    this.parryLock = 0;
    this.vx = 0;
  }

  /** A quick burst forward (1) or back (-1). */
  startDash(dir: 1 | -1): void {
    this.dashDir = dir;
    this.crouching = false;
    this.attack = null;
    this.setState('dash');
  }

  /**
   * Records this frame's stick direction (for the commands) and button presses (for the cancel
   * buffer). The match calls it during the hit's freeze too, so a command typed then still counts.
   */
  readInput(): void {
    this.inputClock++;
    this.motion.push(directionFrom(this.controls.held, this.facing));
    for (const b of [...ATTACKS, 'special'] as const) if (this.controls.pressed(b)) this.pressedAt[b] = this.inputClock;
  }

  /** Was the button pressed this frame or, with `buffered`, within the last CANCEL.buffer frames? */
  private pressedRecently(b: Button, buffered: boolean): boolean {
    if (this.controls.pressed(b)) return true;
    const at = this.pressedAt[b];
    return buffered && at !== undefined && this.inputClock - at <= CANCEL.buffer;
  }

  /** The uppercut or rush connected moments ago and the meter is full: the MAX command cancels it (SUPER_CANCEL). */
  get superCancelable(): boolean {
    if (this.state !== 'special' || this.maxSpecial || !this.meterFull || this.parriedNow) return false;
    const at =
      this.specialKind === 'rising' && this.risingHits > 0
        ? this.risingHitAt
        : this.specialKind === 'rush' && this.rushHits > 0
          ? this.rushHitAt
          : null;
    return at !== null && this.t - at <= SUPER_CANCEL.window;
  }

  /** A light or medium normal on the ground that hit or was blocked (not parried): a special can cancel it. */
  get cancelable(): boolean {
    return (
      this.state === 'attack' &&
      !this.airborne &&
      this.attackHit &&
      !this.parriedNow &&
      CANCEL.moves.includes(this.attackName)
    );
  }

  /**
   * Recovering from something that missed or was blocked: an attack or special past its hits, an
   * uppercut coming down, or landing. A hit now is a punish counter (PUNISH).
   */
  get recovering(): boolean {
    if (this.landLag > 0) return true;
    const a = this.attack;
    if (this.state === 'attack' && a && !this.airborne) return this.t > a.startup + a.active;
    if (this.state !== 'special') return false;
    if (this.specialKind === 'projectile') return this.t > this.def.special.startup;
    if (this.specialKind === 'rising') return this.t > this.def.rising.startup && this.vy <= 0;
    return this.t >= this.def.rush.startup + this.rushDuration;
  }

  /** Its attack got parried: stays stuck longer (on the ground, a longer recovery; in the air, on landing). */
  staggered(frames: number): void {
    this.parriedNow = true;
    if (this.state === 'attack' && this.attack && !this.airborne) this.attack.recovery += frames;
    else this.stagger += frames;
  }

  /** A fresh forward tap (→ or ↘), free on the ground and out of the lockout, opens the parry window. */
  private updateParry(window: number): void {
    if (this.parryWindow > 0) this.parryWindow--;
    if (this.parryLock > 0) this.parryLock--;
    const forward = this.facing === 1 ? 'right' : 'left';
    if (this.parryLock > 0 || this.airborne || !PARRY_STATES.includes(this.state)) return;
    if (!this.controls.pressed(forward)) return;
    this.parryWindow = window;
    this.parryLock = PARRY.lockout;
    this.parryLow = !!this.controls.held.down;
  }

  private inputDirection(): number {
    const h = this.controls.held;
    return (h.right ? 1 : 0) - (h.left ? 1 : 0);
  }

  /** The button becomes the right attack: standing, crouching (holding ↓) or in the air. */
  moveFor(button: AttackName): MoveName {
    if (this.airborne) return `j${button}`;
    return this.controls.held.down ? `c${button}` : button;
  }

  startAttack(button: AttackName, arena: Arena): void {
    const name = this.moveFor(button);
    this.attack = { ...this.def.attacks[name] };
    this.attackName = name;
    this.attackHit = false;
    this.parriedNow = false;
    this.crouching = name.startsWith('c');
    if (!this.airborne) this.vx = 0;
    this.setState('attack');
    arena.attackStarted(this);
  }

  /** the current throw grabbed (otherwise, it whiffed and stays open for a while) */
  throwHit = false;
  /** which way the current throw flings the opponent */
  throwDir: 1 | -1 = 1;

  /** Where the thrower is in the throw: reaching, holding the opponent up, heaving them, or done. */
  get throwPhase(): 'reach' | 'hold' | 'heave' | 'done' {
    if (!this.throwHit || this.t <= THROW.startup) return 'reach';
    const t = this.t - THROW.startup;
    if (t <= THROW.hold) return 'hold';
    return t <= THROW.hold + THROW.heave ? 'heave' : 'done';
  }

  startThrow(): void {
    this.throwHit = false;
    this.attack = null;
    this.vx = 0;
    this.crouching = false;
    this.setState('throw');
  }

  /** where a throw carries it (only while thrown) */
  throwPath: ThrowPath | null = null;

  /** Grabbed: held up in front of the thrower, then flung along `path` (see THROW). */
  beThrown(path: ThrowPath): void {
    this.crouching = false;
    this.attack = null;
    this.vx = 0;
    this.vy = 0;
    this.x = path.from;
    this.y = 0;
    this.throwPath = path;
    this.setState('thrown');
  }

  /** Follows the throw's arc on its own (no gravity); on the floor, hands over to the arena. */
  private updateThrown(arena: Arena): void {
    const p = this.throwPath!;
    // light punch + light kick held while still held up: breaks free
    const h = this.controls.held;
    if (this.t <= THROW_TECH && h.lp && h.lk) return arena.throwTeched(this);
    if (this.t <= THROW.hold) {
      this.x = p.from;
      this.y = (THROW.lift * this.t) / THROW.hold;
      return;
    }
    const k = Math.min(1, (this.t - THROW.hold) / THROW.flight);
    this.x = p.from + (p.to - p.from) * k;
    // from the lifted height, up to the top and down to the floor
    this.y = THROW.lift * (1 - k) + 4 * (p.peak - THROW.lift / 2) * k * (1 - k);
    if (k < 1) return;
    this.y = 0;
    this.throwPath = null;
    arena.throwLanded(this, p.dir);
  }

  /**
   * Falls to the floor (sweep, throw or air hit). Gets up on its own afterward. `juggle`: while
   * still in the air, a special or a MAX can hit it again (see juggleable).
   */
  knockDown(vx: number, vy: number, juggle = false): void {
    if (this.state !== 'knockdown') {
      this.juggleMoves = 0;
      this.juggleSource = undefined;
    }
    this.juggleOpen = juggle;
    this.crouching = false;
    this.attack = null;
    this.vx = vx;
    this.vy = vy;
    this.stun = KNOCKDOWN_FRAMES;
    this.setState('knockdown');
  }

  /** The projectile (↓ ↘ → + punch). MAX: hits several times. */
  startSpecial(speed = 1, arena?: Arena, max = false, share = 1): void {
    this.specialSpeed = speed;
    this.cooldown = this.def.special.cooldown;
    this.beginSpecial('projectile', 1, max, share, arena);
  }

  /** The rising uppercut (→ ↓ ↘ + punch). MAX: much stronger, invincible all the way up. */
  startRising(power = 1, arena?: Arena, max = false, share = 1): void {
    this.cooldowns.rising = this.def.rising.cooldown;
    this.beginSpecial('rising', power, max, share, arena);
    this.attack = {
      startup: 0,
      active: 0,
      recovery: 0,
      damage: splitDamage(Math.round(this.def.rising.damage * power * share * (max ? MAX.rising.damage : 1)), max),
      reach: this.def.rising.reach,
      y: Math.round(this.def.height * 0.3),
      h: this.def.height,
      push: this.def.rising.push,
      knockdown: false,
    };
    this.risingHits = 0;
    if (!max) arena?.specialStarted(this, this.def.rising.name);
  }

  /** The spinning rush (↓ ↙ ← + kick). MAX: more hits, stronger, goes further. */
  startRush(length = 1, arena?: Arena, max = false, share = 1): void {
    const r = this.def.rush;
    this.cooldowns.rush = r.cooldown;
    this.beginSpecial('rush', length, max, share, arena);
    this.rushHits = 0;
    this.attack = {
      startup: 0,
      active: 0,
      recovery: 0,
      damage: splitDamage(Math.round(r.damage * share * (max ? MAX.rush.damage : 1)), max),
      reach: r.reach,
      y: r.y,
      h: r.h,
      push: r.push,
    };
    if (!max) arena?.specialStarted(this, r.name);
  }

  private beginSpecial(kind: SpecialKind, power: number, max: boolean, share: number, arena?: Arena): void {
    this.specialKind = kind;
    this.specialPower = power;
    this.specialDamage = share;
    this.maxSpecial = max;
    this.attackHit = false;
    this.parriedNow = false;
    this.vx = 0;
    this.crouching = false;
    this.motion.clear();
    this.setState('special');
    if (max) {
      this.meter = 0;
      arena?.superStarted(this, this.specialName);
    }
  }

  update(opponent: Fighter, arena: Arena): void {
    this.t++;
    if (this.cooldown > 0) this.cooldown--;
    if (this.cooldowns.rising > 0) this.cooldowns.rising--;
    if (this.cooldowns.rush > 0) this.cooldowns.rush--;
    if (this.flash > 0) this.flash--;
    this.readInput();
    if (this.state === 'thrown') return this.updateThrown(arena);
    if (!arena.locked) this.updateParry(arena.parryWindow);

    switch (this.state) {
      case 'idle':
      case 'walk':
      case 'jump':
      case 'crouch':
        this.updateFree(arena);
        break;
      case 'attack': {
        // pressed light punch and, right after, light kick (or the other way around): becomes a throw
        const other = this.attackName === 'lp' ? 'lk' : this.attackName === 'lk' ? 'lp' : null;
        if (other && this.t <= THROW.window && this.controls.pressed(other)) {
          this.startThrow();
          break;
        }
        // a light or medium normal that connected turns into a special: the combo goes on
        if (this.cancelable && this.trySpecials(arena, true)) break;
        const a = this.attack!;
        const active = this.t > a.startup && this.t <= a.startup + a.active;
        if (active && !this.attackHit) arena.tryHit(this, opponent, a);
        if (this.t >= a.startup + a.active + a.recovery)
          this.setState(this.airborne ? 'jump' : this.crouching ? 'crouch' : 'idle');
        break;
      }
      case 'throw':
        if (this.t === THROW.startup) {
          // holding back, throws backward; otherwise, forward
          const h = this.controls.held;
          const back = this.facing === 1 ? h.left && !h.right : h.right && !h.left;
          this.throwDir = (back ? -this.facing : this.facing) as 1 | -1;
          this.throwHit = arena.tryThrow(this, opponent, this.throwDir);
        }
        // the heave starts: on a back throw, turns around to toss the body over toward the other side
        if (this.throwHit && this.t === THROW.startup + THROW.hold + 1) this.facing = this.throwDir;
        if (this.t >= (this.throwHit ? THROW.frames : THROW.whiff)) this.setState('idle');
        break;
      case 'special': {
        // a special that connected turns into a MAX (only a MAX command counts here)
        const pick = this.superCancelable ? this.pickSpecial(true) : null;
        if (pick?.max) {
          this.startPicked(pick, arena);
          break;
        }
        this.updateSpecial(opponent, arena);
        break;
      }
      case 'dash': {
        const d = this.dashDir === 1 ? DASH.forward : DASH.back;
        // full speed, easing off over the last third
        const ease = Math.min(1, ((d.frames - this.t) / d.frames) * 3);
        this.vx = this.facing * this.dashDir * d.speed * ease;
        if (this.t >= d.frames) {
          this.vx = 0;
          this.setState('idle');
        }
        break;
      }
      case 'hit':
      case 'block':
        this.vx *= 0.85;
        this.stun--;
        if (this.stun <= 0 && !this.airborne) this.setState(this.crouching ? 'crouch' : 'idle');
        break;
      case 'knockdown':
        // time lying down only counts after reaching the floor
        this.vx *= this.airborne ? 0.98 : 0.8;
        if (!this.airborne && --this.stun <= 0) this.setState('getup');
        break;
      case 'getup':
        this.vx = 0;
        if (this.t >= GETUP_FRAMES) this.setState('idle');
        break;
      case 'ko':
        this.vx *= this.airborne ? 0.98 : 0.8;
        break;
      case 'win':
        this.vx = 0;
        break;
    }

    this.applyPhysics();
  }

  private updateSpecial(opponent: Fighter, arena: Arena): void {
    switch (this.specialKind) {
      case 'projectile': {
        const sp = this.def.special;
        if (this.t === sp.startup) arena.spawnProjectile(this);
        if (this.t >= sp.startup + sp.recovery) this.setState('idle');
        break;
      }
      case 'rising': {
        const r = this.def.rising;
        if (this.t === r.startup) {
          // leaves the ground; the fall ends in applyPhysics (and then stays still for "recovery" frames)
          this.vy = r.rise * this.specialPower * (this.maxSpecial ? MAX.rising.rise : 1);
          this.vx = this.facing * r.forward;
        }
        // the first hit only while rising; the MAX one's next ones SPLIT_REHIT frames apart, while still
        // in the air; the last one knocks down
        const split = hitSplit(this.maxSpecial);
        const more = this.risingHits > 0 && this.risingHits < split;
        if (more && this.t - this.risingHitAt >= SPLIT_REHIT) this.attackHit = false;
        const window = this.risingHits === 0 ? this.vy > 0 : more && this.airborne;
        if (this.t >= r.startup && window && !this.attackHit) {
          this.attack!.knockdown = this.risingHits === split - 1;
          arena.tryHit(this, opponent, this.attack!);
          if (this.attackHit) {
            this.risingHits++;
            this.risingHitAt = this.t;
          }
        }
        break;
      }
      case 'rush': {
        const r = this.def.rush;
        const duration = this.rushDuration;
        if (this.rushing) {
          this.vx = this.facing * r.speed;
          // each hit has its turn; the last one knocks down
          const hits = this.rushHitCount;
          const every = Math.max(1, Math.floor(duration / hits));
          if ((this.t - r.startup - 1) % every === 0) this.attackHit = false;
          if (!this.attackHit && this.rushHits < hits) {
            this.attack!.knockdown = this.rushHits === hits - 1;
            arena.tryHit(this, opponent, this.attack!);
            if (this.attackHit) {
              this.rushHits++;
              this.rushHitAt = this.t;
            }
          }
        } else this.vx = 0;
        if (this.t >= r.startup + duration + r.recovery) this.setState('idle');
        break;
      }
    }
  }

  private updateFree(arena: Arena): void {
    const c = this.controls;
    if (arena.locked) {
      if (!this.airborne) {
        this.vx = 0;
        this.crouching = false;
        if (this.state !== 'idle') this.setState('idle');
      }
      return;
    }

    // crouching to jump: still on the ground, can only do a special (so [↓] ↑ + kick doesn't jump)
    if (this.state === 'jump' && !this.airborne) {
      if (this.trySpecials(arena)) return;
      this.vx = 0;
      if (this.t >= JUMP_SQUAT) this.launch();
      return;
    }
    // just landed from a jump
    if (this.landLag > 0) {
      this.landLag--;
      this.vx = 0;
      return;
    }

    if (!this.airborne && this.trySpecials(arena)) return;
    // throw: light punch + light kick together, standing on the ground
    const lightPair = (c.pressed('lp') && c.held.lk) || (c.pressed('lk') && c.held.lp);
    if (lightPair && !this.airborne && !c.held.down) return this.startThrow();
    const dir = this.inputDirection();
    // if two are pressed together, the stronger one wins
    const attack = HEAVY_FIRST.find(b => c.pressed(b));
    if (attack) return this.startAttack(attack, arena);
    if (this.airborne) return;

    // → → dashes, ← ← backdashes (not while crouching)
    if (!c.held.down) {
      if (this.motion.doubleTap(6, DASH.window)) return this.startDash(1);
      if (this.motion.doubleTap(4, DASH.window)) return this.startDash(-1);
    }

    // crouching: doesn't walk, and holding back blocks low
    if (c.held.down) {
      this.vx = 0;
      this.crouching = true;
      if (this.state !== 'crouch') this.setState('crouch');
      return;
    }
    this.crouching = false;

    const { speed } = this.def.stats;
    if (c.held.up) {
      // the direction at press time counts, unless it changes during the crouch
      this.jumpDir = Math.sign(dir) as -1 | 0 | 1;
      this.vx = 0;
      this.setState('jump');
      return;
    }
    const goingBack = dir !== 0 && dir !== this.facing;
    this.vx = dir * speed * (goingBack ? 0.75 : 1);
    const next: FighterState = dir === 0 ? 'idle' : 'walk';
    if (this.state !== next) this.setState(next);
  }

  /**
   * The specials, on the ground. The button's strength changes each one (speed, height, distance).
   * With the meter full, the double command does the MAX version (no cooldown: the meter pays):
   *   motion: ↓ ↘ → ↓ ↘ → + punch (shot), + kick (uppercut); ↓ ↙ ← ↓ ↙ ← + kick (spin)
   *   charge: [←] → ← → + punch (shot), + kick (spin); [↙] ↘ ↙ ↗ + kick (uppercut)
   * The ESP button: alone = shot, with ↓ = uppercut, with ← or → = spin;
   * with an attack button held and the meter full, the MAX one. A charge teacher must charge for it too.
   * The shortcut deals less damage than the command (SHORTCUT_DAMAGE).
   */
  private trySpecials(arena: Arena, buffered = false): boolean {
    const pick = this.pickSpecial(buffered);
    if (!pick) return false;
    this.startPicked(pick, arena);
    return true;
  }

  private startPicked(pick: PickedSpecial, arena: Arena): void {
    const { kind, power, max } = pick;
    const share = pick.shortcut ? SHORTCUT_DAMAGE : 1;
    if (kind === 'projectile') this.startSpecial(power, arena, max, share);
    else if (kind === 'rising') this.startRising(power, arena, max, share);
    else this.startRush(power, arena, max, share);
  }

  /** Which special the buttons ask for now (null: none), with its strength. */
  private pickSpecial(buffered = false): PickedSpecial | null {
    const c = this.controls;
    const m = this.motion;
    const pressed = (b: Button) => this.pressedRecently(b, buffered);
    const punch = [...PUNCHES].reverse().find(pressed);
    const kick = [...KICKS].reverse().find(pressed);
    const full = this.meterFull;
    const { rising, rush } = this.cooldowns;
    const shot = this.cooldown === 0;
    const charge = this.def.inputs === 'charge';
    const projectile = (power: number, max = false) => ({ kind: 'projectile' as const, power, max });
    const up = (power: number, max = false) => ({ kind: 'rising' as const, power, max });
    const spin = (power: number, max = false) => ({ kind: 'rush' as const, power, max });
    // the uppercut done with a kick: same strength as the matching punch
    const kickPower = (k: (typeof KICKS)[number]) => RISING_POWER[PUNCHES[KICKS.indexOf(k)]];

    if (charge) {
      if (full && kick && m.chargeDownSuper()) return up(kickPower(kick), true);
      if (full && punch && m.chargeBackSuper()) return projectile(SPECIAL_SPEED[punch], true);
      if (full && kick && m.chargeBackSuper()) return spin(RUSH_LENGTH[kick], true);
      if (kick && rising === 0 && m.chargeDownUp()) return up(kickPower(kick));
      if (punch && shot && m.chargeBackForward()) return projectile(SPECIAL_SPEED[punch]);
      if (kick && rush === 0 && m.chargeBackForward()) return spin(RUSH_LENGTH[kick]);
    } else {
      if (full && punch && m.doubleQuarterCircleForward()) return projectile(SPECIAL_SPEED[punch], true);
      if (full && kick && m.doubleQuarterCircleForward()) return up(kickPower(kick), true);
      if (full && kick && m.doubleQuarterCircleBack()) return spin(RUSH_LENGTH[kick], true);
      // → ↓ ↘ before ↓ ↘ →: both end similarly
      if (punch && rising === 0 && m.dragonPunch()) return up(RISING_POWER[punch]);
      if (punch && shot && m.quarterCircleForward()) return projectile(SPECIAL_SPEED[punch]);
      if (kick && rush === 0 && m.quarterCircleBack()) return spin(RUSH_LENGTH[kick]);
    }

    if (!pressed('special')) return null;
    const short = (p: PickedSpecial): PickedSpecial => ({ ...p, shortcut: true });
    // in a cancel, an attack button pressed during the hit's freeze counts even if already let go
    const max = full && ATTACKS.some(b => c.held[b] || pressed(b));
    if (c.held.down) return (max || rising === 0) && (!charge || m.downCharged) ? short(up(1, max)) : null;
    if (c.held.left || c.held.right)
      return (max || rush === 0) && (!charge || m.backCharged) ? short(spin(1, max)) : null;
    return (max || shot) && (!charge || m.backCharged) ? short(projectile(1, max)) : null;
  }

  /** Leaves the ground: the jump arc stays fixed until landing, as in Street Fighter. */
  private launch(): void {
    const dir = this.inputDirection();
    if (dir !== 0) this.jumpDir = Math.sign(dir) as -1 | 1;
    this.jumpV0 = this.def.stats.jump * JUMP_BOOST;
    this.vy = this.jumpV0;
    this.vx = this.jumpDir * this.def.stats.speed * JUMP_FORWARD;
  }

  private applyPhysics(): void {
    this.x += this.vx;
    if (this.y > 0 || this.vy > 0) {
      this.vy -= GRAVITY;
      this.y += this.vy;
      if (this.y <= 0) {
        this.y = 0;
        const fall = -this.vy;
        this.vy = 0;
        if (this.state === 'ko') {
          // the body bounces (the sideways drift carries on in the air)
          const up = Math.max(fall * KO_BOUNCE.keep, this.bounces === 0 ? KO_BOUNCE.first : 0);
          if (up >= KO_BOUNCE.min) {
            this.vy = up;
            this.bounces++;
          }
        } else if (this.state === 'special' && this.specialKind === 'rising') {
          // whiffed uppercut: stays stuck for a while (and can't block) on landing
          this.landLag = this.def.rising.recovery + this.stagger;
          this.stagger = 0;
          this.vx = 0;
          this.setState('idle');
        } else if (this.state === 'jump' || this.state === 'attack') {
          this.crouching = false;
          this.landLag = JUMP_LANDING + this.stagger;
          this.stagger = 0;
          this.vx = 0;
          this.setState('idle');
        }
      }
    }
  }
}
