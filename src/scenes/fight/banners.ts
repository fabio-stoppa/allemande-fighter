// Center-screen banners: ROUND, LUTEM!, K.O., TEMPO!, PERFEITO! and the end's "X VENCEU!" next to the winner.
import { H, W } from '../../core/config.ts';
import { INTRO_FRAMES, WIN_POSE_FRAME, type Match } from '../../core/match.ts';
import { drawText, textWidth } from '../../engine/render.ts';
import { drawBand, drawSlant, grownSlant, plateShine, slantPath, tiltedShadow } from '../../engine/ui.ts';
import { view } from '../../engine/view.ts';
import type { Fighter } from '../../core/fighter.ts';
import { drawStat, statLines, type StatRow } from './stats-panel.ts';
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
  winner: Fighter | null;
  /** the line on the dark plate under the name's */
  quote: string;
  /** the end zoom as it is now (null: none yet) */
  zoom: VictoryZoom | null;
  /** the end zoom once it's all the way in */
  endZoom: () => VictoryZoom | null;
  /** how far the camera has risen (whole pixels) */
  camY: number;
  /** the winner's sprite height (game pixels) */
  winnerHeight: number;
  /** the numbers under the plates (up to six lines) */
  rows: readonly StatRow[];
}

/** the plates always lean counter-clockwise (rising to the right), whichever side the winner is on */
const WIN_TILT = 0.1;
/** half the winner's width on screen, as a fraction of their sprite height (arms and cape included) */
const WIN_BODY = 0.3;
/** gap between the winner's body and the banner text */
const WIN_GAP = 6;
/** how far the plates reach behind the winner, as a fraction of half their width (past 1, cut at their middle) */
const WIN_TUCK = 1.1;
const WIN_TUCK_RISING = 0.9;
/** frames a winner's plate takes to shoot in, and how many the quote's waits for the name's */
const SWEEP = 22;
const SWEEP_QUOTE_LAG = 6;
/** frames the bars with the fight's numbers wait for the name's plate, and each line for the one before */
const SWEEP_STATS_LAG = 14;
const SWEEP_BAR_LAG = 3;
/**
 * Where the lines of numbers start, as a fraction of half the winner's width from their middle, clear of their
 * clothes: capes and coats spread much more behind the back than in front.
 */
const BAR_FROM_FRONT = 1.05;
const BAR_FROM_BACK = 1.4;
/** where each line comes out from, on the same scale: the lower ones from behind the coat or cape, past the legs */
const BAR_CUT = [0, 0.1, 0.35, 0.85, 0.85, 0.85] as const;
/** how far from the winner's middle the lines go at most */
const BAR_REACH = 245;
/** how far above the winner's middle the name's plate sits, leaving room for the numbers under it */
const WIN_RISE = 62;
/** the same with the winner on the right: lower, since there the plates rise toward their head */
const WIN_RISE_RIGHT = 56;
/**
 * The layers ahead of a plate, back to front, and how late each starts (fraction of the sweep), like the
 * blades of the screen transition (main.ts): the pale ones lead and the plate, last, catches up.
 */
const SWEEP_LAYERS = [
  { color: '#fef08a', lag: 0 },
  { color: '#facc15', lag: 0.12 },
] as const;
const SWEEP_PLATE_LAG = 0.24;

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
    // Decided once, from where the zoom will leave the winner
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
   * screen), with a shine passing over it now and then; the win quote on a dark plate under it. Both
   * shoot out from behind the winner's back. All of it next to the winner,
   * following the zoom: the text stops just outside their body and only the plates' ends tuck behind
   * it (the banners are drawn before the standing fighters, so the winner stays in front).
   */
  private drawWinBanner(ctx: CanvasRenderingContext2D, text: string, at: number, v: BannerView): void {
    const { winner, quote } = v;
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
    // how far a plate `w` long, centered at x, travels from fully hidden behind the winner
    const travel = (x: number, w: number) => side * (x - ax) + w / 2 + 10;
    // the plates are longer than the body is wide: only what's past its middle shows, so they come out of
    // the winner's back and never stick out on the other side
    const behindWinner = () => {
      ctx.beginPath();
      ctx.rect(side > 0 ? ax : ax - view.w * 2, -H, view.w * 2, H * 3);
      ctx.clip();
    };

    // every plate goes on past the text until well behind the body
    // (on the right the plates rise toward them: a shorter reach, or the end would show over their head)
    const reach = WIN_GAP + body * (side < 0 ? WIN_TUCK_RISING : WIN_TUCK);
    const pad = 12;
    const size = Math.min(16, (16 * (room - pad * 2)) / textWidth(ctx, text, 16));
    const tw = textWidth(ctx, text, size);
    const h = size + 12;
    const y = ay - (side < 0 ? WIN_RISE_RIGHT : WIN_RISE);
    // the plate runs from behind the body to past the text
    const w = reach + tw + pad * 2;
    const plateX = along((tw + pad * 2 - reach) / 2);
    const textX = along(pad + tw / 2);
    // how much higher a plate centered at x goes, to keep its distance from the name's leaning plate: laid
    // out for a winner on the left, whose plates come down toward them; on the right they go up instead
    const follow = (x: number) => (side < 0 ? 2 * WIN_TILT * (x - plateX) : 0);

    if (winner) {
      const quoteAt = at - SWEEP_QUOTE_LAG;
      if (quoteAt > 0) {
        const qPad = 8;
        const qSize = Math.min(8, (8 * (room - qPad * 2)) / textWidth(ctx, quote, 8, 'body'));
        const qtw = textWidth(ctx, quote, qSize, 'body');
        const qh = qSize + 9;
        const qw = reach + qtw + qPad * 2;
        const quoteX = along((qtw + qPad * 2 - reach) / 2);
        ctx.save();
        behindWinner();
        ctx.translate(quoteX, y + h / 2 + qh / 2 + 6 - follow(quoteX));
        ctx.rotate(-WIN_TILT);
        sweepIn(ctx, quoteAt, side, travel(quoteX, qw), qw, qh, 5);
        plateShadow(ctx, qw, qh, 5);
        drawSlant(ctx, -qw / 2, -qh / 2, qw, qh, { skew: 5, stroke: '#facc15', lineWidth: 1 });
        drawText(ctx, quote, side * (reach / 2), 0.5, { size: qSize, font: 'body', shadow: false });
        ctx.restore();
      }
    }

    ctx.save();
    behindWinner();
    ctx.translate(plateX, y);
    ctx.rotate(-WIN_TILT);
    sweepIn(ctx, at, side, travel(plateX, w), w, h, 7);
    plateShadow(ctx, w, h, 7);
    drawSlant(ctx, -w / 2, -h / 2, w, h, { skew: 7, fill: '#facc15', stroke: '#111', lineWidth: 1.5 });
    slantPath(ctx, -w / 2, -h / 2, w, h, 7);
    if (at >= SWEEP) plateShine(ctx, w, h, at - SWEEP);
    drawText(ctx, text, textX - plateX, 0.5, { size, color: '#111', shadow: false });
    ctx.restore();
  }

  /**
   * End of the fight: the bars with its numbers, shooting out from behind the winner under the name's plate, one
   * line after another, all parallel to it. Drawn over whoever is lying on the floor and
   * under the winner, with the ctx as for `draw`.
   */
  drawStats(ctx: CanvasRenderingContext2D, a: Announcement, v: BannerView): void {
    const { winner } = v;
    const at = this.at - SWEEP_STATS_LAG;
    if (a.kind !== 'end' || !winner || !v.zoom || at <= 0) return;
    const { ax, z } = v.zoom;
    const ay = v.zoom.ay + v.camY;
    const body = v.winnerHeight * WIN_BODY * z;
    const dir = this.side;
    const room = (dir > 0 ? view.w - ax : ax) - 10;
    const from = body * (dir === winner.facing ? BAR_FROM_FRONT : BAR_FROM_BACK);
    // distances along a line are from the winner's middle
    const reach = Math.min(BAR_REACH, room);
    // every shadow first, so none falls on a neighbor
    for (const shadow of [true, false]) {
      statLines(dir, v.rows.length).forEach(({ y, h, skew }, line) => {
        const barAt = at - line * SWEEP_BAR_LAG;
        if (barAt <= 0) return;
        // cut off behind the winner, or it'd show between their legs
        const cut = ax + dir * body * BAR_CUT[line];
        ctx.save();
        ctx.beginPath();
        ctx.rect(dir > 0 ? cut : cut - view.w * 2, -H, view.w * 2, H * 3);
        ctx.clip();
        ctx.translate(ax, ay + y);
        ctx.rotate(-WIN_TILT);
        // sweepIn works around the plate's middle
        const mid = (dir * reach) / 2;
        ctx.translate(mid, 0);
        sweepIn(ctx, barAt, dir, reach + 10, reach, h, skew);
        ctx.translate(-mid, 0);
        // the bar goes on behind the winner
        const data = { rows: v.rows, winner: winner.side, at: barAt - SWEEP };
        drawStat(ctx, line, dir, { root: 0, from, to: reach }, data, shadow);
        ctx.restore();
      });
    }
  }
}

/**
 * Moves a w×h plate centered at the origin to where it is `at` frames into its sweep toward `side`, `dist`
 * long, and draws the lighter layers running ahead of it. It shoots in and settles, like the transition.
 */
function sweepIn(
  ctx: CanvasRenderingContext2D,
  at: number,
  side: number,
  dist: number,
  w: number,
  h: number,
  skew: number,
): void {
  if (at >= SWEEP) return;
  // how far behind its final spot something that starts `lag` late still is
  const behind = (lag: number) => {
    const q = Math.max(0, (at / SWEEP - lag) / (1 - lag));
    return dist * (1 - q) ** 2;
  };
  const plate = behind(SWEEP_PLATE_LAG);
  for (const { color, lag } of SWEEP_LAYERS) {
    // from the plate's tail to the layer's own head
    const head = behind(lag);
    const x = side > 0 ? -w / 2 - plate : -w / 2 + head;
    drawSlant(ctx, x, -h / 2, w + plate - head, h, { skew, fill: color });
  }
  ctx.translate(-side * plate, 0);
}

/** The solid black shadow of a w×h plate centered at the origin, like the HUD bars'. */
function plateShadow(ctx: CanvasRenderingContext2D, w: number, h: number, skew: number): void {
  tiltedShadow(ctx, 0, 0, true, () => grownSlant(ctx, -w / 2, -h / 2, w, h, skew, 3));
}
