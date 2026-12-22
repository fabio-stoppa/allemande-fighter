// Simple CPU: walks, attacks when close, sometimes blocks (crouching against low attacks),
// knocks jumpers down with the crouching heavy punch, sweeps, throws and fires specials from afar.
import { METER } from './config.ts';
import { Controls } from './controls.ts';
import { CHARGE } from './motion.ts';
import type { Fighter } from './fighter.ts';
import type { Match } from './match.ts';
import type { AttackName, ButtonState, SpecialKind } from './types.ts';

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
  | 'maxSpecial'
  | 'maxRising'
  | 'maxRush'
  | 'charge'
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
  'maxSpecial',
  'maxRising',
  'maxRush',
  'jump',
  'throw',
];

export interface CpuOptions {
  /** 0 = easy, 1 = hard */
  level?: number;
  /** random number generator (swapped in tests) */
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

  /** Decides this frame's buttons. Call before match.step(). */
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
      // low attacks are blocked crouching; the rest (including high ones) standing
      const low = opponent.state === 'attack' && opponent.attack?.level === 'low';
      if (this.random() < 0.3 + this.level * 0.4) this.setPlan(low ? 'lowBlock' : 'block', 22);
    }
    if (!threatened) this.reacted = false;

    // coming in with a jump: crouching heavy punch (anti-air)
    const incoming = opponent.airborne && opponent.vy < 0 && dist < 70 && me.canAct && !me.airborne;
    if (incoming && !this.antiAired) {
      this.antiAired = true;
      // sometimes the rising uppercut (if not on cooldown), otherwise the crouching heavy punch
      // 2 frames: the countdown below takes one this same frame, and the tap must still go out
      // with the meter full, sometimes the MAX uppercut (invincible all the way up)
      // a charge teacher only has the uppercut if down was held long enough
      const upReady = me.def.inputs !== 'charge' || me.motion.downCharged;
      if (this.random() < this.level * 0.7) {
        if (upReady && me.meterFull && this.random() < 0.5) this.setPlan('maxRising', 2);
        else this.setPlan(upReady && me.cooldowns.rising === 0 && this.random() < 0.5 ? 'rising' : 'chp', 2);
      }
    }
    if (!opponent.airborne) this.antiAired = false;

    if (--this.planT <= 0) this.choosePlan(me, dist);
    this.set(this.buttonsFor(me, opponent));

    // attack buttons are "taps": they count for one frame and then the CPU waits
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
    // a charge teacher fires the shot and the spin only after holding back (it charges crouching: ↙)
    const charge = me.def.inputs === 'charge';
    const sideReady = !charge || me.motion.backCharged;
    // just finished charging: more eager to use it before it runs out
    const eager = charge && sideReady ? 0.35 : 0;
    // meter full: spends it on a MAX special now and then (from afar the shot, at mid range the spin)
    if (sideReady && me.meterFull && r < 0.12 + this.level * 0.15 + eager) {
      if (dist > 140) return this.setPlan('maxSpecial', 1);
      if (dist > close && dist < 130) return this.setPlan('maxRush', 1);
    }
    if (dist <= close) {
      // up close: quick attacks, sometimes a heavy one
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
      // at heavy-attack range (sometimes a sweep)
      const r2 = this.random();
      this.setPlan(r2 < 0.45 ? 'hk' : r2 < 0.75 ? 'hp' : 'chk', 1);
    } else if (sideReady && dist > 140 && me.cooldown === 0 && r < 0.3 + eager) {
      this.setPlan('special', 1);
    } else if (sideReady && dist > far && dist < 130 && me.cooldowns.rush === 0 && r < 0.42 + eager) {
      // at mid range, comes in spinning
      this.setPlan('rush', 1);
    } else if (!sideReady && dist > far && r < 0.4) {
      // charge teacher: crouches holding back (also blocks low) to have the specials ready
      this.setPlan('charge', CHARGE.frames + 2 + Math.floor(this.random() * 20));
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
      case 'charge':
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
      // ESP + an attack button: the MAX version
      case 'maxSpecial':
        return { special: true, hp: true };
      case 'maxRising':
        return { special: true, down: true, hp: true };
      case 'maxRush':
        return { special: true, [forward]: true, hk: true };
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

/**
 * What the CPU does in training: stands still, fights as usual, or fires its specials one after the
 * other (projectile, uppercut, spinning rush), the normal ones or the MAX ones, so their animations
 * can be watched.
 */
export type TrainingCpu = 'still' | 'normal' | 'specials' | 'max';
export const TRAINING_CPU: readonly TrainingCpu[] = ['still', 'normal', 'specials', 'max'];

const SPAM_ORDER: readonly SpecialKind[] = ['projectile', 'rising', 'rush'];
/** frames the CPU waits, once free again (and its shot gone), before the next special */
export const SPAM_REST = 30;

/**
 * Training dummy that fires its specials in turn, through the ESP button (+ an attack button for
 * the MAX one, with the meter filled up first). A charge teacher holds ↙ for the charge before each.
 */
export class SpecialSpammer {
  private next = 0;
  private wait = SPAM_REST;
  private charge = 0;
  private readonly max: boolean;

  constructor(max: boolean) {
    this.max = max;
  }

  /** This frame's buttons for `me`. Call before match.step(). */
  buttons(me: Fighter, match: Match): ButtonState {
    const busy = match.phase !== 'fight' || !me.canAct || me.airborne || match.projectiles.some(p => p.owner === me);
    if (busy) {
      this.wait = SPAM_REST;
      this.charge = 0;
      return {};
    }
    if (this.wait > 0) {
      this.wait--;
      return {};
    }
    const kind = SPAM_ORDER[this.next];
    // the normal ones wait for their cooldown; the MAX ones ignore it
    const cooldown = kind === 'projectile' ? me.cooldown : me.cooldowns[kind];
    if (!this.max && cooldown > 0) return {};
    const back = me.facing === 1 ? 'left' : 'right';
    if (me.def.inputs === 'charge' && this.charge < CHARGE.frames + 2) {
      this.charge++;
      return { down: true, [back]: true };
    }
    this.charge = 0;
    this.next = (this.next + 1) % SPAM_ORDER.length;
    this.wait = SPAM_REST;
    if (this.max) me.meter = METER.max;
    const held: ButtonState = kind === 'rising' ? { down: true } : kind === 'rush' ? { [back]: true } : {};
    return { ...held, special: true, ...(this.max ? { hp: true } : {}) };
  }
}
