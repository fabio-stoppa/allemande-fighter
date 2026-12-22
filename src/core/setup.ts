// Match options picked after the stage: rounds, clock, life per side, special meter, CPU level and
// who controls each side. Saved with the player's options (settings.ts), so they come back next visit.
import { METER } from './config.ts';

/** Best of 1, 3 or 5 rounds. */
export const ROUND_CHOICES = [1, 3, 5] as const;
export type Rounds = (typeof ROUND_CHOICES)[number];

/** Seconds on the clock; 0 = no clock (∞): a round ends only by knockout. */
export const TIME_CHOICES = [30, 60, 99, 0] as const;
export type RoundTime = (typeof TIME_CHOICES)[number];

/** Life of each side, in % of the teacher's own (100 = as in fighter.json). Also the handicap. */
export const LIFE_CHOICES = [50, 75, 100, 125, 150] as const;
export type Life = (typeof LIFE_CHOICES)[number];

/** Special meter: as usual, starting the fight full, or always full (MAX all the time). */
export const METER_MODES = [
  { id: 'normal', label: 'NORMAL' },
  { id: 'full', label: 'COMEÇA CHEIO' },
  { id: 'infinite', label: 'INFINITO' },
] as const;
export type MeterMode = (typeof METER_MODES)[number]['id'];

/** CPU difficulty: `level` goes to CpuControls (0 = easy, 1 = hard). */
export const CPU_LEVELS = [
  { id: 'easy', label: 'FÁCIL', level: 0 },
  { id: 'normal', label: 'NORMAL', level: 0.5 },
  { id: 'hard', label: 'DIFÍCIL', level: 1 },
] as const;
export type CpuLevel = (typeof CPU_LEVELS)[number]['id'];

/**
 * Who controls each side of the screen, alone against the CPU: player 1 on the left, player 1 on the
 * right (their teacher starts on that side), or CPU against CPU, to watch.
 */
export const CONTROL_MODES = [
  { id: 'p1-cpu', label: '1P × CPU' },
  { id: 'cpu-p1', label: 'CPU × 1P' },
  { id: 'cpu-cpu', label: 'CPU × CPU' },
] as const;
export type ControlMode = (typeof CONTROL_MODES)[number]['id'];

export interface MatchSetup {
  rounds: Rounds;
  time: RoundTime;
  /** life of the left and right sides, in % */
  life: [Life, Life];
  meter: MeterMode;
  cpu: CpuLevel;
  control: ControlMode;
}

/** The fight as it was before the options existed: best of 3, 60 seconds, NORMAL CPU on the right. */
export const DEFAULT_SETUP: Readonly<MatchSetup> = {
  rounds: 3,
  time: 60,
  life: [100, 100],
  meter: 'normal',
  cpu: 'normal',
  control: 'p1-cpu',
};

/** Round wins that take the fight: best of 3 → 2. */
export const roundsToWin = (rounds: Rounds): number => Math.ceil(rounds / 2);

/** Seconds on the clock for the Match (Infinity: it never runs out). */
export const roundTime = (time: RoundTime): number => (time === 0 ? Infinity : time);

export const cpuLevel = (cpu: CpuLevel): number => CPU_LEVELS.find(c => c.id === cpu)!.level;

/** Which side is driven by the CPU, given the game mode (versus: nobody; training: the right side). */
export function cpuSides(mode: 'cpu' | 'versus' | 'training', control: ControlMode): [boolean, boolean] {
  if (mode === 'versus') return [false, false];
  if (mode === 'training') return [false, true];
  return [control !== 'p1-cpu', control !== 'cpu-p1'];
}

/** A teacher with `life`% of their life (rounded; at least 1). */
export function withLife<T extends { stats: { hp: number } }>(def: T, life: Life): T {
  if (life === 100) return def;
  return { ...def, stats: { ...def.stats, hp: Math.max(1, Math.round((def.stats.hp * life) / 100)) } };
}

/** Meter at the start of the fight. */
export const startMeter = (mode: MeterMode): number => (mode === 'normal' ? 0 : METER.max);

/**
 * INFINITO keeps the meter full: call after each step. Not during a MAX special (it spends the meter
 * when it starts; the next one waits for it to end, like a normal refill would).
 */
export function refillMeter(fighters: readonly { gainMeter(n: number): void }[], mode: MeterMode): void {
  if (mode !== 'infinite') return;
  for (const f of fighters) f.gainMeter(METER.max);
}

const pick = <T>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** A saved setup, with anything missing or not among the choices back at its default. */
export function sanitizeSetup(raw: unknown): MatchSetup {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof MatchSetup, unknown>>;
  const d = DEFAULT_SETUP;
  const life = Array.isArray(s.life) ? s.life : [];
  return {
    rounds: pick(ROUND_CHOICES, s.rounds, d.rounds),
    time: pick(TIME_CHOICES, s.time, d.time),
    life: [pick(LIFE_CHOICES, life[0], d.life[0]), pick(LIFE_CHOICES, life[1], d.life[1])],
    meter: pick(
      METER_MODES.map(m => m.id),
      s.meter,
      d.meter,
    ),
    cpu: pick(
      CPU_LEVELS.map(c => c.id),
      s.cpu,
      d.cpu,
    ),
    control: pick(
      CONTROL_MODES.map(c => c.id),
      s.control,
      d.control,
    ),
  };
}
