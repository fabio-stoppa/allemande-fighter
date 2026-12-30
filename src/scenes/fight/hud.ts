// The fight's HUD: portraits, life bars, names, rounds won, clock, special meters, combo and punish plates.
import { H, METER, W } from '../../core/config.ts';
import type { Fighter } from '../../core/fighter.ts';
import { overlaid } from '../../core/light.ts';
import type { Match } from '../../core/match.ts';
import type { LoadedFighter, LoadedStage, Portrayed } from '../../content/loader.ts';
import { SLAB } from '../../engine/fonts.ts';
import { PALETTE } from '../../engine/logo.ts';
import { drawText, textWidth } from '../../engine/render.ts';
import { stageGlowAt, stageLightAt, stageRimAt } from '../../engine/stage.ts';
import { drawSlant, drawSlantPortrait, slantPath, grownSlant, tiltedShadow } from '../../engine/ui.ts';
import { sideRoom, view } from '../../engine/view.ts';

const BAR_H = 12;
const BAR_Y = 9;
const BAR_SKEW = 5;
/** slant of the bars (sideways shift per pixel upward); the portrait uses the same */
const SLOPE = BAR_SKEW / BAR_H;
const PORTRAIT = 34;
/** how far the top HUD (portraits, life bars, names, rounds, clock) sits below the screen edge */
const HUD_DROP = 6;
/**
 * HUD lighting: the stage's light colors are rounded to multiples of this, so the lit portraits are
 * rebuilt only when the light really changes (the camera pans). The edge light is overlaid like the
 * sprites' rim light, at this strength.
 */
const HUD_LIGHT_STEP = 16;
const HUD_GLOW_ALPHA = 0.8;
/** the life bars' edge, before the light */
const BAR_EDGE = '#e5e5e5';
const PORTRAIT_W = 46;
const PORTRAIT_SKEW = PORTRAIT * SLOPE;
/** how far the portrait frame drops so the head pokes out over the top */
const PORTRAIT_POP = 8;
/** how far the portrait moves toward the screen center inside the frame */
const PORTRAIT_SHIFT = 6;
// the bar starts right after the portrait, with an equal gap top to bottom (both edges are parallel)
const BAR_X = 6 + PORTRAIT_W + 4 - (9 - 6) * SLOPE - BAR_SKEW;
const BAR_W = 216 - BAR_X;
const METER_W = 104;
/** how far the clock shield's hard black drop shadow sits below it */
const CLOCK_DROP = 2;
/** how far that shadow is turned (radians) */
const CLOCK_TILT = (6 * Math.PI) / 180;
const SIDE_COLORS = ['#ef4444', '#38bdf8'];
/** special meter while charging (the same for both sides): a dull purple; full (MAX) turns bright blue */
const METER_COLOR = ['#8b72b8', '#5a4387'];
/** frames the special meter shakes, flashes and glows after it fills up */
const METER_POP = 36;
/** how far it shakes at the start (px), and how big the blue glow around it gets (px) */
const METER_POP_SHAKE = 3;
const METER_POP_GLOW = 14;
const COMBO_LIFE = 70;
/** frames the "PUNIÇÃO!" plate stays (a hit on someone recovering), under the combo counter */
const PUNISH_LIFE = 60;
const PUNISH_Y = 100;
/** combo count from which "COMBO MONSTRO!" shows up; the announcer shouts at every multiple of it */
export const MONSTER_COMBO = 5;
/** Thickness of the black outline around the life bars and the special meter. */
const BAR_OUTLINE = 1;
/** How far the round diamonds' black shadows are turned (more than the bars: a small shape hardly shows a small turn). */
const DIAMOND_TILT = (10 * Math.PI) / 180;

interface ComboShow {
  hits: number;
  life: number;
  /** shake strength (px), kicked by each hit and dying out */
  shake: number;
}

/** What the HUD shows, read fresh every frame. */
export interface HudView {
  match: Match;
  /** each side's teacher, as fighting (life and colors applied) */
  defs: readonly [LoadedFighter, LoadedFighter];
  stage: LoadedStage;
  /** screen frame (blinks and pulses) */
  t: number;
  pixelArt: boolean;
  /** each side's tag next to the name: 1P, 2P, CPU or TREINO */
  tags: readonly [string, string];
}

/** What the bonus stage's HUD shows. */
export interface BonusHudView extends Pick<HudView, 'stage' | 't' | 'pixelArt'> {
  fighter: Fighter;
  def: LoadedFighter;
  /** the car's life */
  car: Fighter;
  /** and its portrait */
  carArt: Portrayed;
  hits: number;
  secondsLeft: number;
}

export class Hud {
  /** the HUD on its own canvas, for drawing it see-through (made on first use) */
  private layer: CanvasRenderingContext2D | null = null;
  /** the life each bar shows: drains toward the real one after the hit, leaving the red "recent damage" */
  private shownHp: [number, number];
  /** shake of each side's life bar and portrait when that fighter gets hit */
  private shake: [number, number] = [0, 0];
  /** frames left of each side's "meter full" shake and glow (METER_POP down to 0) */
  private meterPop: [number, number] = [0, 0];
  private combos: [ComboShow, ComboShow] = [
    { hits: 0, life: 0, shake: 0 },
    { hits: 0, life: 0, shake: 0 },
  ];
  /** frames left of each side's "PUNIÇÃO!" plate (that side landed a punish counter) */
  private punish: [number, number] = [0, 0];

  /** `hp`: each side's full life. */
  constructor(hp: [number, number]) {
    this.shownHp = [...hp];
  }

  /** A new round: full bars, no combo counters. */
  newRound(hp: [number, number]): void {
    this.shownHp = [...hp];
    this.combos = [
      { hits: 0, life: 0, shake: 0 },
      { hits: 0, life: 0, shake: 0 },
    ];
  }

  /** Once per screen frame: the bars drain and everything that pops dies out. */
  update(fighters: readonly Fighter[]): void {
    fighters.forEach((f, i) => {
      const diff = this.shownHp[i] - f.hp;
      if (f.flash === 0 && diff > 0) this.shownHp[i] -= Math.max(0.4, diff * 0.08);
      if (this.shownHp[i] < f.hp) this.shownHp[i] = f.hp;
    });
    this.shake = this.shake.map(v => (v > 0.3 ? v * 0.85 : 0)) as [number, number];
    this.meterPop = this.meterPop.map(v => Math.max(0, v - 1)) as [number, number];
    for (const c of this.combos) {
      if (c.life > 0) c.life--;
      c.shake = c.shake > 0.3 ? c.shake * 0.85 : 0;
    }
    for (const i of [0, 1] as const) if (this.punish[i] > 0) this.punish[i]--;
  }

  /** Shakes the side's portrait and life bar at least `amount` px (it got hit or blocked). */
  shakeSide(side: number, amount: number): void {
    this.shake[side] = Math.max(this.shake[side], amount);
  }

  /** The side's special meter just filled up: it shakes, flashes and glows. */
  meterFull(side: number): void {
    this.meterPop[side] = METER_POP;
  }

  /** The combo counter in the attacker's corner, at `hits`, shaking `shake` px. */
  showCombo(attacker: number, hits: number, shake: number): void {
    this.combos[attacker] = { hits, life: COMBO_LIFE, shake };
  }

  /** "PUNIÇÃO!" in the corner of the side that landed a punish counter. */
  showPunish(side: number): void {
    this.punish[side] = PUNISH_LIFE;
  }

  /**
   * Portraits, life bars, names, rounds won and the special meters, then the clock. In the centered W-wide
   * area (the caller moves there), so the bars stay next to the clock on a wide screen.
   */
  draw(ctx: CanvasRenderingContext2D, v: HudView, alpha = 1): void {
    if (alpha < 1) return this.drawSeeThrough(ctx, alpha, g => this.draw(g, v));
    const m = v.match;
    m.fighters.forEach((f, i) => {
      const left = i === 0;
      const def = v.defs[i];
      // the right side is the left one mirrored
      const X = (x: number, w: number) => (left ? x : W - x - w);

      // shake of whoever got hit: portrait, bar, name and rounds (the special meter stays still)
      const shake = this.shake[i];
      ctx.save();
      ctx.translate(0, HUD_DROP);
      if (shake > 0)
        ctx.translate(Math.round((Math.random() - 0.5) * 2 * shake), Math.round((Math.random() - 0.5) * shake));

      this.drawFace(ctx, v, def, i);

      // life
      const bx = X(BAR_X, BAR_W);
      const by = BAR_Y;
      this.drawLifeBar(ctx, v, f, bx, by, left);

      this.drawNameTab(ctx, def.name.toUpperCase(), v.tags[i], i);

      // rounds won: diamonds next to the clock
      for (let r = 0; r < m.roundsToWin; r++) {
        const cx = left ? BAR_X + BAR_W - 6 - r * 11 : W - BAR_X - BAR_W + 6 + r * 11;
        drawDiamond(ctx, cx, by + BAR_H + 7, 4, r < f.roundsWon, left);
      }

      ctx.restore();

      // special meter, at the bottom
      this.drawMeter(ctx, f, X(10, METER_W), H - 13, left, v.t);
    });
    drawClock(ctx, m.secondsLeft, v.t);
  }

  /**
   * The whole HUD at `alpha`, through a layer of its own: its pieces overlap (plates, bars, portraits), so
   * fading them one by one would show each through the other.
   */
  private drawSeeThrough(
    ctx: CanvasRenderingContext2D,
    alpha: number,
    draw: (g: CanvasRenderingContext2D) => void,
  ): void {
    const { width, height } = ctx.canvas;
    const g = (this.layer ??= document.createElement('canvas').getContext('2d')!);
    if (g.canvas.width !== width || g.canvas.height !== height) {
      g.canvas.width = width;
      g.canvas.height = height;
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, width, height);
    g.setTransform(ctx.getTransform());
    g.imageSmoothingEnabled = ctx.imageSmoothingEnabled;
    draw(g);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.drawImage(g.canvas, 0, 0);
    ctx.restore();
  }

  /** Slanted portrait (the right one faces the center). */
  private drawFace(
    ctx: CanvasRenderingContext2D,
    v: Pick<HudView, 'stage' | 'pixelArt'>,
    def: LoadedFighter | Portrayed,
    i: number,
    mirror = i === 1,
  ): void {
    const left = i === 0;
    const X = (x: number, w: number) => (left ? x : W - x - w);
    const sk = (k: number) => (left ? k : -k);
    // the frame starts PORTRAIT_POP lower and the head pokes out over it
    // solid black shadow, like the bars': the frame's shape, 4px bigger and turned a little behind it
    const frameH = PORTRAIT - PORTRAIT_POP;
    const px = X(6, PORTRAIT_W);
    const py = 6 + PORTRAIT_POP;
    tiltedShadow(ctx, px + PORTRAIT_W / 2, py + frameH / 2, left, () =>
      grownSlant(ctx, px, py, PORTRAIT_W, frameH, sk(frameH * SLOPE), 4),
    );
    drawSlantPortrait(ctx, def, X(6, PORTRAIT_W), 6, PORTRAIT_W, PORTRAIT, sk(PORTRAIT_SKEW), {
      mirror,
      pixelArt: v.pixelArt,
      stroke: '#facc15',
      border: 1.5,
      popOut: PORTRAIT_POP,
      // same size as the frame, shifted PORTRAIT_SHIFT toward the screen center
      image: { x: X(6 + PORTRAIT_SHIFT, PORTRAIT_W), y: 6, w: PORTRAIT_W, h: PORTRAIT },
      // on a wide screen the hair isn't cut by the screen edge: it melts into the stage instead
      fade: sideRoom() > 0 ? { layer: i } : undefined,
      light: hudLight(v.stage, sideRoom() + X(6, PORTRAIT_W) + PORTRAIT_W / 2),
    });
  }

  /** Name on a tab below the bar, with the player tag. */
  private drawNameTab(ctx: CanvasRenderingContext2D, name: string, tag: string, i: number): void {
    const left = i === 0;
    const sk = (k: number) => (left ? k : -k);
    const y = BAR_Y + BAR_H;
    const tagW = textWidth(ctx, tag, 5) + 8;
    const tabW = tagW + textWidth(ctx, name, 7) + 14;
    const tx = left ? BAR_X + 2 : W - BAR_X - 2 - tabW;
    drawSlant(ctx, tx, y + 2, tabW, 11, { skew: sk(-4), fill: 'rgba(0,0,0,0.75)' });
    const tagX = left ? tx + 3 : tx + tabW - 3 - tagW;
    drawSlant(ctx, tagX, y + 4, tagW, 7, { skew: sk(-2), fill: SIDE_COLORS[i] });
    drawText(ctx, tag, tagX + tagW / 2, y + 7.5, { size: 5, shadow: false });
    drawText(ctx, name, left ? tagX + tagW + 5 : tagX - 5, y + 7.5, { size: 7, align: left ? 'left' : 'right' });
  }

  /**
   * The bonus stage's HUD: the teacher on the left (nothing hurts them: no life bar, the hits landed instead),
   * the car's life on the right, the clock and the teacher's special meter.
   */
  drawBonus(ctx: CanvasRenderingContext2D, v: BonusHudView, alpha = 1): void {
    if (alpha < 1) return this.drawSeeThrough(ctx, alpha, g => this.drawBonus(g, v));
    ctx.save();
    ctx.translate(0, HUD_DROP);
    this.drawFace(ctx, v, v.def, 0);
    drawText(ctx, `GOLPES ${v.hits}`, BAR_X + 8, BAR_Y + BAR_H / 2, { size: 8, align: 'left', color: '#facc15' });
    this.drawNameTab(ctx, v.def.name.toUpperCase(), '1P', 0);
    ctx.restore();

    ctx.save();
    ctx.translate(0, HUD_DROP);
    const shake = this.shake[1];
    if (shake > 0)
      ctx.translate(Math.round((Math.random() - 0.5) * 2 * shake), Math.round((Math.random() - 0.5) * shake));
    // its art already faces left (the teachers' faces right)
    if (v.carArt.portrait) this.drawFace(ctx, v, v.carArt, 1, false);
    this.drawLifeBar(ctx, v, v.car, W - BAR_X - BAR_W, BAR_Y, false);
    this.drawNameTab(ctx, 'CARRO', 'BÔNUS', 1);
    ctx.restore();

    this.drawMeter(ctx, v.fighter, 10, H - 13, true, v.t);
    drawClock(ctx, v.secondsLeft, v.t);
  }

  /** Slanted life bar: dark empty part, recent damage in red, life in yellow; drains toward the clock. */
  private drawLifeBar(
    ctx: CanvasRenderingContext2D,
    v: Pick<HudView, 'stage' | 't'>,
    f: Fighter,
    x: number,
    y: number,
    left: boolean,
  ): void {
    const skew = left ? BAR_SKEW : -BAR_SKEW;
    const shown = Math.max(0, this.shownHp[f.side] / f.maxHp) * BAR_W;
    const real = Math.max(0, f.hp / f.maxHp) * BAR_W;
    const danger = f.hp / f.maxHp <= 0.25;

    // black shadow: the bar's shape, 4px bigger and turned a little behind it
    tiltedShadow(ctx, x + BAR_W / 2, y + BAR_H / 2, left, () => grownSlant(ctx, x, y, BAR_W, BAR_H, skew, 4));
    trueOutline(ctx, () => slantPath(ctx, x, y, BAR_W, BAR_H, skew));

    ctx.save();
    slantPath(ctx, x, y, BAR_W, BAR_H, skew);
    ctx.clip();
    const empty = ctx.createLinearGradient(0, y, 0, y + BAR_H);
    empty.addColorStop(0, '#3b0a0a');
    empty.addColorStop(1, '#1c0505');
    ctx.fillStyle = empty;
    ctx.fillRect(x - 10, y, BAR_W + 20, BAR_H);
    // recent damage (fades slowly); the bar is wider than the box because of the slant
    const over = BAR_SKEW;
    const fill = (w: number) => (left ? [x + BAR_W - w, w + over] : [x - over, w + over]);
    if (shown > real) {
      const [sx, sw] = fill(shown);
      ctx.fillStyle = f.flash > 0 ? '#fff' : '#ef4444';
      ctx.fillRect(sx, y, sw, BAR_H);
    }
    if (real > 0) {
      const life = ctx.createLinearGradient(0, y, 0, y + BAR_H);
      if (danger) {
        const pulse = (Math.sin(v.t * 0.3) + 1) / 2;
        life.addColorStop(0, pulse > 0.5 ? '#fca5a5' : '#f87171');
        life.addColorStop(1, '#b91c1c');
      } else {
        life.addColorStop(0, '#fef08a');
        life.addColorStop(0.5, '#facc15');
        life.addColorStop(1, '#ea580c');
      }
      ctx.fillStyle = life;
      const [rx, rw] = fill(real);
      ctx.fillRect(rx, y, rw, BAR_H);
    }
    // top highlight
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x - 10, y + 1, BAR_W + 20, 2);
    ctx.restore();

    slantPath(ctx, x, y, BAR_W, BAR_H, skew);
    // the stage's light catches the plate's edge
    ctx.strokeStyle = litEdge(v.stage, sideRoom() + x + BAR_W / 2);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  /** Special meter: fills by fighting; when full, blinks "MAX" and glows (a MAX special is ready). */
  private drawMeter(ctx: CanvasRenderingContext2D, f: Fighter, x: number, y: number, left: boolean, t: number): void {
    const charge = Math.max(0, Math.min(1, f.meter / METER.max));
    const full = charge >= 1;
    const skew = left ? 3 : -3;
    const h = 7;
    // just filled up: it shakes, flashes white and glows blue, all dying out over METER_POP frames
    const pop = this.meterPop[f.side] / METER_POP;
    ctx.save();
    if (pop > 0) {
      const amp = METER_POP_SHAKE * pop;
      ctx.translate(Math.round((Math.random() - 0.5) * 2 * amp), Math.round((Math.random() - 0.5) * amp));
      drawMeterGlow(ctx, x, y, h, skew, pop);
    }
    // black shadow: the meter's shape, 3.5px bigger and turned a little behind it (like the life bars')
    tiltedShadow(ctx, x + METER_W / 2, y + h / 2, left, () => grownSlant(ctx, x, y, METER_W, h, skew, 3.5));
    trueOutline(ctx, () => slantPath(ctx, x, y, METER_W, h, skew));
    ctx.save();
    slantPath(ctx, x, y, METER_W, h, skew);
    ctx.clip();
    ctx.fillStyle = '#18181b';
    ctx.fillRect(x - 5, y, METER_W + 10, h);
    const w = METER_W * charge;
    // full (MAX): electric blue, flickering
    const [c0, c1] = full ? (t % 10 < 5 ? ['#7dd3fc', '#2563eb'] : ['#e0f2fe', '#3b82f6']) : METER_COLOR;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    ctx.fillStyle = g;
    ctx.fillRect(left ? x - 5 : x + METER_W - w, y, w + 5, h);
    // little arrows running inside the full bar
    if (full) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      const dir = left ? 1 : -1;
      for (let k = -1; k < METER_W / 10 + 1; k++) {
        const ax = x + ((((k * 10 + dir * t * 0.6) % (METER_W + 10)) + METER_W + 10) % (METER_W + 10)) - 5;
        ctx.beginPath();
        ctx.moveTo(ax, y);
        ctx.lineTo(ax + 3 * dir, y + h / 2);
        ctx.lineTo(ax, y + h);
        ctx.lineTo(ax + 2 * dir, y + h);
        ctx.lineTo(ax + 5 * dir, y + h / 2);
        ctx.lineTo(ax + 2 * dir, y);
        ctx.fill();
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(x - 5, y + 1, METER_W + 10, 1);
    if (pop > 0) {
      ctx.fillStyle = `rgba(255,255,255,${0.85 * pop ** 2})`;
      ctx.fillRect(x - 5, y, METER_W + 10, h);
    }
    ctx.restore();
    slantPath(ctx, x, y, METER_W, h, skew);
    ctx.strokeStyle = full ? '#38bdf8' : '#71717a';
    ctx.lineWidth = 0.75;
    ctx.stroke();
    const lx = left ? x + METER_W + 6 : x - 6;
    const align = left ? 'left' : 'right';
    if (full) drawText(ctx, 'MAX', lx, y + h / 2, { size: 7, color: t % 20 < 10 ? '#38bdf8' : '#fff', align });
    else drawText(ctx, 'ESPECIAL', lx, y + h / 2, { size: 6, color: '#a1a1aa', align, font: 'body', shadow: false });
    ctx.restore();
  }

  /** "PUNIÇÃO!" on a slanted plate in the corner of whoever landed the punish counter, under the combo counter (screen edges). */
  drawPunish(ctx: CanvasRenderingContext2D): void {
    this.punish.forEach((life, i) => {
      if (life <= 0) return;
      const left = i === 0;
      const age = PUNISH_LIFE - life;
      const slide = 1 - (1 - Math.min(1, age / 6)) ** 3;
      ctx.save();
      ctx.globalAlpha = Math.min(1, life / 12);
      ctx.translate((1 - slide) * 50 * (left ? -1 : 1), 0);
      const bw = 86;
      const bx = left ? -10 : view.w - bw + 10;
      drawSlant(ctx, bx, PUNISH_Y - 8, bw, 16, { skew: left ? 6 : -6, fill: '#b91c1c' });
      ctx.fillStyle = SIDE_COLORS[i];
      ctx.fillRect(left ? 0 : view.w - 3, PUNISH_Y - 8, 3, 16);
      const pop = age < 4 ? 1 + (4 - age) * 0.1 : 1;
      ctx.translate(left ? 10 : view.w - 10, PUNISH_Y);
      ctx.scale(pop, pop);
      drawText(ctx, 'PUNIÇÃO!', 0, 0, { size: 8, color: '#fff7ed', outline: '#111', align: left ? 'left' : 'right' });
      ctx.restore();
    });
  }

  /** Combo counter that slides in from the attacker's edge of the screen (it stops shaking while paused). */
  drawCombos(ctx: CanvasRenderingContext2D, paused: boolean): void {
    this.combos.forEach((c, i) => {
      if (c.life <= 0) return;
      const left = i === 0;
      const age = COMBO_LIFE - c.life;
      const slide = Math.min(1, age / 6);
      const fade = Math.min(1, c.life / 12);
      const off = (1 - slide) * 60 * (left ? -1 : 1);
      const pop = age < 4 ? 1 + (4 - age) * 0.08 : 1;
      const y = 74;
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(off, 0);
      if (c.shake > 0 && !paused)
        ctx.translate(Math.round((Math.random() - 0.5) * 2 * c.shake), Math.round((Math.random() - 0.5) * c.shake));
      const bw = 96;
      const bx = left ? -10 : view.w - bw + 10;
      const g = ctx.createLinearGradient(left ? bx : bx + bw, 0, left ? bx + bw : bx, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.75)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      drawSlant(ctx, bx, y - 14, bw, 30, { skew: left ? 8 : -8, fill: g });
      ctx.fillStyle = SIDE_COLORS[i];
      ctx.fillRect(left ? 0 : view.w - 3, y - 14, 3, 30);
      const nx = left ? 10 : view.w - 10;
      ctx.save();
      ctx.translate(nx, y - 2);
      ctx.scale(pop, pop);
      const num = ctx.createLinearGradient(0, -9, 0, 9);
      num.addColorStop(0, '#fef08a');
      num.addColorStop(1, '#f97316');
      drawText(ctx, String(c.hits), 0, 0, { size: 18, color: num, outline: '#111', align: left ? 'left' : 'right' });
      ctx.restore();
      const digits = textWidth(ctx, String(c.hits), 18) + 4;
      drawText(ctx, 'HITS', left ? nx + digits : nx - digits, y + 3, {
        size: 8,
        color: '#fff',
        align: left ? 'left' : 'right',
      });
      if (c.hits >= MONSTER_COMBO)
        drawText(ctx, 'COMBO MONSTRO!', nx, y + 13, {
          size: 7,
          color: '#facc15',
          align: left ? 'left' : 'right',
          font: 'body',
        });
      ctx.restore();
    });
  }
}

/**
 * The clock in a shield styled after the logo's ALLEMANDE banner: red, cream trim and numbers in
 * the heavy serif, cream with a wine shadow. Blinks in the last 10 seconds.
 */
function drawClock(ctx: CanvasRenderingContext2D, secs: number, t: number): void {
  const low = secs <= 10;
  const blink = low && t % 20 < 10;
  const cx = W / 2;
  ctx.save();
  ctx.translate(0, HUD_DROP);
  const shield = (inset: number) => {
    ctx.beginPath();
    ctx.moveTo(cx - 20 + inset, 4 + inset);
    ctx.lineTo(cx + 20 - inset, 4 + inset);
    ctx.lineTo(cx + 20 - inset, 26 - inset * 0.4);
    ctx.lineTo(cx, 37 - inset * 1.1);
    ctx.lineTo(cx - 20 + inset, 26 - inset * 0.4);
    ctx.closePath();
  };
  ctx.save();
  // black drop shadow: the shield's own size, moved down and turned a little (like the bars')
  tiltedShadow(
    ctx,
    cx,
    20 + CLOCK_DROP,
    true,
    () => {
      ctx.save();
      ctx.translate(0, CLOCK_DROP);
      shield(0);
      ctx.restore();
    },
    CLOCK_TILT,
  );
  // 1px black outline, like the bars'
  trueOutline(ctx, () => shield(0));
  // no dark-red rim: the red fills the whole shield
  shield(0);
  const g = ctx.createLinearGradient(0, 5, 0, 36);
  g.addColorStop(0, blink ? '#f87171' : '#e0303f');
  g.addColorStop(0.5, PALETTE.red);
  g.addColorStop(1, '#a3172a');
  ctx.fillStyle = g;
  ctx.fill();
  // top highlight
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(cx - 20, 4, 40, 9);
  ctx.restore();
  ctx.save();
  shield(3.2);
  ctx.strokeStyle = PALETTE.cream;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  // numbers
  ctx.font = `18px ${SLAB}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // no clock (TEMPO ∞): the shield shows the sign instead of the seconds
  const text = secs === Infinity ? '∞' : String(secs).padStart(2, '0');
  ctx.fillStyle = PALETTE.wine;
  ctx.fillText(text, cx + 1.2, 19.5 + 1.6);
  ctx.fillStyle = low ? PALETTE.gold : PALETTE.cream;
  ctx.fillText(text, cx, 19.5);
  ctx.restore();
  ctx.restore();
}

let glowLayer: CanvasRenderingContext2D | null = null;
/**
 * The blue glow around a meter that just filled up (`pop`: 1 dying out to 0). Drawn on a small canvas and
 * added from there: a blurred shadow blended 'lighter' right on the screen canvas makes the browser work on
 * a layer as big as the screen (at 4K, from 60 to 45 FPS while it lasted).
 */
function drawMeterGlow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  skew: number,
  pop: number,
): void {
  const k = view.scale;
  // room for the shape at its biggest and the blur around it (the blur is in canvas pixels, not game ones)
  const pad = 8 + (METER_POP_GLOW * 2) / k;
  const w = Math.ceil((METER_W + pad * 2) * k);
  const hh = Math.ceil((h + pad * 2) * k);
  glowLayer ??= document.createElement('canvas').getContext('2d')!;
  const g = glowLayer;
  if (g.canvas.width !== w || g.canvas.height !== hh) {
    g.canvas.width = w;
    g.canvas.height = hh;
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, hh);
  g.setTransform(k, 0, 0, k, (pad - x) * k, (pad - y) * k);
  g.globalCompositeOperation = 'lighter';
  g.shadowColor = '#38bdf8';
  g.shadowBlur = METER_POP_GLOW * pop;
  g.fillStyle = `rgba(56,189,248,${0.8 * pop})`;
  grownSlant(g, x, y, METER_W, h, skew, 2 + 3 * pop);
  g.fill();
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(g.canvas, 0, 0, w, hh, x - pad, y - pad, w / k, hh / k);
  ctx.restore();
}

/** Stage light for a HUD portrait centered at screen x (colors rounded, so the lit copy is reused). */
function hudLight(
  stage: LoadedStage,
  x: number,
): { ambient: string; rim?: { left: string; right: string } } | undefined {
  const ambient = stageLightAt(stage, x, HUD_LIGHT_STEP);
  return ambient ? { ambient, rim: stageRimAt(stage, x, HUD_LIGHT_STEP) } : undefined;
}

/**
 * The life bars' edge under the stage's light at screen x: tinted like an 'overlay' of that light would,
 * but mixed here into a plain color. Blending 'overlay' on the screen canvas makes the graphics card copy
 * what's already drawn, for every stroke: at 4K those two thin lines cost a third of the frame rate.
 */
function litEdge(stage: LoadedStage, x: number): string {
  const light = stageGlowAt(stage, x, HUD_LIGHT_STEP);
  return light ? overlaid(BAR_EDGE, light, HUD_GLOW_ALPHA) : BAR_EDGE;
}

/**
 * A black outline BAR_OUTLINE thick all around the shape `path` traces, following it exactly (the
 * inner half of the stroke is covered by the bar drawn on top).
 */
function trueOutline(ctx: CanvasRenderingContext2D, path: () => void): void {
  ctx.save();
  path();
  ctx.lineJoin = 'miter';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = BAR_OUTLINE * 2;
  ctx.stroke();
  ctx.restore();
}

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, on: boolean, left: boolean): void {
  const path = (r: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
  };
  ctx.save();
  // black shadow like the life bars': the diamond 1.5px bigger on every side (its corners sit √2
  // times farther out), turned a little behind it
  tiltedShadow(ctx, x, y, left, () => path(r + 1.5 * Math.SQRT2), DIAMOND_TILT);
  path(r);
  ctx.fillStyle = on ? '#facc15' : 'rgba(0,0,0,0.7)';
  // BAIXA quality: no glow (a blurred shadow per diamond, every frame)
  if (on && !view.lite) {
    ctx.shadowColor = '#facc15';
    ctx.shadowBlur = 6;
  }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = on ? '#fff7d6' : '#fff';
  ctx.lineWidth = 0.75;
  ctx.stroke();
  ctx.restore();
}
