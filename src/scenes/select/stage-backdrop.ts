// Stage select's background: the picked stage, live, with a wandering camera, glitches and TV noise.
import { H } from '../../core/config.ts';
import type { LoadedStage } from '../../content/loader.ts';
import { cameraFor, cameraRange, drawStage } from '../../engine/stage.ts';
import { sideRoom, view } from '../../engine/view.ts';

/**
 * The live background stage: the camera wanders side to side and the zoom breathes slowly; on stage
 * change (`shownT` frames ago), a zoom "punch"; every so often, a digital glitch (image blocks jump
 * sideways and red and cyan bands pass). `t`: screen frame.
 */
export function drawLiveStage(g: CanvasRenderingContext2D, stage: LoadedStage, t: number, shownT: number): void {
  g.save();
  g.translate(-sideRoom(), 0); // x = 0 is the screen's left edge
  liveStage(g, stage, t, shownT);
  g.restore();
}

function liveStage(g: CanvasRenderingContext2D, stage: LoadedStage, t: number, shownT: number): void {
  const W = view.w;
  // all slow: the camera takes ~40 s to go from one side to the other and back
  const punch = (1 - Math.min(1, shownT / 30)) ** 3;
  const zoom = 1.06 + Math.sin(t * 0.0035) * 0.015 + punch * 0.05;
  const camX = cameraFor(stage, W / 2 + ((Math.sin(t * 0.0016) + 1) / 2) * cameraRange(stage, W), W);
  // the zoom point also wanders a bit
  const fx = W / 2 + Math.sin(t * 0.0022) * 16;
  const fy = H / 2 + Math.cos(t * 0.0018) * 6;
  g.save();
  g.translate(fx, fy);
  g.scale(zoom, zoom);
  g.translate(-fx, -fy);
  drawStage(g, stage, t, camX, false, W);
  g.restore();
  if (punch > 0.5) {
    g.fillStyle = `rgba(255,255,255,${(punch - 0.5) * 0.3})`;
    g.fillRect(0, 0, W, H);
  }

  // glitch: ~every 2.5 s, 8 frames
  const cycle = Math.floor(t / 150);
  const phase = t % 150;
  if (phase >= 8) return;
  const rnd = (n: number): number => {
    const v = Math.sin((cycle * 31 + Math.floor(t / 2) * 7 + n) * 12.9898) * 43758.5453;
    return v - Math.floor(v);
  };
  const k = g.getTransform().a;
  const src = g.canvas;
  for (let i = 0; i < 5; i++) {
    const by = rnd(i) * H;
    const bh = 3 + rnd(i + 10) * 18;
    const bx = rnd(i + 20) * W * 0.6;
    const bw = W * 0.3 + rnd(i + 30) * W * 0.7;
    const dx = (rnd(i + 40) - 0.5) * 36;
    g.drawImage(src, bx * k, by * k, Math.min(bw, W - bx) * k, bh * k, bx + dx, by, Math.min(bw, W - bx), bh);
  }
  g.save();
  g.globalCompositeOperation = 'screen';
  for (const [n, color] of [
    [50, 'rgba(255,40,80,0.22)'],
    [60, 'rgba(40,220,255,0.22)'],
  ] as const) {
    g.fillStyle = color;
    g.fillRect(0, rnd(n) * H, W, 2 + rnd(n + 1) * 10);
  }
  g.restore();
}

/** TV noise: light horizontal streaks scattered over the screen (`t`: screen frame, so it changes every frame). */
export function drawNoise(ctx: CanvasRenderingContext2D, alpha: number, t: number): void {
  ctx.save();
  for (let i = 0; i < 60; i++) {
    const r = Math.sin((t + 1) * 91.7 + i * 12.9898) * 43758.5453;
    const v = r - Math.floor(r);
    const y = v * H;
    const w = 20 + ((v * 977) % 1) * 180;
    const x = ((v * 7919) % 1) * view.w - sideRoom() - w / 2;
    ctx.fillStyle = `rgba(255,255,255,${alpha * (0.3 + ((v * 31) % 1) * 0.7)})`;
    ctx.fillRect(x, y, w, 1 + ((v * 13) % 1) * 1.5);
  }
  ctx.restore();
}
