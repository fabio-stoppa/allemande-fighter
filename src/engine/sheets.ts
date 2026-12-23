// The teachers' sprite sheets at the sizes the screen shows them. The sheets are drawn big (cells of
// ~1000×700) but shown at a fraction of that, so the fight draws from copies shrunk to a multiple of
// 1/8 of the sheet's size. The sheets stay decoded (ImageBitmap): drawing from an <img> made the
// browser decode the whole sheet again (8192×5824, ~150-250 ms) in the middle of a fight. The
// loader makes the copies a fight needs (prepareSheet; the recolor worker makes the second
// color's); a size nobody made yet (window resized mid-fight) is drawn from a bigger copy while
// it's made in the background, so drawing never waits for one.
import { VICTORY_ZOOM } from '../core/config.ts';
import { view } from './view.ts';

/** anything a sheet can be drawn from: the sheet itself, a copy, the recolored canvas of a mirror match */
export type SheetImage = CanvasImageSource & { width: number; height: number };

/** copies are made at multiples of 1/STEPS of the sheet's size */
const STEPS = 8;
/** most copies kept per sheet besides the shadow copy (fight, victory zoom, a resize); least recently used go first */
const COPIES_MAX = 3;

interface Copies {
  /** finished copies by r, least recently used first */
  ready: Map<number, SheetImage>;
  /** copies being made */
  making: Map<number, Promise<void>>;
  /** the copy the floor shadows are cut from (kept apart: never pushed out by the others) */
  shadow?: { r: number; img: SheetImage };
  shadowMaking?: Promise<void>;
}
const copies = new WeakMap<object, Copies>();
/** each sheet's file, so its copies are decoded from it (off the main thread) */
const files = new WeakMap<object, Blob>();

/** The file a sheet was loaded from (decoded again elsewhere, e.g. by the recolor worker), if it was. */
export function sheetFile(img: object): Blob | undefined {
  return files.get(img);
}

function copiesOf(img: SheetImage): Copies {
  let c = copies.get(img);
  if (!c) copies.set(img, (c = { ready: new Map(), making: new Map() }));
  return c;
}

/** The size of copy to draw from when one sheet pixel covers `s` canvas pixels: the next 1/8 step (1 = the sheet itself). */
export function sheetStep(s: number): number {
  return Math.min(1, Math.ceil(s * STEPS) / STEPS);
}

/** The shadow copy's size: about one sheet pixel per game pixel at the fighter's height (never less). */
function shadowStep(img: SheetImage, rows: number, spriteHeight: number): number {
  return sheetStep(spriteHeight / (img.height / rows));
}

/** Loads a sheet file as a decoded image, kept decoded (an <img> the browser may drop and decode again). */
export async function loadSheet(src: string): Promise<ImageBitmap | null> {
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const file = await res.blob();
    const img = await createImageBitmap(file);
    files.set(img, file);
    return img;
  } catch {
    return null;
  }
}

/** A copy to make: r of the sheet's size, w×h pixels (each cell in a whole-pixel slot); `shadow`: the floor shadows' one. */
export interface CopySize {
  r: number;
  w: number;
  h: number;
  shadow: boolean;
}

function copySize(img: SheetImage, cols: number, rows: number, r: number, shadow = false): CopySize {
  const w = Math.max(1, Math.round((img.width / cols) * r)) * cols;
  const h = Math.max(1, Math.round((img.height / rows) * r)) * rows;
  return { r, w, h, shadow };
}

/**
 * The copies a fight draws `img` from at the current screen size: the fighters as they stand, the
 * victory zoom (it covers the hit zooms in between) and the floor shadows. Sizes of 1 need none.
 */
export function fightCopySizes(
  img: SheetImage,
  sheet: { cols: number; rows: number },
  spriteHeight: number,
): CopySize[] {
  const k = (view.scale * spriteHeight) / (img.height / sheet.rows);
  const sizes = [...new Set([sheetStep(k), sheetStep(k * VICTORY_ZOOM)])]
    .filter(r => r < 1)
    .map(r => copySize(img, sheet.cols, sheet.rows, r));
  const shadow = shadowStep(img, sheet.rows, spriteHeight);
  if (shadow < 1) sizes.push(copySize(img, sheet.cols, sheet.rows, shadow, true));
  return sizes;
}

/** Makes now the copies a fight draws `img` from (fightCopySizes). */
export async function prepareSheet(
  img: SheetImage,
  sheet: { cols: number; rows: number },
  spriteHeight: number,
): Promise<void> {
  await Promise.all(
    fightCopySizes(img, sheet, spriteHeight).map(size =>
      size.shadow
        ? prepareShadowCopy(img, sheet.cols, sheet.rows, spriteHeight)
        : prepareCopy(img, sheet.cols, sheet.rows, size.r),
    ),
  );
}

/**
 * Takes copies of `img` made elsewhere (the recolor worker makes the second color's), as if made
 * here; one of the wrong size (a browser that ignored the resize) is left out and made when needed.
 */
export function adoptCopies(img: SheetImage, sizes: CopySize[], made: SheetImage[]): void {
  const c = copiesOf(img);
  sizes.forEach((size, i) => {
    const copy = made[i];
    if (copy?.width !== size.w || copy.height !== size.h) return;
    if (size.shadow) c.shadow = { r: size.r, img: copy };
    else keepCopy(c, size.r, copy);
  });
}

function keepCopy(c: Copies, r: number, copy: SheetImage): void {
  if (c.ready.size >= COPIES_MAX) c.ready.delete(c.ready.keys().next().value!);
  c.ready.set(r, copy);
}

/** Makes the copy at r unless it's there or on its way; resolves when it's ready. */
function prepareCopy(img: SheetImage, cols: number, rows: number, r: number): Promise<void> {
  const c = copiesOf(img);
  if (r >= 1 || c.ready.has(r)) return Promise.resolve();
  let making = c.making.get(r);
  if (!making) {
    making = makeCopy(img, cols, rows, copySize(img, cols, rows, r)).then(copy => {
      c.making.delete(r);
      keepCopy(c, r, copy);
    });
    c.making.set(r, making);
  }
  return making;
}

function prepareShadowCopy(img: SheetImage, cols: number, rows: number, spriteHeight: number): Promise<void> {
  const c = copiesOf(img);
  const r = shadowStep(img, rows, spriteHeight);
  if (r >= 1 || c.shadow?.r === r) return Promise.resolve();
  c.shadowMaking ??= makeCopy(img, cols, rows, copySize(img, cols, rows, r, true)).then(copy => {
    c.shadow = { r, img: copy };
    c.shadowMaking = undefined;
  });
  return c.shadowMaking;
}

/**
 * What to draw the sheet from at r of its size: the copy at r; if it isn't made yet, the smallest
 * bigger copy (or the sheet itself) while the one at r is made in the background. Never waits.
 */
export function sheetCopy(img: SheetImage, cols: number, rows: number, r: number): SheetImage {
  if (r >= 1) return img;
  const c = copiesOf(img);
  const exact = c.ready.get(r);
  let use: [number, SheetImage] | undefined = exact && [r, exact];
  // a bigger copy is just as sharp: no need to make another (the victory zoom covers the steps up to it)
  if (!use) for (const entry of c.ready) if (entry[0] > r && (!use || entry[0] < use[0])) use = entry;
  if (!use) {
    void prepareCopy(img, cols, rows, r);
    return img;
  }
  c.ready.delete(use[0]); // move to the end: most recently used
  c.ready.set(use[0], use[1]);
  return use[1];
}

/** The copy the floor shadows are cut from; the sheet itself until it's made (in the background). */
export function shadowCopy(img: SheetImage, cols: number, rows: number, spriteHeight: number): SheetImage {
  const c = copiesOf(img);
  const r = shadowStep(img, rows, spriteHeight);
  if (c.shadow?.r === r) return c.shadow.img;
  void prepareShadowCopy(img, cols, rows, spriteHeight);
  return img;
}

/**
 * The sheet at r of its size, each cell in its own slot (cells cut at exact multiples of the shrunk
 * cell size, so no cell bleeds into the next), with createImageBitmap: from the sheet's file it
 * decodes off the main thread (no ~150 ms decode of the whole sheet), though the resize still takes
 * ~40-50 ms there. Without createImageBitmap's resize, shrunk on a canvas.
 */
async function makeCopy(img: SheetImage, cols: number, rows: number, { w, h }: CopySize): Promise<SheetImage> {
  try {
    const copy = await createImageBitmap(files.get(img) ?? img, {
      resizeWidth: w,
      resizeHeight: h,
      resizeQuality: 'high',
    });
    // a browser that ignores the resize options hands back the full size
    if (copy.width === w && copy.height === h) return copy;
    copy.close();
  } catch {
    // no createImageBitmap for this source: the canvas way below
  }
  return shrinkOnCanvas(img, cols, rows, w / cols, h / rows);
}

/** The sheet with cells of scw×sch, halving first for a clean downscale (on the main thread). */
function shrinkOnCanvas(img: SheetImage, cols: number, rows: number, scw: number, sch: number): HTMLCanvasElement {
  const cw = img.width / cols;
  const ch = img.height / rows;
  let src: CanvasImageSource = img;
  let w = img.width;
  let h = img.height;
  while (w / 2 >= scw * cols && h / 2 >= sch * rows) {
    const half = document.createElement('canvas');
    half.width = Math.round(w / 2);
    half.height = Math.round(h / 2);
    const g = half.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, w, h, 0, 0, half.width, half.height);
    src = half;
    w = half.width;
    h = half.height;
  }
  const out = document.createElement('canvas');
  out.width = scw * cols;
  out.height = sch * rows;
  const g = out.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  const kx = w / img.width;
  const ky = h / img.height;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      g.drawImage(src, i * cw * kx, j * ch * ky, cw * kx, ch * ky, i * scw, j * sch, scw, sch);
    }
  }
  return out;
}
