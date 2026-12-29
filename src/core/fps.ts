// Frame-rate meter for the FPS counter (F3): fed one timestamp per counted frame (a new game
// frame, or any browser draw for the refresh rate).

/** how often the shown numbers refresh, in ms */
export const FPS_WINDOW = 500;

export class FpsMeter {
  /** frames per second over the last window (0 until the first window ends) */
  fps = 0;
  /** longest gap between two frames in the last window, in ms: shows stutters the average hides */
  worstMs = 0;
  private start: number | null = null;
  private last: number | null = null;
  private frames = 0;
  private worst = 0;

  /** Call once per counted frame with its timestamp (requestAnimationFrame's `now`). */
  tick(now: number): void {
    if (this.last !== null) this.worst = Math.max(this.worst, now - this.last);
    this.last = now;
    if (this.start === null) {
      this.start = now;
      return;
    }
    this.frames++;
    const elapsed = now - this.start;
    if (elapsed < FPS_WINDOW) return;
    this.fps = (this.frames * 1000) / elapsed;
    this.worstMs = this.worst;
    this.start = now;
    this.frames = 0;
    this.worst = 0;
  }

  /** Forgets the timing (after the counter was hidden), so the first window isn't skewed. */
  reset(): void {
    this.start = this.last = null;
    this.frames = this.worst = 0;
    this.fps = this.worstMs = 0;
  }
}

/** Average of the values added over each FPS_WINDOW (e.g. ms spent drawing per frame). */
export class WindowAverage {
  /** average of the last finished window (0 until the first one ends) */
  value = 0;
  private start: number | null = null;
  private sum = 0;
  private count = 0;

  add(now: number, v: number): void {
    this.start ??= now;
    this.sum += v;
    this.count++;
    if (now - this.start < FPS_WINDOW) return;
    this.value = this.sum / this.count;
    this.start = now;
    this.sum = this.count = 0;
  }

  reset(): void {
    this.start = null;
    this.sum = this.count = this.value = 0;
  }
}

/**
 * Notices a frame rate that stays low: `slow` turns on once every FPS reading for `ms` in a row was
 * under `min`, and stays on (AUTO quality then switches to BAIXA for the rest of the visit).
 */
export class SlowWatch {
  slow = false;
  private since: number | null = null;

  readonly min: number;
  readonly ms: number;

  /** `min`: the lowest acceptable FPS; `ms`: how long it may stay under it */
  constructor(min = 45, ms = 3000) {
    this.min = min;
    this.ms = ms;
  }

  /** Feed each new FPS reading (0 = no reading yet, ignored) with its time. */
  add(now: number, fps: number): void {
    if (this.slow || fps <= 0) return;
    if (fps >= this.min) {
      this.since = null;
      return;
    }
    this.since ??= now;
    if (now - this.since >= this.ms) this.slow = true;
  }

  /** Starts watching over (after a pause in drawing, e.g. the tab was hidden). */
  reset(): void {
    this.since = null;
  }
}

/** Renderer names of the browser drawing without the graphics card (on the CPU). */
const SOFTWARE_RENDERERS = /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i;

/**
 * Does the browser draw without the graphics card? `renderer` is the WebGL renderer's name, or null
 * when no WebGL context comes up that doesn't fall back to software (failIfMajorPerformanceCaveat).
 */
export function drawsInSoftware(renderer: string | null): boolean {
  return renderer === null || SOFTWARE_RENDERERS.test(renderer);
}

/**
 * Graphics built into the processor, by renderer name: Intel's (all but the Arc A and B cards) and AMD's
 * ("Radeon Graphics", "Vega 8 Graphics", "Radeon 780M"; the cards are "Radeon RX ..." or "Radeon Pro ...").
 */
const INTEGRATED_INTEL = /intel(?!.*\barc\b.{0,8}\b[ab]\d{3})/i;
const INTEGRATED_AMD = /radeon(\(tm\)|™)?( rx)?( vega( \d+)?)? graphics|radeon(\(tm\)|™)? \d{3}m\b/i;

export type GpuKind = 'none' | 'integrated' | 'ok';

/** What the browser draws with, by WebGL's renderer name (see drawsInSoftware for null). */
export function gpuKind(renderer: string | null): GpuKind {
  if (renderer === null || drawsInSoftware(renderer)) return 'none';
  return INTEGRATED_INTEL.test(renderer) || INTEGRATED_AMD.test(renderer) ? 'integrated' : 'ok';
}
