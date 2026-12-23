// Web worker: makes the mirror match's second color off the main thread (palette.ts sends the
// images, as files or decoded, and gets them back recolored). A big sheet takes a second or more.
// It also makes the recolored sheet's shrunk copies (sheets.ts): on the main thread each resize of
// a big sheet still took ~40-50 ms.
import { recolorCanvas } from './recolor.ts';

export interface RecolorJob {
  source: Blob | ImageBitmap;
  /** shrunk copies to make of the recolored image, w×h each */
  copies: { w: number; h: number }[];
}
export interface RecolorRequest {
  id: number;
  jobs: RecolorJob[];
}
export interface RecolorDone {
  image: ImageBitmap;
  copies: ImageBitmap[];
}
export type RecolorReply = { id: number; done: RecolorDone[] } | { id: number; error: string };

addEventListener('message', (e: MessageEvent<RecolorRequest>) => {
  const { id, jobs } = e.data;
  Promise.all(jobs.map(recolorOne)).then(
    done => {
      const transfer = done.flatMap(d => [d.image, ...d.copies]);
      postMessage({ id, done } satisfies RecolorReply, { transfer });
    },
    (err: unknown) => postMessage({ id, error: String(err) } satisfies RecolorReply),
  );
});

async function recolorOne({ source, copies }: RecolorJob): Promise<RecolorDone> {
  const img = source instanceof Blob ? await createImageBitmap(source) : source;
  const c = new OffscreenCanvas(img.width, img.height);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  img.close();
  recolorCanvas(g, c.width, c.height);
  const image = c.transferToImageBitmap();
  const made = await Promise.all(
    copies.map(({ w, h }) => createImageBitmap(image, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' })),
  );
  return { image, copies: made };
}
