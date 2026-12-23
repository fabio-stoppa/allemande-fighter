// The announcer's lines during the fight: each banner's call, the last-seconds countdown, the combo shouts.
import type { Match } from '../../core/match.ts';
import { announce, roundCall, type AnnouncerClips, type Call } from '../../engine/announcer.ts';
import { boom, cue, fightHit } from '../../engine/sfx.ts';
import type { Announcement } from './banners.ts';

/** announcer recordings for the monster combo (public/announcer/announcer.json) */
const MONSTER_SHOUTS = ['eita', 'oloko'];

export class FightVoice {
  /** the last line the announcer said (so each one is said only once) */
  private spoken = '';
  /** last clock second the announcer counted ("three, two, one") */
  private counted = 0;
  private readonly clips: AnnouncerClips;
  /** runs as LUTEM! is called (the scene flashes the screen with it) */
  private readonly onFight: () => void;

  constructor(clips: AnnouncerClips, onFight: () => void) {
    this.clips = clips;
    this.onFight = onFight;
  }

  /** The announcer calls out each new banner the moment it appears; `winnerId`: the match winner's teacher. */
  speak(m: Match, a: Announcement, winnerId: string | undefined): void {
    const { text, kind } = a;
    // the K.O. and the win pose show the same text: what changes is the voice line
    const key = `${kind}:${text}`;
    if (key === this.spoken) return;
    this.spoken = key;
    // banner gone (fight going on, K.O. slow motion): nothing to say
    if (!text) return;
    const clips = this.clips;
    const calls: Call[] = [];
    switch (kind) {
      case 'round': {
        // final round: both are one win away from taking the fight
        const final = m.fighters.every(f => f.roundsWon === m.roundsToWin - 1);
        calls.push(roundCall(m.round, final, clips));
        break;
      }
      case 'fight':
        // the impact and the flash land with the voice (all start as the banner shows)
        fightHit();
        this.onFight();
        calls.push({ clip: clips.lutem });
        break;
      case 'ko':
        calls.push(m.roundEndReason === 'ko' ? { clip: clips.nocaute, big: true } : { clip: clips.tempo });
        break;
      case 'winner': {
        const w = m.roundWinner;
        if (!w) {
          calls.push({ clip: clips.empate });
          break;
        }
        // won without taking a single hit
        if (w.hp >= w.maxHp) {
          boom();
          calls.push({ clip: clips.perfeito });
        }
        break;
      }
      case 'end': {
        // end of the fight: recorded "So-and-so wins!" over the victory jingle
        const clip = winnerId ? clips[`venceu-${winnerId}`] : undefined;
        if (m.matchWinner) cue('victory', 0.6);
        if (clip) calls.push({ clip });
        break;
      }
    }
    if (calls.length) announce(...calls);
  }

  /** Last 3 seconds on the clock: the announcer counts "three, two, one" (recordings only). */
  countdown(m: Match): void {
    const sec = m.phase === 'fight' ? m.secondsLeft : 0;
    if (sec === this.counted) return;
    this.counted = sec;
    const clip = sec >= 1 && sec <= 3 ? this.clips[`contagem-${sec}`] : undefined;
    if (clip) announce({ clip });
  }

  /** "Eita!" or "Oloko!" (picked at random among the recordings that exist). */
  monsterShout(): void {
    const options = MONSTER_SHOUTS.map(k => this.clips[k]).filter(c => c !== undefined);
    const clip = options[Math.floor(Math.random() * options.length)];
    if (clip) announce({ clip });
  }
}
