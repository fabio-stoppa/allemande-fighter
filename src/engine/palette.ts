// Second color for a mirror match: when both sides pick the same teacher, player 2 gets copies of
// every image (sheet, loose poses, art, portrait) with the hues turned, skin kept (recolor.ts).
// They're made in a web worker (on the main thread the big sheet froze the select screen for a
// second or more): first the art the select screen shows (a split second), then the sheet.
import type { LoadedFighter, Picture } from '../content/loader.ts';
import { recolorCanvas } from './recolor.ts';
import type { RecolorDone, RecolorJob, RecolorReply, RecolorRequest } from './recolor-worker.ts';
import { adoptCopies, fightCopySizes, sheetFile, type CopySize } from './sheets.ts';

/** each original image's recolored copy, once made */
const copies = new WeakMap<Picture, Picture>();
/** the teachers in their second color: complete, or with only the art and portraits done yet */
const alternates = new WeakMap<LoadedFighter, LoadedFighter>();
const artOnly = new WeakMap<LoadedFighter, LoadedFighter>();
const recolored = new WeakSet<LoadedFighter>();
/** teachers whose second color is being made (or couldn't be made in the worker) */
const started = new WeakSet<LoadedFighter>();

/**
 * The teacher in their second color, or null while it's being made (started on the first call,
 * in the background). An already recolored teacher comes back as is.
 */
export function altColors(f: LoadedFighter): LoadedFighter | null {
  if (recolored.has(f)) return f;
  const alt = alternates.get(f);
  if (alt) return alt;
  start(f);
  return null;
}

/**
 * The second color for the select screen: complete, or with the art and portraits recolored and
 * the sheet still being made; null for the split second before the art is done.
 */
export function altArt(f: LoadedFighter): LoadedFighter | null {
  return altColors(f) ?? artOnly.get(f) ?? null;
}

/** The second color now: whatever the worker hasn't done yet is recolored right here (on the main thread). */
export function altColorsNow(f: LoadedFighter): LoadedFighter {
  const done = altColors(f);
  if (done) return done;
  for (const p of picturesOf(f)) if (!copies.has(p)) copies.set(p, recolorHere(p));
  return keep(alternates, f);
}

function start(f: LoadedFighter): void {
  if (started.has(f)) return;
  started.add(f);
  void makeInWorker(f).catch((err: unknown) => console.warn('second color in the worker failed', err));
}

/** Every distinct image of the teacher (art and portrait may be the same one). */
function picturesOf(f: LoadedFighter): Picture[] {
  const all = [...Object.values(f.images), f.sheetImage, f.portrait?.img].filter((p): p is Picture => !!p);
  return [...new Set(all)];
}

/** Records the teacher with each image swapped for its recolored copy (where there is one yet). */
function keep(into: WeakMap<LoadedFighter, LoadedFighter>, f: LoadedFighter): LoadedFighter {
  const had = into.get(f);
  if (had) return had;
  const swap = (p: Picture): Picture => copies.get(p) ?? p;
  const images: LoadedFighter['images'] = {};
  for (const [name, img] of Object.entries(f.images) as [keyof LoadedFighter['images'], Picture][]) {
    images[name] = swap(img);
  }
  const alt: LoadedFighter = {
    ...f,
    images,
    sheetImage: f.sheetImage && swap(f.sheetImage),
    portrait: f.portrait && { ...f.portrait, img: swap(f.portrait.img) },
  };
  into.set(f, alt);
  recolored.add(alt);
  return alt;
}

/** Recolors the art and portraits first (what the select screen shows), then the sheet with its fight copies. */
async function makeInWorker(f: LoadedFighter): Promise<void> {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return;
  const sheet = f.sheetImage;
  const small = picturesOf(f).filter(p => p !== sheet);
  const done = await recolorInWorker(small.map(p => ({ picture: p, sizes: [] })));
  small.forEach((p, i) => copies.has(p) || copies.set(p, done[i].image));
  keep(artOnly, f);
  if (!sheet || !f.sheet || copies.has(sheet)) return;
  const sizes = fightCopySizes(sheet, f.sheet, f.spriteHeight);
  const [made] = await recolorInWorker([{ picture: sheet, sizes }]);
  if (copies.has(sheet)) return; // a fight couldn't wait and made it already
  copies.set(sheet, made.image);
  adoptCopies(made.image, f.sheet, sizes, made.copies);
  keep(alternates, f);
}

let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, (reply: RecolorReply) => void>();

function recolorWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./recolor-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<RecolorReply>) => {
      waiting.get(e.data.id)?.(e.data);
      waiting.delete(e.data.id);
    };
  }
  return worker;
}

/** Sends images to the worker; resolves with each one recolored (and its shrunk copies at `sizes`). */
async function recolorInWorker(items: { picture: Picture; sizes: CopySize[] }[]): Promise<RecolorDone[]> {
  if (!items.length) return [];
  const jobs: RecolorJob[] = await Promise.all(
    items.map(async ({ picture, sizes }) => ({ source: await sourceOf(picture), copies: sizes })),
  );
  const id = nextId++;
  const reply = await new Promise<RecolorReply>(resolve => {
    waiting.set(id, resolve);
    const transfer = jobs.flatMap(j => (j.source instanceof ImageBitmap ? [j.source] : []));
    recolorWorker().postMessage({ id, jobs } satisfies RecolorRequest, { transfer });
  });
  if ('error' in reply) throw new Error(reply.error);
  return reply.done;
}

/** What the worker decodes the image from: its file (decoded off the main thread) or a decoded copy. */
async function sourceOf(img: Picture): Promise<Blob | ImageBitmap> {
  const file = sheetFile(img);
  if (file) return file;
  if (img instanceof HTMLImageElement) {
    const res = await fetch(img.src);
    if (res.ok) return res.blob();
  }
  return createImageBitmap(img);
}

/** The image recolored on the main thread (slow for a big sheet: only when a fight can't wait). */
function recolorHere(img: Picture): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  recolorCanvas(g, c.width, c.height);
  return c;
}
