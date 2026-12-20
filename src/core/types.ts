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
export const STRENGTH: Record<AttackName, Strength> = {
  lp: 'light',
  mp: 'medium',
  hp: 'heavy',
  lk: 'light',
  mk: 'medium',
  hk: 'heavy',
};

/**
 * Os golpes de verdade: cada botão faz um golpe diferente em pé, agachado (c) e no ar (j),
 * como no Street Fighter. Ex.: "chk" é a rasteira (chute forte agachado), "jhp" o soco forte pulando.
 */
export type MoveName = AttackName | `c${AttackName}` | `j${AttackName}`;
export const CROUCH_MOVES = ATTACKS.map(a => `c${a}` as const);
export const AIR_MOVES = ATTACKS.map(a => `j${a}` as const);
export const MOVES: readonly MoveName[] = [...ATTACKS, ...CROUCH_MOVES, ...AIR_MOVES];

/**
 * Como o golpe precisa ser defendido:
 *   mid      = defende em pé ou agachado
 *   low      = só agachado (segurando ↙)
 *   overhead = só em pé (golpes pulando)
 */
export type HitLevel = 'mid' | 'low' | 'overhead';
export const HIT_LEVELS: readonly HitLevel[] = ['mid', 'low', 'overhead'];

export type Button = 'left' | 'right' | 'up' | 'down' | AttackName | 'special' | 'start';
export type ButtonState = Partial<Record<Button, boolean>>;

/**
 * Poses para desenhar. "punch" e "kick" são as poses gerais; cada golpe (lp, clp, jlp...)
 * pode ter a sua, e quando não tem usa outra parecida (veja poseFallbacks em animation.ts).
 */
export type Pose =
  | 'idle'
  | 'walk'
  | 'jump'
  | 'crouch'
  | 'punch'
  | 'kick'
  | MoveName
  | 'special'
  | 'rising'
  | 'rush'
  | 'throw'
  | 'hit'
  | 'crouchHit'
  | 'block'
  | 'crouchBlock'
  | 'knockdown'
  | 'getup'
  | 'ko'
  | 'win';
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
  /** como precisa ser defendido (padrão: "mid"; agachado com chute: "low"; no ar: "overhead") */
  level?: HitLevel;
  /** derruba quem leva (ex.: a rasteira) */
  knockdown?: boolean;
}

/**
 * Os três golpes especiais, como os do Street Fighter:
 *   projectile = ↓ ↘ → + soco  (o "tiro", que atravessa a tela)
 *   rising     = → ↓ ↘ + soco  (sobe com um gancho; não apanha no começo; derruba quem pula)
 *   rush       = ↓ ↙ ← + chute (avança girando e acerta várias vezes)
 * Os efeitos (o tiro, o rastro, o redemoinho) são desenhados pelo jogo, não pelo sprite.
 */
export type SpecialKind = 'projectile' | 'rising' | 'rush';
export const SPECIAL_KINDS: readonly SpecialKind[] = ['projectile', 'rising', 'rush'];

/** O "tiro" (↓ ↘ → + soco). No fighter.json é o "special". */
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

/** Gancho subindo (→ ↓ ↘ + soco). */
export interface RisingData {
  name: string;
  /** quadros no chão antes de subir */
  startup: number;
  /** quadros do começo em que nada acerta quem faz o golpe */
  invuln: number;
  /** velocidade de subida (como "jump" em stats) */
  rise: number;
  /** quanto anda para a frente enquanto sobe */
  forward: number;
  damage: number;
  /** alcance para a frente, a partir do centro do corpo */
  reach: number;
  /** quadros parado depois de cair no chão: errar é perigoso */
  recovery: number;
  /** quadros até poder fazer de novo */
  cooldown: number;
  push: number;
  color: string;
}

/** Avanço girando (↓ ↙ ← + chute). */
export interface RushData {
  name: string;
  startup: number;
  /** quadros avançando */
  duration: number;
  /** velocidade avançando */
  speed: number;
  /** quantas vezes pode acertar (a última derruba) */
  hits: number;
  /** dano de cada acerto */
  damage: number;
  /** alcance para cada lado, a partir do centro do corpo (ele gira) */
  reach: number;
  /** altura (a partir do pé) onde começa a área do golpe, e o tamanho dela */
  y: number;
  h: number;
  recovery: number;
  cooldown: number;
  push: number;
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
  /** os 18 golpes: em pé (lp...), agachado (clp...) e no ar (jlp...) */
  attacks: Record<MoveName, AttackData>;
  special: SpecialData;
  rising: RisingData;
  rush: RushData;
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
  /** opcional: um parágrafo curto com a história do cenário, mostrado na escolha de cenário */
  lore?: string;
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
