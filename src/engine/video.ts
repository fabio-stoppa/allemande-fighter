// Background videos (menus and stages): play while some screen draws them and pause on their own
// when nobody draws them for a moment, so no processing is wasted.

/** how long a video goes undrawn before it pauses */
const IDLE_MS = 300;
/** when each playing video was last drawn */
const lastDrawn = new Map<HTMLVideoElement, number>();
/** one check for idle videos, running only while some video plays (not a new timer every frame) */
let sweep: ReturnType<typeof setInterval> | null = null;

function pauseIdle(): void {
  const now = performance.now();
  for (const [video, t] of lastDrawn) {
    if (now - t < IDLE_MS) continue;
    video.pause();
    lastDrawn.delete(video);
  }
  if (lastDrawn.size === 0 && sweep !== null) {
    clearInterval(sweep);
    sweep = null;
  }
}

/** Call on every frame in which the video is drawn. */
export function keepPlaying(video: HTMLVideoElement): void {
  if (video.paused) void video.play().catch(() => {});
  lastDrawn.set(video, performance.now());
  sweep ??= setInterval(pauseIdle, IDLE_MS / 3);
}

/** The video already has a picture to draw. */
export const videoReady = (video: HTMLVideoElement): boolean => video.readyState >= 2;
