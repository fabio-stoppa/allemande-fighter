// When a teacher shouts during the fight: on every special, on nearly every attack thrown on its own (less and
// less in a flurry) and on some hits taken.
import type { ShoutKey, SpecialKind } from './types.ts';

type AttackStrength = 'light' | 'medium' | 'heavy';
export type ShoutMoment = AttackStrength | SpecialKind | 'hit' | 'ko';

const SHOUTS: Record<ShoutMoment, ShoutKey> = {
  light: 'voiceLight',
  medium: 'voiceMedium',
  heavy: 'voiceHeavy',
  projectile: 'voiceProjectile',
  rising: 'voiceRising',
  rush: 'voiceRush',
  hit: 'voiceHit',
  ko: 'voiceKo',
};
/**
 * Attacks. `odds`: of a shout when nothing was thrown for a while. `tire`: how fast those odds drop with each
 * move thrown just before (jabs go quiet soon, heavy attacks hold on longer).
 */
const ATTACKS: Record<AttackStrength, { odds: number; tire: number }> = {
  light: { odds: 0.75, tire: 0.8 },
  medium: { odds: 0.9, tire: 0.6 },
  heavy: { odds: 1, tire: 0.35 },
};
/** Frames for a move thrown to count about a third of what it did (one second). */
const REST = 60;
/** Frames an attack's shout waits for the last shout to end. */
const ATTACK_PAUSE = 30;
/** Hits taken: odds from the lightest blow to the heaviest (damage 4 to 14), and frames between two shouts of pain. */
const HIT_ODDS = [0.35, 0.85] as const;
const HIT_PAUSE = 45;

const isAttack = (moment: ShoutMoment): moment is AttackStrength => moment in ATTACKS;

/** One fighter's shouting. Sound only: the rules never read it. */
export class ShoutTimer {
  private last = -Infinity;
  private lastPain = -Infinity;
  /** moves thrown lately, each fading over REST, and the frame of the last one */
  private busy = 0;
  private lastMove = -Infinity;

  /**
   * The shout for this moment, or null to stay quiet. `t`: frame counter, `roll`: a random number from 0 to 1.
   * Specials and the K.O. always shout.
   */
  next(moment: ShoutMoment, damage: number, t: number, roll: number): ShoutKey | null {
    if (moment === 'hit') {
      const [light, heavy] = HIT_ODDS;
      const odds = light + (heavy - light) * Math.max(0, Math.min(1, (damage - 4) / 10));
      if (t - this.lastPain < HIT_PAUSE || roll >= odds) return null;
    } else if (moment !== 'ko') {
      // every move thrown counts, the quiet ones too
      const before = this.busy * Math.exp((this.lastMove - t) / REST);
      this.busy = before + 1;
      this.lastMove = t;
      if (isAttack(moment)) {
        const { odds, tire } = ATTACKS[moment];
        if (t - this.last < ATTACK_PAUSE || roll >= odds / (1 + tire * before)) return null;
      }
    }
    this.last = t;
    if (moment === 'hit' || moment === 'ko') this.lastPain = t;
    return SHOUTS[moment];
  }
}
