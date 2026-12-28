// Center-screen banners: ROUND, LUTEM!, K.O., TEMPO!, PERFEITO! and the end's "X VENCEU!" next to the winner.
import { H, W } from '../../core/config.ts';
import { INTRO_FRAMES, WIN_POSE_FRAME, type Match } from '../../core/match.ts';
import { drawText, textWidth } from '../../engine/render.ts';
import { drawBand, drawSlant, slantPath } from '../../engine/ui.ts';
import { view } from '../../engine/view.ts';
import type { VictoryZoom } from './victory.ts';

export type AnnounceKind = 'round' | 'fight' | 'ko' | 'winner' | 'end';

/** What the center-screen banner shows now (empty text: nothing). */
export interface Announcement {
  text: string;
  kind: AnnounceKind;
}

/** The banner for the match as it is now; `slowmo`: the knockout slow motion is still going. */
export function announcement(m: Match, slowmo: boolean): Announcement {
  if (m.phase === 'intro') {
    if (m.phaseT < INTRO_FRAMES - 45) return { text: `ROUND ${m.round}`, kind: 'round' };
    return { text: 'LUTEM!', kind: 'fight' };
  }
  if (m.phase === 'ko') {
    if (slowmo) return { text: '', kind: 'ko' };
    const text = m.roundEndReason === 'ko' ? 'K.O.' : 'TEMPO!';
    if (m.phaseT < WIN_POSE_FRAME) return { text, kind: 'ko' };
    // in the win pose: "PERFEITO!" if the winner took no hits; otherwise the K.O./TEMPO! stays
    const w = m.roundWinner;
    return { text: w && w.hp >= w.maxHp ? 'PERFEITO!' : text, kind: 'winner' };
  }
  if (m.phase === 'end' && m.matchWinner)
    return { text: `${m.matchWinner.def.name.toUpperCase()} VENCEU!`, kind: 'end' };
  return { text: '', kind: 'round' };
}

/** What the end banner needs to sit next to the winner. */
export interface BannerView {
  match: Match;
  /** the end zoom as it is now (null: none yet) */
  zoom: VictoryZoom | null;
  /** the end zoom once it's all the way in */
  endZoom: () => VictoryZoom | null;
  /** how far the camera has risen (whole pixels) */
  camY: number;
  /** the winner's sprite height (game pixels) */
  winnerHeight: number;
}

const WIN_TILT = 0.1;
/** half the winner's width on screen, as a fraction of their sprite height (arms and cape included) */
const WIN_BODY = 0.3;
/** gap between the winner's body and the banner text, and how far the plate's end tucks behind them */
const WIN_GAP = 6;
const WIN_TUCK = 18;

export class Banners {
  /** the banner on screen, and for how many frames */
  private shown = '';
  private at = 0;
  /** screen half the end banner goes to (-1 left, 1 right): opposite to where the winner lands after the zoom */
  private side = 0;

  /** Counts how many frames the current banner has been on screen (once per frame). */
  tick(a: Announcement): void {
    if (a.text !== this.shown) {
      this.shown = a.text;
      this.at = 0;
    }
    this.at++;
  }

  /** Center-screen banner, behind the fighters. */
  draw(ctx: CanvasRenderingContext2D, a: Announcement, v: BannerView): void {
    const { text, kind: shown } = a;
    if (!text) return;
    // in the win pose without "PERFEITO!", the banner stays the K.O. one
    const kind = shown === 'winner' && text !== 'PERFEITO!' ? 'ko' : shown;
    const at = this.at;
    const reveal = Math.min(1, at / 6);
    const cy = H / 2 - 12;
    // end of the fight: the banner goes on the winner's side facing the middle of the screen.
    // Decided from where the zoom will leave the winner: next to a wall the zoom can't push them across
    // the middle, so the side they were on relative to the loser isn't enough
    if (kind === 'end' && !this.side) {
      const end = v.endZoom();
      this.side = end && end.ax < view.w / 2 ? 1 : -1;
    }
    const cx = view.w / 2;
    const room = W - 40; // the same text size on every screen

    if (kind === 'end') return this.drawWinBanner(ctx, text, at, v);
    const lineColor = kind === 'ko' ? '#ef4444' : '#facc15';
    drawBand(ctx, cy, kind === 'round' ? 34 : 50, { color: lineColor, reveal, width: view.w });

    // comes in big and shrinks, as in the arcades
    const pop = Math.max(0, 1 - at / 8);
    const scale = 1 + pop * 0.9;
    const base = kind === 'fight' || kind === 'winner' ? 30 : kind === 'ko' ? 36 : kind === 'round' ? 18 : 16;
    const size = Math.min(base, room / text.length);
    const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
    if (kind === 'ko') {
      g.addColorStop(0, '#fecaca');
      g.addColorStop(0.5, '#ef4444');
      g.addColorStop(1, '#7f1d1d');
    } else if (kind === 'round') {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#a1a1aa');
    } else {
      g.addColorStop(0, '#fef9c3');
      g.addColorStop(0.5, '#facc15');
      g.addColorStop(1, '#ea580c');
    }
    // K.O. shakes a little
    const jitter = kind === 'ko' && at < 20 ? (Math.random() - 0.5) * 3 : 0;
    ctx.save();
    ctx.globalAlpha = 1 - pop * 0.7;
    ctx.translate(cx + jitter, cy + jitter);
    ctx.scale(scale, scale);
    drawText(ctx, text, 0, 0, { size, color: g, outline: '#111' });
    ctx.restore();
  }

  /**
   * End of the fight: "X VENCEU!" on a tilted yellow plate (the same stamp as PRONTO! on the select
   * screen), slapped in big and settling, with a shine passing over it now and then; the win quote
   * on a dark plate under it, sliding in. All of it next to the winner,
   * following the zoom: the text stops just outside their body and only the plates' ends tuck behind
   * it (the banners are drawn before the standing fighters, so the winner stays in front).
   */
  private drawWinBanner(ctx: CanvasRenderingContext2D, text: string, at: number, v: BannerView): void {
    const winner = v.match.matchWinner;
    // side: from the winner toward the banner
    const side = this.side;
    const zoom = v.zoom;
    const ax = zoom?.ax ?? view.w / 2;
    const ay = (zoom?.ay ?? H / 2) + v.camY;
    const body = winner ? v.winnerHeight * WIN_BODY * (zoom?.z ?? 1) : 0;
    // where the text may start: just outside the body
    const start = ax + side * (body + WIN_GAP);
    const room = Math.max(80, side > 0 ? view.w - 8 - start : start - 8);
    // a position measured from `start`, away from the winner
    const along = (u: number) => start + side * u;
    const tilt = -side * WIN_TILT;
    const pop = Math.max(0, 1 - at / 7);

    const pad = 12;
    const size = Math.min(16, (16 * (room - pad * 2)) / textWidth(ctx, text, 16));
    const tw = textWidth(ctx, text, size);
    const h = size + 12;
    const y = ay - 12;
    // the plate runs from WIN_TUCK behind the body's edge to past the text
    const w = WIN_TUCK + tw + pad * 2;
    const plateX = along((tw + pad * 2 - WIN_TUCK) / 2);
    const textX = along(pad + tw / 2);

    if (winner) {
      // quote: slides out from under the plate
      const slide = easeOutBack(Math.min(1, Math.max(0, (at - 6) / 12)));
      if (slide > 0) {
        const quote = `"${winner.def.quotes.win}"`;
        const qPad = 8;
        const qSize = Math.min(8, (8 * (room - qPad * 2)) / textWidth(ctx, quote, 8, 'body'));
        const qtw = textWidth(ctx, quote, qSize, 'body');
        const qh = qSize + 9;
        const qTuck = WIN_TUCK * 0.6;
        const qw = qTuck + qtw + qPad * 2;
        ctx.save();
        ctx.translate(along((qtw + qPad * 2 - qTuck) / 2), y + h / 2 + 4 + slide * (qh / 2 + 2));
        ctx.rotate(tilt * 0.6);
        ctx.globalAlpha = Math.min(1, slide * 1.5);
        drawSlant(ctx, -qw / 2, -qh / 2, qw, qh, { skew: 5, stroke: '#facc15', lineWidth: 1, drop: 2 });
        drawText(ctx, quote, side * (qTuck / 2), 0.5, { size: qSize, font: 'body', shadow: false });
        ctx.restore();
      }
    }

    ctx.save();
    ctx.translate(plateX, y);
    ctx.rotate(tilt);
    ctx.scale(1 + pop * 1.2, 1 + pop * 1.2);
    ctx.globalAlpha = 1 - pop * 0.6;
    const fill = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    fill.addColorStop(0, '#fef08a');
    fill.addColorStop(0.5, '#facc15');
    fill.addColorStop(1, '#eab308');
    drawSlant(ctx, -w / 2, -h / 2, w, h, { skew: 7, fill, stroke: '#111', lineWidth: 1.5, drop: 3 });
    slantPath(ctx, -w / 2, -h / 2, w, h, 7);
    plateShine(ctx, w, h, at);
    drawText(ctx, text, textX - plateX, 0.5, { size, color: '#111', shadow: false });
    ctx.restore();
  }
}

/** Overshoots a little past 1 and settles back (the quote plate sliding in). */
function easeOutBack(k: number): number {
  const c = 1.7;
  return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2;
}

/** A shine sweeping across a plate: a slanted white strip, clipped to the plate's path (current path). */
function plateShine(ctx: CanvasRenderingContext2D, w: number, h: number, at: number): void {
  const pass = ((at % 150) / 40) * (w + 40) - w / 2 - 20;
  if (pass > w / 2 + 20) return;
  ctx.save();
  ctx.clip();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(pass, -h);
  ctx.lineTo(pass + 10, -h);
  ctx.lineTo(pass - 4, h);
  ctx.lineTo(pass - 14, h);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
