// The page's side of offline play: registers the service worker (src/sw/worker.ts, built to sw.js)
// and keeps it supplied. Only in the built site: `npm run dev` runs without it.

/** The worker's registration, once there is one. */
let registration: ServiceWorkerRegistration | null = null;

const supported = (): boolean => import.meta.env.PROD && 'serviceWorker' in navigator;

/** Asks the waiting worker to take over the page; false if it hasn't after `ms`. */
function switchTo(waiting: ServiceWorker, ms: number): Promise<boolean> {
  return new Promise(resolve => {
    navigator.serviceWorker.addEventListener('controllerchange', () => resolve(true), { once: true });
    waiting.postMessage({ type: 'skip-waiting' });
    setTimeout(() => resolve(false), ms);
  });
}

/**
 * Registers the worker. When a new version finished installing during an earlier visit, switches
 * to it and reloads the page: done at boot, before anything loads, so code and content stay from
 * one version and nobody is reloaded mid-fight. True while reloading (stop starting the game).
 */
export async function prepareOffline(): Promise<boolean> {
  if (!supported()) return false;
  // the game loads more files than the browser lists by default, and keepOffline reads that list
  performance.setResourceTimingBufferSize(2000);
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    registration = reg;
    const waiting = reg.waiting;
    if (!waiting || !navigator.serviceWorker.controller) return false;
    // a worker that doesn't answer: play the version already running
    const switched = await switchTo(waiting, 10000);
    if (switched) location.reload();
    return switched;
  } catch (err) {
    console.warn('Service worker unavailable: the game will not work offline', err);
    return false;
  }
}

/** A newer version is downloaded and waiting: restartToUpdate switches to it. */
export function updateReady(): boolean {
  return !!registration?.waiting && !!navigator.serviceWorker.controller;
}

/** Looks for a newer version now; it downloads in the background, and then updateReady() turns true. */
export function checkForUpdate(): void {
  // offline: nothing to find
  registration?.update().catch(() => {});
}

let restarting = false;
/**
 * Switches to the waiting version and reloads the page. The switch comes first: asked for right after a
 * reload, Chrome can take over 10 s to make it, and the game would come back on the old version.
 */
export function restartToUpdate(): void {
  const waiting = registration?.waiting;
  if (!waiting || restarting) return;
  restarting = true;
  void switchTo(waiting, 5000).then(() => location.reload());
}

/**
 * After the content loaded: asks again, one at a time, for everything the page loaded plus `media`
 * (music and videos, which a phone may not have downloaded yet). Each request goes through the
 * worker, which caches what it doesn't have yet, so the next launch works offline. Done from the
 * page, not inside the worker, so closing or reloading the page cancels it. Then checks for a new
 * version, and again whenever the game comes back to the screen.
 */
export function keepOffline(media: string[]): void {
  if (!supported()) return;
  const site = new URL('./', location.href).href;
  const urls = [...new Set([...performance.getEntriesByType('resource').map(e => e.name), ...media])].filter(u =>
    u.startsWith(site),
  );
  void navigator.serviceWorker.ready.then(async reg => {
    for (const url of urls) {
      try {
        const res = await fetch(url);
        await res.body?.cancel();
      } catch {
        // offline, or the file is gone: the next launch tries again
      }
    }
    void reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void reg.update().catch(() => {});
    });
  });
  // installed on the home screen: ask the browser not to clear the cache when storage runs low
  if (matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches) void navigator.storage?.persist?.();
}
