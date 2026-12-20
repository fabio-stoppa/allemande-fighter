// A fighter: states, movement and attacks. Draws nothing.
import {
  CROUCH_HEIGHT,
  GETUP_FRAMES,
  GRAVITY,
  JUMP_BOOST,
  JUMP_FORWARD,
  JUMP_LANDING,
  JUMP_SQUAT,
  KNOCKDOWN_FRAMES,
  RISING_POWER,
  RUSH_LENGTH,
  SPECIAL_SPEED,
  THROW,
} from './config.ts';
import type { Controls } from './controls.ts';
import { directionFrom, MotionBuffer } from './motion.ts';
import {
  KICKS,
  PUNCHES,
  type AttackData,
  type AttackName,
  type Box,
  type FighterData,
  type HitLevel,
  type MoveName,
  type Pose,
  type SpecialKind,
} from './types.ts';

export type FighterState =
  | 'idle'
  | 'walk'
  | 'jump'
  | 'crouch'
  | 'attack'
  | 'special'
  | 'throw'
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
  tryHit(attacker: Fighter, target: Fighter, attack: AttackData): void;
  spawnProjectile(owner: Fighter): void;
  attackStarted(fighter: Fighter): void;
  /** the uppercut or the spinning rush started (the projectile reports via spawnProjectile) */
  specialStarted(fighter: Fighter, name: string): void;
  /** the throw's hand arrived: grabs (true), whiffs or gets broken (false) */
  tryThrow(attacker: Fighter, target: Fighter, dir: 1 | -1): boolean;
}

const HEAVY_FIRST: readonly AttackName[] = ['hp', 'hk', 'mp', 'mk', 'lp', 'lk'];
const FREE_STATES: readonly FighterState[] = ['idle', 'walk', 'jump', 'crouch'];
/** States in which blocking is possible (holding back). */
const GUARD_STATES: readonly FighterState[] = ['idle', 'walk', 'crouch', 'block'];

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
  /** how many times the spinning rush has already hit */
  rushHits = 0;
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

  constructor(def: FighterData, controls: Controls, side: Side) {
    this.def = def;
    this.controls = controls;
    this.side = side;
  }

  get maxHp(): number {
    return this.def.stats.hp;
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
      default:
        return this.state;
    }
  }

  /** Down or getting up: nothing hits (as in Street Fighter). */
  get invulnerable(): boolean {
    if (this.state === 'special' && this.specialKind === 'rising')
      return this.t <= this.def.rising.startup + this.def.rising.invuln;
    return this.state === 'knockdown' || this.state === 'getup';
  }

  /** Frames the spinning rush lasts (heavy kick goes further). */
  get rushDuration(): number {
    return Math.round(this.def.rush.duration * this.specialPower);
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
    // throw: reaching out and pulling; the throwing frame only shows if it grabbed
    if (this.state === 'throw') return this.throwHit ? 1 : 0;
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
    this.motion.clear();
    this.setState('idle');
  }

  setState(state: FighterState): void {
    this.state = state;
    this.t = 0;
  }

  hurtbox(): Box {
    const half = this.def.width / 2;
    const down = this.state === 'ko' || this.state === 'knockdown';
    const height = down ? 20 : this.crouching ? Math.round(this.def.height * CROUCH_HEIGHT) : this.def.height;
    return { x1: this.x - half, x2: this.x + half, y1: this.y, y2: this.y + height };
  }

  /** The current attack's area in the world. */
  hitbox(attack: AttackData): Box {
    const x1 = this.facing === 1 ? this.x : this.x - attack.reach;
    return { x1, x2: x1 + attack.reach, y1: this.y + attack.y, y2: this.y + attack.y + attack.h };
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
    this.crouching = name.startsWith('c');
    if (!this.airborne) this.vx = 0;
    this.setState('attack');
    arena.attackStarted(this);
  }

  /** the current throw grabbed (otherwise, it whiffed and stays open for a while) */
  throwHit = false;

  startThrow(): void {
    this.throwHit = false;
    this.attack = null;
    this.vx = 0;
    this.crouching = false;
    this.setState('throw');
  }

  /** Falls to the floor (sweep, throw or air hit). Gets up on its own afterward. */
  knockDown(vx: number, vy: number): void {
    this.crouching = false;
    this.attack = null;
    this.vx = vx;
    this.vy = vy;
    this.stun = KNOCKDOWN_FRAMES;
    this.setState('knockdown');
  }

  /** The projectile (↓ ↘ → + punch). */
  startSpecial(speed = 1): void {
    this.specialSpeed = speed;
    this.cooldown = this.def.special.cooldown;
    this.beginSpecial('projectile', 1);
  }

  /** The rising uppercut (→ ↓ ↘ + punch). */
  startRising(power = 1, arena?: Arena): void {
    this.cooldowns.rising = this.def.rising.cooldown;
    this.beginSpecial('rising', power);
    this.attack = {
      startup: 0,
      active: 0,
      recovery: 0,
      damage: Math.round(this.def.rising.damage * power),
      reach: this.def.rising.reach,
      y: Math.round(this.def.height * 0.3),
      h: this.def.height,
      push: this.def.rising.push,
      knockdown: true,
    };
    arena?.specialStarted(this, this.def.rising.name);
  }

  /** The spinning rush (↓ ↙ ← + kick). */
  startRush(length = 1, arena?: Arena): void {
    const r = this.def.rush;
    this.cooldowns.rush = r.cooldown;
    this.beginSpecial('rush', length);
    this.rushHits = 0;
    this.attack = {
      startup: 0,
      active: 0,
      recovery: 0,
      damage: r.damage,
      reach: r.reach,
      y: r.y,
      h: r.h,
      push: r.push,
    };
    arena?.specialStarted(this, r.name);
  }

  private beginSpecial(kind: SpecialKind, power: number): void {
    this.specialKind = kind;
    this.specialPower = power;
    this.attackHit = false;
    this.vx = 0;
    this.crouching = false;
    this.motion.clear();
    this.setState('special');
  }

  update(opponent: Fighter, arena: Arena): void {
    this.t++;
    if (this.cooldown > 0) this.cooldown--;
    if (this.cooldowns.rising > 0) this.cooldowns.rising--;
    if (this.cooldowns.rush > 0) this.cooldowns.rush--;
    if (this.flash > 0) this.flash--;
    this.motion.push(directionFrom(this.controls.held, this.facing));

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
          this.throwHit = arena.tryThrow(this, opponent, (back ? -this.facing : this.facing) as 1 | -1);
        }
        if (this.t >= (this.throwHit ? THROW.frames : THROW.whiff)) this.setState('idle');
        break;
      case 'special':
        this.updateSpecial(opponent, arena);
        break;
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
          this.vy = r.rise * this.specialPower;
          this.vx = this.facing * r.forward;
        }
        // only hits while rising
        if (this.t >= r.startup && this.vy > 0 && !this.attackHit) arena.tryHit(this, opponent, this.attack!);
        break;
      }
      case 'rush': {
        const r = this.def.rush;
        const duration = this.rushDuration;
        if (this.rushing) {
          this.vx = this.facing * r.speed;
          // each hit has its turn; the last one knocks down
          const every = Math.max(1, Math.floor(duration / r.hits));
          if ((this.t - r.startup - 1) % every === 0) this.attackHit = false;
          if (!this.attackHit && this.rushHits < r.hits) {
            this.attack!.knockdown = this.rushHits === r.hits - 1;
            arena.tryHit(this, opponent, this.attack!);
            if (this.attackHit) this.rushHits++;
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

    // crouching to jump: still on the ground, can't do anything else
    if (this.state === 'jump' && !this.airborne) {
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

    // the specials; the button strength changes each one (speed, height, distance)
    const punch = [...PUNCHES].reverse().find(b => c.pressed(b));
    const kick = [...KICKS].reverse().find(b => c.pressed(b));
    if (!this.airborne) {
      const { rising, rush } = this.cooldowns;
      // → ↓ ↘ before ↓ ↘ →: both end similarly
      if (punch && rising === 0 && this.motion.dragonPunch()) return this.startRising(RISING_POWER[punch], arena);
      if (punch && this.cooldown === 0 && this.motion.quarterCircleForward())
        return this.startSpecial(SPECIAL_SPEED[punch]);
      if (kick && rush === 0 && this.motion.quarterCircleBack()) return this.startRush(RUSH_LENGTH[kick], arena);
      // ESP button (touch and CPU): alone = projectile, with ↓ = uppercut, with ← or → = spinning rush
      if (c.pressed('special')) {
        if (c.held.down) {
          if (rising === 0) return this.startRising(1, arena);
        } else if (c.held.left || c.held.right) {
          if (rush === 0) return this.startRush(1, arena);
        } else if (this.cooldown === 0) return this.startSpecial();
      }
    }
    // throw: light punch + light kick together, standing on the ground
    const lightPair = (c.pressed('lp') && c.held.lk) || (c.pressed('lk') && c.held.lp);
    if (lightPair && !this.airborne && !c.held.down) return this.startThrow();
    const dir = this.inputDirection();
    // if two are pressed together, the stronger one wins
    const attack = HEAVY_FIRST.find(b => c.pressed(b));
    if (attack) return this.startAttack(attack, arena);
    if (this.airborne) return;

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
        this.vy = 0;
        if (this.state === 'special' && this.specialKind === 'rising') {
          // whiffed uppercut: stays stuck for a while (and can't block) on landing
          this.landLag = this.def.rising.recovery;
          this.vx = 0;
          this.setState('idle');
        } else if (this.state === 'jump' || this.state === 'attack') {
          this.crouching = false;
          this.landLag = JUMP_LANDING;
          this.vx = 0;
          this.setState('idle');
        }
      }
    }
  }
}
