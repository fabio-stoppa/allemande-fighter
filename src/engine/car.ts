// The bonus stage's car: which drawing of public/bonus/car.webp shows each damage stage, and drawing it.
import type { Picture } from '../content/loader.ts';
import { litImage, type Rim } from './render.ts';
import { view } from './view.ts';

/** The sheet's grid (tools/car_sheet.py), the art pixels in a cell and where the front wheel touches the floor. */
const COLS = 4;
const ROWS = 3;
const CELL = { w: 256, h: 186, floor: 163 };
/** game pixels per art pixel */
const SCALE = 0.8;

/**
 * The drawings (0 = Frame_1) from new to wreck. Frame_3 is left out: its bumper hangs off, and in Frame_4 it's
 * back in place, so the car would mend itself halfway.
 */
const ORDER = [0, 1, 3, 4, 5, 6, 7, 8, 9] as const;
export const CAR_STAGES = ORDER.length;

/** The stages on fire, and where the flames are (from the car's middle and the floor). */
const FIRE = { x: 40, y: 58 };
export const fireAt = (stage: number): { x: number; y: number } | null =>
  ORDER[stage] === 5 || ORDER[stage] === 8 ? FIRE : null;

/** The car's portrait: the square of public/bonus/art.webp it shows (the front, clear of the frame's slant), and the color behind it. */
export const CAR_FACE = { x: -170, y: 150, size: 1120 };
export const CAR_COLOR = '#0e7490';

export interface CarLook {
  /** the stage's light where the car is (without it, drawn as it is) */
  light?: string;
  rim?: Rim;
  /** just hit (or about to blow): brighter, 0 to 1 */
  flash?: number;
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
  const cell = ORDER[stage];
  const cw = img.width / COLS;
  const ch = img.height / ROWS;
  const crop = { x: (cell % COLS) * cw, y: Math.floor(cell / COLS) * ch, w: cw, h: ch };
  const w = CELL.w * SCALE;
  const h = CELL.h * SCALE;
  const left = Math.round(x) - w / 2;
  const top = Math.round(y) - CELL.floor * SCALE;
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
    cell: 5,
    outline: [
      [78, 66],
      [98, 48],
      [160, 50],
      [216, 46],
      [210, 62],
      [190, 68],
      [130, 80],
      [118, 68],
      [94, 72],
    ],
    from: { x: 20, y: 80 },
    vx: 1.6,
    vy: 11.5,
    spin: 0.21,
    rest: 6,
  },
  {
    name: 'bumper',
    cell: 2,
    outline: [
      [76, 131],
      [108, 131],
      [138, 126],
      [148, 132],
      [140, 140],
      [148, 152],
      [136, 161],
      [100, 170],
      [84, 162],
    ],
    from: { x: -30, y: 34 },
    vx: -4.6,
    vy: 7.5,
    spin: -0.26,
    rest: 7,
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
    from: { x: -70, y: 60 },
    vx: -2.6,
    vy: 10,
    spin: -0.17,
    rest: 7,
    tall: true,
  },
  {
    name: 'wheel',
    cell: 9,
    outline: [
      [62, 113],
      [72, 113],
      [85, 120],
      [86, 140],
      [80, 146],
      [66, 146],
      [60, 130],
    ],
    from: { x: -44, y: 16 },
    vx: 7.5,
    vy: 8.5,
    spin: 0.34,
    rest: 13,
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
    from: { x: -10, y: 112 },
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
    from: { x: 60, y: 50 },
    vx: 5.6,
    vy: 6.5,
    spin: 0.4,
    rest: 5,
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
    from: { x: 26, y: 34 },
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
