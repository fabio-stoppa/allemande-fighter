// The car burning in its last stages: a plume of smoke, embers (thrown by the scene, see `burnOf`) and a few low flames
// at its foot, more at each stage. Drawn in code from the clock alone (nothing to update).
import { CAR_STAGES } from '../../engine/car.ts';
import { view } from '../../engine/view.ts';

type Ctx = CanvasRenderingContext2D;

/** Where something burns (from the car's middle and the floor) and how strongly against the others. */
interface Source {
  x: number;
  y: number;
  size: number;
}
interface Burn {
  sources: readonly Source[];
  /** the flames' and the smoke's height (game pixels) */
  flame: number;
  smoke: number;
  /** the smoke's strength */
  thick: number;
  /** frames between one ember and the next */
  ember: number;
}
const HOOD: readonly Source[] = [
  { x: 15, y: 55, size: 1 },
  { x: 42, y: 56, size: 0.7 },
];
const CABIN: readonly Source[] = [...HOOD, { x: -15, y: 57, size: 0.8 }, { x: 4, y: 78, size: 0.9 }];
const SCRAP: readonly Source[] = [
  { x: -30, y: 9, size: 0.8 },
  { x: 10, y: 18, size: 1 },
  { x: 49, y: 7, size: 0.7 },
];
/** The burning stages, counted back from the wreck (0). */
const BURNING: readonly Burn[] = [
  { sources: SCRAP, flame: 15, smoke: 101, thick: 0.45, ember: 5 },
  { sources: CABIN, flame: 27, smoke: 133, thick: 0.75, ember: 1 },
  { sources: CABIN, flame: 20, smoke: 111, thick: 0.62, ember: 2 },
  { sources: HOOD, flame: 15, smoke: 90, thick: 0.5, ember: 4 },
];
/** What burns at damage stage `stage` (undefined: nothing yet). */
export const burnOf = (stage: number): Burn | undefined => BURNING[CAR_STAGES - 1 - stage];

/** Puffs in each flame and each plume (fewer in BAIXA quality), and how many frames one takes to rise. */
const FLAME = { puffs: 7, lite: 5, rise: 32 } as const;
const PLUME = { puffs: 12, lite: 7, rise: 110 } as const;
/** A flame's layers, outside in: color, width (fraction of its height), how far up it reaches and its strength. */
const LAYERS = [
  { color: '196,44,10', wide: 0.34, up: 1, alpha: 0.4 },
  { color: '249,115,22', wide: 0.22, up: 0.75, alpha: 0.5 },
  { color: '255,205,90', wide: 0.12, up: 0.5, alpha: 0.6 },
] as const;
/** The smoke, darker near the fire and paler as it thins out. */
const SMOKE = ['74,66,70', '122,114,120', '160,153,160'] as const;

const spots = new Map<string, HTMLCanvasElement>();
/** A soft round spot of a color (made once), stamped for every puff. */
function spot(rgb: string): HTMLCanvasElement {
  let c = spots.get(rgb);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const fill = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    fill.addColorStop(0, `rgba(${rgb},1)`);
    fill.addColorStop(0.45, `rgba(${rgb},0.6)`);
    fill.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = fill;
    g.fillRect(0, 0, 64, 64);
    spots.set(rgb, c);
  }
  return c;
}

/** The smoke and flames of damage stage `stage`, with the car's middle at `x` and the floor at `floor`; `t`: the clock in frames. */
export function drawCarFire(ctx: Ctx, stage: number, x: number, floor: number, t: number): void {
  const burn = burnOf(stage);
  if (!burn) return;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  const stamp = (rgb: string, px: number, py: number, w: number, h: number, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.drawImage(spot(rgb), px - w, py - h, w * 2, h * 2);
  };
  // each puff of every source: how far up it is (0 to 1), wherever the clock is, and its number
  const each = (of: typeof FLAME | typeof PLUME, draw: (s: Source, k: number, i: number) => void) => {
    const n = view.lite ? of.lite : of.puffs;
    burn.sources.forEach((s, j) => {
      for (let i = 0; i < n; i++) draw(s, (t / of.rise + i / n + j * 0.37) % 1, i + j * 5);
    });
  };
  for (const { color, wide, up, alpha } of LAYERS) {
    each(FLAME, (s, k, i) => {
      const tall = burn.flame * s.size * (0.8 + 0.2 * Math.sin(t * 0.21 + s.x * 1.3));
      // wide at the root, a narrow tongue at the tip
      const r = tall * wide * (1 - k * 0.7);
      const sway = Math.sin(t * 0.13 + i * 2.3) * (0.3 + k) * tall * 0.13;
      stamp(color, x + s.x + sway, floor - s.y - k * tall * up, r, r * 1.6, alpha * (1 - k * k));
    });
  }
  // the smoke over them: it billows as it rises, leans to one side and thins out
  each(PLUME, (s, k, i) => {
    const r = (7 + 21 * k) * (0.8 + 0.2 * s.size) * (0.85 + 0.15 * Math.sin(i * 4.1));
    const sway = Math.sin(t * 0.022 + i * 1.7) * 9 * k + 16 * k * k;
    const color = SMOKE[Math.min(SMOKE.length - 1, Math.floor(k * SMOKE.length))];
    const alpha = burn.thick * Math.min(1, k * 5) * (1 - k);
    stamp(color, x + s.x * (1 - k * 0.4) + sway, floor - s.y - 6 - k * burn.smoke * s.size, r, r, alpha);
  });
  ctx.restore();
}
