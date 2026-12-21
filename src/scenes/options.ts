// OPÇÕES screen (opened from the title screen): CRT filter, resolution, full screen, FPS counter, volumes and
// the controls.
// ↑ ↓ picks the row, ← → changes the value, punch/START confirms, kick goes back.
import { H, W } from '../core/config.ts';
import { KICKS, PUNCHES } from '../core/types.ts';
import { toggleFullscreen } from '../engine/fullscreen.ts';
import { drawText } from '../engine/render.ts';
import { QUALITIES, RESOLUTIONS, settings, updateSettings, VOLUME_STEPS } from '../engine/settings.ts';
import { announce, silenceAnnouncer } from '../engine/announcer.ts';
import { blip, cancelHit, confirmHit, punch } from '../engine/sfx.ts';
import { controlsKind, controlsLayout, controlsPanelSize, drawControlsPanel } from './help.ts';
import {
  drawFrameBack,
  drawFrameEdges,
  drawMenuTitle,
  drawRichText,
  drawMenuVideo,
  drawShakenScene,
  drawSlant,
  FRAME_SKEW as SKEW,
  slantPath,
} from '../engine/ui.ts';
import type { Game, Scene } from './scene.ts';

type Row = 'crt' | 'resolution' | 'quality' | 'fullscreen' | 'fps' | 'music' | 'sfx' | 'voice' | 'controls' | 'back';
/** the full-screen row only shows where the browser allows it (not on iPhone Safari, nor inside some iframes) */
const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled;
const ROWS: Row[] = [
  'crt',
  'resolution',
  'quality',
  ...(canFullscreen ? ['fullscreen' as const] : []),
  'fps',
  'music',
  'sfx',
  'voice',
  'controls',
  'back',
];
const LABELS: Record<Row, string> = {
  crt: 'FILTRO CRT',
  resolution: 'RESOLUÇÃO',
  quality: 'QUALIDADE',
  fullscreen: 'TELA CHEIA',
  fps: 'MOSTRAR FPS',
  music: 'MÚSICA',
  sfx: 'EFEITOS',
  voice: 'LOCUTOR',
  controls: 'CONTROLES',
  back: 'VOLTAR',
};

/** rows get a little tighter once there are more than 7, so the panel still clears the help line */
const PITCH = ROWS.length > 9 ? 18 : ROWS.length > 8 ? 19 : ROWS.length > 7 ? 20 : 22;
/** grows with the rows; each extra row also lifts the panel a little so it stays clear of the help line */
const PANEL = { x: W / 2 - 150, y: Math.max(42, 72 - (ROWS.length - 6) * 10), w: 300, h: 18 + ROWS.length * PITCH };
/** VOLTAR is separated from the options by a trim line */
const ROW_Y = (i: number) => PANEL.y + 17 + i * PITCH + (ROWS[i] === 'back' ? 8 : 0);
/** value column: same width and right edge for every row */
const VALUE_W = 104;
const VALUE_RIGHT = PANEL.x + PANEL.w - 22;
const LABEL_X = PANEL.x + 24;
/** hold ← → for the volume to move on its own: waits REPEAT_DELAY frames, then one step every REPEAT_EVERY */
const REPEAT_DELAY = 18;
const REPEAT_EVERY = 5;

export interface OptionsOptions {
  /** what to do on exit (default: return to the title screen) */
  onBack?: () => void;
  /** drawn on top of another screen (the fight's pause): without its own background */
  overlay?: boolean;
}

export class OptionsScene implements Scene {
  private readonly game: Game;
  private readonly o: OptionsOptions;
  private t = 0;
  private row = 0;
  private held = 0;
  /** position of the highlight band, which slides to the selected row */
  private hy = ROW_Y(0);
  /** the controls panel is open (the CONTROLES row); any button closes it */
  private showControls = false;

  constructor(game: Game, o: OptionsOptions = {}) {
    this.game = game;
    this.o = o;
  }

  update(): void {
    this.t++;
    const input = this.game.input;
    if (this.showControls) {
      if (input.anyPressed(...KICKS, ...PUNCHES, 'start')) {
        this.showControls = false;
        cancelHit();
      }
      return;
    }
    if (input.anyPressed(...KICKS)) return this.leave();
    if (input.anyPressed('up')) this.move(-1);
    if (input.anyPressed('down')) this.move(1);

    const row = ROWS[this.row];
    const holding = (b: 'left' | 'right') => this.game.input.players.some(p => p.held[b]);
    const dir = holding('left') ? -1 : holding('right') ? 1 : 0;
    this.held = dir ? this.held + 1 : 0;
    const step = this.held === 1 || (this.held > REPEAT_DELAY && (this.held - REPEAT_DELAY) % REPEAT_EVERY === 0);
    if (dir && step) this.change(row, dir);

    if (input.anyPressed(...PUNCHES, 'start')) {
      if (row === 'back') return this.leave();
      if (row === 'controls') return this.openControls();
      if (row === 'crt' || row === 'resolution' || row === 'quality' || row === 'fullscreen' || row === 'fps')
        this.change(row, 1, true);
    }
  }

  private move(d: number): void {
    this.row = (this.row + d + ROWS.length) % ROWS.length;
    blip();
  }

  private openControls(): void {
    this.showControls = true;
    confirmHit(0.3);
  }

  /** `wrap`: pressing confirm on the last resolution goes back to the first (holding ← → stops at the ends) */
  private change(row: Row, d: number, wrap = false): void {
    if (row === 'controls') {
      if (d > 0) this.openControls();
    } else if (row === 'fullscreen') {
      // not a saved option: browsers only enter full screen right after a key press or touch, never on load
      void toggleFullscreen();
      blip();
    } else if (row === 'crt' || row === 'fps') {
      updateSettings({ [row]: !settings[row] });
      blip();
    } else if (row === 'resolution') {
      const n = RESOLUTIONS.length;
      const i = RESOLUTIONS.findIndex(r => r.id === settings.resolution) + d;
      const next = wrap ? (i + n) % n : Math.max(0, Math.min(n - 1, i));
      if (RESOLUTIONS[next].id === settings.resolution) return;
      updateSettings({ resolution: RESOLUTIONS[next].id });
      blip();
    } else if (row === 'quality') {
      const n = QUALITIES.length;
      const i = QUALITIES.findIndex(q => q.id === settings.quality) + d;
      const next = wrap ? (i + n) % n : Math.max(0, Math.min(n - 1, i));
      if (QUALITIES[next].id === settings.quality) return;
      updateSettings({ quality: QUALITIES[next].id });
      blip();
    } else if (row === 'music' || row === 'sfx' || row === 'voice') {
      const v = Math.max(0, Math.min(VOLUME_STEPS, settings[row] + d));
      if (v === settings[row]) return;
      updateSettings({ [row]: v });
      // effects and announcer play a sample of the new volume (the music already changes while playing)
      if (row === 'sfx') punch(0.4, 0.5);
      else if (row === 'voice') this.sayVolume();
      else blip();
    }
  }

  /** The announcer says "LUTEM!" at the new volume (cutting the previous sample short). */
  private sayVolume(): void {
    silenceAnnouncer();
    const clip = this.game.content.announcer.lutem;
    if (clip) announce({ clip });
    else blip();
  }

  private leave(): void {
    cancelHit();
    if (this.o.onBack) this.o.onBack();
    else this.game.goTitle({ focus: 'options' });
  }

  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.o.overlay) this.drawBackground(ctx);
    // the frame shakes like a tube-TV picture, same as the teachers' art (the background stays steady)
    drawShakenScene(ctx, this.t, 0, g => this.drawUI(g));
  }

  private drawUI(ctx: CanvasRenderingContext2D): void {
    if (this.showControls) return this.drawControls(ctx);

    // title with a short yellow underline
    drawMenuTitle(ctx, 'OPÇÕES', PANEL.y - 30);

    drawFrameBack(ctx, PANEL);
    // highlight and trims stay inside the frame
    ctx.save();
    slantPath(ctx, PANEL.x + 1, PANEL.y + 1, PANEL.w - 2, PANEL.h - 2, SKEW);
    ctx.clip();

    // highlight band: slides to the selected row, with a yellow trim in front
    const target = ROW_Y(this.row);
    this.hy += (target - this.hy) * 0.35;
    if (Math.abs(target - this.hy) < 0.2) this.hy = target;
    const hx = PANEL.x;
    const hw = PANEL.w;
    const g = ctx.createLinearGradient(hx, 0, hx + hw, 0);
    g.addColorStop(0, 'rgba(250,204,21,0.18)');
    g.addColorStop(1, 'rgba(250,204,21,0.02)');
    ctx.fillStyle = g;
    ctx.fillRect(hx, this.hy - 9, hw, 18);
    // yellow trim in front, following the slanted edge
    const edge = PANEL.x + 1 + ((PANEL.y + PANEL.h - this.hy) * SKEW) / PANEL.h;
    drawSlant(ctx, edge - (9 * SKEW) / PANEL.h, this.hy - 9, 2.5, 18, { skew: (18 * SKEW) / PANEL.h, fill: '#facc15' });

    // trims between the rows
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 1; i < ROWS.length - 1; i++) ctx.fillRect(PANEL.x, ROW_Y(i) - PITCH / 2, PANEL.w, 1);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(PANEL.x, ROW_Y(ROWS.length - 1) - 13, PANEL.w, 1);
    ctx.restore();

    drawFrameEdges(ctx, PANEL);

    ROWS.forEach((row, i) => {
      const y = ROW_Y(i);
      const selected = i === this.row;
      const color = selected ? '#facc15' : '#a1a1aa';
      if (row === 'back') {
        drawText(ctx, LABELS[row], W / 2, y, { size: 7, color, shadow: false });
        return;
      }
      drawText(ctx, LABELS[row], LABEL_X + (selected ? 3 : 0), y, { size: 7, align: 'left', color, shadow: false });
      if (row === 'crt' || row === 'fps') this.drawSegments(ctx, y, ['NÃO', 'SIM'], settings[row] ? 1 : 0, selected);
      else if (row === 'resolution') this.drawPicker(ctx, y, selected);
      else if (row === 'quality')
        this.drawSegments(
          ctx,
          y,
          QUALITIES.map(q => q.label),
          QUALITIES.findIndex(q => q.id === settings.quality),
          selected,
        );
      else if (row === 'fullscreen')
        this.drawSegments(ctx, y, ['NÃO', 'SIM'], document.fullscreenElement ? 1 : 0, selected);
      else if (row === 'controls') this.drawOpen(ctx, y, 'VER', selected);
      else this.drawVolume(ctx, y, settings[row], selected);
    });

    const help = this.game.touch
      ? '▲ ▼ escolhe · ◀ ▶ muda · {K} volta'
      : '↑ ↓ escolhe · ← → muda · {P} confirma · {K} volta';
    drawRichText(ctx, help, W / 2, H - 22, { size: 6, color: '#71717a', shadow: false });
  }

  /** The controls panel (the same one that used to be on the title screen), in place of the list. */
  private drawControls(ctx: CanvasRenderingContext2D): void {
    // the frame fits what's in it (the button names change with the kind of gamepad)
    const layout = controlsLayout(controlsKind(this.game), this.game.input.padFamily(0) ?? 'xbox');
    const { w, h } = controlsPanelSize(ctx, layout);
    const top = (H - h) / 2;
    drawMenuTitle(ctx, 'CONTROLES', top - 32);
    // the frame's edges are a few pixels thick: 4 more above and below keeps the rows clear of them
    const box = { x: Math.round((W - w) / 2) - 20, y: top - 4, w: w + 40, h: h + 8 };
    drawFrameBack(ctx, box);
    drawFrameEdges(ctx, box);
    drawControlsPanel(ctx, box.x + 20, top, layout);
    drawRichText(ctx, '{P} ou {K} volta', W / 2, H - 22, { size: 6, color: '#71717a', shadow: false });
  }

  /** ◀ value ▶ in the value column, for the resolution; the arrows dim at the ends of the list. */
  private drawPicker(ctx: CanvasRenderingContext2D, y: number, selected: boolean): void {
    const h = 12;
    const x0 = VALUE_RIGHT - VALUE_W;
    const i = RESOLUTIONS.findIndex(r => r.id === settings.resolution);
    ctx.fillStyle = '#000';
    ctx.fillRect(x0 + 2, y - h / 2 + 2, VALUE_W, h);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(x0, y - h / 2, VALUE_W, h);
    ctx.strokeStyle = selected ? 'rgba(250,204,21,0.6)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y - h / 2 + 0.5, VALUE_W - 1, h - 1);
    const arrow = (on: boolean) => (on ? (selected ? '#facc15' : '#a1a1aa') : 'rgba(255,255,255,0.15)');
    drawText(ctx, '◀', x0 + 8, y + 0.5, { size: 6, font: 'body', color: arrow(i > 0), shadow: false });
    drawText(ctx, '▶', VALUE_RIGHT - 8, y + 0.5, {
      size: 6,
      font: 'body',
      color: arrow(i < RESOLUTIONS.length - 1),
      shadow: false,
    });
    drawText(ctx, RESOLUTIONS[i].label, x0 + VALUE_W / 2, y + 0.5, {
      size: 6,
      color: selected ? '#facc15' : '#e4e4e7',
      shadow: false,
    });
  }

  /** "VER" button in the value column (opens a screen on top). */
  private drawOpen(ctx: CanvasRenderingContext2D, y: number, label: string, selected: boolean): void {
    const h = 12;
    const x0 = VALUE_RIGHT - VALUE_W;
    ctx.fillStyle = '#000';
    ctx.fillRect(x0 + 2, y - h / 2 + 2, VALUE_W, h);
    ctx.fillStyle = selected ? '#facc15' : '#18181b';
    ctx.fillRect(x0, y - h / 2, VALUE_W, h);
    ctx.strokeStyle = selected ? '#facc15' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y - h / 2 + 0.5, VALUE_W - 1, h - 1);
    drawText(ctx, label, x0 + VALUE_W / 2, y + 0.5, { size: 6, color: selected ? '#111' : '#a1a1aa', shadow: false });
  }

  /** Background: the school's video looping, darkened (without video, just black). */
  private drawBackground(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#07040a';
    ctx.fillRect(0, 0, W, H);
    drawMenuVideo(ctx, this.game.content.menuVideo, { veil: 0.6, t: this.t });
  }

  /** Selector of two (or more) options side by side in the value column; the active one is lit. */
  private drawSegments(
    ctx: CanvasRenderingContext2D,
    y: number,
    labels: string[],
    active: number,
    selected: boolean,
  ): void {
    const h = 12;
    const x0 = VALUE_RIGHT - VALUE_W;
    const sw = VALUE_W / labels.length;
    ctx.fillStyle = '#000';
    ctx.fillRect(x0 + 2, y - h / 2 + 2, VALUE_W, h);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(x0, y - h / 2, VALUE_W, h);
    ctx.strokeStyle = selected ? 'rgba(250,204,21,0.6)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y - h / 2 + 0.5, VALUE_W - 1, h - 1);
    labels.forEach((label, i) => {
      const on = i === active;
      const sx = x0 + i * sw;
      if (on) {
        ctx.fillStyle = selected ? '#facc15' : '#e4e4e7';
        ctx.fillRect(sx + 1, y - h / 2 + 1, sw - 2, h - 2);
      }
      drawText(ctx, label, sx + sw / 2, y + 0.5, { size: 6, color: on ? '#111' : '#71717a', shadow: false });
    });
  }

  /** Volume meter with VOLUME_STEPS blocks and the number on the right, in the value column. */
  private drawVolume(ctx: CanvasRenderingContext2D, y: number, value: number, selected: boolean): void {
    const numW = 26;
    const gap = 1.5;
    const total = VALUE_W - numW;
    const bw = (total - gap * (VOLUME_STEPS - 1)) / VOLUME_STEPS;
    const x0 = VALUE_RIGHT - VALUE_W;
    const h = 8;
    ctx.fillStyle = '#000';
    for (let i = 0; i < VOLUME_STEPS; i++) ctx.fillRect(x0 + i * (bw + gap) + 1.5, y - h / 2 + 1.5, bw, h);
    for (let i = 0; i < VOLUME_STEPS; i++) {
      ctx.fillStyle = i < value ? (selected ? '#facc15' : '#e4e4e7') : 'rgba(255,255,255,0.08)';
      ctx.fillRect(x0 + i * (bw + gap), y - h / 2, bw, h);
    }
    drawText(ctx, value === 0 ? 'MUDO' : String(value), VALUE_RIGHT, y + 0.5, {
      size: 6,
      align: 'right',
      color: value === 0 ? '#f87171' : selected ? '#facc15' : '#e4e4e7',
      shadow: false,
    });
  }
}
