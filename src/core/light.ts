// Light cast by the powers (shots, specials, hit flares) on the fighters' edges. Pure math, no DOM:
// the scene lists the lights each frame and the renderer mixes the result into the rim light.

export type RGB = [number, number, number];

/** One light source on the stage. */
export interface PowerLight {
  x: number;
  y: number;
  color: RGB;
  /** 0 to 1 (a bit more for the MAX ones): how much it takes over the rim right next to it */
  strength: number;
  /** game pixels: past this distance it lights nothing */
  reach: number;
}

/** What the powers do to one side of a fighter: the mixed color and how strong (0 to 1). */
export interface SideLight {
  color: RGB;
  power: number;
}

/** A light closer than this (sideways) to the fighter's middle lights both sides, at this share each. */
const BOTH_SIDES_DX = 8;
const BOTH_SIDES_SHARE = 0.6;
/** Vertical distance counts this much: a shot at the feet still lights the body. */
const DY_WEIGHT = 0.5;

/**
 * The light the powers cast on a fighter whose middle is at (x, y): per side (the one facing each
 * light), the colors mixed by strength and the total, capped at 1. The falloff is squared, so a power
 * lights the near fighter strongly and barely touches one across the screen.
 */
export function lightFromPowers(
  x: number,
  y: number,
  lights: readonly PowerLight[],
): { left: SideLight; right: SideLight } {
  const sum = { left: [0, 0, 0, 0], right: [0, 0, 0, 0] };
  const add = (side: number[], c: RGB, k: number) => {
    side[0] += c[0] * k;
    side[1] += c[1] * k;
    side[2] += c[2] * k;
    side[3] += k;
  };
  for (const l of lights) {
    const dx = l.x - x;
    const d = Math.hypot(dx, (l.y - y) * DY_WEIGHT);
    if (d >= l.reach || l.strength <= 0) continue;
    const k = l.strength * (1 - d / l.reach) ** 2;
    if (Math.abs(dx) < BOTH_SIDES_DX) {
      add(sum.left, l.color, k * BOTH_SIDES_SHARE);
      add(sum.right, l.color, k * BOTH_SIDES_SHARE);
    } else add(dx < 0 ? sum.left : sum.right, l.color, k);
  }
  const side = (s: number[]): SideLight =>
    s[3] > 0
      ? { color: [s[0] / s[3], s[1] / s[3], s[2] / s[3]].map(Math.round) as RGB, power: Math.min(1, s[3]) }
      : { color: [0, 0, 0], power: 0 };
  return { left: side(sum.left), right: side(sum.right) };
}

/** `a` moved toward `b` by k (0: a, 1: b). */
export function mixRGB(a: RGB, b: RGB, k: number): RGB {
  return [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * k)) as RGB;
}

/**
 * A surface color under the room's light, as '#rrggbb': multiplied by the `ambient` light (as the
 * fighters are) and brightened by `glow` (that share of the light sources' color). No light: as is.
 */
export function litColor(base: string, ambient?: RGB, glow?: RGB, share = 0.2): string {
  const b = toRGB(base);
  const out = b.map((v, i) => {
    const lit = ambient ? (v * ambient[i]) / 255 : v;
    return Math.min(255, Math.round(lit + (glow ? glow[i] * share : 0)));
  });
  return '#' + out.map(v => v.toString(16).padStart(2, '0')).join('');
}

const parsed = new Map<string, RGB>();
/** '#rrggbb', '#rgb' or 'rgb(r,g,b)' as numbers (black when it can't be read). Cached. */
export function toRGB(color: string): RGB {
  let out = parsed.get(color);
  if (out) return out;
  const m = /^rgba?\(([^)]+)\)$/.exec(color);
  if (m) out = m[1].split(',').slice(0, 3).map(Number) as RGB;
  else {
    let h = color.replace('#', '');
    if (h.length === 3) h = [...h].map(c => c + c).join('');
    out = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) as RGB;
  }
  if (out.some(v => Number.isNaN(v))) out = [0, 0, 0];
  if (parsed.size > 256) parsed.clear();
  parsed.set(color, out);
  return out;
}

const rounded = new Map<string, string>();
/**
 * A CSS color with its channels rounded to multiples of `step` (and an rgba alpha to 1/20), so a
 * fighter lit by a light that shifts a little as they walk reuses the same lit frame.
 * 'rgba(r,g,b,a)' stays rgba, anything else comes back as 'rgb(r,g,b)'. Cached.
 */
export function roundColor(color: string, step = 8): string {
  const key = `${step}|${color}`;
  let out = rounded.get(key);
  if (out) return out;
  const q = (v: number) => Math.min(255, Math.round(v / step) * step);
  const [r, g, b] = toRGB(color).map(q);
  const alpha = /^rgba\([^)]*,\s*([\d.]+)\s*\)$/.exec(color);
  out = alpha ? `rgba(${r},${g},${b},${Math.round(Number(alpha[1]) * 20) / 20})` : `rgb(${r},${g},${b})`;
  if (rounded.size > 512) rounded.clear();
  rounded.set(key, out);
  return out;
}

/** A CSS color as [r, g, b, alpha × 255] (alpha 1 unless it's rgba). */
export function colorChannels(color: string): number[] {
  const alpha = /^rgba\([^)]*,\s*([\d.]+)\s*\)$/.exec(color);
  return [...toRGB(color), alpha ? Number(alpha[1]) * 255 : 255];
}

/** Are the two lights (as channel lists) within `tolerance` of each other on every channel? */
export function closeLight(a: readonly number[], b: readonly number[], tolerance: number): boolean {
  return a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= tolerance);
}

/** `base` with `light` overlaid at `alpha` strength (what the canvas's 'overlay' blend gives), as a plain color. */
export function overlaid(base: string, light: string, alpha: number): string {
  const s = toRGB(light);
  const mixed = toRGB(base).map((v, i) => {
    const over = v <= 127.5 ? (2 * v * s[i]) / 255 : 255 - (2 * (255 - v) * (255 - s[i])) / 255;
    return Math.round(v * (1 - alpha) + over * alpha);
  });
  return `rgb(${mixed.join(',')})`;
}
