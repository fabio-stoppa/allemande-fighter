// The teachers as the game builds them, for the Node tools (balance, measure-hitboxes): the same
// steps as src/content/loader.ts (fighterDefaults → size from heightCm and the idle drawing → boxes
// fitted to the body → FIGHTER_SCALE), with the sheet read by a small PNG decoder instead of a canvas.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import {
  BUILD_WIDTH,
  DEFAULT_SHEET,
  FIGHTER_SCALE,
  fighterDefaults,
  fitAttacksToBody,
  scaleFighter,
  sizeFromHeight,
  withDefaults,
} from '../../src/core/config.ts';
import type { FighterData, SheetData } from '../../src/core/types.ts';

export interface Image {
  w: number;
  h: number;
  data: Uint8Array;
}

/** An 8-bit RGBA, non-interlaced PNG (what the sheets are). */
export function readPng(path: string): Image {
  const buf = readFileSync(path);
  let pos = 8;
  let w = 0;
  let h = 0;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      w = body.readUInt32BE(0);
      h = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error(`${path}: only 8-bit RGBA, non-interlaced`);
    } else if (type === 'IDAT') idat.push(body);
    pos += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * 4;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? data[out + x - 4] : 0;
      const b = y > 0 ? data[out - stride + x] : 0;
      const c = x >= 4 && y > 0 ? data[out - stride + x - 4] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      data[out + x] = v & 255;
    }
  }
  return { w, h, data };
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
  const image = sheet && withImage ? readPng(dir + 'sheet.png') : null;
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
