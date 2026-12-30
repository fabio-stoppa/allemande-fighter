// The bonus stage's car: which drawing of public/bonus/car.webp shows each damage stage, and drawing it.
import type { Picture } from '../content/loader.ts';
import { bakeShadow, litImage, SHADOW_SKEW, SHADOW_SQUASH, SHADOW_STRENGTH, type Rim } from './render.ts';
import { view } from './view.ts';

/** The sheet's grid (tools/car_sheet.py), the art pixels in a cell and where the front wheel touches the floor. */
const COLS = 4;
const ROWS = 3;
const CELL = { w: 256, h: 186, floor: 163 };
/** The wreck's heap is drawn higher in its cell: the art row that sits on the floor, and the one its shadow is laid back from. */
const HEAP_FLOOR = 149;
const HEAP_SHADOW = 132;
/** game pixels per art pixel */
const SCALE = 0.846;

/** Drawings of the car, from new (0 = Frame_1) to wreck: one per damage stage. */
export const CAR_STAGES = 10;
const isWreck = (stage: number) => stage === CAR_STAGES - 1;

/** The car's portrait: the square of public/bonus/art.webp it shows (the front, clear of the frame's slant), and the color behind it. */
export const CAR_FACE = { x: -200, y: 223, size: 1340 };
export const CAR_COLOR = '#0e7490';

export interface CarLook {
  /** the stage's light where the car is (without it, drawn as it is) */
  light?: string;
  rim?: Rim;
  /** just hit (or about to blow): brighter, 0 to 1 */
  flash?: number;
}

/** The car's floor shadow: its canvas, and where the car's middle and the front wheel's floor sit inside it. */
const SHADOW = { w: 300, h: 60, x: 130, y: 48 };
/** The floor under the car, between its wheels (art pixels): dark too, or light would show under the body. */
const UNDER = [
  [27, 142],
  [66, 162],
  [90, 163],
  [198, 159],
  [226, 158],
  [226, 130],
  [40, 130],
] as const;
/** The art column of the front wheel nearest to us, and the line the wheels stand on to each side of it. */
const FRONT_WHEEL = 77;
const SIDES = [
  { from: 0, to: FRONT_WHEEL, slope: 0.45 },
  { from: FRONT_WHEEL, to: CELL.w, slope: -0.035 },
] as const;
/** The wreck lies flat. */
const HEAP = [{ from: 0, to: CELL.w, slope: 0 }] as const;
const shadows = new WeakMap<Picture, HTMLCanvasElement[]>();

/** The car's shadow, like the fighters' (`drawFighterShadow`): its own drawing laid down backward. Same `x` and `y` as `drawCar`. */
export function drawCarShadow(ctx: CanvasRenderingContext2D, img: Picture, stage: number, x: number, y: number): void {
  let baked = shadows.get(img);
  if (!baked) shadows.set(img, (baked = []));
  // built once per damage stage
  baked[stage] ??= bakeShadow(SHADOW.w, SHADOW.h, s => {
    const cw = img.width / COLS;
    const ch = img.height / ROWS;
    s.translate(SHADOW.x, SHADOW.y);
    s.scale(SCALE, SCALE);
    // the wreck is a heap on the floor: nothing to see under it
    if (!isWreck(stage)) {
      s.beginPath();
      for (const [px, py] of UNDER) s.lineTo(px - CELL.w / 2, py - CELL.floor);
      s.fill();
    }
    const ground = isWreck(stage) ? HEAP_SHADOW : CELL.floor;
    if (isWreck(stage)) s.translate(0, HEAP_SHADOW - HEAP_FLOOR);
    s.imageSmoothingQuality = 'high';
    const kx = cw / CELL.w;
    const top = Math.floor(stage / COLS) * ch;
    for (const { from, to, slope } of isWreck(stage) ? HEAP : SIDES) {
      // each column is laid back from its own point on the wheels' line, `slope` art pixels lower per pixel to the right
      const lean = SHADOW_SKEW * SHADOW_SQUASH;
      const x0 = FRONT_WHEEL - CELL.w / 2;
      const rise = slope * (1 - SHADOW_SQUASH);
      s.save();
      s.transform(1 + lean * slope, rise, -lean, SHADOW_SQUASH, -lean * slope * x0, -rise * x0);
      const w = to - from;
      s.drawImage(img, ((stage % COLS) * CELL.w + from) * kx, top, w * kx, ch, from - CELL.w / 2, -ground, w, CELL.h);
      s.restore();
    }
  });
  ctx.save();
  ctx.globalAlpha *= SHADOW_STRENGTH;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(baked[stage], Math.round(x) - SHADOW.x, Math.round(y) - SHADOW.y);
  ctx.restore();
}

/** Draws the car with its middle at `x` and the front wheel on `y`. */
export function drawCar(
  ctx: CanvasRenderingContext2D,
  img: Picture,
  stage: number,
  x: number,
  y: number,
  o: CarLook = {},
): void {
  const cw = img.width / COLS;
  const ch = img.height / ROWS;
  const crop = { x: (stage % COLS) * cw, y: Math.floor(stage / COLS) * ch, w: cw, h: ch };
  const w = CELL.w * SCALE;
  const h = CELL.h * SCALE;
  const left = Math.round(x) - w / 2;
  const top = Math.round(y) - (isWreck(stage) ? HEAP_FLOOR : CELL.floor) * SCALE;
  // lit once per light and stage, at the size it shows on screen
  const lit = o.light
    ? litImage(img, crop, Math.round(w * view.scale), Math.round(h * view.scale), o.light, o.rim, view.scale)
    : null;
  const paint = () =>
    lit ? ctx.drawImage(lit, left, top, w, h) : ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, left, top, w, h);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  paint();
  if (o.flash) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.5 * o.flash;
    paint();
  }
  ctx.restore();
}

/** A piece cut out of one of the drawings, thrown when the car blows up. */
export interface CarPiece {
  name: string;
  /** which drawing (0 = Frame_1), and the outline to cut, in its art pixels */
  cell: number;
  outline: readonly (readonly [number, number])[];
  /** where it flies off from (from the car's middle and the floor), how fast, and its spin per frame */
  from: { x: number; y: number };
  vx: number;
  vy: number;
  spin: number;
  /** its middle's height once it lies on the floor */
  rest: number;
  /** taller than wide: lies down on its side */
  tall?: boolean;
}

export const CAR_PIECES: readonly CarPiece[] = [
  {
    name: 'hood',
    cell: 7,
    outline: [
      [78, 69],
      [100, 67],
      [150, 66],
      [190, 68],
      [212, 80],
      [202, 92],
      [196, 99],
      [160, 99],
      [140, 101],
      [121, 100],
      [116, 92],
      [96, 87],
    ],
    from: { x: 21, y: 85 },
    vx: 1.6,
    vy: 11.5,
    spin: 0.21,
    rest: 7,
  },
  {
    name: 'bumper',
    cell: 7,
    outline: [
      [82, 104],
      [100, 109],
      [140, 112],
      [148, 120],
      [142, 130],
      [150, 140],
      [140, 147],
      [92, 146],
      [87, 130],
    ],
    from: { x: -32, y: 36 },
    vx: -4.6,
    vy: 7.5,
    spin: -0.26,
    rest: 8,
  },
  {
    name: 'door',
    cell: 4,
    outline: [
      [37, 60],
      [62, 50],
      [66, 62],
      [66, 112],
      [44, 104],
      [37, 96],
    ],
    from: { x: -74, y: 64 },
    vx: -2.6,
    vy: 10,
    spin: -0.17,
    rest: 8,
    tall: true,
  },
  {
    name: 'wheel',
    cell: 7,
    outline: [
      [63, 112],
      [70, 107],
      [78, 109],
      [85, 120],
      [88, 140],
      [86, 160],
      [80, 162],
      [68, 162],
      [62, 150],
      [61, 128],
    ],
    from: { x: -47, y: 17 },
    vx: 7.5,
    vy: 8.5,
    spin: 0.34,
    rest: 11,
    tall: true,
  },
  {
    name: 'rack',
    cell: 0,
    outline: [
      [58, 16],
      [160, 16],
      [160, 26],
      [146, 26],
      [138, 22],
      [80, 22],
      [70, 26],
      [58, 26],
    ],
    from: { x: -10, y: 118 },
    vx: 3.4,
    vy: 9,
    spin: -0.3,
    rest: 4,
  },
  {
    name: 'lamp',
    cell: 4,
    outline: [
      [86, 94],
      [104, 93],
      [118, 102],
      [118, 108],
      [98, 109],
      [88, 107],
    ],
    from: { x: 64, y: 53 },
    vx: 5.6,
    vy: 6.5,
    spin: 0.4,
    rest: 6,
  },
  {
    name: 'plate',
    cell: 0,
    outline: [
      [141, 116],
      [185, 116],
      [185, 130],
      [141, 130],
    ],
    from: { x: 27, y: 36 },
    vx: 0,
    vy: 0,
    spin: 0,
    rest: 0,
  },
];

const pieces = new Map<string, HTMLCanvasElement>();
/** The piece cut out of the sheet (once), and its size in game pixels. */
export function carPiece(img: Picture, p: CarPiece): { image: HTMLCanvasElement; w: number; h: number } {
  const xs = p.outline.map(([x]) => x);
  const ys = p.outline.map(([, y]) => y);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  let image = pieces.get(p.name);
  if (!image) {
    const up = img.width / COLS / CELL.w;
    image = document.createElement('canvas');
    image.width = w * up;
    image.height = h * up;
    const g = image.getContext('2d')!;
    g.scale(up, up);
    g.translate(-x, -y);
    g.beginPath();
    for (const [px, py] of p.outline) g.lineTo(px, py);
    g.clip();
    g.imageSmoothingEnabled = false;
    const col = p.cell % COLS;
    const row = Math.floor(p.cell / COLS);
    g.drawImage(img, -col * CELL.w, -row * CELL.h, COLS * CELL.w, ROWS * CELL.h);
    pieces.set(p.name, image);
  }
  return { image, w: w * SCALE, h: h * SCALE };
}
