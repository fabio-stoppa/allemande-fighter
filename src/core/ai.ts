// The CPU: walks, attacks when close, blocks (crouching against low attacks) or parries, knocks
// jumpers down, sweeps, throws and fires specials from afar. The sharper play grows with the level
// (see `skill`): punishing openings (with specials too), linking hits into combos, hitting landings,
// reading the opponent's habits, keeping its distance to poke, mixing up after a blocked attack, and
// juggling a falling opponent with a special, and cancelling a special that connected into the MAX.
// It does its specials with their commands, one direction a frame (see commandSteps), as a player does.
import { DASH, GRAVITY, MAX, METER, PARRY, THROW_TECH } from './config.ts';
import { Controls } from './controls.ts';
import { CHARGE, type Direction } from './motion.ts';
import type { Fighter } from './fighter.ts';
import type { Match } from './match.ts';
import { ATTACKS, type AttackName, type ButtonState, type SpecialKind } from './types.ts';

/** The specials, by the plan that does them. */
export type SpecialPlan = 'special' | 'rising' | 'rush' | 'maxSpecial' | 'maxRising' | 'maxRush';
const SPECIAL_PLANS: readonly string[] = ['special', 'rising', 'rush', 'maxSpecial', 'maxRising', 'maxRush'];
const isSpecial = (plan: string | null): plan is SpecialPlan => plan !== null && SPECIAL_PLANS.includes(plan);

/** Each special's command, in numpad notation (6 = forward), a direction a frame; its button goes with the last. */
const COMMANDS: Record<
  'motion' | 'charge',
  Record<SpecialPlan, { steps: readonly Direction[]; button: 'mp' | 'mk' }>
> = {
  motion: {
    special: { steps: [2, 3, 6], button: 'mp' },
    rising: { steps: [6, 2, 3], button: 'mp' },
    rush: { steps: [2, 1, 4], button: 'mk' },
    maxSpecial: { steps: [2, 3, 6, 2, 3, 6], button: 'mp' },
    maxRising: { steps: [2, 3, 6, 2, 3, 6], button: 'mk' },
    maxRush: { steps: [2, 1, 4, 2, 1, 4], button: 'mk' },
  },
  // once charged
  charge: {
    special: { steps: [6], button: 'mp' },
    rising: { steps: [9], button: 'mk' },
    rush: { steps: [6], button: 'mk' },
    maxSpecial: { steps: [6, 4, 6], button: 'mp' },
    maxRising: { steps: [3, 1, 9], button: 'mk' },
    maxRush: { steps: [6, 4, 6], button: 'mk' },
  },
};

/** The buttons that do a special's command, frame by frame. `forward`: the side the opponent is on. */
export function commandSteps(me: Fighter, plan: SpecialPlan, forward: 'left' | 'right'): ButtonState[] {
  const back = forward === 'right' ? 'left' : 'right';
  const { steps, button } = COMMANDS[me.def.inputs === 'charge' ? 'charge' : 'motion'][plan];
  return steps.map((d, i) => ({
    ...([1, 2, 3].includes(d) ? { down: true } : d === 9 ? { up: true } : {}),
    ...([3, 6, 9].includes(d) ? { [forward]: true } : [1, 4].includes(d) ? { [back]: true } : {}),
    ...(i === steps.length - 1 ? { [button]: true } : {}),
  }));
}

/** Frames a special's command takes before its button: it comes out that much later. */
const commandLead = (me: Fighter, plan: SpecialPlan): number => commandSteps(me, plan, 'right').length - 1;

type Plan =
  | 'idle'
  | 'approach'
  | 'dash'
  | 'backdash'
  | 'retreat'
  | 'space'
  | 'block'
  | 'lowBlock'
  | 'parry'
  | 'lowParry'
  | 'jump'
  | SpecialPlan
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
  'parry',
  'lowParry',
];

/** Ground attacks the CPU hits openings with (normals; the specials are added when it may use them). */
const NORMALS = ['lp', 'mp', 'hp', 'lk', 'mk', 'hk', 'clp', 'cmp', 'chp', 'clk', 'cmk', 'chk'] as const;
type Normal = (typeof NORMALS)[number];
/** What the CPU can hit an opening with. */
export type Punisher = Normal | 'rising' | 'rush' | 'maxRising' | 'maxRush';
/** frames between deciding and the button counting: the hit has to land before the opening closes */
const PUNISH_DELAY = 2;
/** px of room before the CPU trusts an attack to fall short (it doesn't back off from it) */
const WHIFF_MARGIN = 6;
/** px beyond an attack's reach (from the attacker's middle to this one's front) where it still feels threatened */
const THREAT_MARGIN = 10;
/** never feels threatened by an attack only from closer than this (px between middles) */
const THREAT_MIN = 75;
/** follow-up hits a combo can have after the first one (stops endless light-punch chains) */
const MAX_LINKS = 2;
/** px the spacing CPU keeps beyond the opponent's longest reach */
const SPACING = 8;
/** how fast a habit's share follows the opponent's latest actions (0..1) */
const HABIT_RATE = 0.2;
/** actions seen before the habits count in full (a single jump isn't a habit yet) */
const HABIT_TRUST = 6;
/** frames a dash's input takes: → · → (the plan's countdown picks the frame) */
const DASH_INPUT = 4;
/** The CPU taps forward this many frames before the attack's first active frame (inside the parry window). */
const PARRY_LEAD = 3;

/**
 * How much of the sharp play a level gets (punishes, combos, reads, spacing, mix-ups, habits, faster
 * reactions): none on FÁCIL (0), a little on NORMAL (0.5 → 1/8), all of it on DIFÍCIL (1).
 */
export const skill = (level: number): number => Math.max(0, Math.min(1, level)) ** 3;

/** How often the CPU punishes an opening (a recovering or landing opponent). */
export const punishChance = (level: number): number => 0.9 * skill(level);

/**
 * Frames from now in which `f` can neither block nor act: the recovery of a ground attack or special
 * that is over (missed or blocked), landing lag (after a jump or a missed uppercut), or hit stun (a
 * combo can go on). 0: no opening.
 */
export function opening(f: Fighter): number {
  if (f.state === 'hit') return f.stun;
  if (!f.airborne && f.landLag > 0) return f.landLag;
  if (f.airborne) return 0;
  const a = f.attack;
  if (f.state === 'attack' && a && f.t > a.startup + a.active) return a.startup + a.active + a.recovery - f.t;
  if (f.state === 'special') {
    if (f.specialKind === 'projectile') {
      const sp = f.def.special;
      return f.t > sp.startup ? sp.startup + sp.recovery - f.t : 0;
    }
    if (f.specialKind === 'rush') {
      const r = f.def.rush;
      const end = r.startup + f.rushDuration;
      return f.t >= end ? end + r.recovery - f.t : 0;
    }
  }
  return 0;
}

/** Frames until an airborne fighter lands (0 on the ground; just launched, in the hit's freeze, counts as airborne). */
export function framesToLand(f: Fighter): number {
  let { y, vy } = f;
  let n = 0;
  while ((y > 0 || vy > 0) && n < 120) {
    vy -= GRAVITY;
    y += vy;
    n++;
  }
  return n;
}

/** How high an airborne fighter will be `frames` frames from now (0 once landed). */
export function heightIn(f: Fighter, frames: number): number {
  let { y, vy } = f;
  for (let n = 0; n < frames && (y > 0 || vy > 0); n++) {
    vy -= GRAVITY;
    y += vy;
  }
  return Math.max(0, y);
}

interface Option {
  move: Punisher;
  /** frames until it hits, a special's command included */
  startup: number;
  reach: number;
  damage: number;
}

const isMax = (move: Punisher): boolean => move.startsWith('max');

/** The ground attacks `me` has ready, with when they hit, how far and how hard. `maxOnly`: only the MAX ones. */
function options(me: Fighter, specials: boolean, maxOnly = false): Option[] {
  const all = allOptions(me, specials);
  return maxOnly ? all.filter(o => isMax(o.move)) : all;
}

function allOptions(me: Fighter, specials: boolean): Option[] {
  const list: Option[] = NORMALS.map(move => {
    const a = me.def.attacks[move];
    return { move, startup: a.startup, reach: a.reach, damage: a.damage };
  });
  if (!specials) return list;
  const charge = me.def.inputs === 'charge';
  const { rising, rush } = me.def;
  const upReady = !charge || me.motion.downCharged;
  const spinReady = !charge || me.motion.backCharged;
  // the spin travels: it reaches a few frames' run further than its spin
  const spinReach = rush.reach + rush.speed * 4;
  const spinDamage = rush.damage * rush.hits;
  const after = (plan: SpecialPlan, startup: number) => commandLead(me, plan) + startup;
  if (upReady && me.cooldowns.rising === 0)
    list.push({ move: 'rising', startup: after('rising', rising.startup), reach: rising.reach, damage: rising.damage });
  if (spinReady && me.cooldowns.rush === 0)
    list.push({ move: 'rush', startup: after('rush', rush.startup), reach: spinReach, damage: spinDamage });
  if (me.meterFull) {
    const up = rising.damage * MAX.rising.damage;
    if (upReady)
      list.push({ move: 'maxRising', startup: after('maxRising', rising.startup), reach: rising.reach, damage: up });
    const spin = spinDamage * MAX.rush.hits * MAX.rush.damage;
    if (spinReady)
      list.push({ move: 'maxRush', startup: after('maxRush', rush.startup), reach: spinReach, damage: spin });
  }
  return list;
}

/**
 * The strongest ground attack of `me` that hits `opponent` within `frames` frames from now, or null
 * (none is fast enough, or none reaches). `specials`: the uppercut and spin count too (and their MAX
 * versions with the meter full).
 */
export function punishWith(
  me: Fighter,
  opponent: Fighter,
  frames: number,
  specials = false,
  maxOnly = false,
): Punisher | null {
  const dist = Math.abs(opponent.x - me.x);
  let best: Option | null = null;
  for (const o of options(me, specials, maxOnly)) {
    const fits = o.startup + PUNISH_DELAY < frames && o.reach + opponent.def.width / 2 > dist;
    if (fits && (!best || o.damage > best.damage)) best = o;
  }
  return best?.move ?? null;
}

/** stands for a move that hasn't hit yet, to ask whether the fall still takes one more (see juggleable) */
const NEW_MOVE = {};

/**
 * The strongest special of `me` that juggles `opponent` (falling, see Fighter.juggleable) before
 * they land, or null: it must start in time and reach, and the rush, which spins low, only catches
 * a body that has come down to its height. `freeze`: frames left of a hit's freeze, in which the
 * command can already be done.
 */
export function juggleWith(me: Fighter, opponent: Fighter, maxOnly = false, freeze = 0): Punisher | null {
  // launched, but the freeze still holds the body on the floor
  const leaving = freeze > 0 && opponent.state === 'knockdown' && opponent.juggleOpen && opponent.vy > 0;
  if (!opponent.juggleable(NEW_MOVE) && !leaving) return null;
  const land = framesToLand(opponent);
  const dist = Math.abs(opponent.x - me.x);
  const { rush } = me.def;
  let best: Option | null = null;
  for (const o of options(me, true, maxOnly)) {
    if ((NORMALS as readonly string[]).includes(o.move)) continue;
    const at = o.startup + PUNISH_DELAY - Math.min(freeze, isSpecial(o.move) ? commandLead(me, o.move) : 0);
    const low = o.move === 'rush' || o.move === 'maxRush';
    const fits =
      at < land && o.reach + opponent.def.width / 2 > dist && (!low || heightIn(opponent, at) < rush.y + rush.h);
    if (fits && (!best || o.damage > best.damage)) best = o;
  }
  return best?.move ?? null;
}

/** The opponent's recent habits: the share of their latest actions that were each kind (0..1). */
export interface Habits {
  jump: number;
  shot: number;
  throw: number;
  low: number;
  attack: number;
}
type Habit = keyof Habits;

export interface CpuOptions {
  /** 0 = easy, 1 = hard */
  level?: number;
  /** random number generator (swapped in tests) */
  random?: () => number;
}

export class CpuControls extends Controls {
  plan: Plan = 'idle';
  private planT = 0;
  /** the special's command being done: the frames left of it, and which side the opponent was on */
  private command: ButtonState[] = [];
  private commandSide: 'left' | 'right' = 'right';
  /** frames since it last held forward (a fresh → right after another would dash) */
  private sinceForward = Infinity;
  private reacted = false;
  private antiAired = false;
  /** decided to parry the attack coming: taps forward when it's about to land */
  private parryPending = false;
  /** 0 = easy, 1 = hard; can change mid-fight (training's pause → NÍVEL) */
  level: number;
  private readonly random: () => number;
  /** the opponent's current opening: not rolled yet, going for it, or let go (one roll each) */
  private punish: 'unrolled' | 'go' | 'skip' = 'unrolled';
  /** the opponent's state and frame when last seen (a new state, or a restarted one, is a new opening) */
  private seenState = '';
  private seenT = 0;
  /** hits linked onto the opponent since they were last free */
  private links = 0;
  /** going for a hit timed on the opponent's landing (rolled once per jump) */
  private landing: 'unrolled' | 'go' | 'skip' = 'unrolled';
  /** grabbed: whether it breaks this throw (rolled once per grab) */
  private tech: 'unrolled' | 'go' | 'skip' = 'unrolled';
  /** the opponent is falling where a special can juggle them: whether it tries (rolled once per fall) */
  private juggle: 'unrolled' | 'go' | 'skip' = 'unrolled';
  /** our uppercut or rush connected with the meter full: whether it cancels into the MAX (rolled once per special) */
  private superCancel: 'unrolled' | 'go' | 'skip' = 'unrolled';
  /** the MAX it cancels into: its command is done again until it starts */
  private superMove: Punisher | null = null;
  /** our light or medium attack connected: whether it cancels into a special (rolled once per attack) */
  private cancel: 'unrolled' | 'go' | 'skip' = 'unrolled';
  /** the opponent blocked our attack: once out of block stun, a low attack or a throw */
  private mixup: 'none' | 'pending' | 'done' = 'none';
  /** was in block stun last frame (see escape) */
  private blockedLast = false;
  /** something is coming (an attack nearby, a shot): holding back now would block it */
  private threatened = false;
  /** what the opponent tends to do (see Habits) */
  private readonly shares: Habits = { jump: 0, shot: 0, throw: 0, low: 0, attack: 0 };
  /** the opponent's actions counted so far */
  private seen = 0;

  constructor(options: CpuOptions = {}) {
    super();
    this.level = options.level ?? 0.5;
    this.random = options.random ?? Math.random;
  }

  private get skill(): number {
    return skill(this.level);
  }

  /** What the opponent tends to do, trusted more the more has been seen (0..1 each). */
  get habits(): Habits {
    const trust = Math.min(1, this.seen / HABIT_TRUST);
    const s = this.shares;
    return {
      jump: s.jump * trust,
      shot: s.shot * trust,
      throw: s.throw * trust,
      low: s.low * trust,
      attack: s.attack * trust,
    };
  }

  /** Decides this frame's buttons. Call before match.step(). */
  think(me: Fighter, opponent: Fighter, match: Match): void {
    if (match.phase !== 'fight' || me.hp <= 0) {
      this.set({});
      return;
    }
    // grabbed: holds light punch + light kick to break free (or doesn't), nothing else
    if (me.state === 'thrown') {
      if (this.tech === 'unrolled') this.tech = this.random() < 0.3 * this.level + 0.6 * this.skill ? 'go' : 'skip';
      this.set(this.tech === 'go' && me.t <= THROW_TECH ? { lp: true, lk: true } : {});
      return;
    }
    this.tech = 'unrolled';
    this.sinceForward = this.held[opponent.x > me.x ? 'right' : 'left'] ? 0 : this.sinceForward + 1;
    if (this.continueCommand(me, opponent, match)) return;
    // our light or medium attack connected: cancels it into a special (on a hit, the combo goes on)
    if (!me.cancelable) this.cancel = 'unrolled';
    else {
      // knocked into the air by it: a special that juggles them (see juggleWith)
      const juggle = juggleWith(me, opponent, false, match.hitstop);
      if (this.cancel === 'unrolled') {
        const hit = opponent.state === 'hit' || !!juggle;
        this.cancel = this.random() < this.skill * (hit ? 0.9 : 0.3) + (hit ? 0.1 * this.level : 0) ? 'go' : 'skip';
      }
      if (this.cancel === 'go') {
        this.cancel = 'skip';
        const dist = Math.abs(opponent.x - me.x);
        const move = juggle ?? punishWith(me, opponent, Infinity, true);
        // up close the strongest special that reaches; otherwise the shot
        const special = isSpecial(move) ? move : dist > 40 ? 'special' : null;
        if (special) this.startCommand(me, opponent, match, special);
        else this.set({});
        return;
      }
    }
    // our uppercut or rush connected and the meter is full: cancels it into the MAX that reaches
    // (a juggle if they're falling, or the combo goes on)
    if (!me.superCancelable) {
      this.superCancel = 'unrolled';
      this.superMove = null;
    } else {
      // launched: the command goes in during the hit's freeze, to come out as it ends
      const launched = opponent.state === 'knockdown' && opponent.juggleOpen;
      if (this.superCancel === 'unrolled') {
        const open = opponent.state === 'hit' || launched;
        this.superCancel = open && this.random() < 0.8 * this.skill + 0.1 * this.level ? 'go' : 'skip';
      }
      if (this.superCancel === 'go')
        this.superMove ??= launched
          ? juggleWith(me, opponent, true, match.hitstop)
          : opponent.state === 'hit'
            ? punishWith(me, opponent, Infinity, true, true)
            : null;
      if (this.superMove) {
        this.startCommand(me, opponent, match, this.superMove as SpecialPlan);
        return;
      }
    }
    const restarted = opponent.state !== this.seenState || opponent.t < this.seenT;
    if (restarted) this.watch(opponent);
    this.seenState = opponent.state;
    this.seenT = opponent.t;

    const dist = Math.abs(opponent.x - me.x);
    this.defend(me, opponent, match, dist);
    this.hitOpenings(me, opponent, restarted);
    this.juggleFalling(me, opponent, restarted);
    this.hitLanding(me, opponent);
    this.antiAir(me, opponent, dist);
    this.mixUp(me, opponent, dist);
    this.poke(me, opponent, dist);
    this.escape(me, opponent, dist);

    if (--this.planT <= 0) this.choosePlan(me, opponent, dist);
    if (isSpecial(this.plan)) this.startCommand(me, opponent, match, this.plan);
    else this.set(this.holdCharge(me, opponent, this.buttonsFor(me, opponent)));

    // attack buttons are "taps": they count for one frame and then the CPU waits (less on the harder levels)
    if (TAPS.includes(this.plan)) {
      const pause = 14 - Math.round(this.level * 8 + this.skill * 4) + Math.floor(this.random() * 10);
      // after a parry tap it waits the window out (an attack now would drop the parry)
      const parried = this.plan === 'parry' || this.plan === 'lowParry';
      this.setPlan('idle', parried ? Math.max(pause, PARRY.window) : pause);
    }
  }

  /** Starts a special's command: its first frame goes out now, the rest in continueCommand. */
  private startCommand(me: Fighter, opponent: Fighter, match: Match, plan: SpecialPlan): void {
    const forward = opponent.x > me.x ? 'right' : 'left';
    this.commandSide = forward;
    this.command = commandSteps(me, plan, forward);
    // → again after letting go of it would be a dash: rolls in from ↘ instead
    const neutral = !this.held.left && !this.held.right && !this.held.up && !this.held.down;
    if (this.command[0][forward] && !this.command[0].down && neutral && this.sinceForward <= DASH.window)
      this.command.unshift({ down: true, [forward]: true });
    this.continueCommand(me, opponent, match);
  }

  /**
   * The next frame of the command being done, if any (false: none, or it was lost: got hit, or the
   * opponent switched sides). During a hit's freeze it waits with the button, which goes in as the freeze ends.
   */
  private continueCommand(me: Fighter, opponent: Fighter, match: Match): boolean {
    if (!this.command.length) return false;
    const free = (me.canAct && !me.airborne) || me.cancelable || me.superCancelable;
    if (!free || (opponent.x > me.x ? 'right' : 'left') !== this.commandSide) {
      this.command = [];
      return false;
    }
    if (this.command.length === 1 && match.hitstop > 0) {
      // keeps the stick where it was (a charge stays held)
      const { left, right, up, down } = this.held;
      this.set({ left, right, up, down });
      return true;
    }
    this.set(this.command.shift()!);
    return true;
  }

  /** Counts what the opponent just started doing, for their habits. */
  private watch(opponent: Fighter): void {
    let habit: Habit | null = null;
    if (opponent.state === 'jump') habit = 'jump';
    else if (opponent.state === 'throw') habit = 'throw';
    else if (opponent.state === 'special' && opponent.specialKind === 'projectile') habit = 'shot';
    else if (opponent.state === 'attack' && !opponent.airborne)
      habit = opponent.attack?.level === 'low' ? 'low' : 'attack';
    if (!habit) return;
    for (const k of Object.keys(this.shares) as Habit[]) this.shares[k] *= 1 - HABIT_RATE;
    this.shares[habit] += HABIT_RATE;
    this.seen++;
  }

  /** Blocks, parries or (reading a whiff) stands its ground against what's coming. */
  private defend(me: Fighter, opponent: Fighter, match: Match, dist: number): void {
    const shot = match.projectiles.find(
      p => p.owner === opponent && Math.sign(p.vx) === Math.sign(me.x - p.x) && Math.abs(p.x - me.x) < 150,
    );
    const shotClose = !!shot && Math.abs(shot.x - me.x) < 90;
    // a long arm or leg is a threat from further out
    const reach = opponent.attack ? opponent.attack.reach + me.def.width / 2 + THREAT_MARGIN : 0;
    const threatened = (opponent.state === 'attack' && dist < Math.max(THREAT_MIN, reach)) || shotClose;
    this.threatened = threatened;
    const attacking = opponent.state === 'attack' && !!opponent.attack;

    if (threatened && !this.reacted) {
      this.reacted = true;
      const h = this.habits;
      // low attacks are blocked crouching; the rest (including high ones) standing
      const low = attacking && opponent.attack?.level === 'low';
      // now and then reads the attack and parries it instead (never while holding a charge); more
      // often against someone who keeps attacking up close
      const canParry = attacking && me.canAct && !me.airborne && this.plan !== 'charge';
      // a ground attack that falls short: holding back would only walk away, so it stays put, close
      // enough to punish the recovery
      const short = attacking && !opponent.airborne && opponent.attack!.reach + me.def.width / 2 + WHIFF_MARGIN < dist;
      // someone who keeps firing shots: jumps over this one, coming in
      const jumpShot = shotClose && me.canAct && !me.airborne && dist > 110;
      if (short && me.canAct && this.random() < punishChance(this.level)) this.setPlan('idle', 6);
      else if (jumpShot && this.random() < this.skill * (0.2 + h.shot)) this.setPlan('jump', 2);
      else if (canParry && this.random() < 0.05 + this.level * 0.2 + this.skill * h.attack * 0.3) {
        // lets go of the stick while waiting, so the tap is a fresh press
        this.parryPending = true;
        this.setPlan('idle', 40);
      } else if (this.random() < 0.3 + this.level * 0.4 + this.skill * (0.15 + (low ? h.low * 0.2 : 0)))
        this.setPlan(low ? 'lowBlock' : 'block', 22);
    }
    if (!threatened) this.reacted = false;
    if (!attacking) this.parryPending = false;
    if (this.parryPending && opponent.attack!.startup - opponent.t <= PARRY_LEAD) {
      this.parryPending = false;
      // 2 frames: the countdown in think takes one this same frame
      this.setPlan(opponent.attack!.level === 'low' ? 'lowParry' : 'parry', 2);
    }
  }

  /**
   * The opponent can't block for a while (see `opening`): hits them with the strongest attack that
   * lands in time, walking in while none reaches yet. In hit stun that's a combo (a few links at most).
   */
  private hitOpenings(me: Fighter, opponent: Fighter, restarted: boolean): void {
    const open = opening(opponent);
    const stunned = opponent.state === 'hit';
    if (!stunned) this.links = 0;
    if (open <= 0) {
      this.punish = 'unrolled';
      return;
    }
    if (restarted) this.punish = 'unrolled';
    if (!me.canAct || me.airborne) return;
    if (this.punish === 'unrolled') {
      const chance = stunned ? (this.links < MAX_LINKS ? 0.85 * this.skill : 0) : punishChance(this.level);
      this.punish = this.random() < chance ? 'go' : 'skip';
    }
    if (this.punish !== 'go') return;
    this.parryPending = false;
    // the specials (and the meter) too, more surely the harder it plays
    const move = punishWith(me, opponent, open, this.random() < this.skill);
    if (move) {
      this.punish = 'skip';
      if (stunned) this.links++;
    }
    // 2 frames: the countdown in think takes one this same frame; a combo doesn't chase
    if (move || !stunned) this.setPlan(move ?? 'approach', 2);
  }

  /**
   * The opponent is falling where a special can still hit them (see juggleWith): the strongest one
   * that catches them before they land. One roll per fall; each juggle sends them up into a new one.
   */
  private juggleFalling(me: Fighter, opponent: Fighter, restarted: boolean): void {
    if (opponent.state !== 'knockdown' || !opponent.airborne || restarted) this.juggle = 'unrolled';
    if (!opponent.juggleable(NEW_MOVE) || !me.canAct || me.airborne || this.juggle === 'skip') return;
    const move = juggleWith(me, opponent);
    if (!move) return;
    if (this.juggle === 'unrolled') this.juggle = this.random() < 0.85 * this.skill + 0.1 * this.level ? 'go' : 'skip';
    if (this.juggle !== 'go') return;
    this.juggle = 'skip';
    this.parryPending = false;
    // 2 frames: the countdown in think takes one this same frame
    this.setPlan(move, 2);
  }

  /** The opponent is coming down nearby: an attack timed to hit as they land (one roll per jump). */
  private hitLanding(me: Fighter, opponent: Fighter): void {
    if (!opponent.airborne) {
      this.landing = 'unrolled';
      return;
    }
    if (opponent.vy > 0 || !me.canAct || me.airborne || this.landing === 'skip') return;
    if (this.landing === 'unrolled') this.landing = this.random() < this.skill * 0.8 ? 'go' : 'skip';
    if (this.landing !== 'go') return;
    const land = framesToLand(opponent);
    const a = me.def.attacks.cmk;
    const where = Math.abs(opponent.x + opponent.vx * land - me.x);
    // a crouching medium kick, pressed so its first active frame meets the landing
    if (where < a.reach + opponent.def.width / 2 && land <= a.startup + PUNISH_DELAY) {
      this.landing = 'skip';
      this.setPlan('cmk', 2);
    }
  }

  /** Coming in with a jump: crouching heavy punch or the uppercut (more often against a jumper). */
  private antiAir(me: Fighter, opponent: Fighter, dist: number): void {
    const incoming = opponent.airborne && opponent.vy < 0 && dist < 70 && me.canAct && !me.airborne;
    if (!opponent.airborne) this.antiAired = false;
    if (!incoming || this.antiAired) return;
    this.antiAired = true;
    // 2 frames: the countdown in think takes one this same frame, and the tap must still go out
    // with the meter full, sometimes the MAX uppercut (invincible all the way up)
    // a charge teacher only has the uppercut if down was held long enough
    const upReady = me.def.inputs !== 'charge' || me.motion.downCharged;
    // and only if its command ends before they land
    const land = framesToLand(opponent);
    const inTime = (plan: SpecialPlan) => commandLead(me, plan) + me.def.rising.startup < land;
    if (this.random() < this.level * 0.7 + this.skill * (0.15 + this.habits.jump * 0.5)) {
      if (upReady && me.meterFull && inTime('maxRising') && this.random() < 0.5) this.setPlan('maxRising', 2);
      else {
        const up = upReady && me.cooldowns.rising === 0 && inTime('rising');
        this.setPlan(up && this.random() < 0.5 ? 'rising' : 'chp', 2);
      }
    }
  }

  /**
   * Our attack was blocked: as the opponent comes out of block stun, a throw (they're still holding
   * back) or, against a standing guard, a low attack. One roll per blocked attack.
   */
  private mixUp(me: Fighter, opponent: Fighter, dist: number): void {
    if (opponent.state === 'block') {
      if (this.mixup === 'none') this.mixup = this.random() < this.skill * 0.8 ? 'pending' : 'done';
      return;
    }
    if (this.mixup !== 'pending') {
      this.mixup = 'none';
      return;
    }
    if (!me.canAct || me.airborne) return;
    this.mixup = 'none';
    const grab = (me.def.width + opponent.def.width) / 2 + 10;
    if (dist < grab && (opponent.crouching || this.random() < 0.5)) this.setPlan('throw', 2);
    else if (dist < me.def.attacks.clk.reach + opponent.def.width / 2) this.setPlan('clk', 2);
  }

  /** Keeping its distance: the opponent steps into its longest poke, it fires the poke. */
  private poke(me: Fighter, opponent: Fighter, dist: number): void {
    if (this.plan !== 'space' || !me.canAct || me.airborne) return;
    const toward = Math.sign(opponent.vx) === Math.sign(me.x - opponent.x) && opponent.state === 'walk';
    const move = this.longestPoke(me);
    if (toward && dist < me.def.attacks[move].reach + opponent.def.width / 2) this.setPlan(move, 2);
  }

  /** Just out of block stun with the opponent right on top: sometimes backdashes out (untouchable at first). */
  private escape(me: Fighter, opponent: Fighter, dist: number): void {
    const free = this.blockedLast && me.state !== 'block' && me.canAct && !me.airborne;
    this.blockedLast = me.state === 'block';
    const close = dist < (me.def.width + opponent.def.width) / 2 + 30;
    if (free && close && this.random() < 0.1 * this.level + 0.3 * this.skill) this.setPlan('backdash', DASH_INPUT);
  }

  /**
   * A charge teacher keeps its charge: whenever the plan leaves the stick alone, it holds ↙ (only ←
   * under a standing attack or a throw, so they stay standing). Walking in, jumping and a dash's taps
   * let go, and so do the specials' commands.
   */
  private holdCharge(me: Fighter, opponent: Fighter, b: ButtonState): ButtonState {
    if (me.def.inputs !== 'charge' || this.plan === 'dash' || this.plan === 'backdash') return b;
    const back = opponent.x > me.x ? 'left' : 'right';
    const forward = back === 'left' ? 'right' : 'left';
    if (b[forward] || b.up) return b;
    const standing = ATTACKS.some(a => b[a]) && !b.down;
    // with something coming, holding back would block it: only if the level's roll chose to block
    // (otherwise it keeps just ↓; the back charge survives a moment, see CHARGE.buffer)
    const guarding = this.plan === 'block' || this.plan === 'lowBlock';
    if (this.threatened && !guarding) return standing ? b : { ...b, down: true };
    return standing ? { ...b, [back]: true } : { ...b, [back]: true, down: true };
  }

  /** The ground normal that reaches furthest. */
  private longestPoke(me: Fighter): Normal {
    return NORMALS.reduce((a, b) => (me.def.attacks[b].reach > me.def.attacks[a].reach ? b : a));
  }

  /** Where the spacing CPU stands: just beyond the opponent's longest ground reach. */
  private spacing(me: Fighter, opponent: Fighter): number {
    const reach = Math.max(...NORMALS.map(n => opponent.def.attacks[n].reach));
    return reach + me.def.width / 2 + SPACING;
  }

  private setPlan(plan: Plan, frames: number): void {
    this.plan = plan;
    this.planT = frames;
  }

  private choosePlan(me: Fighter, opponent: Fighter, dist: number): void {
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
    // at mid range, sometimes holds its distance to poke whoever steps in (see poke)
    const mid = dist > close && dist < this.spacing(me, opponent) + 50;
    if (mid && this.random() < this.skill * 0.5) return this.setPlan('space', 30 + Math.floor(this.random() * 30));
    if (dist <= close) {
      // against someone who likes to throw: throws first or steps out
      if (this.random() < this.skill * this.habits.throw) return this.setPlan(r < 0.5 ? 'throw' : 'retreat', 12);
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
      // from afar, sometimes dashes in instead of walking (more on the harder levels)
      if (dist > 150 && this.random() < 0.15 + 0.35 * this.level) return this.setPlan('dash', DASH_INPUT);
      this.setPlan('approach', 18 + Math.floor(this.random() * 24));
    } else if (r < 0.86) {
      this.setPlan('jump', 1);
    } else {
      this.setPlan('idle', 14);
    }
  }

  /** The current plan's buttons (a special's: see startCommand). */
  private buttonsFor(me: Fighter, opponent: Fighter): ButtonState {
    const forward = opponent.x > me.x ? 'right' : 'left';
    const back = forward === 'right' ? 'left' : 'right';
    const p = this.plan;
    switch (p) {
      case 'approach':
        return { [forward]: true };
      // → · → (or ← · ←): the countdown runs 3, 2, 1 over the three frames
      case 'dash':
        return this.planT === 2 ? {} : { [forward]: true };
      case 'backdash':
        return this.planT === 2 ? {} : { [back]: true };
      case 'space': {
        // walks to its spot and waits there (holding back while at it also guards)
        const gap = Math.abs(opponent.x - me.x) - this.spacing(me, opponent);
        if (gap > 4) return { [forward]: true };
        if (gap < -4) return { [back]: true };
        return {};
      }
      case 'retreat':
      case 'block':
        return { [back]: true };
      // a fresh tap forward (↘ against a low attack): the CPU holds nothing the frame before
      case 'parry':
        return { [forward]: true };
      case 'lowParry':
        return { [forward]: true, down: true };
      case 'lowBlock':
      case 'charge':
        return { [back]: true, down: true };
      case 'throw':
        return { lp: true, lk: true };
      case 'jump':
        return { up: true, [forward]: true };
      case 'lp':
      case 'mp':
      case 'hp':
      case 'lk':
      case 'mk':
      case 'hk':
        return { [p]: true };
      case 'clp':
      case 'cmp':
      case 'chp':
      case 'clk':
      case 'cmk':
      case 'chk':
        return { down: true, [p.slice(1)]: true };
      default:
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
const SPAM_PLANS: Record<SpecialKind, readonly [SpecialPlan, SpecialPlan]> = {
  projectile: ['special', 'maxSpecial'],
  rising: ['rising', 'maxRising'],
  rush: ['rush', 'maxRush'],
};
/** frames the CPU waits, once free again (and its shot gone), before the next special */
export const SPAM_REST = 30;

/**
 * Training dummy that fires its specials in turn, with their commands (the MAX ones with the meter
 * filled up first). A charge teacher holds ↙ for the charge before each.
 */
export class SpecialSpammer {
  private next = 0;
  private wait = SPAM_REST;
  private charge = 0;
  /** the frames left of the command being done */
  private command: ButtonState[] = [];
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
      this.command = [];
      return {};
    }
    if (this.command.length) return this.command.shift()!;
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
    const [plain, max] = SPAM_PLANS[kind];
    this.command = commandSteps(me, this.max ? max : plain, me.facing === 1 ? 'right' : 'left');
    return this.command.shift()!;
  }
}
