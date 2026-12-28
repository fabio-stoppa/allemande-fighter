// Player options: defaults, loading what was saved (and ignoring garbage), saving and notifying.
import assert from 'node:assert/strict';
import { afterEach, describe, it, vi } from 'vitest';
import type * as SettingsModuleNS from '../src/engine/settings.ts';
import { DEFAULT_SETUP, type MatchSetup } from '../src/core/setup.ts';

type SettingsModule = typeof SettingsModuleNS;

/** In-memory localStorage; `broken` makes every call throw, like a browser that blocks storage. */
function fakeStorage(initial: Record<string, string> = {}, broken = false) {
  const data = new Map(Object.entries(initial));
  const guard = () => {
    if (broken) throw new Error('blocked');
  };
  return {
    data,
    getItem: (k: string) => (guard(), data.get(k) ?? null),
    setItem: (k: string, v: string) => (guard(), void data.set(k, v)),
    removeItem: (k: string) => (guard(), void data.delete(k)),
  };
}

/** A fresh copy of the module (it reads localStorage once, at import time). */
async function load(storage: ReturnType<typeof fakeStorage>): Promise<SettingsModule> {
  Object.assign(globalThis, { localStorage: storage });
  vi.resetModules();
  return await import('../src/engine/settings.ts');
}

afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('settings', () => {
  it('starts with the defaults when nothing was saved', async () => {
    const s = await load(fakeStorage());
    assert.deepEqual(
      { ...s.settings },
      {
        crt: true,
        wide: false,
        resolution: '16bit',
        quality: 'auto',
        music: 8,
        sfx: 8,
        voice: 8,
        fps: false,
        match: DEFAULT_SETUP,
      },
    );
    assert.equal(s.musicLevel(), 0.8);
    assert.equal(s.sfxLevel(), 0.8 * s.SFX_MAX);
    assert.equal(s.voiceLevel(), 0.8);
  });

  it('loads saved values, clamping and rounding the volumes', async () => {
    const saved = JSON.stringify({
      crt: false,
      wide: true,
      resolution: '1440p',
      quality: 'low',
      music: 42,
      sfx: 3.4,
      voice: -2,
      fps: true,
    });
    const s = await load(fakeStorage({ options: saved }));
    assert.deepEqual(
      { ...s.settings },
      {
        crt: false,
        wide: true,
        resolution: '1440p',
        quality: 'low',
        music: s.VOLUME_STEPS,
        sfx: 3,
        voice: 0,
        fps: true,
        match: DEFAULT_SETUP,
      },
    );
  });

  it('starts the announcer at the old effects volume when it had no row of its own', async () => {
    const s = await load(fakeStorage({ options: JSON.stringify({ sfx: 5 }) }));
    assert.equal(s.settings.voice, 5);
  });

  it('ignores saved values of the wrong type', async () => {
    const saved = JSON.stringify({
      crt: 'no',
      wide: 1,
      pixels: 1,
      resolution: '999p',
      quality: 'ultra',
      music: 'loud',
      sfx: null,
      voice: 'x',
      fps: 'yes',
    });
    const s = await load(fakeStorage({ options: saved }));
    assert.deepEqual(
      { ...s.settings },
      {
        crt: true,
        wide: false,
        resolution: '16bit',
        quality: 'auto',
        music: 8,
        sfx: 8,
        voice: 8,
        fps: false,
        match: DEFAULT_SETUP,
      },
    );
  });

  it('never saves the match rules: each game starts from the defaults', async () => {
    // rules saved by an older version are ignored
    const match: MatchSetup = {
      rounds: 5,
      time: 0,
      life: [150, 150],
      meter: 'infinite',
      cpu: 'hard',
      control: 'cpu-cpu',
    };
    const storage = fakeStorage({ options: JSON.stringify({ music: 3, match }) });
    const s = await load(storage);
    assert.deepEqual(s.settings.match, DEFAULT_SETUP);
    // picked during a game: kept until the next one, but not written down
    s.updateSettings({ match });
    assert.deepEqual(s.settings.match, match);
    const saved = JSON.parse(storage.data.get('options')!) as Record<string, unknown>;
    assert.equal(saved.music, 3);
    assert.equal('match' in saved, false);
    s.resetMatchRules();
    assert.deepEqual(s.settings.match, DEFAULT_SETUP);
  });

  it('turns the old 16-BIT / HD choice into a resolution', async () => {
    const old = (pixels: boolean) => fakeStorage({ options: JSON.stringify({ pixels }) });
    assert.equal((await load(old(true))).settings.resolution, '16bit');
    assert.equal((await load(old(false))).settings.resolution, '1080p');
  });

  it('draws at the chosen resolution, never above the screen', async () => {
    const s = await load(fakeStorage());
    assert.equal(s.renderScale('16bit', 8), 1);
    assert.equal(s.renderScale('1080p', 8), 4); // 1080p on a 4K screen
    assert.equal(s.renderScale('720p', 8), 720 / 270);
    assert.equal(s.renderScale('2160p', 4), 4); // a 1080p screen caps it
    assert.equal(s.renderScale('max', 3), 3); // AUTO follows the screen...
    assert.equal(s.renderScale('max', 8), s.ART_MAX_LINES / 270); // ...up to where the art stops gaining detail
    assert.equal(s.renderScale('480p', 0.5), 1); // never below the game's own size
    // with the CRT filter: at most 1080p, and lower choices stay as they are
    assert.equal(s.renderScale('max', 8, true), s.CRT_MAX_LINES / 270);
    assert.equal(s.renderScale('2160p', 8, true), 4);
    assert.equal(s.renderScale('720p', 8, true), 720 / 270);
    assert.equal(s.renderScale('16bit', 8, true), 1);
  });

  it('shows more of the stage on a wide screen only when asked, up to the stage width', async () => {
    const s = await load(fakeStorage());
    assert.equal(s.screenWidth(false, 844, 390), 480);
    assert.equal(s.screenWidth(true, 1920, 1080), 480);
    assert.equal(s.screenWidth(true, 800, 360), 600); // a 20:9 phone
    assert.equal(s.screenWidth(true, 844, 390), 584); // even, so the centered menus sit on whole pixels
    assert.equal(s.screenWidth(true, 3840, 1080), 640); // 32:9: no more background to show
    assert.equal(s.screenWidth(true, 1024, 768), 480); // narrower than 16:9: bars above and below, as always
    assert.equal(s.screenWidth(true, 0, 0), 480); // hidden window
  });

  it('picks the cheap drawing on touch devices and slow computers only in AUTO', async () => {
    const s = await load(fakeStorage());
    assert.equal(s.lowQuality('auto', false, false), false);
    assert.equal(s.lowQuality('auto', true, false), true);
    assert.equal(s.lowQuality('auto', false, true), true);
    assert.equal(s.lowQuality('high', true, true), false);
    assert.equal(s.lowQuality('low', false, false), true);
  });

  it('honors the old "crt" key from before the options screen', async () => {
    const s = await load(fakeStorage({ crt: 'off' }));
    assert.equal(s.settings.crt, false);
  });

  it('keeps the defaults when storage holds garbage or is blocked', async () => {
    assert.equal((await load(fakeStorage({ options: '{not json' }))).settings.music, 8);
    assert.equal((await load(fakeStorage({}, true))).settings.crt, true);
  });

  it('saves changes, drops the old key and notifies listeners', async () => {
    const storage = fakeStorage({ crt: 'off' });
    const s = await load(storage);
    let calls = 0;
    s.onSettingsChange(() => calls++);
    s.updateSettings({ music: 2 });
    assert.equal(s.settings.music, 2);
    assert.equal(s.musicLevel(), 0.2);
    const saved = JSON.parse(storage.data.get('options') ?? '{}') as { music?: number };
    assert.equal(saved.music, 2);
    assert.equal(storage.data.has('crt'), false);
    assert.equal(calls, 1);
  });

  it('still applies and notifies when storage is blocked', async () => {
    const s = await load(fakeStorage({}, true));
    let calls = 0;
    s.onSettingsChange(() => calls++);
    s.updateSettings({ sfx: 0 });
    assert.equal(s.sfxLevel(), 0);
    assert.equal(calls, 1);
  });
});
