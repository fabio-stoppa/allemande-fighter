// Background videos (menus and stages): play while some screen draws them and pause on their own
// when nobody draws them for a moment, so no processing is wasted.

const idle = new WeakMap<HTMLVideoElement, ReturnType<typeof setTimeout>>();

/** Call on every frame in which the video is drawn. */
export function keepPlaying(video: HTMLVideoElement): void {
  if (video.paused) void video.play().catch(() => {});
  clearTimeout(idle.get(video));
  idle.set(
    video,
    setTimeout(() => video.pause(), 300),
  );
}

/** The video already has a picture to draw. */
export const videoReady = (video: HTMLVideoElement): boolean => video.readyState >= 2;
