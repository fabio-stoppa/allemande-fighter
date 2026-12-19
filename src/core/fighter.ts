// Um lutador: estados, movimento e golpes. Não desenha nada.
import { GRAVITY, JUMP_BOOST, JUMP_FORWARD, JUMP_LANDING, JUMP_SQUAT, SPECIAL_SPEED } from './config.ts';
import type { Controls } from './controls.ts';
import { directionFrom, MotionBuffer } from './motion.ts';
import { PUNCHES, type AttackData, type AttackName, type Box, type FighterData, type Pose } from './types.ts';

export type FighterState = 'idle' | 'walk' | 'jump' | 'attack' | 'special' | 'hit' | 'block' | 'ko' | 'win';
export type Side = 0 | 1;

/** O que o lutador precisa da luta (implementado por Match). */
export interface Arena {
  readonly locked: boolean;
  tryHit(attacker: Fighter, target: Fighter, attack: AttackData): void;
  spawnProjectile(owner: Fighter): void;
  attackStarted(fighter: Fighter): void;
}

const HEAVY_FIRST: readonly AttackName[] = ['hp', 'hk', 'mp', 'mk', 'lp', 'lk'];
const FREE_STATES: readonly FighterState[] = ['idle', 'walk', 'jump'];

export class Fighter {
  readonly def: FighterData;
  readonly controls: Controls;
  readonly side: Side;
  readonly motion = new MotionBuffer();
  roundsWon = 0;

  x = 0;
  /** altura acima do chão (0 = no chão) */
  y = 0;
  vx = 0;
  vy = 0;
  facing: 1 | -1 = 1;
  hp = 0;
  state: FighterState = 'idle';
  /** quadros desde que entrou no estado atual */
  t = 0;
  attack: AttackData | null = null;
  attackName: AttackName = 'mp';
  /** velocidade do especial atual (soco fraco = devagar, forte = rápido) */
  specialSpeed = 1;
  attackHit = false;
  stun = 0;
  cooldown = 0;
  /** quadros de "pisca" depois de apanhar (só visual) */
  flash = 0;
  /** direção do pulo atual: -1 esquerda, 0 reto para cima, 1 direita */
  jumpDir: -1 | 0 | 1 = 0;
  /** velocidade com que saiu do chão (para saber em que parte do pulo está) */
  private jumpV0 = 0;
  /** quadros parado depois de cair de um pulo */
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
    if (this.state === 'attack') return this.attackName;
    return this.state;
  }

  /** Em que parte do pulo está: 0 agachando para sair do chão, 0,5 no alto, 1 chegando ao chão. */
  get jumpProgress(): number {
    if (!this.airborne || this.jumpV0 <= 0) return 0;
    return Math.min(1, Math.max(0, (this.jumpV0 - this.vy) / (2 * this.jumpV0)));
  }

  /** 0 durante o "preparo" do golpe, 1 quando ele já está valendo. */
  get attackProgress(): number {
    if (this.state === 'attack' && this.attack) return this.t > this.attack.startup ? 1 : 0;
    if (this.state === 'special') return this.t >= this.def.special.startup ? 1 : 0;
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
    this.flash = 0;
    this.jumpDir = 0;
    this.jumpV0 = 0;
    this.landLag = 0;
    this.motion.clear();
    this.setState('idle');
  }

  setState(state: FighterState): void {
    this.state = state;
    this.t = 0;
  }

  hurtbox(): Box {
    const half = this.def.width / 2;
    const height = this.state === 'ko' ? 20 : this.def.height;
    return { x1: this.x - half, x2: this.x + half, y1: this.y, y2: this.y + height };
  }

  /** Área do golpe atual no mundo. */
  hitbox(attack: AttackData): Box {
    const x1 = this.facing === 1 ? this.x : this.x - attack.reach;
    return { x1, x2: x1 + attack.reach, y1: this.y + attack.y, y2: this.y + attack.y + attack.h };
  }

  /** Está segurando para trás em relação a quem bate? */
  isBlocking(attackerX: number): boolean {
    if (this.airborne || !['idle', 'walk', 'block'].includes(this.state)) return false;
    const held = this.controls.held;
    return attackerX > this.x ? !!held.left && !held.right : !!held.right && !held.left;
  }

  private inputDirection(): number {
    const h = this.controls.held;
    return (h.right ? 1 : 0) - (h.left ? 1 : 0);
  }

  startAttack(name: AttackName, arena: Arena): void {
    const base = this.def.attacks[name];
    // No ar, o golpe acerta para baixo (pulando em cima do adversário).
    this.attack = this.airborne ? { ...base, y: -30, h: base.h + 30 } : { ...base };
    this.attackName = name;
    this.attackHit = false;
    if (!this.airborne) this.vx = 0;
    this.setState('attack');
    arena.attackStarted(this);
  }

  startSpecial(speed = 1): void {
    this.specialSpeed = speed;
    this.vx = 0;
    this.cooldown = this.def.special.cooldown;
    this.motion.clear();
    this.setState('special');
  }

  update(opponent: Fighter, arena: Arena): void {
    this.t++;
    if (this.cooldown > 0) this.cooldown--;
    if (this.flash > 0) this.flash--;
    this.motion.push(directionFrom(this.controls.held, this.facing));

    switch (this.state) {
      case 'idle':
      case 'walk':
      case 'jump':
        this.updateFree(arena);
        break;
      case 'attack': {
        const a = this.attack!;
        const active = this.t > a.startup && this.t <= a.startup + a.active;
        if (active && !this.attackHit) arena.tryHit(this, opponent, a);
        if (this.t >= a.startup + a.active + a.recovery) this.setState(this.airborne ? 'jump' : 'idle');
        break;
      }
      case 'special': {
        const sp = this.def.special;
        if (this.t === sp.startup) arena.spawnProjectile(this);
        if (this.t >= sp.startup + sp.recovery) this.setState('idle');
        break;
      }
      case 'hit':
      case 'block':
        this.vx *= 0.85;
        this.stun--;
        if (this.stun <= 0 && !this.airborne) this.setState('idle');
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

  private updateFree(arena: Arena): void {
    const c = this.controls;
    if (arena.locked) {
      if (!this.airborne) {
        this.vx = 0;
        if (this.state !== 'idle') this.setState('idle');
      }
      return;
    }

    // agachando para pular: ainda no chão, sem poder fazer outra coisa
    if (this.state === 'jump' && !this.airborne) {
      this.vx = 0;
      if (this.t >= JUMP_SQUAT) this.launch();
      return;
    }
    // acabou de cair de um pulo
    if (this.landLag > 0) {
      this.landLag--;
      this.vx = 0;
      return;
    }

    // ↓ ↘ → + soco: a força do soco decide a velocidade do especial
    const punch = [...PUNCHES].reverse().find(b => c.pressed(b));
    if (this.cooldown === 0 && !this.airborne) {
      if (punch && this.motion.quarterCircleForward()) return this.startSpecial(SPECIAL_SPEED[punch]);
      if (c.pressed('special')) return this.startSpecial();
    }
    // se apertar dois juntos, vale o mais forte
    const attack = HEAVY_FIRST.find(b => c.pressed(b));
    if (attack) return this.startAttack(attack, arena);
    if (this.airborne) return;

    const dir = this.inputDirection();
    const { speed } = this.def.stats;
    if (c.held.up) {
      // a direção de quando apertou vale, a não ser que mude durante a agachada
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

  /** Sai do chão: o arco do pulo fica fixo até cair, como no Street Fighter. */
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
        if (this.state === 'jump' || this.state === 'attack') {
          this.landLag = JUMP_LANDING;
          this.vx = 0;
          this.setState('idle');
        }
      }
    }
  }
}
