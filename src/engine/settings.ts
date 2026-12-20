// Player options (OPÇÕES screen): TV filter, graphics and volumes. Saved in the browser.
import { H } from '../core/config.ts';

/**
 * Drawing resolution. 16bit draws at the game's own 480 x 270 and scales up in blocks, like a console;
 * the others draw at that many lines (never more than the screen has); max follows the screen.
 */
export const RESOLUTIONS = [
  { id: '16bit', label: '16-BIT 270p', lines: H },
  { id: '480p', label: '480p', lines: 480 },
  { id: '720p', label: '720p', lines: 720 },
  { id: '1080p', label: '1080p', lines: 1080 },
  { id: '1440p', label: '1440p', lines: 1440 },
  { id: '2160p', label: '2160p', lines: 2160 },
  { id: 'max', label: 'MÁX', lines: Infinity },
] as const;
export type Resolution = (typeof RESOLUTIONS)[number]['id'];
const isResolution = (v: unknown): v is Resolution => RESOLUTIONS.some(r => r.id === v);

/**
 * Canvas pixels per game pixel for a resolution, given how many the screen really has (`real`).
 * 16-bit is always 1; the rest are capped at the screen's own.
 */
export function renderScale(res: Resolution, real: number): number {
  if (res === '16bit') return 1;
  const lines = RESOLUTIONS.find(r => r.id === res)!.lines;
  return Math.max(1, Math.min(real, lines / H));
}

export interface Settings {
  /** tube-TV filter on */
  crt: boolean;
  /** drawing resolution (see RESOLUTIONS) */
  resolution: Resolution;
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
  const s: Settings = { crt: true, resolution: '16bit', music: 8, sfx: 8, fps: false };
  try {
    // the old 'crt' key came from the C key, before the options screen existed
    if (localStorage.getItem('crt') === 'off') s.crt = false;
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings> & { pixels?: unknown };
    if (typeof saved.crt === 'boolean') s.crt = saved.crt;
    // before the resolution picker there was only 16-BIT / HD (HD ended up drawing at 1080p)
    if (typeof saved.pixels === 'boolean') s.resolution = saved.pixels ? '16bit' : '1080p';
    if (isResolution(saved.resolution)) s.resolution = saved.resolution;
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
    localStorage.setItem(KEY, JSON.stringify(settings)); // also drops the old "pixels" field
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
