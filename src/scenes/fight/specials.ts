// How a special looks on the fighter doing it: its color, and the column or ring around the body.
import type { Fighter } from '../../core/fighter.ts';
import type { SpecialFx } from '../../engine/render.ts';

/** The color of the special the fighter is doing (projectile, uppercut or spinning rush). */
export function specialColor(f: Fighter): string {
  if (f.specialKind === 'rising') return f.def.rising.color;
  if (f.specialKind === 'rush') return f.def.rush.color;
  return f.def.special.color;
}

/** The uppercut effect (rising and a bit after) or the spinning rush effect (while advancing). */
export function specialFx(f: Fighter): SpecialFx | null {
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
    // the ring is the attack box: reach to each side, from its y up to y + h
    const box = f.attack ?? f.def.rush;
    const t = f.t - f.def.rush.startup;
    return { ...base, kind: 'rush', t, reach: box.reach, boxY: box.y, boxH: box.h, alpha: 1 };
  }
  return null;
}
