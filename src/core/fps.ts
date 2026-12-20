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
