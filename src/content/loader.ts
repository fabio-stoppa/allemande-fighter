// Loads game.json, teachers and stages (in the browser).
import {
  ART_FILE,
  ART_SD_FILE,
  BUILD_WIDTH,
  DEFAULT_SHEET,
  FIGHTER_SCALE,
  scaleFighter,
  fighterDefaults,
  DEFAULT_STAGE,
  EXTRA_IMAGES,
  POSES,
  SHEET_FILE,
  SHEET_SD_FILE,
  sizeFromHeight,
  fitAttacksToBody,
  withDefaults,
} from '../core/config.ts';
import type { FighterData, Pose, SheetData, SoundKey, StageData } from '../core/types.ts';
import { forwardTip } from '../core/animation.ts';
import { validateFighter, validateStage } from './validate.ts';
import { loadClip, type AnnouncerClips } from '../engine/announcer.ts';
import { CAR_COLOR, CAR_FACE } from '../engine/car.ts';
import { MusicTrack } from '../engine/music.ts';
import { loadSheet, prepareSheet } from '../engine/sheets.ts';
import type { SampleBank, SampleKind } from '../engine/sfx.ts';

export type ImageName = Pose | (typeof EXTRA_IMAGES)[number];

export interface GameInfo {
  title: string;
  subtitle: string;
  pixelArt: boolean;
  /** music for the menu screens, relative to public/ */
  music: string;
  /** a quieter version of it for the fighter select, played in step with it (same length); without it, `music` goes on */
  selectMusic: string;
  /** where the menu music loops back to, in seconds: what comes before is an intro, heard once (0 = loops whole) */
  musicLoopFrom: number;
  /** looping video behind the title and options, relative to public/ (no sound), e.g. menu/background.mp4 */
  menuVideo: string;
  /** extra sections for the credits screen, before the teachers and stages (which come from the content) */
  credits: CreditSection[];
}

export interface CreditSection {
  title: string;
  names: string[];
}

/** Keeps the well-formed credits sections from game.json (a title and a list of names); drops the rest. */
function creditSections(raw: unknown): CreditSection[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((s: unknown) => {
    const { title, names } = (s ?? {}) as { title?: unknown; names?: unknown };
    if (typeof title !== 'string' || !Array.isArray(names)) return [];
    return [{ title, names: names.filter((n): n is string => typeof n === 'string') }];
  });
}

/**
 * A loaded image, a sheet decoded once and kept decoded (ImageBitmap), or a canvas made from one
 * (the second-color copies of a mirror match).
 */
export type Picture = HTMLImageElement | HTMLCanvasElement | ImageBitmap;

/** What the big art and the portraits need: a teacher has it, and so does the bonus stage's car. */
export interface Portrayed {
  images: { art?: Picture };
  portrait: { img: Picture; scale: number } | null;
  hudFace?: { x: number; y: number; size: number };
  colors: { shirt: string };
}

export interface LoadedFighter extends FighterData {
  id: string;
  images: Partial<Record<ImageName, Picture>>;
  /** sheet.webp, when fighter.json has "sheet" */
  sheetImage: Picture | null;
  /** pixels of images.art per art.webp pixel (hudFace and eyes are in art.webp pixels): 0.5 when it's art-sd.webp */
  artScale: number;
  /** the art for the small HUD portraits: art-sd.webp when there is one, always; otherwise images.art */
  portrait: { img: Picture; scale: number } | null;
  /** already-decoded takes of each sound (the paths live in `sounds`); files that didn't load are left out */
  audio: Partial<Record<SoundKey, AudioBuffer[]>>;
  /** the "select" sound (the teacher's name) already decoded, so the announcer can say it with echo */
  nameVoice: AudioBuffer | null;
  /**
   * Per sheet cell, where the limb reaching furthest forward is drawn (an attack's fist or foot),
   * in game pixels ahead of the fighter and up from the feet. Visual only (where the hit sparks
   * go): the rules never read the drawings.
   */
  tips: Record<number, LimbTip>;
  /**
   * Where the spinning rush's two frames draw the tip of the limb: in front, then behind (`ahead` is
   * negative there). null: the sheet has no such pair. Visual only (the ring goes through both).
   */
  spin: { front: LimbTip; back: LimbTip } | null;
}

/** A limb's tip, in game pixels ahead of the fighter and up from the feet. */
export interface LimbTip {
  ahead: number;
  up: number;
}

export interface LoadedStage extends StageData {
  id: string;
  background: HTMLImageElement | null;
  /** background.mp4: animated background (looping, no sound); the image is the fallback until the video loads */
  backgroundVideo: HTMLVideoElement | null;
  musicAudio: MusicTrack | null;
}

export interface Content {
  game: GameInfo;
  menuMusic: MusicTrack | null;
  menuVideo: HTMLVideoElement | null;
  fighters: LoadedFighter[];
  stages: LoadedStage[];
  /** recorded announcer lines (public/announcer/announcer.json) */
  announcer: AnnouncerClips;
  /** the bonus stage's car, one drawing per damage stage (public/bonus/car.webp; see engine/car.ts) */
  car: Picture | null;
  /** the car's big art and portrait (public/bonus/art.webp) */
  carArt: Portrayed;
  /** recorded fight sound effects (public/sfx/sfx.json) */
  sfx: SampleBank;
}

async function loadJSON(path: string): Promise<unknown> {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Não encontrei o arquivo ${path}`);
  try {
    return await res.json();
  } catch {
    throw new Error(`O arquivo ${path} tem um erro de formatação (JSON inválido)`);
  }
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadVideo(src: string): HTMLVideoElement {
  const video = document.createElement('video');
  video.src = src;
  video.muted = true; // without sound, the browser lets it autoplay
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  return video;
}

/** Like loadVideo, but waits to know whether the file exists: null if it doesn't exist or won't open. */
function probeVideo(src: string): Promise<HTMLVideoElement | null> {
  return new Promise(resolve => {
    const video = loadVideo(src);
    video.addEventListener('loadedmetadata', () => resolve(video), { once: true });
    video.addEventListener('error', () => resolve(null), { once: true });
    // browser that doesn't respond (data saver etc.): continue without the video, don't stall loading
    setTimeout(() => resolve(null), 8000);
  });
}

/** The small copy of a background video (background.mp4 → background-sd.mp4, 640 px wide). */
export const sdVideo = (src: string): string => src.replace(/\.mp4$/, '-sd.mp4');

/**
 * A background video. With `sd`, the small copy when there is one (the canvas is only 480 × 270 at
 * 16-BIT, and a phone decodes a 1080p video for nothing); otherwise, or without it, the full one.
 */
async function backgroundVideo(src: string, sd: boolean): Promise<HTMLVideoElement | null> {
  return (sd ? await probeVideo(sdVideo(src)) : null) ?? (await probeVideo(src));
}

function check(errors: string[], file: string): void {
  if (errors.length) throw new Error(`${file}:\n- ${errors.join('\n- ')}`);
}

async function loadFighter(id: string, smallArt: boolean, smallSheet: boolean): Promise<LoadedFighter> {
  const base = `fighters/${id}/`;
  const raw = await loadJSON(base + 'fighter.json');
  check(validateFighter(raw), base + 'fighter.json');
  const def = fighterDefaults(raw);
  if (def.sheet) def.sheet = withDefaults(def.sheet, DEFAULT_SHEET);
  // the half-size copy where the sprites are small anyway ("feet" is in sheet.webp pixels: halved with it)
  const sdSheet = def.sheet && smallSheet ? await loadSheet(base + SHEET_SD_FILE) : null;
  if (def.sheet && sdSheet) def.sheet = { ...def.sheet, feet: def.sheet.feet / 2 };
  const sheetImage = sdSheet ?? (def.sheet ? await loadSheet(base + SHEET_FILE) : null);
  if (def.sheet && !sheetImage) console.warn(`${base}fighter.json tem "sheet", mas ${SHEET_FILE} não foi encontrada`);

  const images: LoadedFighter['images'] = {};
  await Promise.all(
    [...POSES, ...EXTRA_IMAGES].map(async name => {
      if (name === 'art') return;
      const img = await loadImage(`${base}${name}.png`);
      if (img) images[name] = img;
    }),
  );
  // art.webp and its half-size copy: the portraits always use the small one; the big art (select
  // screen, MAX cut-in) uses it only with `smallArt`, and art.webp otherwise
  const sdArt = await loadImage(base + ART_SD_FILE);
  const fullArt = smallArt && sdArt ? null : await loadImage(base + ART_FILE);
  if (fullArt ?? sdArt) images.art = (fullArt ?? sdArt)!;
  const artScale = fullArt ? 1 : 0.5;
  const portrait = sdArt ? { img: sdArt, scale: 0.5 } : fullArt ? { img: fullArt, scale: 1 } : null;

  applySize(def, raw as Record<string, unknown>, sheetImage, images.idle ?? null);
  fitAttacksToBody(def);
  scaleFighter(def, FIGHTER_SCALE);
  const tips = def.sheet && sheetImage ? measureTips(def.sheet, sheetImage, def.spriteHeight) : {};
  const spin = def.sheet && sheetImage ? measureSpin(def.sheet, sheetImage, def.spriteHeight, tips) : null;
  // the shrunk copies a fight draws from, made now so the fight never stops to make them
  if (def.sheet && sheetImage) await prepareSheet(sheetImage, def.sheet, def.spriteHeight);

  const audio: LoadedFighter['audio'] = {};
  await Promise.all(
    (Object.entries(def.sounds) as [SoundKey, string | string[]][]).map(async ([key, files]) => {
      if (!files) return;
      const list = Array.isArray(files) ? files : [files];
      const clips = await Promise.all(
        list.map(async file => {
          const clip = await loadClip(base + file);
          if (!clip) console.warn(`${base}fighter.json: não consegui abrir ${file} (som "${key}")`);
          return clip;
        }),
      );
      audio[key] = clips.filter((c): c is AudioBuffer => c !== null);
    }),
  );
  const nameVoice = audio.select?.[0] ?? null;
  return { ...def, id, images, sheetImage, artScale, portrait, audio, nameVoice, tips, spin };
}

/** heightCm and build become spriteHeight, height and width (whatever the JSON sets directly still applies). */
function applySize(
  def: FighterData,
  raw: Record<string, unknown>,
  sheetImage: Picture | null,
  idle: Picture | null,
): void {
  if (def.build && raw.width === undefined) def.width = BUILD_WIDTH[def.build];
  if (!def.heightCm) return;
  let figure = 0.85; // no image: a reasonable guess
  if (def.sheet && sheetImage) {
    const list = def.sheet.frames.idle ?? 0;
    const frame = Array.isArray(list) ? (list[0] ?? 0) : list;
    const cw = sheetImage.width / def.sheet.cols;
    const ch = sheetImage.height / def.sheet.rows;
    const fx = (frame % def.sheet.cols) * cw;
    const fy = Math.floor(frame / def.sheet.cols) * ch;
    figure = figureFraction(sheetImage, fx, fy, cw, ch - def.sheet.feet) ?? figure;
  } else if (idle) {
    figure = figureFraction(idle, 0, 0, idle.width, idle.height) ?? figure;
  }
  const size = sizeFromHeight(def.heightCm, figure);
  def.spriteHeight = size.spriteHeight;
  if (raw.height === undefined) def.height = size.height;
}

/** Cells are measured at this fraction of their size: plenty for a spark's position, and 4x fewer pixels to read. */
const MEASURE_SCALE = 0.5;

/** Every cell's limb tip (forwardTip), in game pixels for a sheet drawn `spriteHeight` tall. Once per teacher. */
function measureTips(sheet: SheetData, img: Picture, spriteHeight: number): LoadedFighter['tips'] {
  const cells = Array.from({ length: sheet.cols * sheet.rows }, (_, i) => i);
  return cellTips(sheet, img, spriteHeight, cells);
}

/** The spinning rush's front and back tips (see LoadedFighter.spin); the back one is read off the mirrored cell. */
function measureSpin(
  sheet: SheetData,
  img: Picture,
  spriteHeight: number,
  tips: LoadedFighter['tips'],
): LoadedFighter['spin'] {
  const { rush } = sheet.frames;
  // the windup, then the limb in front and behind
  if (!Array.isArray(rush) || rush.length !== 3) return null;
  const front = tips[rush[1]];
  const back = cellTips(sheet, img, spriteHeight, [rush[2]], true)[rush[2]];
  return front && back ? { front, back: { ahead: -back.ahead, up: back.up } } : null;
}

/** The limb tips of some cells; `mirrored`: of what reaches furthest backward instead. */
function cellTips(
  sheet: SheetData,
  img: Picture,
  spriteHeight: number,
  cells: number[],
  mirrored = false,
): LoadedFighter['tips'] {
  const cw = img.width / sheet.cols;
  const ch = img.height / sheet.rows;
  const w = Math.max(1, Math.round(cw * MEASURE_SCALE));
  const h = Math.max(1, Math.round(ch * MEASURE_SCALE));
  const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  g.canvas.width = w;
  g.canvas.height = h;
  const k = spriteHeight / h;
  const feet = sheet.feet * MEASURE_SCALE;
  const tips: LoadedFighter['tips'] = {};
  if (mirrored) g.setTransform(-1, 0, 0, 1, w, 0);
  for (const i of cells) {
    g.clearRect(0, 0, w, h);
    g.drawImage(img, (i % sheet.cols) * cw, Math.floor(i / sheet.cols) * ch, cw, ch, 0, 0, w, h);
    const tip = forwardTip(g.getImageData(0, 0, w, h).data, w, h);
    if (tip) tips[i] = { ahead: (tip.x - w / 2) * k, up: (h - feet - tip.y) * k };
  }
  return tips;
}

/** How much of the crop's height (0 to 1) is filled by non-transparent pixels, measured from the top to the base. */
function figureFraction(img: Picture, sx: number, sy: number, sw: number, sh: number): number | null {
  const w = Math.max(1, Math.round(sw));
  const h = Math.max(1, Math.round(sh));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  if (!c) return null;
  c.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  const data = c.getImageData(0, 0, w, h).data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 40) return (h - y) / h;
  }
  return null;
}

async function loadStage(id: string, sd: boolean): Promise<LoadedStage> {
  const base = `stages/${id}/`;
  const raw = await loadJSON(base + 'stage.json');
  check(validateStage(raw), base + 'stage.json');
  const def = withDefaults(raw, DEFAULT_STAGE);
  return {
    ...def,
    id,
    background: (await loadImage(base + 'background.png')) ?? (await loadImage(base + 'background.jpg')),
    backgroundVideo: await backgroundVideo(base + 'background.mp4', sd),
    musicAudio: def.music ? new MusicTrack([base + def.music]) : null,
  };
}

/** Announcer lines: announcer.json names the file for each line. Without the folder, the announcer stays silent. */
async function loadAnnouncer(): Promise<AnnouncerClips> {
  const base = 'announcer/';
  let list: unknown;
  try {
    list = await loadJSON(base + 'announcer.json');
  } catch {
    return {};
  }
  const clips: AnnouncerClips = {};
  if (!list || typeof list !== 'object') return clips;
  await Promise.all(
    Object.entries(list as Record<string, unknown>).map(async ([line, file]) => {
      if (typeof file !== 'string' || !file) return;
      const clip = await loadClip(base + file);
      if (clip) clips[line] = clip;
      else console.warn(`${base}announcer.json: não consegui abrir ${file} (fala "${line}")`);
    }),
  );
  return clips;
}

/** Fight SFX: sfx.json lists the files for each kind. Without the folder, the synthesized sounds play. */
async function loadSfx(): Promise<SampleBank> {
  const base = 'sfx/';
  let list: unknown;
  try {
    list = await loadJSON(base + 'sfx.json');
  } catch {
    return {};
  }
  const bank: SampleBank = {};
  if (!list || typeof list !== 'object') return bank;
  await Promise.all(
    Object.entries(list as Record<string, unknown>).map(async ([kind, files]) => {
      if (!Array.isArray(files)) return;
      const clips = await Promise.all(
        files.map(async (file: unknown) => {
          const clip = typeof file === 'string' && file ? await loadClip(base + file) : null;
          if (!clip) console.warn(`${base}sfx.json: não consegui abrir ${String(file)} (som "${kind}")`);
          return clip;
        }),
      );
      const ok = clips.filter((c): c is AudioBuffer => c !== null);
      if (ok.length) bank[kind as SampleKind] = ok;
    }),
  );
  return bank;
}

/** The bonus car's art, with the same small copy rules as a teacher's. */
async function loadCarArt(smallArt: boolean): Promise<Portrayed> {
  const small = await loadImage('bonus/' + ART_SD_FILE);
  const full = smallArt && small ? null : await loadImage('bonus/' + ART_FILE);
  const art = full ?? small;
  return {
    images: art ? { art } : {},
    portrait: small ? { img: small, scale: 0.5 } : full ? { img: full, scale: 1 } : null,
    hudFace: CAR_FACE,
    colors: { shirt: CAR_COLOR },
  };
}

/**
 * `sd`: use the small copies of the background videos (low resolution or a phone).
 * `smallArt`: the big art (select screen, MAX cut-in) uses art-sd.webp too, where a teacher has one.
 * `smallSheet`: the sprites come from sheet-sd.webp, where a teacher has one.
 */
export async function loadContent(
  o: { sd?: boolean; smallArt?: boolean; smallSheet?: boolean } = {},
): Promise<Content> {
  const sd = !!o.sd;
  const smallArt = !!o.smallArt;
  const smallSheet = !!o.smallSheet;
  const [game, fighterIds, stageIds] = await Promise.all([
    loadJSON('game.json'),
    loadJSON('fighters/index.json'),
    loadJSON('stages/index.json'),
  ]);
  const fighters = await Promise.all((fighterIds as string[]).map(id => loadFighter(id, smallArt, smallSheet)));
  const stages = await Promise.all((stageIds as string[]).map(id => loadStage(id, sd)));
  const [announcer, sfx, car, carArt] = await Promise.all([
    loadAnnouncer(),
    loadSfx(),
    loadImage('bonus/car.webp'),
    loadCarArt(smallArt),
  ]);
  if (!fighters.length) throw new Error('fighters/index.json está vazio');
  if (!stages.length) throw new Error('stages/index.json está vazio');
  const info = withDefaults(game, {
    title: 'ALLEMANDE FIGHTER',
    subtitle: '',
    pixelArt: true,
    music: '',
    selectMusic: '',
    musicLoopFrom: 0,
    menuVideo: '',
    credits: [] as CreditSection[],
  });
  info.credits = creditSections(info.credits);
  return {
    game: info,
    menuMusic: info.music ? new MusicTrack([info.music, info.selectMusic].filter(Boolean), info.musicLoopFrom) : null,
    menuVideo: info.menuVideo ? await backgroundVideo(info.menuVideo, sd) : null,
    fighters,
    stages,
    announcer,
    car,
    carArt,
    sfx,
  };
}
