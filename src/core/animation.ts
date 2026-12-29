// Picks which sprite-sheet frame to show. Draws nothing (testable in Node).
import { MOVES, PUNCHES, type Pose, type SheetData } from './types.ts';

/** Game frames per spin frame of the spinning rush (spins much faster than the sheet's "fps"). */
export const RUSH_SPIN = 4;

/** Does the spinning rush have its own spin frames? (without them, the game mirrors the sprite to look like it's spinning) */
export function hasSpinFrames(sheet: SheetData | undefined): boolean {
  const rush = sheet?.frames.rush;
  return Array.isArray(rush) && rush.length >= 3;
}

/**
 * How far around the spinning rush's limb (a leg, a weapon) is at pose time `t`, in radians, when the
 * sheet draws it in two frames, in front and then behind: 0 in the middle of the front one, π in the
 * middle of the back one, and on around at an even speed.
 */
export function spinAngle(t: number): number {
  const turn = RUSH_SPIN * 2;
  return (((t % turn) - (RUSH_SPIN - 1) / 2) / turn) * Math.PI * 2;
}

/** Poses that loop the animation nonstop. The others play once and hold on the last frame. */
const LOOPING: readonly Pose[] = ['idle', 'walk'];

const isPunch = (p: string) => (PUNCHES as readonly string[]).includes(p.replace(/^[cj]/, ''));

/** The general pose of an attack: lp/clp/jlp... become "punch", lk/clk/jlk... become "kick". */
export function poseFamily(pose: Pose): Pose {
  if (!(MOVES as readonly string[]).includes(pose)) return pose;
  return isPunch(pose) ? 'punch' : 'kick';
}

/** Crouching body poses. If the drawing is missing, the game squashes the standing pose instead. */
const CROUCHED: readonly Pose[] = ['crouch', 'crouchHit', 'crouchBlock', 'clp', 'cmp', 'chp', 'clk', 'cmk', 'chk'];
export const isCrouchedPose = (pose: Pose) => CROUCHED.includes(pose);

/**
 * Which poses to use, in order, when one's drawing is missing. The last is always "idle".
 * E.g.: crouching medium punch → cmp, standing medium punch, punch, idle.
 */
export function poseFallbacks(pose: Pose): Pose[] {
  const list: Pose[] = [pose];
  if ((MOVES as readonly string[]).includes(pose)) {
    if (pose.length === 3) list.push(pose.slice(1) as Pose);
    list.push(poseFamily(pose));
  } else {
    const more: Partial<Record<Pose, Pose[]>> = {
      crouchHit: ['crouch', 'hit'],
      crouchBlock: ['crouch', 'block'],
      knockdown: ['ko'],
      getup: ['crouch'],
      throw: ['hp', 'punch'],
      // without its own drawing: the uppercut uses the crouching heavy punch; the spin, the heavy kick
      rising: ['chp', 'hp', 'punch'],
      rush: ['hk', 'kick'],
    };
    list.push(...(more[pose] ?? []));
  }
  if (!list.includes('idle')) list.push('idle');
  return list;
}

/**
 * The pose to draw: during the pre-fight intro a standing fighter plays "intro" (once, holding its
 * last frame) when the sheet has it; without it, the usual idle.
 */
export function shownPose(pose: Pose, intro: boolean, has: (p: Pose) => boolean): Pose {
  return intro && pose === 'idle' && has('intro') ? 'intro' : pose;
}

const isAttackPose = (pose: Pose) => ['punch', 'kick', 'special', 'rising', 'rush', 'throw', ...MOVES].includes(pose);

export interface SheetFrame {
  frame: number;
  /** which sheet pose was used (its own or a similar one, see poseFallbacks) */
  used: Pose;
  /** the pose has no frame (not even a similar one): using the idle pose's */
  missing: boolean;
  /** crouching pose drawn with a standing pose: squash in height */
  squash: boolean;
}

/** The first pose in the list that exists (in the sheet, or among the loose images). */
export function pickPose(pose: Pose, has: (p: Pose) => boolean): { used: Pose; missing: boolean; squash: boolean } {
  const chain = poseFallbacks(pose);
  const used = chain.find(has) ?? 'idle';
  const missing = used === 'idle' && pose !== 'idle';
  return { used, missing, squash: isCrouchedPose(pose) && !isCrouchedPose(used) };
}

/**
 * @param t frames (game frames, 60 per second) since the pose started
 * @param progress 0 during the attack's windup, 1 once it's active; in a jump, the jump phase (0 to 1);
 *   in a throw that grabbed, 0.5 while holding (the grip frame) and 1 in the heave
 */
export function sheetFrame(sheet: SheetData, pose: Pose, t: number, progress = 1): SheetFrame {
  const { used, missing, squash } = pickPose(pose, p => sheet.frames[p] !== undefined);
  const frames = toList(sheet.frames[used] ?? 0);
  const n = frames.length;
  const step = Math.floor((Math.max(0, t) * sheet.fps) / 60);

  let i: number;
  if (n === 1) i = 0;
  else if (missing || LOOPING.includes(used)) i = step % n;
  else if (pose === 'jump') i = jumpIndex(n, progress);
  // uppercut: progress 0 winding up, 0.5 rising, 1 falling
  else if (pose === 'rising' && used === 'rising') i = Math.min(n - 1, Math.round(progress * (n - 1)));
  // throw with its own frames: progress 0 reaching, 0.5 the grip (holding), 1 the heave
  // (a whiff keeps reaching: windup frames, below)
  else if (pose === 'throw' && used === 'throw' && n >= 3 && progress > 0) i = Math.round(progress * (n - 1));
  // spinning rush with spin frames: the first is the windup; while advancing, it cycles through the others
  else if (pose === 'rush' && used === 'rush' && n >= 3)
    i = progress >= 1 ? 1 + (Math.floor(t / RUSH_SPIN) % (n - 1)) : 0;
  else if (isAttackPose(used) && isAttackPose(pose)) {
    // the last frame is the active attack; the earlier ones are the windup
    i = progress >= 1 ? n - 1 : Math.min(step, n - 2);
  } else i = Math.min(step, n - 1);

  return { frame: frames[i], used, missing, squash };
}

/**
 * Jump: the first frame on the way up, the last only near landing,
 * and the middle ones (tucked) at the top.
 */
function jumpIndex(n: number, progress: number): number {
  if (n === 2) return progress < 0.8 ? 0 : 1;
  if (progress < 0.25) return 0;
  if (progress >= 0.8) return n - 1;
  return 1 + Math.min(n - 3, Math.floor(((progress - 0.25) / 0.55) * (n - 2)));
}

function toList(v: number | number[]): number[] {
  return Array.isArray(v) ? (v.length ? v : [0]) : [v];
}

/** A column counts toward the tip when it has at least this fraction of the cell's height opaque (no stray specks). */
const TIP_MIN_COLUMN = 1 / 150;
/** The tip's height is averaged over this fraction of the cell's width, back from the front edge. */
const TIP_DEPTH = 1 / 32;

/**
 * The tip of the limb reaching furthest forward in a sheet cell (the fist or foot of an attack
 * frame), from its RGBA pixels: sheets face right, so it's the rightmost solid column, and its
 * height is where the opaque pixels sit in the last few columns. Cell pixels; null if empty.
 */
export function forwardTip(rgba: ArrayLike<number>, w: number, h: number): { x: number; y: number } | null {
  const minColumn = Math.max(2, Math.round(h * TIP_MIN_COLUMN));
  const solid = (x: number, y: number) => rgba[(y * w + x) * 4 + 3] > 128;
  let tip = -1;
  for (let x = w - 1; x >= 0 && tip < 0; x--) {
    let n = 0;
    for (let y = 0; y < h && n < minColumn; y++) if (solid(x, y)) n++;
    if (n >= minColumn) tip = x;
  }
  if (tip < 0) return null;
  const depth = Math.max(1, Math.round(w * TIP_DEPTH));
  let sum = 0;
  let count = 0;
  for (let x = Math.max(0, tip - depth); x <= tip; x++) {
    for (let y = 0; y < h; y++) {
      if (solid(x, y)) {
        sum += y;
        count++;
      }
    }
  }
  return { x: tip, y: sum / count };
}
