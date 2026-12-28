// Stage select's endless strip of covers: the picked one in front, the others smaller on the sides.
import { H, W } from '../../core/config.ts';
import type { Point } from '../../core/tap.ts';
import type { LoadedStage } from '../../content/loader.ts';
import { DISPLAY } from '../../engine/fonts.ts';
import { drawStage } from '../../engine/stage.ts';
import { drawBlurredShadow, slantPath } from '../../engine/ui.ts';
import { sideRoom } from '../../engine/view.ts';
import { drawName, type NameLook } from './text.ts';

/** 16:9 covers; vertical center of the covers (middle of the screen) */
const FLOW_CW = 160;
const FLOW_CH = 90;
const FLOW_CY = 124;
/** distance from the center cover to the first one on the side, and between the following ones */
const FLOW_SIDE = 128;
const FLOW_STEP = 52;
/** how far the side covers recede (get smaller) and the "camera" distance */
const FLOW_DEPTH = 90;
const FLOW_EYE = 320;
/** how much further back each row after the first goes (fraction of FLOW_DEPTH) */
const FLOW_FARTHER = 0.8;
/** slant of the covers, like the plates and portraits in the rest of the interface */
const FLOW_SKEW = 14;
/** thickness of the covers' white outline */
const FLOW_BORDER = 3;
/** how many covers show on each side (the strip is endless: after the last comes the first) */
const FLOW_REACH = 3;

/** What a tap on the strip hits: the cover in front (0), or the way to the ones on the left (-1) or right (1). */
export function flowAt(p: Point): -1 | 0 | 1 | null {
  if (Math.abs(p.y - FLOW_CY) > FLOW_CH / 2 + 12) return null;
  const d = p.x - W / 2;
  return Math.abs(d) <= FLOW_CW / 2 ? 0 : d < 0 ? -1 : 1;
}

/** Effects of the selected cover. */
interface FlowFx {
  /** 0..1, how centered the cover is (the effects fade while it leaves) */
  hi: number;
  /** how much the cover grows in the change hop */
  pop: number;
  /** black shadow offset (signed: the side the cover came from) */
  echo: number;
  /** 0..1, shadow glow */
  glow: number;
  /** how much the frame opens on the pulse */
  frame: number;
  /** 0..1, light band position; outside that, no band */
  sweep: number;
  /** 0..1, white flash on top */
  flash: number;
}

/** What the strip shows, read fresh every frame. */
export interface FlowView {
  stages: readonly LoadedStage[];
  /** screen frame */
  t: number;
  /** the selected slot (stages.length: the random one) */
  index: number;
  /** the cursor's unwrapped position on the endless strip (`index` is it modulo the slots) */
  goal: number;
  /** side of the last change (-1 left, 1 right): where the cover's shadow comes from */
  dir: number;
  /** frames since the cursor changed */
  since: number;
  /** confirmed (the random roulette spinning, or landed) */
  locked: boolean;
  /** the roulette landed on its pick */
  landed: boolean;
  /** the stage shown now (on random: one passing by, or the roulette's) */
  shown: number | null;
  /** how the random cover's "?" is styled */
  look: NameLook;
}

export class CoverFlow {
  /** smoothed cursor position (slides between slots) */
  private cur = 0;
  /** cover canvases, reused frame to frame */
  private faces: HTMLCanvasElement[] = [];
  /** the side covers' picture (the stage's still image), per stage, redone when the scale changes */
  private stills: { dev: number; c: HTMLCanvasElement }[] = [];

  /**
   * The selected cover faces front, in the middle; the others also face front, smaller, on the
   * sides and further back, overlapping each other. The smoothed cursor makes the covers slide on change.
   */
  draw(ctx: CanvasRenderingContext2D, v: FlowView): void {
    const count = v.stages.length + 1;
    // the strip has no end: the cursor moves without wrapping and each position shows the slot modulo
    const goal = v.goal;
    this.cur += (goal - this.cur) * 0.22;
    if (Math.abs(goal - this.cur) < 0.001) this.cur = goal;
    const dev = ctx.getTransform().a;

    // effects of the selected cover, like those of the portrait in fighter select:
    // on change, it does a little hop and the gold shadow arrives from the side it came from and settles behind;
    // the shadow glows pulsing, a light band passes every so often and the frame pulses.
    // Once confirmed (the roulette), everything stays steady and lit, with a flash when it stops on the pick.
    const { locked, landed, since } = v;
    const settle = 1 - (1 - Math.min(1, since / 14)) ** 3;
    const pulse = (Math.sin(v.t * 0.06) + 1) / 2;
    const fx: FlowFx = {
      hi: 1,
      pop: 0.07 * (1 - Math.min(1, since / 10)) ** 3,
      echo: v.dir * (5 + (1 - settle) * 22),
      glow: locked ? 0.6 + (landed ? Math.max(0, 1 - since / 20) * 0.4 : 0) : 0.25 + pulse * 0.25,
      frame: locked ? 0 : (Math.sin(v.t * 0.25) + 1) * 0.8,
      sweep: landed ? Math.min(1, since / 18) : locked ? -1 : (v.t % 160) / 50,
      flash: landed ? Math.max(0, 1 - since / 10) : 0,
    };

    // back to front: the ones furthest from the cursor first
    const base = Math.round(this.cur);
    const slots: number[] = [];
    for (let j = base - FLOW_REACH; j <= base + FLOW_REACH; j++) slots.push(j);
    slots.sort((a, b) => Math.abs(b - this.cur) - Math.abs(a - this.cur));
    for (const j of slots) {
      const d = j - this.cur;
      if (Math.abs(d) > FLOW_REACH) continue;
      const near = Math.min(1, Math.abs(d));
      const ease = near * near * (3 - 2 * near);
      // the middle one gets the same effects as the portrait in fighter select
      const hi = j === base ? 1 - ease : 0;
      const face = this.face(v, ((j % count) + count) % count, dev, ease, hi > 0 ? fx : null);
      ctx.save();
      // the ones at the ends fade in and out
      ctx.globalAlpha = Math.min(1, FLOW_REACH - Math.abs(d));
      drawCard(ctx, face, d, ease, hi > 0 ? { ...fx, hi } : null);
      ctx.restore();
    }

    // arrows on the sides, over the covers
    const bob = Math.sin(v.t * 0.15) * 1.5;
    ctx.save();
    for (const [ax, dir] of [
      [12 - bob - sideRoom(), -1],
      [W - 12 + bob + sideRoom(), 1],
    ] as const) {
      const arrow = (g: CanvasRenderingContext2D) => {
        g.beginPath();
        g.moveTo(ax + dir * 4, FLOW_CY);
        g.lineTo(ax - dir * 2, FLOW_CY - 6);
        g.lineTo(ax - dir * 2, FLOW_CY + 6);
        g.closePath();
        g.fill();
      };
      // soft dark shadow, blurred at low resolution (a full-resolution shadowBlur grows with the screen)
      drawBlurredShadow(ctx, { x: ax - 2, y: FLOW_CY - 6, w: 6, h: 12 }, 'rgba(0,0,0,0.8)', 4 * dev, arrow);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      arrow(ctx);
    }
    ctx.restore();
  }

  /** null for a stage with only a video (no still image): its cover keeps playing the video */
  private stillCover(stage: LoadedStage, idx: number, dev: number): HTMLCanvasElement | null {
    if (stage.backgroundVideo && !stage.background) return null;
    const hit = this.stills[idx];
    if (hit && hit.dev === dev) return hit.c;
    const c = document.createElement('canvas');
    c.width = Math.ceil(FLOW_CW * dev);
    c.height = Math.ceil(FLOW_CH * dev);
    const g = c.getContext('2d')!;
    const k = FLOW_CH / H;
    g.setTransform(dev, 0, 0, dev, 0, 0);
    g.translate((FLOW_CW - W * k) / 2, 0);
    g.scale(k, k);
    drawStage(g, stage, 0, undefined, true);
    this.stills[idx] = { dev, c };
    return c;
  }

  /** Draws cover `i` (stage or random) on a separate canvas. */
  private face(v: FlowView, i: number, dev: number, dim: number, fx: FlowFx | null): HTMLCanvasElement {
    const { stages } = v;
    const n = stages.length;
    const pw = Math.ceil(FLOW_CW * dev);
    const ph = Math.ceil(FLOW_CH * dev);
    const face = (this.faces[i] ??= document.createElement('canvas'));
    if (face.width !== pw || face.height !== ph) {
      face.width = pw;
      face.height = ph;
    }
    const g = face.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, pw, ph);
    g.setTransform(dev, 0, 0, dev, 0, 0);
    g.imageSmoothingEnabled = false;
    g.save();
    slantPath(g, 0, 0, FLOW_CW, FLOW_CH, FLOW_SKEW);
    g.clip();
    // only the cover in the middle plays its video; the others show the still image, drawn once
    const live = fx !== null;
    const thumb = (idx: number): void => {
      const still = live ? null : this.stillCover(stages[idx], idx, dev);
      if (still) {
        g.drawImage(still, 0, 0, FLOW_CW, FLOW_CH);
        return;
      }
      const k = FLOW_CH / H;
      g.save();
      g.translate((FLOW_CW - W * k) / 2, 0);
      g.scale(k, k);
      drawStage(g, stages[idx], v.t);
      g.restore();
    };
    if (i < n) {
      thumb(i);
    } else {
      // random: dark background and, when selected, the current stage passing behind
      if (i === v.index && v.shown !== null) {
        thumb(v.shown);
        g.fillStyle = 'rgba(0,0,0,0.6)';
      } else {
        const bg = g.createLinearGradient(0, 0, 0, FLOW_CH);
        bg.addColorStop(0, '#2a1f3d');
        bg.addColorStop(1, '#0c0a14');
        g.fillStyle = bg;
      }
      g.fillRect(0, 0, FLOW_CW, FLOW_CH);
      // in the pixel font (its letters fill the whole size: smaller than Anton's for the same height)
      drawName(g, '?', FLOW_CW / 2, FLOW_CH / 2 + 1, {
        align: 'center',
        side: 0,
        size: FLOW_CH * 0.45,
        look: v.look,
        face: DISPLAY,
      });
    }
    // glass highlight on top and veil on the side ones
    const gloss = g.createLinearGradient(0, 0, 0, FLOW_CH);
    gloss.addColorStop(0, 'rgba(255,255,255,0.16)');
    gloss.addColorStop(0.45, 'rgba(255,255,255,0)');
    g.fillStyle = gloss;
    g.fillRect(0, 0, FLOW_CW, FLOW_CH);
    if (fx && fx.sweep >= 0 && fx.sweep <= 1) {
      // diagonal light band crossing the cover
      const sx = -FLOW_CW * 0.4 + fx.sweep * FLOW_CW * 1.8;
      const band = g.createLinearGradient(sx - 26, 0, sx + 26, FLOW_CH);
      band.addColorStop(0, 'rgba(255,255,255,0)');
      band.addColorStop(0.5, 'rgba(255,255,255,0.4)');
      band.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = band;
      g.fillRect(0, 0, FLOW_CW, FLOW_CH);
    }
    if (fx && fx.flash > 0) {
      g.fillStyle = `rgba(255,255,255,${fx.flash * 0.8})`;
      g.fillRect(0, 0, FLOW_CW, FLOW_CH);
    }
    if (dim > 0) {
      g.fillStyle = `rgba(6,6,12,${0.55 * dim})`;
      g.fillRect(0, 0, FLOW_CW, FLOW_CH);
    }
    g.restore();
    g.strokeStyle = `rgba(255,255,255,${0.75 - 0.55 * dim})`;
    g.lineWidth = FLOW_BORDER;
    const inset = FLOW_BORDER / 2;
    slantPath(g, inset, inset, FLOW_CW - FLOW_BORDER, FLOW_CH - FLOW_BORDER, FLOW_SKEW - inset);
    g.stroke();
    return face;
  }
}

/**
 * A cover `d` positions from the cursor: slides sideways and recedes (gets smaller),
 * always facing front, without rotating.
 */
function drawCard(
  ctx: CanvasRenderingContext2D,
  face: HTMLCanvasElement,
  d: number,
  ease: number,
  fx: FlowFx | null,
): void {
  const side = Math.sign(d);
  const off = Math.abs(d) <= 1 ? d * FLOW_SIDE : side * (FLOW_SIDE + (Math.abs(d) - 1) * FLOW_STEP);
  // each row further out recedes more, so it's smaller than the inner one
  const depth = FLOW_DEPTH * (ease + Math.max(0, Math.abs(d) - 1) * FLOW_FARTHER);
  const s = (FLOW_EYE / (FLOW_EYE + depth)) * (1 + (fx ? fx.pop * fx.hi : 0));
  const cw = FLOW_CW * s;
  const ch = FLOW_CH * s;
  const x = W / 2 + off - cw / 2;
  const y = FLOW_CY - ch / 2;
  if (fx) {
    // black shadow behind and a bit below, offset toward the side the cover came from
    ctx.save();
    ctx.globalAlpha *= 0.8 * fx.hi;
    const skew = FLOW_SKEW * s;
    const bounds = { x: x + fx.echo - skew, y: y + 4, w: cw + skew * 2, h: ch };
    drawBlurredShadow(ctx, bounds, '#000', 14 * fx.glow * ctx.getTransform().a, g => {
      g.fillStyle = '#000';
      slantPath(g, x + fx.echo, y + 4, cw, ch, skew);
      g.fill();
    });
    ctx.fillStyle = '#000';
    slantPath(ctx, x + fx.echo, y + 4, cw, ch, skew);
    ctx.fill();
    ctx.restore();
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(face, x, y, cw, ch);
  ctx.restore();
  if (fx) {
    // frame pulsing around it (steady once confirmed)
    const pad = 2 + fx.frame;
    ctx.save();
    ctx.globalAlpha *= fx.hi;
    slantPath(ctx, x - pad, y - pad, cw + pad * 2, ch + pad * 2, FLOW_SKEW * s);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}
