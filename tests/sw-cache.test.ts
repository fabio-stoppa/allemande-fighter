// Service worker helpers (src/sw/cache.ts) and the web app manifest (tools/vite-pwa.ts).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { cacheKey, parseRange, relativePath } from '../src/sw/cache.ts';
import { webManifest } from '../tools/vite-pwa.ts';

const SCOPE = 'https://example.com/game/';

describe('relativePath', () => {
  const rel = (url: string) => relativePath(new URL(url), '/game/');

  it('maps the site folder to index.html', () => {
    assert.equal(rel('https://example.com/game/'), 'index.html');
    assert.equal(rel('https://example.com/game/?debug'), 'index.html');
  });

  it('gives the path under the site folder, decoded, without the query', () => {
    assert.equal(rel('https://example.com/game/fighters/ana/sheet.png?x=1'), 'fighters/ana/sheet.png');
    assert.equal(rel('https://example.com/game/sfx/golpe%20forte.mp3'), 'sfx/golpe forte.mp3');
  });

  it('refuses paths outside the folder and broken escapes', () => {
    assert.equal(rel('https://example.com/other/index.html'), null);
    assert.equal(rel('https://example.com/game/%E0%A4%A'), null);
  });
});

describe('cacheKey', () => {
  it('puts the hash in the query, so each version of a file has its own key', () => {
    assert.equal(cacheKey('fighters/ana/sheet.png', 'abc', SCOPE), `${SCOPE}fighters/ana/sheet.png?v=abc`);
    assert.notEqual(cacheKey('game.json', 'a', SCOPE), cacheKey('game.json', 'b', SCOPE));
  });
});

describe('parseRange', () => {
  it('reads open, closed and suffix ranges', () => {
    assert.deepEqual(parseRange('bytes=0-', 100), { start: 0, end: 99 });
    assert.deepEqual(parseRange('bytes=10-19', 100), { start: 10, end: 19 });
    assert.deepEqual(parseRange('bytes=-30', 100), { start: 70, end: 99 });
  });

  it('clamps an end past the file', () => {
    assert.deepEqual(parseRange('bytes=90-500', 100), { start: 90, end: 99 });
    assert.deepEqual(parseRange('bytes=-500', 100), { start: 0, end: 99 });
  });

  it('refuses what cannot be served', () => {
    for (const bad of ['bytes=100-', 'bytes=20-10', 'bytes=-', 'bytes=0-1,5-6', 'items=0-1'])
      assert.equal(parseRange(bad, 100), null, bad);
    assert.equal(parseRange('bytes=0-', 0), null);
  });
});

describe('web app manifest', () => {
  it('points at icons that exist in public/', () => {
    const icons = webManifest('').icons as { src: string }[];
    for (const icon of icons) assert.ok(existsSync(join(import.meta.dirname, '..', 'public', icon.src)), icon.src);
  });
});
