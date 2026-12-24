// The service worker (built to sw.js by tools/vite-pwa.ts): lets the game open and play offline.
//
// - Install caches the shell (page, code, styles, manifest). Everything else is cached the first
//   time a request for it comes through here; after loading, the page asks again for everything it
//   loaded (pwa.ts), so what went past the worker on the first visit gets cached too.
// - Every file is cached under its address plus a hash of its bytes (cacheKey). The build lists
//   them, so a new version downloads only the files that changed; activate drops the rest.
// - The page and the content come from the cache even online, so the code and the content always
//   match. A new version installs in the background and takes over at the next launch (pwa.ts).
//   The worker keeps no long jobs of its own: they would hold back that switch.
// - Music and videos ask for byte ranges: those are cut out of the cached file. A part asked before the
//   file is cached waits for the whole file to be cached first: every part of one video then comes
//   from the worker. Chrome counts a video whose parts came from both the worker and the network as
//   another site's, and a canvas that draws it can't be copied to WebGL any more (crt.ts).
//
// It must import nothing the page imports, or the build splits a shared chunk and sw.js stops
// being one plain script (tools/vite-pwa.ts checks).
import { cacheKey, parseRange, relativePath, type OfflineManifest } from './cache.ts';

// The DOM lib has no service-worker types (and the WebWorker lib clashes with it): the few used here.
interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}
interface ExtendableMessageEvent extends ExtendableEvent {
  readonly data: unknown;
}
interface WorkerScope {
  readonly registration: { readonly scope: string };
  skipWaiting(): Promise<void>;
  readonly clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', listener: (e: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (e: FetchEvent) => void): void;
  addEventListener(type: 'message', listener: (e: ExtendableMessageEvent) => void): void;
}

/** written in by the build */
declare const __SW_MANIFEST__: OfflineManifest;
const MANIFEST = __SW_MANIFEST__;

const sw = self as unknown as WorkerScope;
const SCOPE = sw.registration.scope;
const SCOPE_PATH = new URL(SCOPE).pathname;
/** One cache per scope, so another site on the same origin keeps its own files. */
const CACHE = `allemande-fighter:${SCOPE_PATH}`;

const keyOf = (rel: string): string | null => {
  const hash = MANIFEST.files[rel];
  return hash ? cacheKey(rel, hash, SCOPE) : null;
};

/** Downloads a whole file into the cache, unless that version is already there. */
async function cacheFile(cache: Cache, rel: string): Promise<void> {
  const key = keyOf(rel);
  if (!key || (await cache.match(key))) return;
  const res = await fetch(new URL(rel, SCOPE), { cache: 'no-cache' });
  if (res.status === 200) await cache.put(key, res);
}

/** Whole-file downloads in flight, so parts asked meanwhile wait for the same download. */
const downloads = new Map<string, Promise<void>>();

/** Caches the whole file once, however many parts are waiting for it. */
function download(cache: Cache, rel: string, key: string): Promise<void> {
  let job = downloads.get(key);
  if (!job) {
    job = cacheFile(cache, rel).finally(() => downloads.delete(key));
    downloads.set(key, job);
  }
  return job;
}

/** The bytes a Range request asks for, cut out of the cached file. */
async function partOf(full: Response, range: string): Promise<Response> {
  const blob = await full.blob();
  const r = parseRange(range, blob.size);
  if (!r) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${blob.size}` } });
  return new Response(blob.slice(r.start, r.end + 1), {
    status: 206,
    headers: {
      'Content-Type': full.headers.get('Content-Type') ?? '',
      'Content-Range': `bytes ${r.start}-${r.end}/${blob.size}`,
      'Content-Length': String(r.end - r.start + 1),
    },
  });
}

async function respond(e: FetchEvent, rel: string, key: string): Promise<Response> {
  const cache = await caches.open(CACHE);
  const range = e.request.headers.get('Range');
  const hit = await cache.match(key);
  if (hit) return range ? partOf(hit, range) : hit;
  if (range) {
    // a 206 can't be cached: the whole file is, and the part is cut out of it (the network only
    // if that fails, e.g. offline)
    const full = await download(cache, rel, key)
      .then(() => cache.match(key))
      .catch(() => undefined);
    return full ? partOf(full, range) : fetch(e.request);
  }
  const res = await fetch(e.request.mode === 'navigate' ? new URL(rel, SCOPE) : e.request.url, { cache: 'no-cache' });
  if (res.status === 200) e.waitUntil(cache.put(key, res.clone()).catch(() => {}));
  return res;
}

sw.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(cache => Promise.all(MANIFEST.shell.map(rel => cacheFile(cache, rel)))));
});

sw.addEventListener('activate', e => {
  e.waitUntil(
    (async () => {
      const wanted = new Set(Object.keys(MANIFEST.files).map(keyOf));
      const cache = await caches.open(CACHE);
      for (const req of await cache.keys()) if (!wanted.has(req.url)) await cache.delete(req);
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  const rel = relativePath(url, SCOPE_PATH);
  const key = rel === null ? null : keyOf(rel);
  // not one of this site's files: the network
  if (rel === null || key === null) return;
  e.respondWith(respond(e, rel, key));
});

sw.addEventListener('message', e => {
  if ((e.data as { type?: string } | null)?.type === 'skip-waiting') e.waitUntil(sw.skipWaiting());
});
