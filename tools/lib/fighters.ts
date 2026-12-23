// The teachers as the game builds them, for the Node tools (balance, measure-hitboxes): the same
// steps as src/content/loader.ts (fighterDefaults → size from heightCm and the idle drawing → boxes
// fitted to the body → FIGHTER_SCALE), with the sheet read through ImageMagick instead of a canvas.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  BUILD_WIDTH,
  DEFAULT_SHEET,
  FIGHTER_SCALE,
  fighterDefaults,
  fitAttacksToBody,
  scaleFighter,
  SHEET_FILE,
  sizeFromHeight,
  withDefaults,
} from '../../src/core/config.ts';
import type { FighterData, SheetData } from '../../src/core/types.ts';

export interface Image {
  w: number;
  h: number;
  data: Uint8Array;
}

/**
 * Any image ImageMagick reads (the sheets are WebP) as 8-bit RGBA. The tools only look at the alpha,
 * which the sheets keep exact, so they measure what the game sees.
 */
export function readImage(path: string): Image {
  const size = magick([path, '-format', '%w %h', 'info:']).toString().split(' ').map(Number);
  const [w, h] = size;
  if (size.length !== 2 || !(w > 0 && h > 0)) throw new Error(`${path}: can't read the image size`);
  const data = new Uint8Array(magick([path, '-depth', '8', 'rgba:-'], w * h * 4 + 1024));
  if (data.length !== w * h * 4) throw new Error(`${path}: expected ${w * h * 4} bytes of RGBA, got ${data.length}`);
  return { w, h, data };
}

function magick(args: string[], maxBuffer = 1024 * 1024): Buffer {
  try {
    return execFileSync('magick', args, { maxBuffer, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT')
      throw new Error('ImageMagick (the "magick" command) is needed to read the sprite sheets', { cause: err });
    throw err;
  }
}

export interface Cell {
  rgba: Uint8Array;
  w: number;
  h: number;
}

/** One sheet cell's RGBA pixels. */
export function cell(img: Image, sheet: SheetData, i: number): Cell {
  const w = Math.floor(img.w / sheet.cols);
  const h = Math.floor(img.h / sheet.rows);
  const x0 = (i % sheet.cols) * w;
  const y0 = Math.floor(i / sheet.cols) * h;
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((y0 + y) * img.w + x0) * 4;
    rgba.set(img.data.subarray(from, from + w * 4), y * w * 4);
  }
  return { rgba, w, h };
}

/** How much of the cell's height above the feet line the figure fills (the loader's figureFraction). */
export function figureFraction(c: Cell, feet: number): number | null {
  const h = Math.round(c.h - feet);
  for (let y = 0; y < h; y++) for (let x = 0; x < c.w; x++) if (c.rgba[(y * c.w + x) * 4 + 3] > 40) return (h - y) / h;
  return null;
}

/** A sheet entry's frames as a list. */
export function framesOf(sheet: SheetData, name: string): number[] {
  const f = sheet.frames[name as keyof SheetData['frames']];
  return f === undefined ? [] : Array.isArray(f) ? f : [f];
}

/** fighter.json as written (only the parts the tools touch are typed). */
export interface RawFighter {
  height?: number;
  width?: number;
  attacks?: Record<string, Record<string, unknown>>;
  rising?: Record<string, unknown>;
  rush?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface LoadedTeacher {
  id: string;
  /** fighter.json as written */
  raw: RawFighter;
  text: string;
  /** as the fight uses it */
  def: FighterData;
  sheet: SheetData | null;
  image: Image | null;
}

/** The teachers listed in public/fighters/index.json. */
export function teacherIds(): string[] {
  return JSON.parse(readFileSync('public/fighters/index.json', 'utf8')) as string[];
}

/** A teacher built the way the game's loader builds them. `withImage: false` skips the sheet (faster; size guessed). */
export function loadTeacher(id: string, withImage = true): LoadedTeacher {
  const dir = `public/fighters/${id}/`;
  const text = readFileSync(dir + 'fighter.json', 'utf8');
  const raw = JSON.parse(text) as RawFighter;
  const def = fighterDefaults(raw);
  const sheet = def.sheet ? withDefaults(def.sheet, DEFAULT_SHEET) : null;
  const image = sheet && withImage ? readImage(dir + SHEET_FILE) : null;
  if (def.build && raw.width === undefined) def.width = BUILD_WIDTH[def.build];
  if (def.heightCm) {
    const idle = sheet ? (framesOf(sheet, 'idle')[0] ?? 0) : 0;
    const figure = (sheet && image && figureFraction(cell(image, sheet, idle), sheet.feet)) || 0.85;
    const size = sizeFromHeight(def.heightCm, figure);
    def.spriteHeight = size.spriteHeight;
    if (raw.height === undefined) def.height = size.height;
  }
  fitAttacksToBody(def);
  scaleFighter(def, FIGHTER_SCALE);
  return { id, raw, text, def, sheet, image };
}
