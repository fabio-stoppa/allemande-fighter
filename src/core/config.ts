// General settings. Each teacher's and stage's data live
// in the JSON files inside public/fighters and public/stages.
import type { AttackData, AttackName, Build, FighterData, MoveName, Pose, SheetData, StageData } from './types.ts';

export const W = 480; // internal screen width (game pixels)
export const H = 270; // internal screen height
export const FPS = 60;
export const GRAVITY = 0.5;
/** Extra jump strength: high enough to clear the opponent, as in fighting games. */
export const JUMP_BOOST = 1.42;
/** Frames crouching on the ground before leaving it (as in Street Fighter). */
export const JUMP_SQUAT = 4;
/** Frames standing still after landing from a jump. */
export const JUMP_LANDING = 4;
/** Forward (or backward) speed during a jump, relative to walking speed. */
export const JUMP_FORWARD = 1.6;
/**
 * In the air, the legs tuck in: the lower part of the body (this fraction of the height) doesn't
 * bump into the other fighter. That's what allows jumping over them.
 */
export const AIR_TUCK = 0.35;
/**
 * When crouching, the body is this fraction of the height (high attacks go over it): the default for
 * a teacher's "crouch". Standing punches reach down to about 0.62 of the attacker's height, so below
 * that a teacher ducks under the standing punches of anyone their size.
 */
export const CROUCH_HEIGHT = 0.66;
export const CROUCH_RANGE = [0.45, 0.85] as const;
/** Frames lying on the ground after falling (can't be hit). */
export const KNOCKDOWN_FRAMES = 36;
/**
 * The knocked-out body bounces off the floor: each bounce keeps this fraction of the falling speed
 * (the first one at least "first", so even a short fall pops up), and it settles once a bounce would
 * be slower than "min".
 */
export const KO_BOUNCE = { keep: 0.45, first: 3, min: 1 };
/**
 * Juggles (as in Street Fighter Alpha, III, IV, V and 6): a fighter knocked into the air can be hit
 * again while falling, but only by a special (uppercut, rush) or a MAX, and by at most `moves`
 * moves after the one that sent it up (each hit of a multi-hit move counts once). The fall from a
 * sweep or a throw can't be juggled; on the floor and getting up, nothing hits. The uppercut is
 * the launcher: the body it knocks down flies up at `launch` (px/frame), high enough for the MAX
 * it cancels into (SUPER_CANCEL) to catch.
 */
export const JUGGLE = { moves: 2, launch: 7 } as const;
/** A knocked-down body still flying is hit on a box this share of its height (lying on the floor, 20 px). */
export const FALL_BODY = 0.5;
/** Frames getting up (also can't be hit). */
export const GETUP_FRAMES = 18;
/**
 * Throw (as in modern Street Fighter): light punch + light kick together. Holding
 * back throws the opponent backward; otherwise, forward. Can't be blocked.
 *   range   slack beyond the touching bodies
 *   startup frames until the hand arrives (if the other isn't close, it whiffs)
 *   frames  duration of a throw that connected; whiff, of one that missed (left open)
 *   window  frames to press the second button after the first
 *   tech    if both throw at the same time, they break free and get pushed with this force
 * Once grabbed, the opponent is held up in front of the thrower (hold frames, lifted `lift` px off
 * the floor), then flies in an arc (flight frames) and slams down: the damage lands on the slam.
 * Backward, the arc goes over the thrower's head (its top at `over` of the thrower's height);
 * forward, a lower toss (`toss` of the height) that lands `ahead` px past where it was held.
 * The thrower shows the grip while holding, the heave for `heave` frames as the body leaves its
 * hands (turning around first on a back throw), then stands in its idle pose until the throw ends.
 */
export const THROW = {
  range: 14,
  damage: 13,
  startup: 5,
  frames: 36,
  whiff: 24,
  window: 3,
  tech: 3.5,
  hold: 8,
  lift: 8,
  flight: 22,
  over: 0.8,
  toss: 0.35,
  ahead: 56,
  heave: 10,
} as const;
/**
 * Parry (APARO): tap forward (→, or ↘ against low attacks) just before a hit lands. The tap opens
 * `window` frames in which a parryable hit (normals, the plain shot and uppercut; not the spinning
 * rush or any MAX) does nothing: no damage, no chip. A tap starts `lockout` frames in which another
 * tap doesn't open a new window (mashing → doesn't work); a parry clears it, so hits in a row can
 * all be parried. While tapping forward you aren't blocking: a wrong read takes the whole hit.
 *   stagger extra frames the parried attacker stays stuck (recovery, or landing lag in the air)
 *   hitstop the freeze on the parry
 */
export const PARRY = { window: 7, lockout: 22, stagger: 6, hitstop: 10 } as const;
export const ROUND_TIME = 60; // seconds
export const ROUNDS_TO_WIN = 2;
export const MARGIN = 20; // minimum distance from the edges
/** Default stage width: a bit wider than the screen, so the camera can move side to side. */
export const STAGE_W = 640;
export const STAGE_W_RANGE = [W, 1440] as const;

/** Game pixels per centimeter of real height (1.75 m comes out at ~115 px on screen). */
export const PX_PER_CM = 0.66;
/** Part of the drawing's height that counts as body for getting hit: up to the top of the head (the hair is left out). */
export const BODY_RATIO = 0.92;
/**
 * Body height the attack boxes' heights (y, h) are written for. A taller or shorter fighter gets
 * them scaled (fitAttacksToBody), so each attack stays at the same place on the body.
 */
export const BASE_HEIGHT = 80;
/**
 * Where a fighter can be hit, as parts of the body box (standing or crouching): from/to are
 * fractions of its height from the feet, half is the fraction of its half-width. The head is
 * narrower than the torso, the legs a little narrower, as in Street Fighter. Defined here, not
 * measured from the drawings: the art is drawn to match the rules.
 */
export const BODY_PARTS = [
  { from: 0, to: 0.45, half: 0.8 }, // legs
  { from: 0.45, to: 0.8, half: 1 }, // torso
  { from: 0.8, to: 1, half: 0.6 }, // head
] as const;
/**
 * While an attack is out (active and recovery), the attacker's arm or leg can be hit, as in Street
 * Fighter: the attack's own area, this many game pixels shorter, so whiffing up close gets punished
 * but trading blows at the very tip still needs the better reach.
 */
export const LIMB_SHORTER = 4;
/** Collision body width for each build. */
export const BUILD_WIDTH: Record<Build, number> = { slim: 24, normal: 28, big: 36 };
export const HEIGHT_CM_RANGE = [100, 230] as const;
/**
 * Scale of all fighters in the fight. Enlarges the drawing and, with it, the collision
 * body, attack reach, special and jump height, so the fight stays fair.
 */
export const FIGHTER_SCALE = 1.15;

/** How far the camera zooms in on the winner at the end of a fight (1 = none); the sheets are shrunk ahead for it. */
export const VICTORY_ZOOM = 1.4;

/** Applies the scale to the drawing size, body, attacks, special and jump. */
export function scaleFighter(def: FighterData, k: number): void {
  def.spriteHeight = Math.round(def.spriteHeight * k);
  def.height = Math.round(def.height * k);
  def.width = Math.round(def.width * k);
  // copies: the attacks the JSON doesn't specify are the same objects as DEFAULT_FIGHTER's
  const attacks = { ...def.attacks };
  for (const name of Object.keys(attacks) as MoveName[]) {
    const a = attacks[name];
    attacks[name] = { ...a, reach: Math.round(a.reach * k), y: Math.round(a.y * k), h: Math.round(a.h * k) };
  }
  def.attacks = attacks;
  def.special = { ...def.special, size: Math.round(def.special.size * k) };
  def.rising = { ...def.rising, reach: Math.round(def.rising.reach * k), rise: def.rising.rise * Math.sqrt(k) };
  def.rush = {
    ...def.rush,
    reach: Math.round(def.rush.reach * k),
    y: Math.round(def.rush.y * k),
    h: Math.round(def.rush.h * k),
  };
  // jump height = speed² / gravity: speed × √k makes the jump grow k times
  def.stats = { ...def.stats, jump: def.stats.jump * Math.sqrt(k) };
}

/**
 * Scales the attack boxes' heights (y, h) and the spinning rush's to the fighter's body: they're
 * written for a BASE_HEIGHT body. Reach (sideways) stays: it's a balance value, not a drawing one.
 */
export function fitAttacksToBody(def: FighterData): void {
  const k = def.height / BASE_HEIGHT;
  if (k === 1) return;
  const attacks = { ...def.attacks };
  for (const name of Object.keys(attacks) as MoveName[]) {
    const a = attacks[name];
    attacks[name] = { ...a, y: Math.round(a.y * k), h: Math.round(a.h * k) };
  }
  def.attacks = attacks;
  def.rush = { ...def.rush, y: Math.round(def.rush.y * k), h: Math.round(def.rush.h * k) };
}

/**
 * A fighter's size from their real height.
 * @param figure how much of the image (0 to 1) the figure fills in the idle pose, top to bottom
 */
export function sizeFromHeight(heightCm: number, figure: number): { spriteHeight: number; height: number } {
  const cm = Math.min(HEIGHT_CM_RANGE[1], Math.max(HEIGHT_CM_RANGE[0], heightCm));
  const body = cm * PX_PER_CM;
  return { spriteHeight: Math.round(body / Math.min(1, Math.max(0.2, figure))), height: Math.round(body * BODY_RATIO) };
}

/** Key images looked for in each teacher's folder. Only idle.png is recommended; the others are optional. */
export const POSES: readonly Pose[] = [
  'idle',
  'walk',
  'jump',
  'crouch',
  'punch',
  'kick',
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
  'jlp',
  'jmp',
  'jhp',
  'jlk',
  'jmk',
  'jhk',
  'special',
  'rising',
  'rush',
  'throw',
  'hit',
  'crouchHit',
  'block',
  'crouchBlock',
  'knockdown',
  'getup',
  'ko',
  'win',
  'intro',
];
/**
 * Images that aren't poses: the teacher's big art. Every effect (shot, uppercut, rush ring,
 * impacts) is drawn by the game, in the special's color and the teacher's "vfx" style.
 */
export const EXTRA_IMAGES = ['art'] as const;
/**
 * The big images are lossy WebP (quality 95, exact alpha): a quarter of the PNG's size and the same look.
 * Loose pose images (idle.png, punch.png...) stay PNG. The lossless originals are kept outside the repo.
 */
/** Fixed name of the sprite sheet in the teacher's folder. */
export const SHEET_FILE = 'sheet.webp';
/** Fixed name of the teacher's full-body art (select screen, MAX cut-in, portraits). */
export const ART_FILE = 'art.webp';
/**
 * Optional small copy of a large art.webp, at exactly half its size. The HUD portraits always use it;
 * the select screen and MAX cut-in use it on phones, at 16-BIT/480p and in BAIXA quality, art.webp elsewhere.
 * hudFace and eyes stay in art.webp pixels (the drawing code scales them by the image's `artScale`).
 */
export const ART_SD_FILE = 'art-sd.webp';
/**
 * Optional small copy of a large sheet.webp, at exactly half its size (same grid), loaded where the
 * sprites are never shown big. "feet" stays in sheet.webp pixels: the loader halves it.
 */
export const SHEET_SD_FILE = 'sheet-sd.webp';

/**
 * Values used when fighter.json has "sheet" but doesn't specify everything. The breathing cut goes
 * across the thighs by default: at the waist it went through the belts and showed as a broken line.
 */
export const DEFAULT_SHEET: SheetData = { cols: 4, rows: 4, fps: 8, feet: 0, breath: 0.74, frames: {} };
/** Allowed range for sheet.breath (fraction of the frame's height, from the top). */
export const BREATH_RANGE = [0.3, 0.95] as const;

export const DEFAULT_FIGHTER: FighterData = {
  name: '???',
  instrument: '',
  inputs: 'motion',
  height: BASE_HEIGHT,
  width: 28,
  crouch: CROUCH_HEIGHT,
  spriteHeight: 110,
  colors: { skin: '#e8b48a', hair: '#3b2416', shirt: '#888888', pants: '#333333' },
  stats: { hp: 100, speed: 2, jump: 7 },
  // light: fast and short. heavy: slow, reaches further and deals a lot.
  // Heights (y, h) for a BASE_HEIGHT body: standing punches at the shoulders, but reaching down
  // far enough to still hit a crouching opponent; low kicks near the floor, high kicks at the chest.
  attacks: {
    lp: { startup: 3, active: 2, recovery: 6, damage: 4, reach: 52, y: 50, h: 22, push: 1.8 },
    mp: { startup: 5, active: 3, recovery: 9, damage: 7, reach: 58, y: 50, h: 22, push: 2.5 },
    hp: { startup: 8, active: 4, recovery: 16, damage: 11, reach: 64, y: 48, h: 24, push: 3.5 },
    lk: { startup: 4, active: 3, recovery: 8, damage: 5, reach: 54, y: 10, h: 16, push: 2 },
    mk: { startup: 7, active: 4, recovery: 12, damage: 9, reach: 64, y: 22, h: 24, push: 3 },
    hk: { startup: 11, active: 5, recovery: 19, damage: 14, reach: 72, y: 46, h: 26, push: 4.2 },
    // crouching: punches can be blocked standing or crouching; kicks only crouching (they're low)
    clp: { startup: 3, active: 2, recovery: 6, damage: 4, reach: 48, y: 26, h: 14, push: 1.6 },
    cmp: { startup: 5, active: 3, recovery: 9, damage: 7, reach: 56, y: 24, h: 16, push: 2.4 },
    // the crouching heavy punch goes up: it's the "anti-air", hits whoever comes jumping
    chp: { startup: 6, active: 5, recovery: 20, damage: 11, reach: 44, y: 28, h: 58, push: 3 },
    clk: { startup: 3, active: 2, recovery: 7, damage: 4, reach: 52, y: 0, h: 12, push: 1.6, level: 'low' },
    cmk: { startup: 6, active: 3, recovery: 12, damage: 8, reach: 62, y: 0, h: 14, push: 2.6, level: 'low' },
    // sweep: reaches far and knocks down, but whoever whiffs stays open for a long time
    chk: {
      startup: 9,
      active: 4,
      recovery: 24,
      damage: 10,
      reach: 72,
      y: 0,
      h: 12,
      push: 2,
      level: 'low',
      knockdown: true,
    },
    // in the air: can only be blocked standing. The punches go out at the jumper's chest (the heavy
    // one angled a bit down), so they pass over a standing opponent at the top of a jump and land on
    // the way down; the kicks reach below the feet: they're the jump-ins.
    jlp: { startup: 3, active: 8, recovery: 4, damage: 5, reach: 46, y: 34, h: 24, push: 1.8, level: 'overhead' },
    jmp: { startup: 5, active: 6, recovery: 6, damage: 8, reach: 52, y: 30, h: 28, push: 2.4, level: 'overhead' },
    jhp: { startup: 7, active: 5, recovery: 8, damage: 12, reach: 56, y: 22, h: 34, push: 3.2, level: 'overhead' },
    jlk: { startup: 4, active: 10, recovery: 4, damage: 5, reach: 44, y: -24, h: 34, push: 1.8, level: 'overhead' },
    jmk: { startup: 6, active: 6, recovery: 6, damage: 9, reach: 58, y: -28, h: 38, push: 2.6, level: 'overhead' },
    jhk: { startup: 8, active: 5, recovery: 8, damage: 13, reach: 64, y: -30, h: 40, push: 3.4, level: 'overhead' },
  },
  special: {
    name: 'Especial',
    startup: 12,
    recovery: 20,
    cooldown: 90,
    damage: 12,
    speed: 4,
    size: 28,
    symbol: '♪',
    color: '#ffd43b',
  },
  rising: {
    name: 'Gancho Subindo',
    startup: 3,
    invuln: 8,
    rise: 8,
    forward: 1.2,
    damage: 14,
    reach: 46,
    recovery: 18,
    cooldown: 30,
    push: 3,
    color: '#ff8a3d',
  },
  rush: {
    name: 'Furacão',
    startup: 6,
    duration: 36,
    speed: 3.2,
    hits: 3,
    damage: 5,
    reach: 56,
    y: 30,
    h: 26,
    recovery: 14,
    cooldown: 45,
    push: 2,
    color: '#7dd3fc',
  },
  quotes: { win: 'Venci!' },
  sounds: {},
};

/**
 * Height of the floor on the screen (where the fighters' feet are), the same on every stage, so
 * the fight is framed the same everywhere. Backgrounds are painted to it (tools/background_guide.py).
 */
export const FLOOR = 240;

export const DEFAULT_STAGE: StageData = {
  name: 'Palco',
  width: STAGE_W,
  music: '',
  colors: { top: '#1b1035', bottom: '#4a2a6b', floor: '#2a1a12', floorLine: '#5c3b28' },
};

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The special done with light punch comes out slow; with heavy punch, fast. */
export const SPECIAL_SPEED: Record<'lp' | 'mp' | 'hp', number> = { lp: 0.7, mp: 1, hp: 1.35 };
/** The uppercut with heavy punch goes higher (and deals more); with light, less. */
export const RISING_POWER: Record<'lp' | 'mp' | 'hp', number> = { lp: 0.8, mp: 1, hp: 1.15 };
/** The spinning rush with heavy kick goes further; with light, less. */
export const RUSH_LENGTH: Record<'lk' | 'mk' | 'hk', number> = { lk: 0.7, mk: 1, hk: 1.3 };

/**
 * A special done with the shortcut button (ESP: L2/LT, P, Numpad 0) instead of its command deals this share
 * of its damage. The CPU does the commands (see commandSteps in ai.ts).
 */
export const SHORTCUT_DAMAGE = 0.8;

/**
 * Special meter: fills by fighting and, when full, the double command (↓ ↘ → ↓ ↘ →, [←] → ← →...)
 * spends it all on the MAX version (see trySpecials in fighter.ts). It carries over between rounds (as in Street Fighter).
 *   hit / block     meter per point of damage dealt: on a hit, on a blocked attack
 *   taken / guarded meter per point of damage taken or blocked (whoever is losing fills faster)
 *   parry           meter per point of damage parried (the parried attacker gets none)
 */
export const METER = { max: 100, hit: 0.9, block: 0.45, taken: 0.6, guarded: 0.35, parry: 0.5 } as const;

/**
 * Every MAX special hit lands as MAX_SPLIT hits, each with its share of the damage (the total
 * stays about the same): more impacts, more sparks, more drama. SPLIT_REHIT is the frames between
 * them. Normal specials hit as usual.
 */
export const MAX_SPLIT = 2;
export const SPLIT_REHIT = 6;

/** How many hits each hit of a special lands as (MAX: MAX_SPLIT; normal: 1). */
export function hitSplit(max: boolean): number {
  return max ? MAX_SPLIT : 1;
}

/** A special's damage per split hit (never below 1). */
export function splitDamage(damage: number, max: boolean): number {
  return Math.max(1, Math.round(damage / hitSplit(max)));
}

/**
 * How much stronger the MAX versions are. The fight freezes for "freeze" frames when one comes out.
 *   projectile: hits several times (each hit is "damage" × the normal damage), bigger and faster
 *   rising:     much more damage, rises higher and is invincible the whole way up
 *   rush:       more hits, each stronger, and goes further
 */
export const MAX = {
  freeze: 44,
  projectile: { hits: 5, damage: 0.6, size: 1.5, speed: 1.2, rehit: 6 },
  rising: { damage: 2.6, rise: 1.2 },
  rush: { hits: 2, damage: 1.3, length: 1.4 },
} as const;

/** Without "eyes" in fighter.json, the eye band is this slice of the hudFace square (top, height). */
export const EYES_BAND = { top: 0.12, h: 0.3 } as const;

/** Where the eyes are in art.webp, for the MAX special's cut-in (null: no way to know). */
export function eyesRect(def: FighterData): { x: number; y: number; w: number; h: number } | null {
  if (def.eyes) return def.eyes;
  const f = def.hudFace;
  if (!f) return null;
  return { x: f.x, y: Math.round(f.y + f.size * EYES_BAND.top), w: f.size, h: Math.round(f.size * EYES_BAND.h) };
}

/** Light (-1) or heavy (+1) version of a medium attack. */
export function deriveAttack(m: AttackData, dir: -1 | 1): AttackData {
  if (dir < 0) {
    return {
      ...m,
      startup: Math.max(2, m.startup - 2),
      active: Math.max(1, m.active - 1),
      recovery: Math.max(4, m.recovery - 3),
      damage: Math.max(1, Math.round(m.damage * 0.6)),
      reach: Math.max(10, m.reach - 5),
      push: m.push * 0.7,
    };
  }
  return {
    ...m,
    startup: m.startup + 3,
    active: m.active + 1,
    recovery: m.recovery + 7,
    damage: Math.round(m.damage * 1.6),
    reach: m.reach + 7,
    push: m.push * 1.4,
  };
}

/**
 * Old fighter.json files only have "punch" and "kick". They become the medium punch and kick,
 * and the light and heavy versions are derived from them (unless the JSON specifies them).
 */
export function expandAttacks(raw: unknown): unknown {
  if (!isPlain(raw) || !isPlain(raw.attacks)) return raw;
  const attacks: Plain = { ...raw.attacks };
  const groups: [string, AttackName, AttackName, AttackName][] = [
    ['punch', 'lp', 'mp', 'hp'],
    ['kick', 'lk', 'mk', 'hk'],
  ];
  for (const [old, light, medium, heavy] of groups) {
    const legacy = attacks[old];
    delete attacks[old];
    if (!isPlain(legacy)) continue;
    const ownReach = 'reach' in legacy || (isPlain(attacks[medium]) && 'reach' in attacks[medium]);
    const mid = withDefaults(
      { ...legacy, ...(isPlain(attacks[medium]) ? attacks[medium] : {}) },
      DEFAULT_FIGHTER.attacks[medium],
    );
    attacks[medium] = mid;
    const pairs: [AttackName, -1 | 1][] = [
      [light, -1],
      [heavy, 1],
    ];
    // without its own box or reach, each version keeps the default one (the shared table of boxes)
    const ownBox = 'y' in legacy || 'h' in legacy;
    for (const [name, dir] of pairs) {
      const box = {
        ...(ownBox ? {} : { y: DEFAULT_FIGHTER.attacks[name].y, h: DEFAULT_FIGHTER.attacks[name].h }),
        ...(ownReach ? {} : { reach: DEFAULT_FIGHTER.attacks[name].reach }),
      };
      attacks[name] = { ...deriveAttack(mid, dir), ...box, ...(isPlain(attacks[name]) ? attacks[name] : {}) };
    }
  }
  return { ...raw, attacks };
}

/** A teacher's complete data from fighter.json. */
export function fighterDefaults(raw: unknown): FighterData {
  return withDefaults(expandAttacks(raw), DEFAULT_FIGHTER);
}

/** Merges the JSON data with the default values, including nested objects. */
export function withDefaults<T>(data: unknown, defaults: T): T {
  if (!isPlain(data) || !isPlain(defaults)) return defaults;
  const out: Plain = { ...defaults };
  for (const [key, value] of Object.entries(data)) {
    const base = (defaults as Plain)[key];
    out[key] = isPlain(value) && isPlain(base) ? withDefaults(value, base) : value;
  }
  return out as T;
}

/**
 * Cancels: a light or medium normal on the ground that connected (hit or blocked; not parried) turns
 * into a special (or a MAX one) if its command comes before the attack ends. Presses and directions
 * made during the hit's freeze count, and a press stays good for `buffer` frames.
 */
export const CANCEL = {
  moves: ['lp', 'mp', 'lk', 'mk', 'clp', 'cmp', 'clk', 'cmk'] as readonly MoveName[],
  buffer: 6,
} as const;

/**
 * Super cancel (as in Street Fighter IV, V and 6): with the meter full, the uppercut or the rush that
 * connected (hit or blocked; not parried) turns into a MAX if its command comes within `window`
 * frames of the last hit. It makes juggles reachable: uppercut → MAX, rush → MAX.
 */
export const SUPER_CANCEL = { window: 12 } as const;

/**
 * Combo damage: the moves of a combo (a multi-hit move counts once) after the first two do less
 * and less: the 3rd 80%, the 4th 70%... never under `floor`.
 */
export const COMBO_SCALING = { full: 2, step: 0.1, floor: 0.4 } as const;

/** Share of its damage the `n`th move of a combo does (0 = the first). */
export function comboScale(n: number): number {
  if (n < COMBO_SCALING.full) return 1;
  return Math.max(COMBO_SCALING.floor, 1 - COMBO_SCALING.step * n);
}

/**
 * Stun decay: in a combo (or a string of blocked moves), the moves after the first `full` stun `step`
 * frames less each, never under `min`. Without it, a light attack leaves the attacker so far ahead that
 * walking in and repeating it never lets the opponent act again.
 */
export const STUN_DECAY = { full: 2, step: 4, min: 4 } as const;

/** Frames taken off the stun of the `n`th move of a combo or a block string (0 = the first). */
export function stunDecay(n: number): number {
  return Math.max(0, n + 1 - STUN_DECAY.full) * STUN_DECAY.step;
}

/**
 * Dash: tap → twice (or ← twice: the backdash) within `window` frames. A fixed burst of `frames`
 * frames at `speed`; can't block or attack during it. The backdash is untouchable for its first
 * `invuln` frames (to get out of pressure).
 */
export const DASH = {
  window: 12,
  forward: { frames: 16, speed: 4.2 },
  back: { frames: 18, speed: 3.6, invuln: 6 },
} as const;

/** Throw break: holding light punch + light kick in the first frames after being grabbed (while held up). */
export const THROW_TECH = THROW.hold;

/**
 * Punish counter: a hit on someone recovering (an attack or special that missed or was blocked, or
 * landing) does `damage` times more and stuns `stun` frames longer. The screen says "PUNIÇÃO!".
 */
export const PUNISH = { damage: 1.2, stun: 6 } as const;
