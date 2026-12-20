// Regras da luta: rounds, tempo, acertos, defesa, projéteis.
// Não desenha nem toca som: avisa o que aconteceu através de `events`.
import { AIR_TUCK, FPS, MARGIN, ROUND_TIME, ROUNDS_TO_WIN, THROW, W } from './config.ts';
import type { Controls } from './controls.ts';
import { Fighter, type Arena } from './fighter.ts';
import { overlaps, type AttackData, type FighterData, type HitLevel, type SpecialData } from './types.ts';

export type Phase = 'intro' | 'fight' | 'ko' | 'end';

export type MatchEvent =
  | { type: 'round'; round: number }
  | { type: 'fight' }
  | { type: 'attack'; fighter: Fighter }
  | { type: 'special'; fighter: Fighter; name: string }
  | { type: 'hit'; target: Fighter; x: number; y: number; damage: number }
  | { type: 'block'; target: Fighter; x: number; y: number }
  | { type: 'throw'; fighter: Fighter; target: Fighter }
  | { type: 'tech'; x: number; y: number }
  | { type: 'ko'; target: Fighter }
  | { type: 'clash'; x: number; y: number }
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
}

export interface MatchOptions {
  roundTime?: number;
  roundsToWin?: number;
  /** largura do cenário inteiro (a câmera anda por ele) */
  width?: number;
  /** largura da tela: os dois lutadores nunca ficam mais longe que isso */
  screen?: number;
}

export const INTRO_FRAMES = 110;
export const KO_FRAMES = 170;
export const WIN_POSE_FRAME = 70;
const HITSTOP = 5;
const BLOCK_STUN = 12;
const CHIP = 0.15; // fração do dano que passa pela defesa

/** Como o golpe acerta: a altura (para a defesa) e se derruba. */
export interface HitInfo {
  level?: HitLevel;
  knockdown?: boolean;
}

/** Estados em que não dá para ser agarrado. */
const UNTHROWABLE = ['hit', 'block', 'knockdown', 'getup', 'ko', 'throw', 'jump'];

export class Match implements Arena {
  readonly fighters: [Fighter, Fighter];
  readonly roundTime: number;
  readonly roundsToWin: number;
  readonly width: number;
  readonly screen: number;

  projectiles: Projectile[] = [];
  phase: Phase = 'intro';
  phaseT = 0;
  /** segura o relógio da fase de nocaute (a cena usa na câmera lenta: o K.O. só entra depois) */
  holdPhase = false;
  round = 1;
  /** quadros restantes no relógio */
  time = 0;
  /** pausa curta quando um golpe acerta, para dar impacto */
  hitstop = 0;
  roundWinner: Fighter | null = null;
  matchWinner: Fighter | null = null;
  roundEndReason: 'ko' | 'time' = 'ko';
  events: MatchEvent[] = [];
  /** posição de cada um no quadro anterior (para saber quem está se afastando) */
  private lastX: [number, number] = [0, 0];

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
    // começam no meio do cenário, como nos fliperamas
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

  /** Avança um quadro. Devolve os eventos que aconteceram nele. */
  step(): MatchEvent[] {
    this.events = [];
    if (!(this.holdPhase && this.phase === 'ko')) this.phaseT++;
    if (this.hitstop > 0) {
      this.hitstop--;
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

  // ---------- Arena (chamado pelos lutadores) ----------

  attackStarted(fighter: Fighter): void {
    this.emit({ type: 'attack', fighter });
  }

  specialStarted(fighter: Fighter, name: string): void {
    this.emit({ type: 'special', fighter, name });
  }

  tryHit(attacker: Fighter, target: Fighter, attack: AttackData): void {
    if (target.state === 'ko' || target.invulnerable) return;
    const box = attacker.hitbox(attack);
    if (!overlaps(box, target.hurtbox())) return;
    attacker.attackHit = true;
    const y = (Math.max(box.y1, target.y) + Math.min(box.y2, target.y + target.def.height)) / 2;
    this.applyHit(
      target,
      attack.damage,
      attack.push,
      attacker.x,
      target.x - attacker.facing * (target.def.width / 2),
      y,
      attack,
    );
  }

  /**
   * A mão do agarrão chegou: agarra se estiver perto o bastante. dir: para que lado o
   * adversário é jogado. Se os dois agarraram ao mesmo tempo, eles se soltam.
   */
  tryThrow(attacker: Fighter, target: Fighter, dir: 1 | -1): boolean {
    const reach = (attacker.def.width + target.def.width) / 2 + THROW.range;
    if (Math.abs(target.x - attacker.x) > reach) return false;
    if (target.state === 'throw' && !target.throwHit && target.t <= THROW.startup) {
      // os dois agarraram: se soltam e são empurrados para longe um do outro
      for (const f of [attacker, target]) {
        f.setState('block');
        f.stun = 12;
        f.vx = (f.x < (attacker === f ? target.x : attacker.x) ? -1 : 1) * THROW.tech;
      }
      this.hitstop = 4;
      this.emit({ type: 'tech', x: (attacker.x + target.x) / 2, y: attacker.def.height * 0.6 });
      return false;
    }
    if (target.airborne || UNTHROWABLE.includes(target.state)) return false;
    // para trás: o adversário passa por cima e cai do outro lado
    if (dir !== attacker.facing) {
      target.x = attacker.x - attacker.facing * (attacker.def.width / 2 + 4);
    }
    target.hp = Math.max(0, target.hp - THROW.damage);
    target.flash = 8;
    this.hitstop = HITSTOP;
    const y = target.def.height * 0.6;
    this.emit({ type: 'throw', fighter: attacker, target });
    this.emit({ type: 'hit', target, x: target.x, y, damage: THROW.damage });
    if (target.hp === 0) this.knockOut(target, dir);
    else target.knockDown(dir * 3.5, 5);
    return true;
  }

  spawnProjectile(owner: Fighter): void {
    const special = owner.def.special;
    this.projectiles.push({
      owner,
      x: owner.x + owner.facing * 24,
      y: owner.y + owner.def.height * 0.6,
      vx: owner.facing * special.speed * owner.specialSpeed,
      special,
      t: 0,
      dead: false,
    });
    this.emit({ type: 'special', fighter: owner, name: special.name });
  }

  // ---------- regras ----------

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
    if (target.isBlocking(fromX, info.level)) {
      target.hp = Math.max(1, target.hp - Math.ceil(damage * CHIP));
      // defende agachado se estiver segurando ↙
      target.crouching = !!target.controls.held.down;
      target.setState('block');
      target.stun = BLOCK_STUN;
      target.vx = dir * push * 0.8;
      this.hitstop = 3;
      this.emit({ type: 'block', target, x, y });
      return;
    }

    target.hp = Math.max(0, target.hp - damage);
    target.flash = 8;
    this.hitstop = HITSTOP;
    this.emit({ type: 'hit', target, x, y, damage });
    if (target.hp === 0) {
      this.knockOut(target, dir);
    } else if (target.airborne || info.knockdown) {
      // quem apanha no ar cai; a rasteira derruba quem está no chão
      target.knockDown(dir * Math.max(1.5, push * 0.8), target.airborne ? 3 : 2.5);
    } else {
      target.setState('hit');
      target.stun = 16 + damage;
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

  /** Impede que os dois ocupem o mesmo lugar, que saiam do cenário e que se afastem mais que a tela. */
  private separate(): void {
    const [a, b] = this.fighters;
    this.keepOnScreen();
    this.pushApart();
    this.lastX = [a.x, b.x];
  }

  /**
   * A borda da tela funciona como parede: quem está fugindo para fora fica preso nela
   * (o outro não é arrastado, a não ser que os dois estejam se afastando).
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
      // caído no chão não esbarra em ninguém
      if ([a, b].some(f => f.state === 'ko' || f.state === 'knockdown')) return;
      const minDist = (a.def.width + b.def.width) / 2;
      const dx = b.x - a.x;
      // no ar, as pernas encolhidas não esbarram: dá para pular por cima do outro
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
      p.x += p.vx;
      p.t++;
      const target = this.fighters.find(f => f !== p.owner)!;
      const r = p.special.size * 0.3; // o desenho tem pontas e rastro: a área que acerta é o miolo
      const box = { x1: p.x - r, x2: p.x + r, y1: p.y - r, y2: p.y + r };
      if (!p.dead && target.state !== 'ko' && !target.invulnerable && overlaps(box, target.hurtbox())) {
        p.dead = true;
        this.applyHit(target, p.special.damage, 2.5, p.x - p.vx * 10, p.x, p.y);
      }
    }
    // dois projéteis de lados opostos se anulam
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
          p.dead = q.dead = true;
          this.emit({ type: 'clash', x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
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
            // fim da luta: o vencedor faz a pose de vitória de novo, do começo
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

  private emit(event: MatchEvent): void {
    this.events.push(event);
  }
}
