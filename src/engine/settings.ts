// Player options (OPÇÕES screen): TV filter, graphics and volumes. Saved in the browser.
import { H, STAGE_W, W } from '../core/config.ts';
import { DEFAULT_SETUP, type MatchSetup } from '../core/setup.ts';

/**
 * Lines past which the art has no more detail: the teachers' sheets reach full detail at about
 * 1200 (a ~730-pixel cell drawn ~165 game pixels tall) and the stage backgrounds are 540. Drawing
 * more only costs time (4K is 3.2× the pixels of this, for nothing new to see).
 */
export const ART_MAX_LINES = 1200;

/**
 * Drawing resolution. 16bit draws at the game's own 480 x 270 and scales up in blocks, like a console;
 * the others draw at that many lines (never more than the screen has). AUTO (id "max", the name it
 * had before) follows the screen up to ART_MAX_LINES.
 */
export const RESOLUTIONS = [
  { id: '16bit', label: '16-BIT 270p', lines: H },
  { id: '480p', label: '480p', lines: 480 },
  { id: '720p', label: '720p', lines: 720 },
  { id: '1080p', label: '1080p', lines: 1080 },
  { id: '1440p', label: '1440p', lines: 1440 },
  { id: '2160p', label: '2160p', lines: 2160 },
  { id: 'max', label: 'AUTO', lines: ART_MAX_LINES },
] as const;
export type Resolution = (typeof RESOLUTIONS)[number]['id'];
const isResolution = (v: unknown): v is Resolution => RESOLUTIONS.some(r => r.id === v);

/** with the tube-TV filter on, drawing stops at this many lines: the filter shows one scanline per
 * game line (270), so finer detail doesn't show, and every extra pixel is drawn and uploaded each frame */
export const CRT_MAX_LINES = 1080;

/**
 * Canvas pixels per game pixel for a resolution, given how many the screen really has (`real`).
 * 16-bit is always 1; the rest are capped at the screen's own, and at CRT_MAX_LINES when `crt`.
 */
export function renderScale(res: Resolution, real: number, crt = false): number {
  if (res === '16bit') return 1;
  const lines = Math.min(RESOLUTIONS.find(r => r.id === res)!.lines, crt ? CRT_MAX_LINES : Infinity);
  return Math.max(1, Math.min(real, lines / H));
}

/**
 * Game pixels across for a window `winW` x `winH` CSS pixels. Always W (16:9), unless `wide` (TELA LARGA):
 * then as many as fill the window, up to the usual stage width (past it there's no background to show).
 * Even, so the centered W-wide area starts on a whole pixel. This is only how much is drawn: the match's own
 * screen (how far apart the fighters can get, where they start) stays W, so every screen plays the same.
 */
export function screenWidth(wide: boolean, winW: number, winH: number): number {
  if (!wide || !(winW > 0 && winH > 0)) return W;
  return Math.max(W, Math.min(STAGE_W, 2 * Math.round((H * winW) / winH / 2)));
}

/**
 * Graphics quality. BAIXA (low) skips the costly effects (background videos, blurred shadows,
 * rim lights, the victory screen's wobble and static); AUTO picks it on touch devices and on
 * computers that can't keep the frame rate up.
 */
export const QUALITIES = [
  { id: 'auto', label: 'AUTO' },
  { id: 'high', label: 'ALTA' },
  { id: 'low', label: 'BAIXA' },
] as const;
export type Quality = (typeof QUALITIES)[number]['id'];
const isQuality = (v: unknown): v is Quality => QUALITIES.some(q => q.id === v);

/** Does `quality` draw the cheap way? `touch`: a phone or tablet; `slow`: the frame rate was seen dropping. */
export function lowQuality(quality: Quality, touch: boolean, slow: boolean): boolean {
  if (quality === 'auto') return touch || slow;
  return quality === 'low';
}

export interface Settings {
  /** tube-TV filter on */
  crt: boolean;
  /** the picture fills screens wider than 16:9 (see screenWidth) */
  wide: boolean;
  /** drawing resolution (see RESOLUTIONS) */
  resolution: Resolution;
  /** graphics quality (see QUALITIES) */
  quality: Quality;
  /** music volume, from 0 to VOLUME_STEPS */
  music: number;
  /** sound-effects volume, from 0 to VOLUME_STEPS */
  sfx: number;
  /** announcer volume (lines and the teachers' name calls), from 0 to VOLUME_STEPS */
  voice: number;
  /** FPS counter in the corner (F3, or R3 + Y on the gamepad) */
  fps: boolean;
  /**
   * the match rules picked after the stage (REGRAS: rounds, clock, life, meter, CPU): kept through
   * the game being played (RECOMEÇAR, back to the select screen), never saved: each new game starts
   * from the defaults (resetMatchRules)
   */
  match: MatchSetup;
}

export const VOLUME_STEPS = 10;
const KEY = 'options';

function load(): Settings {
  const s: Settings = {
    crt: true,
    wide: false,
    resolution: '16bit',
    quality: 'auto',
    music: 8,
    sfx: 8,
    voice: 8,
    fps: false,
    match: { ...DEFAULT_SETUP, life: [...DEFAULT_SETUP.life] },
  };
  try {
    // the old 'crt' key came from the C key, before the options screen existed
    if (localStorage.getItem('crt') === 'off') s.crt = false;
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings> & { pixels?: unknown };
    if (typeof saved.crt === 'boolean') s.crt = saved.crt;
    if (typeof saved.wide === 'boolean') s.wide = saved.wide;
    // before the resolution picker there was only 16-BIT / HD (HD ended up drawing at 1080p)
    if (typeof saved.pixels === 'boolean') s.resolution = saved.pixels ? '16bit' : '1080p';
    if (isResolution(saved.resolution)) s.resolution = saved.resolution;
    if (isQuality(saved.quality)) s.quality = saved.quality;
    if (typeof saved.fps === 'boolean') s.fps = saved.fps;
    // before its own row, the announcer followed the effects volume
    if (saved.voice === undefined && typeof saved.sfx === 'number') saved.voice = saved.sfx;
    for (const k of ['music', 'sfx', 'voice'] as const) {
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
    // the match rules stay out (and so do the old "pixels" field and rules saved by older versions)
    localStorage.setItem(KEY, JSON.stringify({ ...settings, match: undefined }));
    localStorage.removeItem('crt');
  } catch {
    // no localStorage: lasts only until the page closes
  }
  for (const fn of listeners) fn();
}

/** Back to the default match rules: a new game is starting. */
export function resetMatchRules(): void {
  settings.match = { ...DEFAULT_SETUP, life: [...DEFAULT_SETUP.life] };
}

/** Music volume from 0 to 1. */
export const musicLevel = (): number => settings.music / VOLUME_STEPS;
/** The effects at full volume, relative to the recordings' peak (so they sit near the music, not over it). */
export const SFX_MAX = 0.75;
/** Effects volume from 0 to SFX_MAX. */
export const sfxLevel = (): number => (settings.sfx / VOLUME_STEPS) * SFX_MAX;
/** Announcer volume from 0 to 1. */
export const voiceLevel = (): number => settings.voice / VOLUME_STEPS;
