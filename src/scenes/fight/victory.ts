// End of the fight: the zoom on the winner and the background behind them (out of focus, with bokeh).
import { FLOOR, H, VICTORY_ZOOM } from '../../core/config.ts';
import type { Fighter } from '../../core/fighter.ts';
import { view } from '../../engine/view.ts';

/** How fast the camera zooms in on the winner (how far: VICTORY_ZOOM). */
export const VICTORY_EASE = 0.05;
/** how much everything behind the winner and the banner (stage, the loser) dims at the end */
export const VICTORY_FOCUS = 0.35;
/** how see-through the HUD gets at the end (1 = gone); it fades instead of dimming with the rest */
export const VICTORY_HUD_FADE = 0.65;
/** Victory background: the lens blur's radius (game pixels) and how much the blurred stage darkens. */
const LENS_RADIUS = 7;
const VICTORY_DARK = 0.12;
/** How much the stage's brightest spots are pushed up before the blur, so they open into discs of light. */
const LENS_GLOW = 0.4;
/**
 * Copies of the stage averaged by each of the two blur passes: a small disc that smooths, then the big one.
 * Two passes of a few copies look as smooth as one with their product. BAIXA quality takes fewer.
 */
const LENS_TAPS = [7, 24] as const;
const LENS_TAPS_LITE = [4, 10] as const;
/** the small disc's radius, as a share of the big one's */
const LENS_INNER = 0.3;
/**
 * Depth of field: the lens is focused on the fighters, so the floor at their feet and nearer is sharp, and
 * the farther back, the blurrier. How far above their soles (stage pixels) the light blur starts, where
 * it's complete and the full one starts, and where that one is complete (about where floors meet the wall).
 */
const FOCUS_NEAR = 3;
const FOCUS_MID = 18;
const FOCUS_FAR = 40;
/** Bokeh discs floating behind the winner (fewer in BAIXA quality). */
const BOKEH = 22;
const BOKEH_LITE = 10;
/** Golden angle: points at this turn from each other, going outward, fill a disc evenly. */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

/** how far from the middle of the screen the winner ends up, as a fraction of its width */
const VICTORY_OFFSET = 0.22;

/** The end zoom: strength k, scale z, the winner's point f on the unzoomed screen and where it ends up (a). */
export interface VictoryZoom {
  k: number;
  z: number;
  fx: number;
  fy: number;
  ax: number;
  ay: number;
  /** how much farther than the stage the fighters move to get there (screen pixels): the stage stops at its edges */
  slide: number;
}

/**
 * End-of-fight zoom, centered on the winner, at strength k (0 → 1), with the camera at `cam`: the
 * winner always goes to the same spot on `side` of the screen (-1 left, 1 right). The stage follows as far as it
 * can without showing past its edges; next to a wall the fighters slide the rest of the way over it.
 */
export function victoryZoom(winner: Fighter | null, cam: number, k: number, side: number): VictoryZoom | null {
  if (!winner || k < 0.001) return null;
  const z = 1 + (VICTORY_ZOOM - 1) * k;
  const fx = winner.x - cam;
  const fy = FLOOR - winner.y - winner.def.height * 0.55;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  // the visible part of the stage, [f - a/z, f + (screen - a)/z], must fit in the original screen
  // the winner goes to one side of the screen; the banner and the fight's numbers stay on the other
  const tx = view.w / 2 + side * view.w * VICTORY_OFFSET;
  const ax = fx + (tx - fx) * k;
  const slide = ax - clamp(ax, view.w - z * (view.w - fx), z * fx);
  const ay = clamp(fy + (H * 0.5 - fy) * k, H - z * (H - fy), z * fy);
  return { k, z, fx, fy, ax, ay, slide };
}

/**
 * The side of the screen the winner ends on (-1 left, 1 right): the one they're already on relative to what they beat,
 * unless they're next to the opposite wall: then on that wall's side, or they'd cross the screen.
 */
export function victorySideOf(winner: Fighter, otherX: number, cam: number): -1 | 1 {
  const side = winner.x > otherX ? 1 : -1;
  const end = victoryZoom(winner, cam, 1, side);
  return end ? (end.ax - end.slide < view.w / 2 ? -1 : 1) : side;
}

/** The stage's light on the winner, fading away as the zoom comes in (`k`): they stand out from the dimmed scene. */
export function winnerLight(light: string | undefined, k: number): string | undefined {
  if (!light || k < 0.001) return light;
  if (k > 0.98) return undefined;
  // rgba(r,g,b,a): scale the strength
  return light.replace(/,([\d.]+)\)$/, (_, a: string) => `,${(Number(a) * (1 - k)).toFixed(2)})`);
}

/** Zooms the stage; the fighters go `slide` farther (see VictoryZoom). */
export function applyZoom(ctx: CanvasRenderingContext2D, zoom: VictoryZoom): void {
  ctx.translate(zoom.ax - zoom.slide, zoom.ay);
  ctx.scale(zoom.z, zoom.z);
  ctx.translate(-zoom.fx, -zoom.fy);
}

/** A 0..1 value that looks random but is always the same for the same `i` and `salt`. */
const scatter = (i: number, salt: number): number => {
  const v = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * Averages `n` copies of `src` spread evenly over a disc of radius `r`, into `dst` (same size): a lens
 * blur, where a bright point turns into a disc instead of the soft smudge of a Gaussian blur.
 */
function discBlur(dst: CanvasRenderingContext2D, src: HTMLCanvasElement, r: number, n: number): void {
  for (let i = 0; i < n; i++) {
    const d = r * Math.sqrt(i / Math.max(1, n - 1));
    // each copy weighs 1/(copies so far): in the end, all weigh the same
    dst.globalAlpha = 1 / (i + 1);
    dst.drawImage(src, Math.cos(i * GOLDEN) * d, Math.sin(i * GOLDEN) * d);
  }
  dst.globalAlpha = 1;
}

/** Keeps what's on `g` above y0 and fades it out down to y1 (see-through below). */
function fadeDown(g: CanvasRenderingContext2D, y0: number, y1: number): void {
  const mask = g.createLinearGradient(0, y0, 0, y1);
  mask.addColorStop(0, '#000');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = mask;
  g.fillRect(0, 0, g.canvas.width, g.canvas.height);
  g.globalCompositeOperation = 'source-over';
}

/** The stage out of focus behind the winner, with discs of light floating in it and dark edges. */
export class VictoryBackdrop {
  /** two small copies of the screen; the blur goes back and forth between them */
  private bufs: [CanvasRenderingContext2D, CanvasRenderingContext2D] | null = null;

  /**
   * Over the already-drawn stage, in screen coordinates; `t` is the frame and `glowAt` the color of the
   * room's lights at a screen x.
   */
  draw(ctx: CanvasRenderingContext2D, zoom: VictoryZoom, t: number, glowAt: (x: number) => string | undefined): void {
    const { k, ax, ay } = zoom;
    this.outOfFocus(ctx, zoom, t, glowAt);

    // dark edges, drawing the eye to the winner
    ctx.save();
    const vignette = ctx.createRadialGradient(ax, ay, H * 0.35, ax, ay, Math.hypot(view.w, H) * 0.65);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, `rgba(0,0,0,${0.5 * k})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(-20, -20, view.w + 40, H + 40);
    ctx.restore();
  }

  /**
   * Blurs what's on the canvas behind the fighters, more and more as the zoom comes in. All of it happens at 1 canvas pixel per
   * game pixel, whatever the resolution (a blur has no detail to lose), and is scaled up at the end.
   */
  private outOfFocus(
    ctx: CanvasRenderingContext2D,
    zoom: VictoryZoom,
    t: number,
    glowAt: (x: number) => string | undefined,
  ): void {
    const { k } = zoom;
    const bufs = this.buffers(view.w, H);
    if (!bufs) return;
    const [a, b] = bufs;
    const c = ctx.canvas;
    const [inner, outer] = view.lite ? LENS_TAPS_LITE : LENS_TAPS;
    a.drawImage(c, 0, 0, view.w, H);
    b.drawImage(a.canvas, 0, 0);
    b.globalCompositeOperation = 'color-dodge';
    b.globalAlpha = LENS_GLOW * k;
    b.drawImage(a.canvas, 0, 0);
    b.globalCompositeOperation = 'source-over';
    discBlur(a, b.canvas, LENS_RADIUS * LENS_INNER * k, inner);
    discBlur(b, a.canvas, LENS_RADIUS * k, outer);
    b.fillStyle = `rgba(6, 4, 16, ${VICTORY_DARK * k})`;
    b.fillRect(0, 0, view.w, H);
    drawBokeh(b, k, t, glowAt);
    // `up` stage pixels above the soles, as a height in the small copies (with the zoom, the camera and the shake)
    const m = ctx.getTransform();
    const level = (up: number) => ((zoom.ay + (FLOOR - up - zoom.fy) * zoom.z) * m.d + m.f) * (H / c.height);
    fadeDown(a, level(FOCUS_MID), level(FOCUS_NEAR));
    fadeDown(b, level(FOCUS_FAR), level(FOCUS_MID));

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    // fades in over the first frames: the small copy would otherwise replace the sharp stage at once
    ctx.globalAlpha = Math.min(1, k * 4);
    ctx.drawImage(a.canvas, 0, 0, c.width, c.height);
    ctx.drawImage(b.canvas, 0, 0, c.width, c.height);
    ctx.restore();
  }

  /** The two small canvases, remade when the picture's width changes. */
  private buffers(w: number, h: number): typeof this.bufs {
    if (this.bufs?.[0].canvas.width === w) return this.bufs;
    const make = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const g = canvas.getContext('2d');
      if (g) g.imageSmoothingEnabled = true;
      return g;
    };
    const a = make();
    const b = make();
    return (this.bufs = a && b ? [a, b] : null);
  }
}

/**
 * Discs of light out of focus: they drift slowly upward, sway and breathe, in the colors of the room's
 * lights where they float. Flat inside with a brighter rim, like a real lens draws them.
 */
function drawBokeh(g: CanvasRenderingContext2D, k: number, t: number, glowAt: (x: number) => string | undefined): void {
  const n = view.lite ? BOKEH_LITE : BOKEH;
  g.save();
  g.globalCompositeOperation = 'screen';
  for (let i = 0; i < n; i++) {
    // the smaller ones are farther away: fainter and slower
    const size = scatter(i, 1);
    const r = (6 + size * 15) * (0.5 + 0.5 * k);
    const span = H + r * 2;
    const x = ((i + scatter(i, 2)) / n) * view.w + Math.sin(t * 0.008 + i * 2.4) * 8;
    const rise = scatter(i, 3) * span + t * (0.06 + size * 0.12);
    const y = H + r - (rise % span);
    const breath = 0.75 + 0.25 * Math.sin(t * 0.025 + i * 1.7);
    const color = glowAt(x) ?? '#ffe9c4';
    g.globalAlpha = (0.14 + 0.2 * scatter(i, 4)) * breath * k;
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 1.2;
    g.stroke();
  }
  g.restore();
}
