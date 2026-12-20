// Player options (OPÇÕES screen): TV filter, graphics and volumes. Saved in the browser.

export interface Settings {
  /** tube-TV filter on */
  crt: boolean;
  /** 16-bit: the whole screen is drawn at 480 x 270 and scaled up in blocks; off, at high resolution */
  pixels: boolean;
  /** music volume, from 0 to VOLUME_STEPS */
  music: number;
  /** sound-effects and announcer volume, from 0 to VOLUME_STEPS */
  sfx: number;
  /** FPS counter in the corner (F3) */
  fps: boolean;
}

export const VOLUME_STEPS = 10;
const KEY = 'options';

function load(): Settings {
  const s: Settings = { crt: true, pixels: true, music: 8, sfx: 8, fps: false };
  try {
    // the old 'crt' key came from the C key, before the options screen existed
    if (localStorage.getItem('crt') === 'off') s.crt = false;
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    if (typeof saved.crt === 'boolean') s.crt = saved.crt;
    if (typeof saved.pixels === 'boolean') s.pixels = saved.pixels;
    if (typeof saved.fps === 'boolean') s.fps = saved.fps;
    for (const k of ['music', 'sfx'] as const) {
      const v = saved[k];
      if (typeof v === 'number' && Number.isFinite(v)) s[k] = Math.max(0, Math.min(VOLUME_STEPS, Math.round(v)));
    }
  } catch {
    // localStorage blocked or holding garbage: keep the default
  }
  return s;
}

export const settings: Settings = load();

const listeners: (() => void)[] = [];

/** Calls `fn` whenever an option changes. */
export function onSettingsChange(fn: () => void): void {
  listeners.push(fn);
}

export function updateSettings(change: Partial<Settings>): void {
  Object.assign(settings, change);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
    localStorage.removeItem('crt');
  } catch {
    // no localStorage: lasts only until the page closes
  }
  for (const fn of listeners) fn();
}

/** Music volume from 0 to 1. */
export const musicLevel = (): number => settings.music / VOLUME_STEPS;
/** Effects volume from 0 to 1. */
export const sfxLevel = (): number => settings.sfx / VOLUME_STEPS;
