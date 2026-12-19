// Tipos compartilhados. A pasta core/ não usa DOM: dá para testar no Node.

/**
 * Seis botões, como nos fliperamas clássicos: soco e chute, cada um fraco (l), médio (m) e forte (h).
 *   lp mp hp = soco fraco, médio, forte
 *   lk mk hk = chute fraco, médio, forte
 * "special" é um atalho para o especial, usado pela CPU e pelos botões de toque.
 */
export type AttackName = 'lp' | 'mp' | 'hp' | 'lk' | 'mk' | 'hk';
export const PUNCHES = ['lp', 'mp', 'hp'] as const satisfies readonly AttackName[];
export const KICKS = ['lk', 'mk', 'hk'] as const satisfies readonly AttackName[];
export const ATTACKS: readonly AttackName[] = [...PUNCHES, ...KICKS];
export type Strength = 'light' | 'medium' | 'heavy';
export const STRENGTH: Record<AttackName, Strength> = { lp: 'light', mp: 'medium', hp: 'heavy', lk: 'light', mk: 'medium', hk: 'heavy' };

export type Button = 'left' | 'right' | 'up' | 'down' | AttackName | 'special' | 'start';
export type ButtonState = Partial<Record<Button, boolean>>;

/**
 * Poses para desenhar. "punch" e "kick" são as poses gerais; cada golpe (lp, mp...)
 * pode ter a sua, e quando não tem usa a de soco ou de chute.
 */
export type Pose = 'idle' | 'walk' | 'jump' | 'punch' | 'kick' | AttackName | 'special' | 'hit' | 'block' | 'ko' | 'win';
export type SoundKey = 'attack' | 'special' | 'hit' | 'ko' | 'win' | 'select';

export interface AttackData {
  /** quadros antes do golpe valer */
  startup: number;
  /** quadros em que o golpe acerta */
  active: number;
  /** quadros de recuperação depois do golpe */
  recovery: number;
  damage: number;
  /** alcance a partir do centro do corpo */
  reach: number;
  /** altura (a partir do pé) onde começa a área do golpe */
  y: number;
  /** altura da área do golpe */
  h: number;
  /** quanto empurra o adversário */
  push: number;
}

export interface SpecialData {
  name: string;
  startup: number;
  recovery: number;
  cooldown: number;
  damage: number;
  speed: number;
  /** tamanho do projétil na tela, em pixels de jogo (a área que acerta cresce junto) */
  size: number;
  symbol: string;
  color: string;
}

/**
 * Folha de sprites (sheet.png): uma grade de quadros do mesmo tamanho.
 * Os quadros são numerados da esquerda para a direita e de cima para baixo, começando em 0.
 */
export interface SheetData {
  /** colunas da grade */
  cols: number;
  /** linhas da grade */
  rows: number;
  /** quadros por segundo das animações */
  fps: number;
  /** pixels (na imagem) entre a borda de baixo do quadro e os pés */
  feet: number;
  /** quadro de cada pose: um número, ou uma lista para animar */
  frames: Partial<Record<Pose, number | number[]>>;
}

export type Build = 'slim' | 'normal' | 'big';

export interface FighterData {
  name: string;
  /**
   * Altura real da pessoa, em centímetros. Com ela, o jogo calcula sozinho o
   * tamanho na tela (spriteHeight) e o corpo para colisão (height), medindo a
   * figura na pose parada. Assim ninguém fica do tamanho errado por causa do desenho.
   */
  heightCm?: number;
  /** porte físico: muda a largura do corpo para colisão (width) */
  build?: Build;
  /** opcional: usa sheet.png no lugar de uma imagem por pose */
  sheet?: SheetData;
  instrument: string;
  height: number;
  width: number;
  spriteHeight: number;
  colors: { skin: string; hair: string; shirt: string; pants: string };
  stats: { hp: number; speed: number; jump: number };
  attacks: Record<AttackName, AttackData>;
  special: SpecialData;
  quotes: { win: string };
  sounds: Partial<Record<SoundKey, string>>;
  /**
   * opcional: o rosto no art.png (quadrado em pixels do art.png). Os retratos (seleção e
   * luta) são esse recorte da arte de corpo inteiro (o cabelo e os ombros continuam para
   * fora da moldura sem corte); sem ele, usam o rosto recortado da pose parada.
   */
  hudFace?: { x: number; y: number; size: number };
}

export interface StageData {
  name: string;
  floor: number;
  /** largura do cenário em pixels de jogo (a tela mostra 480 de cada vez) */
  width: number;
  music: string;
  colors: { top: string; bottom: string; floor: string; floorLine: string };
}

export interface Box {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}

export function overlaps(a: Box, b: Box): boolean {
  return a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
}
