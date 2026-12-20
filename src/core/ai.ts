// CPU simples: anda, bate quando está perto, defende às vezes (agachada contra golpe baixo),
// derruba quem pula com o soco forte agachado, dá rasteira, agarra e solta especial de longe.
import { Controls } from './controls.ts';
import type { Fighter } from './fighter.ts';
import type { Match } from './match.ts';
import type { AttackName, ButtonState } from './types.ts';

type Plan =
  | 'idle'
  | 'approach'
  | 'retreat'
  | 'block'
  | 'lowBlock'
  | 'jump'
  | 'special'
  | 'rising'
  | 'rush'
  | 'throw'
  | AttackName
  | `c${AttackName}`;
const TAPS: readonly Plan[] = [
  'lp',
  'mp',
  'hp',
  'lk',
  'mk',
  'hk',
  'clp',
  'cmp',
  'chp',
  'clk',
  'cmk',
  'chk',
  'special',
  'rising',
  'rush',
  'jump',
  'throw',
];

export interface CpuOptions {
  /** 0 = fácil, 1 = difícil */
  level?: number;
  /** gerador de números aleatórios (trocado nos testes) */
  random?: () => number;
}

export class CpuControls extends Controls {
  plan: Plan = 'idle';
  private planT = 0;
  private reacted = false;
  private antiAired = false;
  private readonly level: number;
  private readonly random: () => number;

  constructor(options: CpuOptions = {}) {
    super();
    this.level = options.level ?? 0.5;
    this.random = options.random ?? Math.random;
  }

  /** Decide os botões deste quadro. Chamar antes de match.step(). */
  think(me: Fighter, opponent: Fighter, match: Match): void {
    if (match.phase !== 'fight' || me.hp <= 0) {
      this.set({});
      return;
    }

    const dist = Math.abs(opponent.x - me.x);
    const threatened =
      (opponent.state === 'attack' && dist < 75) ||
      match.projectiles.some(
        p => p.owner === opponent && Math.abs(p.x - me.x) < 90 && Math.sign(p.vx) === Math.sign(me.x - p.x),
      );

    if (threatened && !this.reacted) {
      this.reacted = true;
      // golpe baixo se defende agachado; o resto (inclusive do alto) em pé
      const low = opponent.state === 'attack' && opponent.attack?.level === 'low';
      if (this.random() < 0.3 + this.level * 0.4) this.setPlan(low ? 'lowBlock' : 'block', 22);
    }
    if (!threatened) this.reacted = false;

    // vem pulando para cima: soco forte agachado (antiaéreo)
    const incoming = opponent.airborne && opponent.vy < 0 && dist < 70 && me.canAct && !me.airborne;
    if (incoming && !this.antiAired) {
      this.antiAired = true;
      // às vezes o gancho subindo (se não estiver recarregando), senão o soco forte agachado
      if (this.random() < this.level * 0.7)
        this.setPlan(me.cooldowns.rising === 0 && this.random() < 0.5 ? 'rising' : 'chp', 1);
    }
    if (!opponent.airborne) this.antiAired = false;

    if (--this.planT <= 0) this.choosePlan(me, dist);
    this.set(this.buttonsFor(me, opponent));

    // botões de ataque são "toques": valem um quadro e depois a CPU espera
    if (TAPS.includes(this.plan)) {
      const pause = 14 - Math.round(this.level * 8) + Math.floor(this.random() * 10);
      this.setPlan('idle', pause);
    }
  }

  private setPlan(plan: Plan, frames: number): void {
    this.plan = plan;
    this.planT = frames;
  }

  private choosePlan(me: Fighter, dist: number): void {
    const r = this.random();
    const a = me.def.attacks;
    const close = Math.max(a.lp.reach, a.lk.reach) + 14;
    const far = Math.max(a.hp.reach, a.hk.reach) + 10;
    if (dist <= close) {
      // de perto: golpes rápidos, às vezes um forte
      if (r < 0.2) this.setPlan('lp', 1);
      else if (r < 0.38) this.setPlan('lk', 1);
      else if (r < 0.55) this.setPlan('mp', 1);
      else if (r < 0.68) this.setPlan('mk', 1);
      else if (r < 0.74) this.setPlan(this.random() < 0.5 ? 'hp' : 'hk', 1);
      else if (r < 0.8) this.setPlan(this.random() < 0.5 ? 'clk' : 'cmk', 1);
      else if (r < 0.85) this.setPlan('throw', 1);
      else if (r < 0.92) this.setPlan('retreat', 14);
      else this.setPlan('idle', 10);
    } else if (dist <= far && r < 0.35) {
      // na distância dos golpes fortes (às vezes uma rasteira)
      const r2 = this.random();
      this.setPlan(r2 < 0.45 ? 'hk' : r2 < 0.75 ? 'hp' : 'chk', 1);
    } else if (dist > 140 && me.cooldown === 0 && r < 0.3) {
      this.setPlan('special', 1);
    } else if (dist > far && dist < 130 && me.cooldowns.rush === 0 && r < 0.42) {
      // de meia distância, entra girando
      this.setPlan('rush', 1);
    } else if (r < 0.78) {
      this.setPlan('approach', 18 + Math.floor(this.random() * 24));
    } else if (r < 0.86) {
      this.setPlan('jump', 1);
    } else {
      this.setPlan('idle', 14);
    }
  }

  private buttonsFor(me: Fighter, opponent: Fighter): ButtonState {
    const forward = opponent.x > me.x ? 'right' : 'left';
    const back = forward === 'right' ? 'left' : 'right';
    switch (this.plan) {
      case 'approach':
        return { [forward]: true };
      case 'retreat':
      case 'block':
        return { [back]: true };
      case 'lowBlock':
        return { [back]: true, down: true };
      case 'throw':
        return { lp: true, lk: true };
      case 'jump':
        return { up: true, [forward]: true };
      case 'special':
        return { special: true };
      case 'rising':
        return { special: true, down: true };
      case 'rush':
        return { special: true, [forward]: true };
      case 'lp':
      case 'mp':
      case 'hp':
      case 'lk':
      case 'mk':
      case 'hk':
        return { [this.plan]: true };
      case 'clp':
      case 'cmp':
      case 'chp':
      case 'clk':
      case 'cmk':
      case 'chk':
        return { down: true, [this.plan.slice(1)]: true };
      case 'idle':
        return {};
    }
  }
}
