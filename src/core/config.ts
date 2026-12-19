// Configurações gerais. Os dados de cada professor e cenário ficam
// nos arquivos JSON dentro de public/fighters e public/stages.
import type { AttackData, AttackName, Build, FighterData, Pose, SheetData, StageData } from './types.ts';

export const W = 480; // largura interna da tela (pixels de jogo)
export const H = 270; // altura interna da tela
export const FPS = 60;
export const GRAVITY = 0.5;
/** Força extra do pulo: alto o bastante para passar por cima do outro, como nos jogos de luta. */
export const JUMP_BOOST = 1.42;
/** Quadros agachando no chão antes de sair do chão (como no Street Fighter). */
export const JUMP_SQUAT = 4;
/** Quadros parado depois de cair de um pulo. */
export const JUMP_LANDING = 4;
/** Velocidade para a frente (ou para trás) no pulo, em relação à de andar. */
export const JUMP_FORWARD = 1.6;
/**
 * No ar, as pernas encolhem: a parte de baixo do corpo (esta fração da altura) não
 * esbarra no outro lutador. É isso que deixa pular por cima dele.
 */
export const AIR_TUCK = 0.35;
export const ROUND_TIME = 60; // segundos
export const ROUNDS_TO_WIN = 2;
export const MARGIN = 20; // distância mínima das bordas
/** Largura padrão do cenário: um pouco maior que a tela, para a câmera andar de um lado para o outro. */
export const STAGE_W = 640;
export const STAGE_W_RANGE = [W, 1440] as const;

/** Pixels de jogo por centímetro de altura real (1,75 m fica com ~115 px na tela). */
export const PX_PER_CM = 0.66;
/** Parte da altura do desenho que vale como corpo para levar golpe (o cabelo e as pontas ficam de fora). */
export const BODY_RATIO = 0.73;
/** Largura do corpo para colisão de cada porte físico. */
export const BUILD_WIDTH: Record<Build, number> = { slim: 24, normal: 28, big: 36 };
export const HEIGHT_CM_RANGE = [100, 230] as const;
/**
 * Escala de todos os lutadores na luta. Aumenta o desenho e, junto, o corpo para
 * colisão, o alcance dos golpes, o especial e a altura do pulo, para a luta continuar justa.
 */
export const FIGHTER_SCALE = 1.15;

/** Aplica a escala no tamanho do desenho, no corpo, nos golpes, no especial e no pulo. */
export function scaleFighter(def: FighterData, k: number): void {
  def.spriteHeight = Math.round(def.spriteHeight * k);
  def.height = Math.round(def.height * k);
  def.width = Math.round(def.width * k);
  // cópias: os golpes que o JSON não informa são os mesmos objetos do DEFAULT_FIGHTER
  const attacks = { ...def.attacks };
  for (const name of Object.keys(attacks) as AttackName[]) {
    const a = attacks[name];
    attacks[name] = { ...a, reach: Math.round(a.reach * k), y: Math.round(a.y * k), h: Math.round(a.h * k) };
  }
  def.attacks = attacks;
  def.special = { ...def.special, size: Math.round(def.special.size * k) };
  // altura do pulo = velocidade² / gravidade: velocidade × √k faz o pulo crescer k vezes
  def.stats = { ...def.stats, jump: def.stats.jump * Math.sqrt(k) };
}

/**
 * Tamanho de um lutador a partir da altura real.
 * @param figure quanto da imagem (0 a 1) a figura ocupa na pose parada, de cima a baixo
 */
export function sizeFromHeight(heightCm: number, figure: number): { spriteHeight: number; height: number } {
  const cm = Math.min(HEIGHT_CM_RANGE[1], Math.max(HEIGHT_CM_RANGE[0], heightCm));
  const body = cm * PX_PER_CM;
  return { spriteHeight: Math.round(body / Math.min(1, Math.max(0.2, figure))), height: Math.round(body * BODY_RATIO) };
}

/** Imagens-chave procuradas na pasta de cada professor. Só idle.png é recomendada; as outras são opcionais. */
export const POSES: readonly Pose[] = ['idle', 'walk', 'jump', 'punch', 'kick', 'lp', 'mp', 'hp', 'lk', 'mk', 'hk', 'special', 'hit', 'block', 'ko', 'win'];
export const EXTRA_IMAGES = ['art', 'projectile'] as const;
/** Nome fixo da folha de sprites na pasta do professor. */
export const SHEET_FILE = 'sheet.png';

/** Valores usados quando o fighter.json tem "sheet" mas não informa tudo. */
export const DEFAULT_SHEET: SheetData = { cols: 4, rows: 4, fps: 8, feet: 0, frames: {} };

export const DEFAULT_FIGHTER: FighterData = {
  name: '???',
  instrument: '',
  height: 80,
  width: 28,
  spriteHeight: 110,
  colors: { skin: '#e8b48a', hair: '#3b2416', shirt: '#888888', pants: '#333333' },
  stats: { hp: 100, speed: 2, jump: 7 },
  // fraco: rápido e curto. forte: lento, alcança mais e tira muito.
  attacks: {
    lp: { startup: 3, active: 2, recovery: 6, damage: 4, reach: 30, y: 50, h: 14, push: 1.8 },
    mp: { startup: 5, active: 3, recovery: 9, damage: 7, reach: 36, y: 50, h: 16, push: 2.5 },
    hp: { startup: 8, active: 4, recovery: 16, damage: 11, reach: 42, y: 48, h: 18, push: 3.5 },
    lk: { startup: 4, active: 3, recovery: 8, damage: 5, reach: 34, y: 18, h: 14, push: 2 },
    mk: { startup: 7, active: 4, recovery: 12, damage: 9, reach: 42, y: 24, h: 18, push: 3 },
    hk: { startup: 11, active: 5, recovery: 19, damage: 14, reach: 50, y: 42, h: 20, push: 4.2 },
  },
  special: {
    name: 'Especial', startup: 12, recovery: 20, cooldown: 90,
    damage: 12, speed: 4, size: 28, symbol: '♪', color: '#ffd43b',
  },
  quotes: { win: 'Venci!' },
  sounds: {},
};

export const DEFAULT_STAGE: StageData = {
  name: 'Palco',
  floor: 240,
  width: STAGE_W,
  music: '',
  colors: { top: '#1b1035', bottom: '#4a2a6b', floor: '#2a1a12', floorLine: '#5c3b28' },
};

type Plain = Record<string, unknown>;
const isPlain = (v: unknown): v is Plain => typeof v === 'object' && v !== null && !Array.isArray(v);

/** O especial feito com soco fraco sai devagar; com soco forte, rápido. */
export const SPECIAL_SPEED: Record<'lp' | 'mp' | 'hp', number> = { lp: 0.7, mp: 1, hp: 1.35 };

/** Versão fraca (-1) ou forte (+1) de um golpe médio. */
export function deriveAttack(m: AttackData, dir: -1 | 1): AttackData {
  if (dir < 0) {
    return {
      ...m, startup: Math.max(2, m.startup - 2), active: Math.max(1, m.active - 1), recovery: Math.max(4, m.recovery - 3),
      damage: Math.max(1, Math.round(m.damage * 0.6)), reach: Math.max(10, m.reach - 5), push: m.push * 0.7,
    };
  }
  return {
    ...m, startup: m.startup + 3, active: m.active + 1, recovery: m.recovery + 7,
    damage: Math.round(m.damage * 1.6), reach: m.reach + 7, push: m.push * 1.4,
  };
}

/**
 * fighter.json antigos têm só "punch" e "kick". Eles viram o soco e o chute médios,
 * e as versões fraca e forte são calculadas a partir deles (a não ser que o JSON informe).
 */
export function expandAttacks(raw: unknown): unknown {
  if (!isPlain(raw) || !isPlain(raw.attacks)) return raw;
  const attacks: Plain = { ...raw.attacks };
  const groups: [string, AttackName, AttackName, AttackName][] = [['punch', 'lp', 'mp', 'hp'], ['kick', 'lk', 'mk', 'hk']];
  for (const [old, light, medium, heavy] of groups) {
    const legacy = attacks[old];
    delete attacks[old];
    if (!isPlain(legacy)) continue;
    const mid = withDefaults({ ...legacy, ...(isPlain(attacks[medium]) ? attacks[medium] : {}) }, DEFAULT_FIGHTER.attacks[medium]);
    attacks[medium] = mid;
    const pairs: [AttackName, -1 | 1][] = [[light, -1], [heavy, 1]];
    for (const [name, dir] of pairs) {
      attacks[name] = { ...deriveAttack(mid, dir), ...(isPlain(attacks[name]) ? attacks[name] : {}) };
    }
  }
  return { ...raw, attacks };
}

/** Dados completos de um professor a partir do fighter.json. */
export function fighterDefaults(raw: unknown): FighterData {
  return withDefaults(expandAttacks(raw), DEFAULT_FIGHTER);
}

/** Junta os dados do JSON com os valores padrão, inclusive em objetos aninhados. */
export function withDefaults<T>(data: unknown, defaults: T): T {
  if (!isPlain(data) || !isPlain(defaults)) return defaults;
  const out: Plain = { ...defaults };
  for (const [key, value] of Object.entries(data)) {
    const base = (defaults as Plain)[key];
    out[key] = isPlain(value) && isPlain(base) ? withDefaults(value, base) : value;
  }
  return out as T;
}
