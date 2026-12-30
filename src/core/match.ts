// Fight rules: rounds, time, hits, blocking, projectiles.
// Doesn't draw or play sound: reports what happened through `events`.
import {
  AIR_TUCK,
  FPS,
  JUGGLE,
  MARGIN,
  MAX,
  METER,
  PARRY,
  PUNISH,
  ROUND_TIME,
  ROUNDS_TO_WIN,
  THROW,
  W,
  comboScale,
  hitSplit,
  splitDamage,
  STUN_DECAY,
  stunDecay,
} from './config.ts';
import type { Controls } from './controls.ts';
import { Fighter, type Arena } from './fighter.ts';
import { type AttackData, type Box, type FighterData, type HitLevel, type SpecialData } from './types.ts';

export type Phase = 'intro' | 'fight' | 'ko' | 'end';

export type MatchEvent =
  | { type: 'round'; round: number }
  | { type: 'fight' }
  | { type: 'attack'; fighter: Fighter }
  | { type: 'special'; fighter: Fighter; name: string }
  | { type: 'super'; fighter: Fighter; name: string }
  /** the fighter's special meter just reached the top */
  | { type: 'meterFull'; fighter: Fighter }
  | { type: 'hit'; target: Fighter; x: number; y: number; damage: number }
  | { type: 'block'; target: Fighter; x: number; y: number }
  /** the target parried the hit (tapped forward on time): nothing went through */
  | { type: 'parry'; target: Fighter; x: number; y: number }
  /** the target got hit while recovering (see Fighter.recovering): extra damage and stun */
  | { type: 'punish'; target: Fighter; x: number; y: number }
  | { type: 'throw'; fighter: Fighter; target: Fighter }
  | { type: 'tech'; x: number; y: number }
  | { type: 'ko'; target: Fighter }
  | { type: 'clash'; x: number; y: number }
  /** a shot hit someone (or their guard), or died meeting another one: its impact plays at x, y (y above the floor) */
  | { type: 'shotLanded'; owner: Fighter; x: number; y: number; max: boolean }
  | { type: 'roundOver'; winner: Fighter | null; reason: 'ko' | 'time' }
  | { type: 'win'; fighter: Fighter };

export interface Projectile {
  owner: Fighter;
  x: number;
  y: number;
  vx: number;
  special: SpecialData;
  t: number;
  dead: boolean;
  /** hits left (the MAX one hits several times) */
  hits: number;
  /** frames standing still on the target before it can hit again */
  wait: number;
  max: boolean;
}

export interface MatchOptions {
  roundTime?: number;
  roundsToWin?: number;
  /** width of the whole stage (the camera moves across it) */
  width?: number;
  /** screen width: the two fighters are never further apart than this */
  screen?: number;
}

/** Round announcement: long enough for the fighters' intro animation to be seen before "LUTEM!". */
export const INTRO_FRAMES = 150;
export const KO_FRAMES = 170;
export const WIN_POSE_FRAME = 70;
const HITSTOP = 5;
const BLOCK_STUN = 12;
const CHIP = 0.15; // fraction of the damage that goes through a block

/** How the attack hits: the height (for blocking) and whether it knocks down. */
export interface HitInfo {
  level?: HitLevel;
  knockdown?: boolean;
  /** who hit (fills their meter) */
  by?: Fighter;
  /** a forward tap on time parries it (normals, the plain shot and uppercut) */
  parryable?: boolean;
  /** a shot: parrying it doesn't stagger its owner (far away) */
  shot?: boolean;
  /** the move this hit belongs to (the attack's data, the shot): a multi-hit move counts once in a combo */
  source?: object;
  /** a special or a MAX: the fall it causes can be juggled, and it can juggle (see JUGGLE) */
  juggle?: boolean;
  /** the uppercut: the body it knocks down flies up high (JUGGLE.launch) */
  launch?: boolean;
}

/** Where a shot hits: its core (the drawing has tips and a trail around it). */
export function shotBox(p: Projectile): Box {
  const r = p.special.size * 0.3;
  return { x1: p.x - r, x2: p.x + r, y1: p.y - r, y2: p.y + r };
}

/** The shot leaving its owner's hands. */
export function newProjectile(owner: Fighter): Projectile {
  const max = owner.maxSpecial;
  const base = owner.def.special;
  const m = MAX.projectile;
  // the MAX one: bigger, faster, hits several times (each hit weaker than a normal one)
  // and each of its hits lands as MAX_SPLIT hits, each with its share of the damage
  const full = base.damage * owner.specialDamage;
  const damage = max ? splitDamage(Math.max(1, Math.round(full * m.damage)), true) : Math.max(1, Math.round(full));
  const special = { ...base, damage, size: max ? Math.round(base.size * m.size) : base.size };
  return {
    owner,
    x: owner.x + owner.facing * 24,
    y: owner.y + owner.def.height * 0.6,
    vx: owner.facing * special.speed * owner.specialSpeed * (max ? m.speed : 1),
    special,
    t: 0,
    dead: false,
    hits: max ? m.hits * hitSplit(true) : 1,
    wait: 0,
    max,
  };
}

/** States in which you can't be thrown. */
const UNTHROWABLE = ['hit', 'block', 'knockdown', 'getup', 'ko', 'throw', 'thrown', 'jump'];
/** Short freeze when the hand closes on the opponent (the big one comes with the slam). */
const GRAB_STOP = 5;

export class Match implements Arena {
  readonly fighters: [Fighter, Fighter];
  readonly roundTime: number;
  readonly roundsToWin: number;
  readonly width: number;
  readonly screen: number;

  projectiles: Projectile[] = [];
  phase: Phase = 'intro';
  phaseT = 0;
  /** holds the clock of the knockout phase (the scene uses it during slow motion: the K.O. only comes in after) */
  holdPhase = false;
  round = 1;
  /** frames left on the clock */
  time = 0;
  /** short pause when an attack hits, for impact */
  hitstop = 0;
  /** frames a forward tap keeps the parry window open (training can widen it) */
  parryWindow: number = PARRY.window;
  roundWinner: Fighter | null = null;
  matchWinner: Fighter | null = null;
  roundEndReason: 'ko' | 'time' = 'ko';
  events: MatchEvent[] = [];
  /** the combo each side is taking: the last move that hit them and how many moves so far */
  private combos: [{ source?: object; moves: number }, { source?: object; moves: number }] = [
    { moves: 0 },
    { moves: 0 },
  ];
  /** the string of blocked moves each side is in, counted like a combo (see STUN_DECAY) */
  private blockStrings: [{ source?: object; moves: number }, { source?: object; moves: number }] = [
    { moves: 0 },
    { moves: 0 },
  ];
  /** each one's position in the previous frame (to know who is moving away) */
  private lastX: [number, number] = [0, 0];
  /** who threw each side (while that side is in the air) */
  private thrower: [Fighter | null, Fighter | null] = [null, null];

  constructor(defs: [FighterData, FighterData], controls: [Controls, Controls], options: MatchOptions = {}) {
    this.roundTime = options.roundTime ?? ROUND_TIME;
    this.roundsToWin = options.roundsToWin ?? ROUNDS_TO_WIN;
    this.width = options.width ?? W;
    this.screen = Math.min(this.width, options.screen ?? W);
    this.fighters = [new Fighter(defs[0], controls[0], 0), new Fighter(defs[1], controls[1], 1)];
    this.startRound();
  }

  get locked(): boolean {
    return this.phase !== 'fight';
  }

  get secondsLeft(): number {
    return Math.ceil(this.time / FPS);
  }

  startRound(): void {
    const [a, b] = this.fighters;
    // they start in the middle of the stage, as in the arcades
    a.reset(this.width / 2 - this.screen * 0.2);
    b.reset(this.width / 2 + this.screen * 0.2);
    this.lastX = [a.x, b.x];
    this.projectiles = [];
    this.time = this.roundTime * FPS;
    this.phase = 'intro';
    this.phaseT = 0;
    this.hitstop = 0;
    this.roundWinner = null;
    this.emit({ type: 'round', round: this.round });
  }

  /** Advances one frame. Returns the events that happened in it. */
  step(): MatchEvent[] {
    this.events = [];
    if (!(this.holdPhase && this.phase === 'ko')) this.phaseT++;
    if (this.hitstop > 0) {
      this.hitstop--;
      // the freeze doesn't eat inputs: a cancel typed during it still counts
      for (const f of this.fighters) f.readInput();
      return this.events;
    }

    const [a, b] = this.fighters;
    a.update(b, this);
    b.update(a, this);
    this.faceEachOther();
    this.separate();
    this.updateProjectiles();
    this.updatePhase();
    return this.events;
  }

  // ---------- Arena (called by the fighters) ----------

  attackStarted(fighter: Fighter): void {
    this.emit({ type: 'attack', fighter });
  }

  specialStarted(fighter: Fighter, name: string): void {
    this.emit({ type: 'special', fighter, name });
  }

  superStarted(fighter: Fighter, name: string): void {
    this.hitstop = MAX.freeze;
    this.emit({ type: 'super', fighter, name });
  }

  tryHit(attacker: Fighter, target: Fighter, attack: AttackData): void {
    if (target.state === 'ko') return;
    const juggle = attacker.state === 'special';
    if (target.invulnerable && !(juggle && target.juggleable(attack))) return;
    const box = attacker.hitbox(attack);
    const part = target.hurtBy(box);
    if (!part) return;
    attacker.attackHit = true;
    const y = (Math.max(box.y1, part.y1) + Math.min(box.y2, part.y2)) / 2;
    this.applyHit(
      target,
      attack.damage,
      attack.push,
      attacker.x,
      target.x - attacker.facing * (target.def.width / 2),
      y,
      {
        ...attack,
        by: attacker,
        parryable: attacker.parryableHit,
        source: attack,
        juggle,
        launch: juggle && attacker.specialKind === 'rising',
      },
    );
  }

  /**
   * The throw's hand arrived: grabs if close enough. dir: which way the
   * opponent is thrown. If both threw at the same time, they break free.
   */
  tryThrow(attacker: Fighter, target: Fighter, dir: 1 | -1): boolean {
    const reach = (attacker.def.width + target.def.width) / 2 + THROW.range;
    if (Math.abs(target.x - attacker.x) > reach) return false;
    if (target.state === 'throw' && !target.throwHit && target.t <= THROW.startup) {
      // both threw: they break free
      this.breakThrow(attacker, target);
      return false;
    }
    if (target.airborne || UNTHROWABLE.includes(target.state)) return false;
    // held right against the thrower's front; backward, the arc goes over the thrower's head
    // and lands on the other side; forward, a lower toss ahead
    const f = attacker.facing;
    const touch = (attacker.def.width + target.def.width) / 2;
    const from = attacker.x + f * (touch - 6);
    const back = dir !== f;
    const to = this.onStage(back ? attacker.x - f * (touch + 10) : from + f * THROW.ahead);
    const peak = attacker.def.height * (back ? THROW.over : THROW.toss);
    target.beThrown({ from, to, peak, dir });
    this.thrower[target.side] = attacker;
    this.hitstop = GRAB_STOP;
    this.emit({ type: 'throw', fighter: attacker, target });
    return true;
  }

  throwTeched(target: Fighter): void {
    const attacker = this.thrower[target.side] ?? this.fighters[1 - target.side];
    this.thrower[target.side] = null;
    target.throwPath = null;
    target.y = 0;
    this.breakThrow(attacker, target);
  }

  /** A broken throw: both let go and get pushed away from each other. */
  private breakThrow(a: Fighter, b: Fighter): void {
    for (const f of [a, b]) {
      f.setState('block');
      f.stun = 12;
      f.vx = (f.x < (a === f ? b.x : a.x) ? -1 : 1) * THROW.tech;
    }
    this.hitstop = 4;
    this.emit({ type: 'tech', x: (a.x + b.x) / 2, y: a.def.height * 0.6 });
  }

  throwLanded(target: Fighter, dir: 1 | -1): void {
    const attacker = this.thrower[target.side] ?? this.fighters[1 - target.side];
    this.thrower[target.side] = null;
    target.hp = Math.max(0, target.hp - THROW.damage);
    this.fill(attacker, THROW.damage * METER.hit);
    this.fill(target, THROW.damage * METER.taken);
    target.flash = 8;
    this.hitstop = HITSTOP;
    this.emit({ type: 'hit', target, x: target.x, y: 12, damage: THROW.damage });
    if (target.hp === 0) this.knockOut(target, dir);
    else target.knockDown(dir * 2, 0);
  }

  /** An x clamped to the stage's walls. */
  private onStage(x: number): number {
    return Math.min(this.width - MARGIN, Math.max(MARGIN, x));
  }

  spawnProjectile(owner: Fighter): void {
    this.projectiles.push(newProjectile(owner));
    this.emit({ type: 'special', fighter: owner, name: owner.specialName });
  }

  // ---------- rules ----------

  applyHit(
    target: Fighter,
    damage: number,
    push: number,
    fromX: number,
    x: number,
    y: number,
    info: HitInfo = {},
  ): void {
    const dir = fromX < target.x ? 1 : -1;
    // caught recovering: a punish counter (decided before the hit changes the target's state)
    const punish = target.recovering;
    if (info.parryable && target.isParrying(fromX, info.level)) {
      this.fill(target, damage * METER.parry);
      target.parried();
      if (info.by && !info.shot) info.by.staggered(PARRY.stagger);
      this.hitstop = PARRY.hitstop;
      this.emit({ type: 'parry', target, x, y });
      return;
    }
    const blocked = target.isBlocking(fromX, info.level);
    if (info.by) this.fill(info.by, damage * (blocked ? METER.block : METER.hit));
    this.fill(target, damage * (blocked ? METER.guarded : METER.taken));
    if (blocked) {
      target.hp = Math.max(1, target.hp - Math.ceil(damage * CHIP));
      // blocks low if holding ↙
      target.crouching = !!target.controls.held.down;
      const string = this.blockStrings[target.side];
      if (target.state !== 'block') string.moves = 0;
      if (string.moves === 0 || string.source !== info.source) {
        string.source = info.source;
        string.moves++;
      }
      target.setState('block');
      target.stun = Math.max(STUN_DECAY.min, BLOCK_STUN - stunDecay(string.moves - 1));
      target.vx = dir * push * 0.8;
      this.hitstop = 3;
      this.emit({ type: 'block', target, x, y });
      return;
    }

    // in a combo, each move after the first two does less (see comboScale); a punish counter, more
    const combo = this.combos[target.side];
    // a juggle (hitting a falling body) carries the combo on
    const juggled = target.state === 'knockdown';
    if (target.state !== 'hit' && !juggled) combo.moves = 0;
    if (juggled && target.juggleSource !== info.source) target.juggleMoves++;
    if (combo.moves === 0 || combo.source !== info.source) {
      combo.source = info.source;
      combo.moves++;
    }
    damage = Math.max(1, Math.round(damage * comboScale(combo.moves - 1) * (punish ? PUNISH.damage : 1)));
    target.hp = Math.max(0, target.hp - damage);
    target.flash = 8;
    this.hitstop = HITSTOP;
    if (punish) this.emit({ type: 'punish', target, x, y });
    this.emit({ type: 'hit', target, x, y, damage });
    if (target.hp === 0) {
      this.knockOut(target, dir);
    } else if (target.airborne || info.knockdown) {
      // whoever gets hit in the air falls; the sweep knocks down whoever is on the ground. A fall
      // from an air hit or from a special can be juggled; a sweep's can't
      const up = info.launch ? JUGGLE.launch : target.airborne ? 3 : 2.5;
      target.knockDown(dir * Math.max(1.5, push * 0.8), up, target.airborne || !!info.juggle);
      target.juggleSource = info.source;
    } else {
      target.setState('hit');
      // a long combo stuns less and less, so no link loops forever
      const stun = 16 + damage + (punish ? PUNISH.stun : 0) - stunDecay(combo.moves - 1);
      target.stun = Math.max(STUN_DECAY.min, stun);
      target.vx = dir * push;
    }
  }

  private knockOut(target: Fighter, dir: number): void {
    target.crouching = false;
    target.setState('ko');
    target.vy = 4;
    target.vx = dir * 3;
    this.emit({ type: 'ko', target });
  }

  private faceEachOther(): void {
    const [a, b] = this.fighters;
    for (const [me, other] of [
      [a, b],
      [b, a],
    ] as const) {
      if (!me.airborne && (me.state === 'idle' || me.state === 'walk') && me.x !== other.x) {
        me.facing = other.x > me.x ? 1 : -1;
      }
    }
  }

  /** Keeps the two from occupying the same place, leaving the stage or moving apart more than the screen. */
  private separate(): void {
    const [a, b] = this.fighters;
    this.keepOnScreen();
    this.pushApart();
    this.lastX = [a.x, b.x];
  }

  /**
   * The screen edge works as a wall: whoever is running outward gets stuck on it
   * (the other isn't dragged, unless both are moving apart).
   */
  private keepOnScreen(): void {
    const [a, b] = this.fighters;
    const [left, right] = a.x <= b.x ? [a, b] : [b, a];
    const excess = right.x - left.x - (this.screen - 2 * MARGIN);
    if (excess <= 0) return;
    const lastLeft = this.lastX[left.side];
    const lastRight = this.lastX[right.side];
    const outLeft = Math.max(0, lastLeft - left.x);
    const outRight = Math.max(0, right.x - lastRight);
    const total = outLeft + outRight;
    const share = total > 0 ? outLeft / total : 0.5;
    left.x += excess * share;
    right.x -= excess * (1 - share);
  }

  private pushApart(): void {
    const [a, b] = this.fighters;
    const minX = MARGIN;
    const maxX = this.width - MARGIN;
    for (let pass = 0; pass < 2; pass++) {
      a.x = Math.min(maxX, Math.max(minX, a.x));
      b.x = Math.min(maxX, Math.max(minX, b.x));
      // lying on the floor doesn't bump into anyone
      // nor does a thrown body (it flies over the thrower)
      if ([a, b].some(f => f.state === 'ko' || f.state === 'knockdown' || f.state === 'thrown')) return;
      const minDist = (a.def.width + b.def.width) / 2;
      const dx = b.x - a.x;
      // in the air, the tucked legs don't bump: you can jump over the other
      const feet = (f: typeof a) => f.y + (f.airborne ? f.def.height * AIR_TUCK : 0);
      const vertical = feet(a) < b.y + b.def.height && feet(b) < a.y + a.def.height;
      if (!vertical || Math.abs(dx) >= minDist) return;
      const side = dx !== 0 ? Math.sign(dx) : a.facing;
      const push = (minDist - Math.abs(dx)) / 2;
      a.x -= side * push;
      b.x += side * push;
    }
  }

  private updateProjectiles(): void {
    for (const p of this.projectiles) {
      // after each hit, the MAX one grinds on the target for a moment before moving on
      if (p.wait > 0) p.wait--;
      else p.x += p.vx;
      p.t++;
      const target = this.fighters.find(f => f !== p.owner)!;
      const box = shotBox(p);
      const open = !target.invulnerable || (p.max && target.juggleable(p));
      if (!p.dead && p.wait === 0 && target.state !== 'ko' && open && target.hurtBy(box)) {
        p.hits--;
        p.dead = p.hits <= 0;
        if (!p.dead) p.wait = MAX.projectile.rehit;
        // the MAX one doesn't fill its owner's meter; its last hit knocks down
        const info: HitInfo = p.max
          ? { knockdown: p.dead, source: p, juggle: true }
          : { by: p.owner, parryable: true, shot: true, source: p };
        this.applyHit(target, p.special.damage, p.max && !p.dead ? 1 : 2.5, p.x - p.vx * 10, p.x, p.y, info);
        this.emit({ type: 'shotLanded', owner: p.owner, x: p.x, y: p.y, max: p.max });
      }
    }
    // two projectiles from opposite sides cancel each other out
    for (const p of this.projectiles) {
      for (const q of this.projectiles) {
        if (
          p !== q &&
          !p.dead &&
          !q.dead &&
          p.owner !== q.owner &&
          Math.abs(p.x - q.x) < 14 &&
          Math.abs(p.y - q.y) < 20
        ) {
          // each loses one whole hit (the MAX one, MAX_SPLIT split hits): it beats a normal one and keeps going
          for (const s of [p, q]) s.dead = (s.hits -= hitSplit(s.max)) <= 0;
          this.emit({ type: 'clash', x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
          for (const s of [p, q])
            if (s.dead) this.emit({ type: 'shotLanded', owner: s.owner, x: s.x, y: s.y, max: s.max });
        }
      }
    }
    this.projectiles = this.projectiles.filter(p => !p.dead && p.x > -30 && p.x < this.width + 30);
  }

  private updatePhase(): void {
    const [a, b] = this.fighters;
    switch (this.phase) {
      case 'intro':
        if (this.phaseT >= INTRO_FRAMES) {
          this.phase = 'fight';
          this.phaseT = 0;
          this.emit({ type: 'fight' });
        }
        break;
      case 'fight':
        if (this.time > 0) this.time--;
        if (a.hp <= 0 || b.hp <= 0 || this.time <= 0) this.endRound();
        break;
      case 'ko':
        if (this.phaseT === WIN_POSE_FRAME && this.roundWinner && this.roundWinner.hp > 0) {
          this.roundWinner.setState('win');
          this.emit({ type: 'win', fighter: this.roundWinner });
        }
        if (this.phaseT >= KO_FRAMES) {
          if (this.matchWinner) {
            this.phase = 'end';
            this.phaseT = 0;
            // end of the fight: the winner plays the win pose again, from the start
            if (this.matchWinner.hp > 0) this.matchWinner.setState('win');
          } else {
            this.round++;
            this.startRound();
          }
        }
        break;
      case 'end':
        break;
    }
  }

  private endRound(): void {
    const [a, b] = this.fighters;
    this.phase = 'ko';
    this.phaseT = 0;
    this.roundEndReason = a.hp <= 0 || b.hp <= 0 ? 'ko' : 'time';
    const winner = a.hp > b.hp ? a : b.hp > a.hp ? b : null;
    this.roundWinner = winner;
    if (winner) {
      winner.roundsWon++;
      if (winner.roundsWon >= this.roundsToWin) this.matchWinner = winner;
    }
    this.emit({ type: 'roundOver', winner, reason: this.roundEndReason });
  }

  /** Fills a fighter's meter and tells when it reaches the top. */
  private fill(fighter: Fighter, amount: number): void {
    const was = fighter.meterFull;
    fighter.gainMeter(amount);
    if (!was && fighter.meterFull) this.emit({ type: 'meterFull', fighter });
  }

  private emit(event: MatchEvent): void {
    this.events.push(event);
  }
}
