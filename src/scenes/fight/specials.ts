// How a special looks on the fighter doing it: its color, and the column or ring around the body.
import type { LoadedFighter } from '../../content/loader.ts';
import { spinAngle } from '../../core/animation.ts';
import type { Fighter } from '../../core/fighter.ts';
import type { SpecialFx } from '../../engine/render.ts';

/** The color of the special the fighter is doing (projectile, uppercut or spinning rush). */
export function specialColor(f: Fighter): string {
  if (f.specialKind === 'rising') return f.def.rising.color;
  if (f.specialKind === 'rush') return f.def.rush.color;
  return f.def.special.color;
}

/**
 * Was the spinning rush's hit just now its last: all of them landed, or the spin ends before the next
 * one's turn (it started too far away for the first ones to connect)?
 */
export function lastSpinHit(f: Fighter): boolean {
  if (f.rushHits >= f.rushHitCount) return true;
  const every = Math.max(1, Math.floor(f.rushDuration / f.rushHitCount));
  const into = f.t - f.def.rush.startup - 1;
  return (Math.floor(into / every) + 1) * every >= f.rushDuration;
}

/**
 * The uppercut effect (rising and a bit after) or the spinning rush effect (while advancing).
 * `spin`: where the sheet draws the spinning limb, so the ring follows it.
 */
export function specialFx(f: Fighter, spin: LoadedFighter['spin'] = null): SpecialFx | null {
  if (f.state !== 'special') return null;
  const base = {
    color: specialColor(f),
    height: f.def.height,
    air: f.y,
    max: f.maxSpecial,
    style: f.def.vfx,
  };
  if (f.specialKind === 'rising') {
    const t = f.t - f.def.rising.startup;
    if (t < 0) return null;
    // strong while rising, fades on the way down
    const alpha = f.vy > 0 ? 1 : Math.max(0, 1 + f.vy / 4);
    return { ...base, kind: 'rising', t, reach: f.def.rising.reach, alpha };
  }
  if (f.specialKind === 'rush' && f.rushing) {
    // the ring goes through the drawn limb's tip, in front and behind, and turns with it; without
    // spin frames it's the attack box: reach to each side, from its y up to y + h
    const box = f.attack ?? f.def.rush;
    const t = f.t - f.def.rush.startup;
    return {
      ...base,
      kind: 'rush',
      t,
      reach: box.reach,
      boxY: box.y,
      boxH: box.h,
      alpha: 1,
      limb: spin && { ...spin, angle: spinAngle(f.animTime.t) },
    };
  }
  return null;
}
