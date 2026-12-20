// Escolhe qual quadro da folha de sprites mostrar. Não desenha nada (dá para testar no Node).
import { MOVES, PUNCHES, type Pose, type SheetData } from './types.ts';

/** Quadros do jogo em cada quadro de giro do avanço girando (gira bem mais rápido que o "fps" da folha). */
const RUSH_SPIN = 4;

/** O avanço girando tem quadros de giro próprios? (sem eles, o jogo espelha o sprite para parecer que gira) */
export function hasSpinFrames(sheet: SheetData | undefined): boolean {
  const rush = sheet?.frames.rush;
  return Array.isArray(rush) && rush.length >= 3;
}

/** Poses que repetem a animação sem parar. As outras tocam uma vez e ficam no último quadro. */
const LOOPING: readonly Pose[] = ['idle', 'walk'];

const isPunch = (p: string) => (PUNCHES as readonly string[]).includes(p.replace(/^[cj]/, ''));

/** A pose geral de um golpe: lp/clp/jlp... viram "punch", lk/clk/jlk... viram "kick". */
export function poseFamily(pose: Pose): Pose {
  if (!(MOVES as readonly string[]).includes(pose)) return pose;
  return isPunch(pose) ? 'punch' : 'kick';
}

/** Poses do corpo agachado. Se faltar o desenho, o jogo achata a pose em pé no lugar. */
const CROUCHED: readonly Pose[] = ['crouch', 'crouchHit', 'crouchBlock', 'clp', 'cmp', 'chp', 'clk', 'cmk', 'chk'];
export const isCrouchedPose = (pose: Pose) => CROUCHED.includes(pose);

/**
 * Que poses usar, em ordem, quando falta o desenho de uma. A última é sempre "idle".
 * Ex.: soco médio agachado → cmp, soco médio em pé, soco, parado.
 */
export function poseFallbacks(pose: Pose): Pose[] {
  const list: Pose[] = [pose];
  if ((MOVES as readonly string[]).includes(pose)) {
    if (pose.length === 3) list.push(pose.slice(1) as Pose);
    list.push(poseFamily(pose));
  } else {
    const more: Partial<Record<Pose, Pose[]>> = {
      crouchHit: ['crouch', 'hit'],
      crouchBlock: ['crouch', 'block'],
      knockdown: ['ko'],
      getup: ['crouch'],
      throw: ['hp', 'punch'],
      // sem desenho próprio: o gancho usa o soco forte agachado; o giro, o chute forte
      rising: ['chp', 'hp', 'punch'],
      rush: ['hk', 'kick'],
    };
    list.push(...(more[pose] ?? []));
  }
  if (!list.includes('idle')) list.push('idle');
  return list;
}

const isAttackPose = (pose: Pose) => ['punch', 'kick', 'special', 'rising', 'rush', 'throw', ...MOVES].includes(pose);

export interface SheetFrame {
  frame: number;
  /** qual pose da folha foi usada (a própria ou uma parecida, veja poseFallbacks) */
  used: Pose;
  /** a pose não tem quadro (nem uma parecida): está usando o da pose parada */
  missing: boolean;
  /** pose agachada desenhada com uma pose em pé: achatar na altura */
  squash: boolean;
}

/** A primeira pose da lista que existe (na folha, ou entre as imagens soltas). */
export function pickPose(pose: Pose, has: (p: Pose) => boolean): { used: Pose; missing: boolean; squash: boolean } {
  const chain = poseFallbacks(pose);
  const used = chain.find(has) ?? 'idle';
  const missing = used === 'idle' && pose !== 'idle';
  return { used, missing, squash: isCrouchedPose(pose) && !isCrouchedPose(used) };
}

/**
 * @param t quadros (do jogo, 60 por segundo) desde que a pose começou
 * @param progress 0 durante o preparo do golpe, 1 quando ele já está valendo; no pulo, a fase do pulo (0 a 1)
 */
export function sheetFrame(sheet: SheetData, pose: Pose, t: number, progress = 1): SheetFrame {
  const { used, missing, squash } = pickPose(pose, p => sheet.frames[p] !== undefined);
  const frames = toList(sheet.frames[used] ?? 0);
  const n = frames.length;
  const step = Math.floor((Math.max(0, t) * sheet.fps) / 60);

  let i: number;
  if (n === 1) i = 0;
  else if (missing || LOOPING.includes(used)) i = step % n;
  else if (pose === 'jump') i = jumpIndex(n, progress);
  // gancho: progress 0 preparando, 0,5 subindo, 1 caindo
  else if (pose === 'rising' && used === 'rising') i = Math.min(n - 1, Math.round(progress * (n - 1)));
  // avanço girando com quadros de giro: o primeiro é o preparo; avançando, gira pelos outros
  else if (pose === 'rush' && used === 'rush' && n >= 3)
    i = progress >= 1 ? 1 + (Math.floor(t / RUSH_SPIN) % (n - 1)) : 0;
  else if (isAttackPose(used) && isAttackPose(pose)) {
    // o último quadro é o do golpe valendo; os anteriores são o preparo
    i = progress >= 1 ? n - 1 : Math.min(step, n - 2);
  } else i = Math.min(step, n - 1);

  return { frame: frames[i], used, missing, squash };
}

/**
 * Pulo: o primeiro quadro na subida, o último só perto de chegar ao chão,
 * e os do meio (encolhido) no alto.
 */
function jumpIndex(n: number, progress: number): number {
  if (n === 2) return progress < 0.8 ? 0 : 1;
  if (progress < 0.25) return 0;
  if (progress >= 0.8) return n - 1;
  return 1 + Math.min(n - 3, Math.floor(((progress - 0.25) / 0.55) * (n - 2)));
}

function toList(v: number | number[]): number[] {
  return Array.isArray(v) ? (v.length ? v : [0]) : [v];
}
