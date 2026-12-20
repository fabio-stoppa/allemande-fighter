// Carrega game.json, professores e cenários (no navegador).
import {
  BUILD_WIDTH,
  DEFAULT_SHEET,
  FIGHTER_SCALE,
  scaleFighter,
  fighterDefaults,
  DEFAULT_STAGE,
  EXTRA_IMAGES,
  POSES,
  SHEET_FILE,
  sizeFromHeight,
  withDefaults,
} from '../core/config.ts';
import type { FighterData, Pose, SoundKey, StageData } from '../core/types.ts';
import { validateFighter, validateStage } from './validate.ts';
import { loadClip, type AnnouncerClips } from '../engine/announcer.ts';

export type ImageName = Pose | (typeof EXTRA_IMAGES)[number];

export interface GameInfo {
  title: string;
  subtitle: string;
  pixelArt: boolean;
  /** música das telas de menu (título e seleção), relativa a public/ */
  music: string;
  /** vídeo em loop no fundo do título e das opções, relativo a public/ (sem som), ex.: menu/background.mp4 */
  menuVideo: string;
}

export interface LoadedFighter extends FighterData {
  id: string;
  images: Partial<Record<ImageName, HTMLImageElement>>;
  /** sheet.png, quando o fighter.json tem "sheet" */
  sheetImage: HTMLImageElement | null;
  /** sons já carregados (os caminhos ficam em `sounds`) */
  audio: Partial<Record<SoundKey, HTMLAudioElement>>;
  /** o som "select" (o nome do professor) já decodificado, para o locutor falar com eco */
  nameVoice: AudioBuffer | null;
}

export interface LoadedStage extends StageData {
  id: string;
  background: HTMLImageElement | null;
  /** background.mp4: fundo animado (em loop, sem som); a imagem fica de reserva até o vídeo carregar */
  backgroundVideo: HTMLVideoElement | null;
  musicAudio: HTMLAudioElement | null;
}

export interface Content {
  game: GameInfo;
  menuMusic: HTMLAudioElement | null;
  menuVideo: HTMLVideoElement | null;
  fighters: LoadedFighter[];
  stages: LoadedStage[];
  /** falas gravadas do locutor (public/announcer/announcer.json) */
  announcer: AnnouncerClips;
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

function loadAudio(src: string): HTMLAudioElement {
  const audio = new Audio(src);
  audio.preload = 'auto';
  return audio;
}

function loadVideo(src: string): HTMLVideoElement {
  const video = document.createElement('video');
  video.src = src;
  video.muted = true; // sem som, o navegador deixa tocar sozinho
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  return video;
}

/** Como loadVideo, mas espera saber se o arquivo existe: null se não existir ou não abrir. */
function probeVideo(src: string): Promise<HTMLVideoElement | null> {
  return new Promise(resolve => {
    const video = loadVideo(src);
    video.addEventListener('loadedmetadata', () => resolve(video), { once: true });
    video.addEventListener('error', () => resolve(null), { once: true });
    // navegador que não responde (economia de dados etc.): segue sem o vídeo, não trava o carregamento
    setTimeout(() => resolve(null), 8000);
  });
}

function check(errors: string[], file: string): void {
  if (errors.length) throw new Error(`${file}:\n- ${errors.join('\n- ')}`);
}

async function loadFighter(id: string): Promise<LoadedFighter> {
  const base = `fighters/${id}/`;
  const raw = await loadJSON(base + 'fighter.json');
  check(validateFighter(raw), base + 'fighter.json');
  const def = fighterDefaults(raw);
  if (def.sheet) def.sheet = withDefaults(def.sheet, DEFAULT_SHEET);
  const sheetImage = def.sheet ? await loadImage(base + SHEET_FILE) : null;
  if (def.sheet && !sheetImage) console.warn(`${base}fighter.json tem "sheet", mas ${SHEET_FILE} não foi encontrada`);

  const images: LoadedFighter['images'] = {};
  await Promise.all(
    [...POSES, ...EXTRA_IMAGES].map(async name => {
      const img = await loadImage(`${base}${name}.png`);
      if (img) images[name] = img;
    }),
  );

  applySize(def, raw as Record<string, unknown>, sheetImage, images.idle ?? null);
  scaleFighter(def, FIGHTER_SCALE);

  const audio: LoadedFighter['audio'] = {};
  for (const [key, file] of Object.entries(def.sounds) as [SoundKey, string][]) {
    if (file) audio[key] = loadAudio(base + file);
  }
  const nameVoice = def.sounds.select ? await loadClip(base + def.sounds.select) : null;
  return { ...def, id, images, sheetImage, audio, nameVoice };
}

/** heightCm e build viram spriteHeight, height e width (o que o JSON informar direto continua valendo). */
function applySize(
  def: FighterData,
  raw: Record<string, unknown>,
  sheetImage: HTMLImageElement | null,
  idle: HTMLImageElement | null,
): void {
  if (def.build && raw.width === undefined) def.width = BUILD_WIDTH[def.build];
  if (!def.heightCm) return;
  let figure = 0.85; // sem imagem: um palpite razoável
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

/** Quanto da altura do recorte (0 a 1) é ocupado por pixels não transparentes, medido de cima até a base. */
function figureFraction(img: HTMLImageElement, sx: number, sy: number, sw: number, sh: number): number | null {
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

async function loadStage(id: string): Promise<LoadedStage> {
  const base = `stages/${id}/`;
  const raw = await loadJSON(base + 'stage.json');
  check(validateStage(raw), base + 'stage.json');
  const def = withDefaults(raw, DEFAULT_STAGE);
  return {
    ...def,
    id,
    background: (await loadImage(base + 'background.png')) ?? (await loadImage(base + 'background.jpg')),
    backgroundVideo: await probeVideo(base + 'background.mp4'),
    musicAudio: def.music ? loadAudio(base + def.music) : null,
  };
}

/** Falas do locutor: announcer.json diz o arquivo de cada frase. Sem a pasta, o locutor fica em silêncio. */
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

export async function loadContent(): Promise<Content> {
  const [game, fighterIds, stageIds] = await Promise.all([
    loadJSON('game.json'),
    loadJSON('fighters/index.json'),
    loadJSON('stages/index.json'),
  ]);
  const fighters = await Promise.all((fighterIds as string[]).map(loadFighter));
  const stages = await Promise.all((stageIds as string[]).map(loadStage));
  const announcer = await loadAnnouncer();
  if (!fighters.length) throw new Error('fighters/index.json está vazio');
  if (!stages.length) throw new Error('stages/index.json está vazio');
  const info = withDefaults(game, {
    title: 'ALLEMANDE FIGHTER',
    subtitle: '',
    pixelArt: true,
    music: '',
    menuVideo: '',
  });
  return {
    game: info,
    menuMusic: info.music ? loadAudio(info.music) : null,
    menuVideo: info.menuVideo ? loadVideo(info.menuVideo) : null,
    fighters,
    stages,
    announcer,
  };
}
