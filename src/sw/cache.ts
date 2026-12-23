// Pure helpers for the service worker (worker.ts): no DOM, no Cache API, so they run in Node tests.

/** What the build hands the service worker (tools/vite-pwa.ts writes it into sw.js). */
export interface OfflineManifest {
  /** every file the site serves, relative to the site's folder, with a hash of its bytes */
  files: Record<string, string>;
  /** the files cached as soon as the worker installs: the page, its code and styles, the manifest */
  shell: string[];
}

/**
 * The file a request asks for, relative to the site's folder (`scopePath`, e.g. /allemande-fighter/),
 * or null when it is outside it. The folder itself is index.html. Query strings don't count.
 */
export function relativePath(url: URL, scopePath: string): string | null {
  if (!url.pathname.startsWith(scopePath)) return null;
  let rel: string;
  try {
    rel = decodeURIComponent(url.pathname.slice(scopePath.length));
  } catch {
    return null;
  }
  return rel === '' ? 'index.html' : rel;
}

/**
 * The cache key for one version of a file: its address plus its hash, so a file that changed
 * misses the cache and an unchanged one keeps its cached copy across versions.
 */
export function cacheKey(rel: string, hash: string, scope: string): string {
  const url = new URL(rel, scope);
  url.search = `v=${hash}`;
  return url.href;
}

/**
 * A Range header ("bytes=0-", "bytes=100-199", "bytes=-500") against a file of `size` bytes:
 * the first and last byte, both inclusive. Null when it can't be served (416).
 */
export function parseRange(header: string, size: number): { start: number; end: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '') || size === 0) return null;
  let start: number;
  let end: number;
  if (m[1] === '') {
    // the last N bytes
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start <= end && start < size ? { start, end } : null;
}
