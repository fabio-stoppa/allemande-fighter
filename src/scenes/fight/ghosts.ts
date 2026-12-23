// Afterimage trails behind the dash, the specials and the throws.
import { THROW } from '../../core/config.ts';
import type { Fighter } from '../../core/fighter.ts';
import type { Pose } from '../../core/types.ts';
import type { LoadedFighter } from '../../content/loader.ts';
import { drawFighterSprite } from '../../engine/render.ts';
import { specialColor } from './specials.ts';

/** A past position of the fighter, for the trails (ghost images). */
interface Ghost {
  x: number;
  y: number;
  pose: Pose;
  t: number;
  progress: number;
  facing: 1 | -1;
}

/** Special-move trail: how many ghosts, and how many frames apart. */
const GHOSTS = 6;
const GHOST_STEP = 3;
/** The MAX specials' trail: more ghosts, stronger, and they linger longer. */
const MAX_GHOSTS = 9;
const MAX_GHOST_LINGER = 50;
/** Frames the ghosts take to fade out after the special (or throw) ends. */
const GHOST_LINGER = 24;
/**
 * Opacity of the ghost closest to the body, and how much of it the last one loses. The MAX
 * ones are nearly solid, washed in the special's color, fading gently (the arcade afterimage look).
 */
const GHOST_ALPHA = 0.5;
const GHOST_FALLOFF = 1;
const MAX_GHOST_ALPHA = 0.9;
const MAX_GHOST_FALLOFF = 0.65;
/** The dash's trail: a few faint, uncolored afterimages that clear quickly once it ends. */
const DASH_GHOSTS = 4;
const DASH_GHOST_ALPHA = 0.38;
const DASH_GHOST_LINGER = 10;

/** Ghosts show up on the dash, the uppercut, the spin, the grab and the thrown body's flight. */
function hasGhosts(f: Fighter): boolean {
  return (
    f.state === 'dash' ||
    (f.state === 'special' && f.specialKind !== 'projectile' && f.t > 2) ||
    (f.state === 'throw' && f.throwPhase !== 'done') ||
    (f.state === 'thrown' && f.t > THROW.hold)
  );
}

export class GhostTrails {
  /** recent positions of each fighter */
  private trails: [Ghost[], Ghost[]] = [[], []];
  /** each fighter's ghost strength (1 during the move, fading after it) and color */
  private fade = [0, 0];
  private color = ['#ffffff', '#ffffff'];
  /** was the move leaving the ghosts a MAX special? */
  private max = [false, false];
  /** did a special leave them? (those are washed in its color; a throw's aren't) */
  private special = [false, false];
  /** did a dash leave them? (fewer and fainter, no halo) */
  private dash = [false, false];

  /** Records the fighter as drawn this frame (y on screen, the facing shown). */
  record(f: Fighter, y: number, facing: 1 | -1): void {
    const i = f.side;
    const trail = this.trails[i];
    trail.unshift({ x: f.x, y, pose: f.pose, ...f.animTime, facing });
    trail.length = Math.min(trail.length, MAX_GHOSTS * GHOST_STEP + 1);
    // full while the move lasts, then fades out (the trail catches up with the body meanwhile)
    if (hasGhosts(f)) {
      this.fade[i] = 1;
      this.color[i] = f.state === 'special' ? specialColor(f) : '#ffffff';
      this.max[i] = f.state === 'special' && f.maxSpecial;
      this.special[i] = f.state === 'special';
      this.dash[i] = f.state === 'dash';
    } else {
      const linger = this.max[i] ? MAX_GHOST_LINGER : this.dash[i] ? DASH_GHOST_LINGER : GHOST_LINGER;
      this.fade[i] = Math.max(0, this.fade[i] - 1 / linger);
    }
  }

  /** Ghost images behind the fighter, in the special's color, fading out. */
  draw(ctx: CanvasRenderingContext2D, f: Fighter, def: LoadedFighter, pixelArt: boolean): void {
    const fade = this.fade[f.side];
    if (fade <= 0) return;
    const color = this.color[f.side];
    const trail = this.trails[f.side];
    const max = this.max[f.side];
    const dash = this.dash[f.side];
    const count = max ? MAX_GHOSTS : dash ? DASH_GHOSTS : GHOSTS;
    const alpha = max ? MAX_GHOST_ALPHA : dash ? DASH_GHOST_ALPHA : GHOST_ALPHA;
    for (let k = count; k >= 1; k--) {
      const g = trail[k * GHOST_STEP];
      if (!g) continue;
      drawFighterSprite(ctx, def, g.pose, g.x, g.y, g.facing, {
        t: g.t,
        progress: g.progress,
        pixelArt,
        alpha: alpha * fade * (1 - (max ? MAX_GHOST_FALLOFF : GHOST_FALLOFF) * ((k - 1) / count)),
        tint: this.special[f.side] ? color : undefined,
        brightness: dash ? 1.2 : 1.4,
        halo: dash ? undefined : color,
      });
    }
  }
}
