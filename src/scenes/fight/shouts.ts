// A teacher's recorded shouts during the fight, over the blows (core/shouts.ts decides when).
import { ShoutTimer, type ShoutMoment } from '../../core/shouts.ts';
import type { ShoutKey } from '../../core/types.ts';
import type { LoadedFighter } from '../../content/loader.ts';
import { playSfx } from '../../engine/audio.ts';

/** What plays when the teacher has no recording of the first kind. */
const INSTEAD: Partial<Record<ShoutKey, ShoutKey>> = {
  voiceProjectile: 'voiceSpecial',
  voiceRising: 'voiceSpecial',
  voiceRush: 'voiceSpecial',
  voiceSpecial: 'voiceHeavy',
  voiceHeavy: 'voiceMedium',
  voiceMedium: 'voiceLight',
  voiceKo: 'voiceHit',
};

export class FightShouts {
  private readonly timer = new ShoutTimer();
  private readonly side: 0 | 1;
  private cut: (() => void) | undefined;
  /** frame the blow being shouted lands */
  private landsAt = 0;

  constructor(side: 0 | 1) {
    this.side = side;
  }

  /**
   * Maybe shouts; a new shout cuts the one still playing (one mouth: a blow interrupts the attack's).
   * `startup`: frames until the attack lands; the shout peaks right then, whatever the attack's speed.
   */
  shout(audio: LoadedFighter['audio'], moment: ShoutMoment, damage: number, t: number, startup = 0, max = false): void {
    // knocked out of the attack before it landed: its shout doesn't come out
    if ((moment === 'hit' || moment === 'ko') && t < this.landsAt) this.cut?.();
    // no pain recorded: being hit neither cuts nor delays the attack shouts
    if ((moment === 'hit' || (moment === 'ko' && !audio.voiceKo)) && !audio.voiceHit) return;
    let key: ShoutKey | undefined = this.timer.next(moment, damage, t, Math.random()) ?? undefined;
    while (key && !audio[key]) key = INSTEAD[key];
    if (!key) return;
    this.cut?.();
    // the K.O. scream echoes away through the slow motion, the MAX shout through its freeze
    this.cut = playSfx(audio, key, undefined, { side: this.side, echo: moment === 'ko' || max, landIn: startup / 60 });
    this.landsAt = t + startup;
  }
}
