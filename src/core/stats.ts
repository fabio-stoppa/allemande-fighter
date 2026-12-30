// What each side did in the whole fight (all rounds), counted from the match's events, for the end screen.
import type { Fighter } from './fighter.ts';
import type { MatchEvent } from './match.ts';

export interface SideStats {
  /** damage of the hits landed (what goes through a guard isn't counted) */
  damage: number;
  hits: number;
  /** most hits in a row without the other recovering */
  bestCombo: number;
  blocks: number;
  parries: number;
  /** specials used, the MAX ones included */
  specials: number;
}

const empty = (): SideStats => ({ damage: 0, hits: 0, bestCombo: 0, blocks: 0, parries: 0, specials: 0 });

export class FightStats {
  readonly sides: readonly [SideStats, SideStats] = [empty(), empty()];
  /** hits of the combo each side is landing now */
  private readonly combo: [number, number] = [0, 0];

  /** Counts one frame: what `match.step()` returned, and the fighters after it. */
  add(events: readonly MatchEvent[], fighters: readonly [Fighter, Fighter]): void {
    for (const e of events) this.count(e);
    // a combo ends when the one being hit recovers
    for (const f of fighters) if (f.state !== 'hit' && f.state !== 'knockdown') this.combo[1 - f.side] = 0;
  }

  private count(e: MatchEvent): void {
    switch (e.type) {
      case 'hit': {
        const by = 1 - e.target.side;
        const side = this.sides[by];
        side.damage += e.damage;
        side.hits++;
        side.bestCombo = Math.max(side.bestCombo, ++this.combo[by]);
        break;
      }
      case 'block':
        this.sides[e.target.side].blocks++;
        break;
      case 'parry':
        this.sides[e.target.side].parries++;
        break;
      case 'super':
        this.sides[e.fighter.side].specials++;
        break;
      case 'special':
        // a MAX one was already counted when the fight froze
        if (!e.fighter.maxSpecial) this.sides[e.fighter.side].specials++;
        break;
    }
  }
}
