// CPU simples: anda, bate quando está perto, defende às vezes, solta especial de longe.
import { Controls } from './controls.ts';
import type { Fighter } from './fighter.ts';
import type { Match } from './match.ts';
import type { AttackName, ButtonState } from './types.ts';

type Plan = 'idle' | 'approach' | 'retreat' | 'block' | 'jump' | 'special' | AttackName;
const TAPS: readonly Plan[] = ['lp', 'mp', 'hp', 'lk', 'mk', 'hk', 'special', 'jump'];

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
      match.projectiles.some(p => p.owner === opponent && Math.abs(p.x - me.x) < 90 && Math.sign(p.vx) === Math.sign(me.x - p.x));

    if (threatened && !this.reacted) {
      this.reacted = true;
      if (this.random() < 0.3 + this.level * 0.4) this.setPlan('block', 22);
    }
    if (!threatened) this.reacted = false;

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
      else if (r < 0.78) this.setPlan(this.random() < 0.5 ? 'hp' : 'hk', 1);
      else if (r < 0.9) this.setPlan('retreat', 14);
      else this.setPlan('idle', 10);
    } else if (dist <= far && r < 0.35) {
      // na distância dos golpes fortes
      this.setPlan(this.random() < 0.6 ? 'hk' : 'hp', 1);
    } else if (dist > 140 && me.cooldown === 0 && r < 0.3) {
      this.setPlan('special', 1);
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
      case 'approach': return { [forward]: true };
      case 'retreat':
      case 'block': return { [back]: true };
      case 'jump': return { up: true, [forward]: true };
      case 'special': return { special: true };
      case 'lp': case 'mp': case 'hp': case 'lk': case 'mk': case 'hk': return { [this.plan]: true };
      case 'idle': return {};
    }
  }
}
