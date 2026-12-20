import { fighterDefaults } from '../src/core/config.ts';
import { Controls } from '../src/core/controls.ts';
import { INTRO_FRAMES, Match, type MatchEvent, type MatchOptions } from '../src/core/match.ts';
import type { ButtonState, FighterData } from '../src/core/types.ts';

export function fighter(overrides: object = {}): FighterData {
  return fighterDefaults(overrides);
}

/** Creates a fight already at the "LUTEM!" moment, with both fighters standing still. */
export function fightingMatch(options: MatchOptions & { defs?: [FighterData, FighterData] } = {}) {
  const c1 = new Controls();
  const c2 = new Controls();
  const match = new Match(options.defs ?? [fighter({ name: 'A' }), fighter({ name: 'B' })], [c1, c2], options);
  for (let i = 0; i < INTRO_FRAMES; i++) match.step();
  const [a, b] = match.fighters;
  return { match, a, b, c1, c2 };
}

/** Advances `frames` frames with the given buttons held. Returns all events. */
export function run(match: Match, frames: number, p1: ButtonState = {}, p2: ButtonState = {}): MatchEvent[] {
  const [c1, c2] = match.fighters.map(f => f.controls);
  const events: MatchEvent[] = [];
  for (let i = 0; i < frames; i++) {
    c1.set(p1);
    c2.set(p2);
    events.push(...match.step());
  }
  return events;
}

/** Presses a button for one frame and releases it. */
export function tap(match: Match, player: 0 | 1, button: keyof ButtonState, hold: ButtonState = {}): MatchEvent[] {
  const pressed = { ...hold, [button]: true };
  const events = player === 0 ? run(match, 1, pressed) : run(match, 1, {}, pressed);
  return events.concat(player === 0 ? run(match, 1, hold) : run(match, 1, {}, hold));
}

/** Places the two side by side, `distance` apart, facing each other. */
export function placeClose(match: Match, distance = 36): void {
  const [a, b] = match.fighters;
  a.x = 240 - distance / 2;
  b.x = 240 + distance / 2;
  a.facing = 1;
  b.facing = -1;
}

export const types = (events: MatchEvent[]) => events.map(e => e.type);

/** P1 (facing right) goes through `steps` (one frame each), then presses `press` on top of the last one. */
export function motion(match: Match, steps: ButtonState[], press: ButtonState): MatchEvent[] {
  for (const s of steps) run(match, 1, s);
  return run(match, 1, { ...steps[steps.length - 1], ...press });
}

export const QCF: ButtonState[] = [{ down: true }, { down: true }, { down: true, right: true }, { right: true }];
export const QCB: ButtonState[] = [{ down: true }, { down: true }, { down: true, left: true }, { left: true }];
