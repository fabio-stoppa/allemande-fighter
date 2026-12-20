// A teacher's move list (pause menu → GOLPES): each special and its MAX version, with the command
// in the teacher's input style. "{P}" and "{K}" are the punch and kick icons; "[←]" means hold ←.
import type { FighterData, RisingData, RushData, SpecialData } from './types.ts';

export interface MoveEntry {
  name: string;
  command: string;
  /** a MAX version (needs the full meter) */
  max: boolean;
}

/** The name of a special's MAX version: its own "maxName", or the name + " MAX". */
export function maxNameOf(data: SpecialData | RisingData | RushData): string {
  return data.maxName ?? `${data.name} MAX`;
}

const COMMANDS = {
  motion: {
    special: '↓ ↘ → + {P}',
    rising: '→ ↓ ↘ + {P}',
    rush: '↓ ↙ ← + {K}',
    maxSpecial: '↓ ↘ → ↓ ↘ → + {P}',
    maxRising: '↓ ↘ → ↓ ↘ → + {K}',
    maxRush: '↓ ↙ ← ↓ ↙ ← + {K}',
  },
  charge: {
    special: '[←] → + {P}',
    rising: '[↓] ↑ + {K}',
    rush: '[←] → + {K}',
    maxSpecial: '[←] → ← → + {P}',
    maxRising: '[↙] ↘ ↙ ↗ + {K}',
    maxRush: '[←] → ← → + {K}',
  },
} as const;

/** The three specials, then their three MAX versions. */
export function moveList(def: FighterData): MoveEntry[] {
  const c = COMMANDS[def.inputs];
  return [
    { name: def.special.name, command: c.special, max: false },
    { name: def.rising.name, command: c.rising, max: false },
    { name: def.rush.name, command: c.rush, max: false },
    { name: maxNameOf(def.special), command: c.maxSpecial, max: true },
    { name: maxNameOf(def.rising), command: c.maxRising, max: true },
    { name: maxNameOf(def.rush), command: c.maxRush, max: true },
  ];
}
