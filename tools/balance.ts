// Deterministic balance check: CPU against CPU, every pair of teachers (mirrors too), at each CPU
// level, both sides, with seeded randomness, so the same code and data always give the same numbers.
// Any change to the rules, the AI or a fighter.json moves them; nothing else does.
//
//   npm run balance              run, print the report and what changed against tools/balance.json
//   npm run balance -- --save    also store this run as the new reference (commit it with the change)
//   npm run balance -- --games 30   fewer games per pairing (quicker, noisier; not comparable to the reference)
//
// Exit code: 0 always; the report says "gameplay unchanged" or lists what moved.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CpuControls } from '../src/core/ai.ts';
import { Match } from '../src/core/match.ts';
import { CPU_LEVELS, DEFAULT_SETUP, roundsToWin, roundTime } from '../src/core/setup.ts';
import type { FighterData } from '../src/core/types.ts';
import { loadTeacher, teacherIds } from './lib/fighters.ts';

const REFERENCE = 'tools/balance.json';
/** a match that runs longer than this (frames) is cut and counted as a draw */
const MAX_FRAMES = 60 * 60 * 6;
/** win-rate change (points of %) and damage change (%) worth pointing out */
const NOTE_WINS = 10;
const NOTE_DAMAGE = 10;

interface Side {
  wins: number;
  /** damage dealt, all games */
  damage: number;
  hits: number;
  blocked: number;
  throws: number;
  specials: number;
  supers: number;
  punishes: number;
  parries: number;
}

interface Pairing {
  a: string;
  b: string;
  level: string;
  games: number;
  draws: number;
  /** average match length, seconds */
  seconds: number;
  /** average life left of the match winner, % */
  winnerLife: number;
  sides: [Side, Side];
}

interface Report {
  games: number;
  /** hash of every number below: equal hashes, equal gameplay */
  fingerprint: string;
  pairings: Pairing[];
}

/** Park–Miller: small, fast and the same everywhere. */
function seeded(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const emptySide = (): Side => ({
  wins: 0,
  damage: 0,
  hits: 0,
  blocked: 0,
  throws: 0,
  specials: 0,
  supers: 0,
  punishes: 0,
  parries: 0,
});

/** `games` matches of a against b at one CPU level; odd games swap sides (P1/P2). */
function play(
  a: FighterData,
  b: FighterData,
  level: number,
  games: number,
  seed: number,
): Omit<Pairing, 'a' | 'b' | 'level'> {
  const sides: [Side, Side] = [emptySide(), emptySide()];
  let draws = 0;
  let frames = 0;
  let winnerLife = 0;
  for (let g = 0; g < games; g++) {
    const swap = g % 2 === 1;
    const cpus = [
      new CpuControls({ level, random: seeded(seed + g * 2 + 1) }),
      new CpuControls({ level, random: seeded(seed + g * 2 + 2) }),
    ];
    const match = new Match(swap ? [b, a] : [a, b], [cpus[0], cpus[1]], {
      roundsToWin: roundsToWin(DEFAULT_SETUP.rounds),
      roundTime: roundTime(DEFAULT_SETUP.time),
    });
    // index in `sides` (0 = a) of match fighter i
    const who = (i: number) => (swap ? 1 - i : i);
    const sideOf = (f: unknown) => who(match.fighters.indexOf(f as (typeof match.fighters)[number]));
    let f = 0;
    for (; f < MAX_FRAMES && match.phase !== 'end'; f++) {
      cpus[0].think(match.fighters[0], match.fighters[1], match);
      cpus[1].think(match.fighters[1], match.fighters[0], match);
      for (const e of match.step()) {
        if (e.type === 'hit') {
          const s = sides[1 - sideOf(e.target)];
          s.damage += e.damage;
          s.hits++;
        } else if (e.type === 'block') sides[1 - sideOf(e.target)].blocked++;
        else if (e.type === 'parry') sides[sideOf(e.target)].parries++;
        else if (e.type === 'punish') sides[1 - sideOf(e.target)].punishes++;
        else if (e.type === 'throw') sides[sideOf(e.fighter)].throws++;
        else if (e.type === 'special') sides[sideOf(e.fighter)].specials++;
        else if (e.type === 'super') sides[sideOf(e.fighter)].supers++;
      }
    }
    frames += f;
    const w = match.matchWinner;
    if (!w) draws++;
    else {
      sides[sideOf(w)].wins++;
      winnerLife += w.hp / w.maxHp;
    }
  }
  const won = games - draws;
  return {
    games,
    draws,
    seconds: Math.round(frames / 60 / games),
    winnerLife: won ? Math.round((100 * winnerLife) / won) : 0,
    sides,
  };
}

const pct = (n: number, of: number) => (of ? Math.round((100 * n) / of) : 0);
const key = (p: Pairing) => `${p.a} × ${p.b} @ ${p.level}`;

function run(games: number): Report {
  const ids = teacherIds();
  const defs = Object.fromEntries(ids.map(id => [id, loadTeacher(id).def]));
  const pairings: Pairing[] = [];
  let seed = 1000;
  for (let i = 0; i < ids.length; i++)
    for (let j = i; j < ids.length; j++)
      for (const l of CPU_LEVELS) {
        pairings.push({ a: ids[i], b: ids[j], level: l.id, ...play(defs[ids[i]], defs[ids[j]], l.level, games, seed) });
        seed += 1000;
      }
  const fingerprint = createHash('sha256').update(JSON.stringify(pairings)).digest('hex').slice(0, 12);
  return { games, fingerprint, pairings };
}

function print(r: Report): void {
  console.log(`CPU × CPU, ${r.games} games per pairing, ${DEFAULT_SETUP.rounds} rounds, ${DEFAULT_SETUP.time} s`);
  console.log(
    'pairing                          wins (a-b-draw)  win% a  dmg a/b      hits a/b   blk a/b   thr a/b  spc a/b  pun a/b  len  winner life',
  );
  for (const p of r.pairings) {
    const [a, b] = p.sides;
    const cols = [
      key(p).padEnd(32),
      `${a.wins}-${b.wins}-${p.draws}`.padEnd(16),
      `${pct(a.wins, p.games)}%`.padEnd(7),
      `${Math.round(a.damage / p.games)}/${Math.round(b.damage / p.games)}`.padEnd(12),
      `${Math.round(a.hits / p.games)}/${Math.round(b.hits / p.games)}`.padEnd(10),
      `${Math.round(a.blocked / p.games)}/${Math.round(b.blocked / p.games)}`.padEnd(9),
      `${(a.throws / p.games).toFixed(1)}/${(b.throws / p.games).toFixed(1)}`.padEnd(8),
      `${(a.specials / p.games).toFixed(1)}/${(b.specials / p.games).toFixed(1)}`.padEnd(8),
      `${(a.punishes / p.games).toFixed(1)}/${(b.punishes / p.games).toFixed(1)}`.padEnd(8),
      `${p.seconds}s`.padEnd(4),
      `${p.winnerLife}%`,
    ];
    console.log(cols.join(' '));
  }
  console.log(`fingerprint ${r.fingerprint}`);
}

function compare(now: Report, ref: Report): void {
  if (ref.games !== now.games) {
    console.log(`\n(reference has ${ref.games} games per pairing: not compared)`);
    return;
  }
  if (ref.fingerprint === now.fingerprint) {
    console.log(`\ngameplay unchanged (same fingerprint as ${REFERENCE})`);
    return;
  }
  console.log(`\nGAMEPLAY CHANGED (fingerprint ${ref.fingerprint} → ${now.fingerprint}). Against ${REFERENCE}:`);
  const old = new Map(ref.pairings.map(p => [key(p), p]));
  for (const p of now.pairings) {
    const o = old.get(key(p));
    if (!o) {
      console.log(`  ${key(p)}: new pairing`);
      continue;
    }
    const notes: string[] = [];
    const winA = pct(p.sides[0].wins, p.games) - pct(o.sides[0].wins, o.games);
    if (Math.abs(winA) >= NOTE_WINS) notes.push(`${p.a} wins ${winA > 0 ? '+' : ''}${winA} pts`);
    for (const s of [0, 1] as const) {
      const was = o.sides[s].damage;
      const d = was ? Math.round((100 * (p.sides[s].damage - was)) / was) : 0;
      if (Math.abs(d) >= NOTE_DAMAGE) notes.push(`${s ? p.b : p.a} damage ${d > 0 ? '+' : ''}${d}%`);
    }
    if (Math.abs(p.seconds - o.seconds) >= 10) notes.push(`length ${o.seconds}s → ${p.seconds}s`);
    const was = `${o.sides[0].wins}-${o.sides[1].wins}-${o.draws}`;
    const is = `${p.sides[0].wins}-${p.sides[1].wins}-${p.draws}`;
    console.log(`  ${key(p).padEnd(32)} ${was.padEnd(9)} → ${is.padEnd(9)} ${notes.join(', ') || 'small changes'}`);
  }
  for (const k of old.keys()) if (!now.pairings.some(p => key(p) === k)) console.log(`  ${k}: gone`);
}

const args = process.argv.slice(2);
const at = args.indexOf('--games');
const games = at >= 0 ? Number(args[at + 1]) : 300;
const report = run(games);
print(report);
if (existsSync(REFERENCE)) compare(report, JSON.parse(readFileSync(REFERENCE, 'utf8')) as Report);
else console.log(`\n(no ${REFERENCE} yet: run with --save to make it)`);
if (args.includes('--save')) {
  writeFileSync(REFERENCE, JSON.stringify(report, null, 1) + '\n');
  console.log(`saved as ${REFERENCE}`);
}
