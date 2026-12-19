// Escolhe qual quadro da folha de sprites mostrar. Não desenha nada (dá para testar no Node).
import { PUNCHES, type AttackName, type Pose, type SheetData } from './types.ts';

/** Poses que repetem a animação sem parar. As outras tocam uma vez e ficam no último quadro. */
const LOOPING: readonly Pose[] = ['idle', 'walk'];

/** A pose geral de um golpe: lp/mp/hp viram "punch", lk/mk/hk viram "kick". */
export function poseFamily(pose: Pose): Pose {
  if ((PUNCHES as readonly string[]).includes(pose)) return 'punch';
  if (['lk', 'mk', 'hk'].includes(pose)) return 'kick';
  return pose;
}

const isAttackPose = (pose: Pose) => ['punch', 'kick', 'special', 'lp', 'mp', 'hp', 'lk', 'mk', 'hk'].includes(pose as AttackName);

export interface SheetFrame {
  frame: number;
  /** qual pose da folha foi usada (a própria, a geral "punch"/"kick" ou "idle") */
  used: Pose;
  /** a pose não tem quadro próprio: está usando o da pose parada */
  missing: boolean;
}

/**
 * @param t quadros (do jogo, 60 por segundo) desde que a pose começou
 * @param progress 0 durante o preparo do golpe, 1 quando ele já está valendo; no pulo, a fase do pulo (0 a 1)
 */
export function sheetFrame(sheet: SheetData, pose: Pose, t: number, progress = 1): SheetFrame {
  const general = poseFamily(pose);
  const own = sheet.frames[pose] ?? sheet.frames[general];
  const used: Pose = sheet.frames[pose] !== undefined ? pose : own !== undefined ? general : 'idle';
  const frames = toList(own ?? sheet.frames.idle ?? 0);
  const missing = own === undefined;
  const n = frames.length;
  const step = Math.floor((Math.max(0, t) * sheet.fps) / 60);

  let i: number;
  if (n === 1) i = 0;
  else if (missing || LOOPING.includes(pose)) i = step % n;
  else if (pose === 'jump') i = jumpIndex(n, progress);
  else if (isAttackPose(pose)) {
    // o último quadro é o do golpe valendo; os anteriores são o preparo
    i = progress >= 1 ? n - 1 : Math.min(step, n - 2);
  } else i = Math.min(step, n - 1);

  return { frame: frames[i], used, missing };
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
