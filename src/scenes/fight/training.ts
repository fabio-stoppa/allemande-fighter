// Training (TREINO in the main menu): the settings picked in the pause, the refilled life and the hit boxes.
import type { TrainingCpu } from '../../core/ai.ts';
import { FLOOR, FPS } from '../../core/config.ts';
import { shotBox, type Match } from '../../core/match.ts';
import type { CpuLevel } from '../../core/setup.ts';

/**
 * Against a CPU that stands still pressing nothing, fights as usual, or fires its specials in turn,
 * normal or MAX, to watch their animations (pause → CPU). Both life bars refill whenever the fighter
 * is back on their feet, and the clock doesn't run. For trying moves and checking the hit boxes
 * (pause → HITBOX). The settings are kept for the next training fights.
 */
export const trainingSettings: {
  /** what the training CPU does (pause → CPU) */
  cpu: TrainingCpu;
  /** how well the CPU fights when set to NORMAL (pause → NÍVEL) */
  level: CpuLevel;
  /** the hit boxes drawn over the fight (pause → HITBOX) */
  boxes: boolean;
} = { cpu: 'still', level: 'normal', boxes: false };

/** The clock stays put and whoever is back on their feet gets their life back. */
export function keepTraining(m: Match): void {
  m.time = m.roundTime * FPS;
  for (const f of m.fighters) if (f.canAct) f.hp = f.maxHp;
}

/** Where each fighter can be hit (cyan) and their attack while it's active (red), in stage coordinates. */
export function drawBoxes(ctx: CanvasRenderingContext2D, m: Match): void {
  ctx.save();
  ctx.lineWidth = 1;
  const box = (b: { x1: number; x2: number; y1: number; y2: number }) =>
    ctx.strokeRect(b.x1, FLOOR - b.y2, b.x2 - b.x1, b.y2 - b.y1);
  for (const f of m.fighters) {
    // cyan: the body (can be hit); purple: the attack's arm or leg while it's out (can be hit too)
    ctx.strokeStyle = '#22d3ee';
    for (const b of f.bodyBoxes()) box(b);
    const limb = f.limbBox();
    if (limb) {
      ctx.strokeStyle = '#c084fc';
      box(limb);
    }
    // red: what hits now (attacks, the uppercut and the spin, the throw's reach)
    const hit = f.activeHitbox;
    if (hit) {
      ctx.strokeStyle = '#ef4444';
      box(hit);
    }
  }
  ctx.strokeStyle = '#ef4444';
  for (const p of m.projectiles) if (!p.dead) box(shotBox(p));
  ctx.restore();
}
