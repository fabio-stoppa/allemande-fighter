// The teachers' sprite sheets at the sizes the screen shows them. The sheets are drawn big (cells of
// ~1000×700) but shown at a fraction of that, so the fight draws from copies shrunk to a multiple of
// 1/8 of the sheet's size. The sheets stay decoded (ImageBitmap): drawing from an <img> made the
// browser decode the whole sheet again (8192×5824, ~150-250 ms) in the middle of a fight. The
// loader makes the copies a fight needs (prepareSheet; the recolor worker makes the second
// color's); a size nobody made yet (window resized mid-fight) is drawn from a bigger copy while
// it's made in the background, so drawing never waits for one.
// Each copy is then cut into one small image per cell: drawing a cell out of a whole sheet makes the
// browser send all of it (120-230 MB) to the graphics card, again and again as the poses change
// (20-50 ms each time, at 4K).
import { VICTORY_ZOOM } from '../core/config.ts';
import { view } from './view.ts';

/** anything a sheet can be drawn from: the sheet itself, a copy, the recolored canvas of a mirror match */
export type SheetImage = CanvasImageSource & { width: number; height: number };

/** copies are made at multiples of 1/STEPS of the sheet's size */
const STEPS = 8;
/** most copies kept per sheet besides the shadow copy (fight, victory zoom, a resize); least recently used go first */
const COPIES_MAX = 3;

/** A sheet at some size: whole, or cut into its cells (row by row). `width` × `height` is always the whole's. */
interface Copy {
  width: number;
  height: number;
  whole?: SheetImage;
  cells?: ImageBitmap[];
}

interface Copies {
  /** finished copies by r, least recently used first */
  ready: Map<number, Copy>;
  /** copies being made */
  making: Map<number, Promise<void>>;
  /** the copy the floor shadows are cut from (kept apart: never pushed out by the others) */
  shadow?: { r: number; img: SheetImage };
  shadowMaking?: Promise<void>;
  /** the sheet itself cut into cells (r = 1), when the fight draws from it as it is */
  full?: Copy;
  fullMaking?: Promise<void>;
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

/**
 * The size of copy to draw from when one sheet pixel covers `s` canvas pixels: the next 1/8 step (1 = the
 * sheet itself). A hair over a step (rounding errors) still counts as that step.
 */
export function sheetStep(s: number): number {
  return Math.min(1, Math.ceil(s * STEPS - 1e-6) / STEPS);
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
 * victory zoom and the floor shadows. Sizes of 1 need none. The hit zooms use the standing size (view.hitZoom).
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
  const making = fightCopySizes(img, sheet, spriteHeight).map(size =>
    size.shadow
      ? prepareShadowCopy(img, sheet.cols, sheet.rows, spriteHeight)
      : prepareCopy(img, sheet.cols, sheet.rows, size.r),
  );
  // a big screen shows the fighters from the sheet itself
  const standing = sheetStep((view.scale * spriteHeight) / (img.height / sheet.rows));
  if (standing >= 1) making.push(prepareFull(img, sheet.cols, sheet.rows));
  await Promise.all(making);
}

/**
 * Takes copies of `img` made elsewhere (the recolor worker makes the second color's), as if made
 * here (drawn whole until they're cut); one of the wrong size (a browser that ignored the resize) is left out and made when needed.
 */
export function adoptCopies(
  img: SheetImage,
  sheet: { cols: number; rows: number },
  sizes: CopySize[],
  made: SheetImage[],
): void {
  const c = copiesOf(img);
  sizes.forEach((size, i) => {
    const copy = made[i];
    if (copy?.width !== size.w || copy.height !== size.h) return;
    if (size.shadow) c.shadow = { r: size.r, img: copy };
    else {
      keepCopy(c, size.r, asCopy(copy));
      void cut(copy, sheet.cols, sheet.rows).then(done => c.ready.has(size.r) && c.ready.set(size.r, done));
    }
  });
}

const asCopy = (img: SheetImage): Copy => ({ width: img.width, height: img.height, whole: img });

/**
 * A sheet cut into one image per cell; whole, if its cells aren't whole pixels or the browser can't.
 * One cell after the other, so a fight already running isn't held up by all of them at once.
 */
async function cut(img: SheetImage, cols: number, rows: number, keep = false): Promise<Copy> {
  const { width, height } = img;
  const w = width / cols;
  const h = height / rows;
  if (!Number.isInteger(w) || !Number.isInteger(h)) return asCopy(img);
  const cells: ImageBitmap[] = [];
  try {
    for (let i = 0; i < cols * rows; i++) {
      cells.push(await createImageBitmap(img, (i % cols) * w, Math.floor(i / cols) * h, w, h));
    }
  } catch {
    return asCopy(img);
  }
  // the pixels are all in the cells now
  if (!keep && img instanceof ImageBitmap) img.close();
  return { width, height, cells };
}

/** Sheets smaller than this many pixels (the half-size ones) are drawn whole at r = 1: not worth keeping them twice. */
const CUT_FULL_FROM = 2e7;

/** Cuts the sheet itself, for a screen big enough to draw from it (the sheet stays, for everything else). */
function prepareFull(img: SheetImage, cols: number, rows: number): Promise<void> {
  const c = copiesOf(img);
  if (c.full || img.width * img.height < CUT_FULL_FROM) return Promise.resolve();
  c.fullMaking ??= cut(img, cols, rows, true).then(copy => {
    c.full = copy;
    c.fullMaking = undefined;
  });
  return c.fullMaking;
}

function keepCopy(c: Copies, r: number, copy: Copy): void {
  if (c.ready.size >= COPIES_MAX) c.ready.delete(c.ready.keys().next().value!);
  c.ready.set(r, copy);
}

/** Makes the copy at r unless it's there or on its way; resolves when it's ready. */
function prepareCopy(img: SheetImage, cols: number, rows: number, r: number): Promise<void> {
  const c = copiesOf(img);
  if (r >= 1 || c.ready.has(r)) return Promise.resolve();
  let making = c.making.get(r);
  if (!making) {
    making = makeCopy(img, cols, rows, copySize(img, cols, rows, r))
      .then(copy => cut(copy, cols, rows))
      .then(copy => {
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

/** Where to read one cell from: an image, the cell's corner in it, and the size of the whole sheet it comes from. */
export interface CellSource {
  img: CanvasImageSource;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * What to draw cell `frame` from at r of the sheet's size: the copy at r; if it isn't made yet, the
 * smallest bigger copy (or the sheet itself) while the one at r is made in the background. Never waits.
 */
export function sheetCell(img: SheetImage, cols: number, rows: number, frame: number, r: number): CellSource {
  const { width, height, whole, cells } = pickCopy(img, cols, rows, r);
  if (cells) return { img: cells[frame], x: 0, y: 0, width, height };
  const x = (frame % cols) * (width / cols);
  const y = Math.floor(frame / cols) * (height / rows);
  return { img: whole ?? img, x, y, width, height };
}

function pickCopy(img: SheetImage, cols: number, rows: number, r: number): Copy {
  const c = copiesOf(img);
  if (r >= 1) return c.full ?? asCopy(img);
  const exact = c.ready.get(r);
  let use: [number, Copy] | undefined = exact && [r, exact];
  // a bigger copy is just as sharp: no need to make another (the victory zoom covers the steps up to it)
  if (!use) for (const entry of c.ready) if (entry[0] > r && (!use || entry[0] < use[0])) use = entry;
  if (!use) {
    void prepareCopy(img, cols, rows, r);
    return c.full ?? asCopy(img);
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
