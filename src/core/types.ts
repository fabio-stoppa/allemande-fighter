// Shared types. The core/ folder doesn't use the DOM: it can be tested in Node.

/**
 * Six buttons, as in classic arcades: punch and kick, each light (l), medium (m) and heavy (h).
 *   lp mp hp = light, medium, heavy punch
 *   lk mk hk = light, medium, heavy kick
 * "special" is a shortcut for the special, used by the CPU and the touch buttons.
 */
export type AttackName = 'lp' | 'mp' | 'hp' | 'lk' | 'mk' | 'hk';
export const PUNCHES = ['lp', 'mp', 'hp'] as const satisfies readonly AttackName[];
export const KICKS = ['lk', 'mk', 'hk'] as const satisfies readonly AttackName[];
export const ATTACKS: readonly AttackName[] = [...PUNCHES, ...KICKS];
export type Strength = 'light' | 'medium' | 'heavy';
export const STRENGTH: Record<AttackName, Strength> = {
  lp: 'light',
  mp: 'medium',
  hp: 'heavy',
  lk: 'light',
  mk: 'medium',
  hk: 'heavy',
};

/**
 * The actual attacks: each button does a different attack standing, crouching (c) and in the air (j),
 * as in Street Fighter. E.g.: "chk" is the sweep (crouching heavy kick), "jhp" the jumping heavy punch.
 */
export type MoveName = AttackName | `c${AttackName}` | `j${AttackName}`;
export const CROUCH_MOVES = ATTACKS.map(a => `c${a}` as const);
export const AIR_MOVES = ATTACKS.map(a => `j${a}` as const);
export const MOVES: readonly MoveName[] = [...ATTACKS, ...CROUCH_MOVES, ...AIR_MOVES];

/**
 * How the attack must be blocked:
 *   mid      = blocks standing or crouching
 *   low      = crouching only (holding ↙)
 *   overhead = standing only (jumping attacks)
 */
export type HitLevel = 'mid' | 'low' | 'overhead';
export const HIT_LEVELS: readonly HitLevel[] = ['mid', 'low', 'overhead'];

export type Button = 'left' | 'right' | 'up' | 'down' | AttackName | 'special' | 'start';
export type ButtonState = Partial<Record<Button, boolean>>;

/**
 * Poses to draw. "punch" and "kick" are the general poses; each attack (lp, clp, jlp...)
 * can have its own, and when it doesn't it uses a similar one (see poseFallbacks in animation.ts).
 */
export type Pose =
  | 'idle'
  | 'walk'
  | 'jump'
  | 'crouch'
  | 'punch'
  | 'kick'
  | MoveName
  | 'special'
  | 'rising'
  | 'rush'
  | 'throw'
  | 'hit'
  | 'crouchHit'
  | 'block'
  | 'crouchBlock'
  | 'knockdown'
  | 'getup'
  | 'ko'
  | 'win'
  /** the pre-fight intro: plays once while the round is announced, then holds its last frame */
  | 'intro';
/** The teacher's shouts, played over the other sounds and only now and then (see core/shouts.ts). */
export type ShoutKey =
  | 'voiceLight'
  | 'voiceMedium'
  | 'voiceHeavy'
  | 'voiceSpecial'
  | 'voiceProjectile'
  | 'voiceRising'
  | 'voiceRush'
  | 'voiceHit'
  | 'voiceKo';
/** "super": the MAX special (without it, "special" plays). */
export type SoundKey = 'attack' | 'special' | 'super' | 'rush' | 'hit' | 'ko' | 'win' | 'select' | ShoutKey;

export interface AttackData {
  /** frames before the attack becomes active */
  startup: number;
  /** frames in which the attack hits */
  active: number;
  /** recovery frames after the attack */
  recovery: number;
  damage: number;
  /** reach from the center of the body */
  reach: number;
  /** height (from the feet) where the attack area starts */
  y: number;
  /** height of the attack area */
  h: number;
  /** how far it pushes the opponent */
  push: number;
  /** how it must be blocked (default: "mid"; crouching kick: "low"; in the air: "overhead") */
  level?: HitLevel;
  /** knocks down whoever takes it (e.g. the sweep) */
  knockdown?: boolean;
}

/**
 * The three special moves, like Street Fighter's:
 *   projectile = ↓ ↘ → + punch  (the "shot", which crosses the screen)
 *   rising     = → ↓ ↘ + punch  (rises with an uppercut; invincible at the start; knocks down jumpers)
 *   rush       = ↓ ↙ ← + kick   (advances spinning and hits several times)
 * The effects (the shot, the trail, the whirlwind) are drawn by the game, not by the sprite.
 * With the meter full, the double command (e.g. ↓ ↘ → ↓ ↘ → + punch) does the much stronger MAX version
 * (see MAX in config.ts); "maxName" names it (default: the name + " MAX").
 */
export type SpecialKind = 'projectile' | 'rising' | 'rush';
export const SPECIAL_KINDS: readonly SpecialKind[] = ['projectile', 'rising', 'rush'];

/** The "shot" (↓ ↘ → + punch). In fighter.json it's the "special". */
export interface SpecialData {
  name: string;
  /** name of the MAX version (meter full); default: name + " MAX" */
  maxName?: string;
  startup: number;
  recovery: number;
  cooldown: number;
  damage: number;
  speed: number;
  /** projectile size on screen, in game pixels (the hit area grows with it) */
  size: number;
  symbol: string;
  color: string;
}

/** Rising uppercut (→ ↓ ↘ + punch). */
export interface RisingData {
  name: string;
  /** name of the MAX version (meter full); default: name + " MAX" */
  maxName?: string;
  /** frames on the ground before rising */
  startup: number;
  /** frames at the start in which nothing hits the attacker */
  invuln: number;
  /** rising speed (like "jump" in stats) */
  rise: number;
  /** how far it moves forward while rising */
  forward: number;
  damage: number;
  /** forward reach, from the center of the body */
  reach: number;
  /** frames stuck after landing: whiffing is dangerous */
  recovery: number;
  /** frames until it can be done again */
  cooldown: number;
  push: number;
  color: string;
}

/** Spinning rush (↓ ↙ ← + kick). */
export interface RushData {
  name: string;
  /** name of the MAX version (meter full); default: name + " MAX" */
  maxName?: string;
  startup: number;
  /** frames advancing */
  duration: number;
  /** advancing speed */
  speed: number;
  /** how many times it can hit (the last one knocks down) */
  hits: number;
  /** damage of each hit */
  damage: number;
  /** reach to each side, from the center of the body (it spins) */
  reach: number;
  /** height (from the feet) where the attack area starts, and its size */
  y: number;
  h: number;
  recovery: number;
  cooldown: number;
  push: number;
  color: string;
}

/**
 * Sprite sheet (sheet.webp): a grid of equally sized frames.
 * Frames are numbered left to right and top to bottom, starting at 0.
 */
export interface SheetData {
  /** grid columns */
  cols: number;
  /** grid rows */
  rows: number;
  /** animation frames per second */
  fps: number;
  /** pixels (in the image) between the bottom edge of the frame and the feet */
  feet: number;
  /**
   * where the idle breathing cuts the frame, as a fraction of its height from the top (0.3 to 0.95):
   * above it rises 1 pixel. Put it across something plain (trousers, a coat), not a belt.
   */
  breath: number;
  /** frame for each pose: a number, or a list to animate */
  frames: Partial<Record<Pose, number | number[]>>;
}

export type Build = 'slim' | 'normal' | 'big';
export type InputStyle = 'motion' | 'charge';
export const INPUT_STYLES: readonly InputStyle[] = ['motion', 'charge'];
/** How the game draws a teacher's special effects: soft light, crackling electric plasma, or sound waves. */
export type VfxStyle = 'glow' | 'plasma' | 'sound';
export const VFX_STYLES: readonly VfxStyle[] = ['glow', 'plasma', 'sound'];

export interface FighterData {
  name: string;
  /**
   * The person's real height, in centimeters. With it, the game computes on its own the
   * on-screen size (spriteHeight) and the collision body (height), measuring the
   * figure in the idle pose. That way nobody ends up the wrong size because of the drawing.
   */
  heightCm?: number;
  /** build: changes the collision body width (width) */
  build?: Build;
  /** optional: uses sheet.webp instead of one image per pose */
  sheet?: SheetData;
  instrument: string;
  /**
   * how the specials come out: "motion" (↓ ↘ → + punch...) or "charge" (hold ← then → + punch,
   * as Street Fighter's Guile). Default: "motion".
   */
  inputs: InputStyle;
  /** optional: the look of the specials (shot, impact, uppercut, rush, powering up): "glow", "plasma" or "sound". Default: "glow". */
  vfx?: VfxStyle;
  /** optional: short sobriquet shown under the name on the select screen */
  nickname?: string;
  height: number;
  width: number;
  /**
   * How tall the body is crouching, as a fraction of `height` (default 0.66). Lower: harder to hit
   * crouching, standing punches start going over (as Street Fighter's characters who crouch small).
   */
  crouch: number;
  spriteHeight: number;
  colors: { skin: string; hair: string; shirt: string; pants: string };
  stats: { hp: number; speed: number; jump: number };
  /** the 18 attacks: standing (lp...), crouching (clp...) and in the air (jlp...) */
  attacks: Record<MoveName, AttackData>;
  special: SpecialData;
  rising: RisingData;
  rush: RushData;
  quotes: { win: string };
  /** a file, or a list of takes (one picked at random, never the same twice in a row) */
  sounds: Partial<Record<SoundKey, string | string[]>>;
  /**
   * optional: the face in art.webp (square in art.webp pixels). The portraits (select and
   * fight) are this crop of the full-body art (hair and shoulders continue outside
   * the frame uncut); without it, they use the face cropped from the idle pose.
   */
  hudFace?: { x: number; y: number; size: number };
  /**
   * optional: the eyes in art.webp (a wide rectangle, in art.webp pixels), shown in a band across
   * the screen when a MAX special comes out; without it, a band of the hudFace square is used.
   */
  eyes?: { x: number; y: number; w: number; h: number };
}

export interface StageData {
  name: string;
  /** stage width in game pixels (the screen shows 480 at a time) */
  width: number;
  music: string;
  colors: { top: string; bottom: string; floor: string; floorLine: string };
  /** optional: a short paragraph with the stage's story, shown on stage select */
  lore?: string;
  /**
   * optional: the color of the room's light on the fighters, instead of measuring it from the
   * background's brightest spots. One hex color ("#ff9a5c"), or several spread from the stage's left
   * edge to its right. Only the hue and saturation count: "#ffffff" means no tint.
   */
  light?: string | string[];
}

export interface Box {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
}
