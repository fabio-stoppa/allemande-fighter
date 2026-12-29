// OPÇÕES screen (opened from the title screen): wide screen, CRT filter, resolution, full screen, FPS counter, volumes,
// the controls and, when a new version is ready, the restart that installs it.
// ↑ ↓ picks the row, ← → changes the value, punch/START confirms, kick goes back; by touch, tap the value itself.
import { H, W } from '../core/config.ts';
import { meterAt, pickerAt, rowAt, segmentAt, type Point } from '../core/tap.ts';
import { KICKS, PUNCHES } from '../core/types.ts';
import { fullscreenNeedsInstall, toggleFullscreen } from '../engine/fullscreen.ts';
import { gpuInUse } from '../engine/gpu.ts';
import { drawText } from '../engine/render.ts';
import { checkForUpdate, restartToUpdate, updateReady } from '../engine/pwa.ts';
import { QUALITIES, RESOLUTIONS, settings, updateSettings, VOLUME_STEPS } from '../engine/settings.ts';
import { announce, silenceAnnouncer } from '../engine/announcer.ts';
import { blip, cancelHit, confirmHit, punch } from '../engine/sfx.ts';
import { controlsKind, controlsLayout, controlsPanelSize, drawControlsPanel, INSTALL_STEPS } from './help.ts';
import {
  drawFrameBack,
  drawFrameEdges,
  drawMenuTitle,
  drawRichText,
  drawMenuRows,
  drawMenuVideo,
  drawPicker,
  drawSegments,
  drawShakenScene,
} from '../engine/ui.ts';
import { fillScreen, sideRoom, view } from '../engine/view.ts';
import type { Game, Scene } from './scene.ts';

type Row =
  | 'wide'
  | 'crt'
  | 'resolution'
  | 'quality'
  | 'fullscreen'
  | 'fps'
  | 'music'
  | 'sfx'
  | 'voice'
  | 'controls'
  | 'update'
  | 'back';
/** on an iPhone the full-screen row opens the steps to install the game instead */
const needsInstall = fullscreenNeedsInstall();
/** the full-screen row only shows where there is a way to it (not inside some iframes) */
const canFullscreen = needsInstall || (typeof document !== 'undefined' && document.fullscreenEnabled);
/** the rows always there; 'update' joins them, before VOLTAR, when a new version is ready */
const BASE_ROWS: Row[] = [
  ...(canFullscreen ? ['fullscreen' as const] : []),
  'wide',
  'resolution',
  'quality',
  'crt',
  'fps',
  'music',
  'sfx',
  'voice',
  'controls',
  'back',
];
/** the plain NÃO / SIM options */
const isToggle = (row: Row): row is 'wide' | 'crt' | 'fps' => row === 'wide' || row === 'crt' || row === 'fps';
const LABELS: Record<Row, string> = {
  wide: 'TELA LARGA',
  crt: 'FILTRO CRT',
  resolution: 'RESOLUÇÃO',
  quality: 'QUALIDADE',
  fullscreen: 'TELA CHEIA',
  fps: 'MOSTRAR FPS',
  music: 'MÚSICA',
  sfx: 'EFEITOS',
  voice: 'LOCUTOR',
  controls: 'CONTROLES',
  update: 'ATUALIZAR JOGO',
  back: 'VOLTAR',
};

/** rows get a little tighter once there are more than 7, so the panel still clears the help line */
const pitchOf = (n: number) => (n > 11 ? 16 : n > 10 ? 17 : n > 9 ? 18 : n > 8 ? 19 : n > 7 ? 20 : 22);
const PANEL_X = { x: W / 2 - 150, w: 300 };
/** grows with the rows; each extra row also lifts the panel a little so it stays clear of the help line */
const panelOf = (n: number) => ({ ...PANEL_X, y: Math.max(42, 72 - (n - 6) * 10), h: 18 + n * pitchOf(n) });
/** value column: same width and right edge for every row */
const VALUE_W = 104;
const VALUE_RIGHT = PANEL_X.x + PANEL_X.w - 22;
/** the number (or MUDO) right of a volume's blocks */
const VOLUME_NUM_W = 26;
const LABEL_X = PANEL_X.x + 24;
/** hold ← → for the volume to move on its own: waits REPEAT_DELAY frames, then one step every REPEAT_EVERY */
const REPEAT_DELAY = 18;
const REPEAT_EVERY = 5;

/** more canvas lines than this (1080p) are too many without a graphics card of its own */
const WEAK_GPU_LINES = 1080;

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
  private rows = BASE_ROWS;
  private row = 0;
  private held = 0;
  /** position of the highlight band, which slides to the selected row */
  private hy = this.rowY(0);
  /** a panel open in place of the list (CONTROLES, or the iPhone's full-screen steps); any button closes it */
  private panel: 'controls' | 'install' | null = null;

  constructor(game: Game, o: OptionsOptions = {}) {
    this.game = game;
    this.o = o;
    checkForUpdate();
    this.offerUpdate();
  }

  /** Adds ATUALIZAR JOGO once a new version is ready; not in the fight's pause, where it would end the fight. */
  private offerUpdate(): void {
    if (this.o.overlay || this.rows.includes('update') || !updateReady()) return;
    // the selected row stays selected
    if (this.rows[this.row] === 'back') this.row++;
    this.rows = [...this.rows.slice(0, -1), 'update', 'back'];
  }

  /** VOLTAR is separated from the options by a trim line. */
  private rowY(i: number): number {
    const n = this.rows.length;
    return panelOf(n).y + 17 + i * pitchOf(n) + (this.rows[i] === 'back' ? 8 : 0);
  }

  update(): void {
    this.t++;
    this.offerUpdate();
    const input = this.game.input;
    if (this.panel) {
      if (input.tap || input.anyPressed(...KICKS, ...PUNCHES, 'start')) {
        this.panel = null;
        cancelHit();
      }
      return;
    }
    if (input.anyPressed(...KICKS)) return this.leave();
    if (input.tap) return this.touchRow(input.tap);
    // a finger that landed on a volume drags it
    if (input.drag && this.isVolume(this.rowUnder(input.drag.from))) return this.dragVolume(input.drag);
    if (input.anyPressed('up')) this.move(-1);
    if (input.anyPressed('down')) this.move(1);

    const row = this.rows[this.row];
    const holding = (b: 'left' | 'right') => this.game.input.players.some(p => p.held[b]);
    const dir = holding('left') ? -1 : holding('right') ? 1 : 0;
    this.held = dir ? this.held + 1 : 0;
    const step = this.held === 1 || (this.held > REPEAT_DELAY && (this.held - REPEAT_DELAY) % REPEAT_EVERY === 0);
    if (dir && step) this.change(row, dir);

    if (input.anyPressed(...PUNCHES, 'start')) {
      if (row === 'back') return this.leave();
      if (row === 'controls') return this.openPanel('controls');
      if (row === 'update') return restartToUpdate();
      if (
        row === 'crt' ||
        row === 'resolution' ||
        row === 'quality' ||
        row === 'fullscreen' ||
        row === 'fps' ||
        row === 'wide'
      )
        this.change(row, 1, true);
    }
  }

  private rowUnder(p: Point): number {
    return rowAt(
      p,
      panelOf(this.rows.length),
      this.rows.map((_, i) => this.rowY(i)),
      pitchOf(this.rows.length),
    );
  }

  private isVolume(i: number): boolean {
    return ['music', 'sfx', 'voice'].includes(this.rows[i]);
  }

  private dragVolume(drag: { from: Point; at: Point }): void {
    this.row = this.rowUnder(drag.from);
    if (meterAt(drag.from.x, VALUE_RIGHT - VALUE_W, VALUE_W - VOLUME_NUM_W, VOLUME_STEPS) === null) return;
    this.touchValue(this.rows[this.row], Math.max(VALUE_RIGHT - VALUE_W - 1, drag.at.x));
  }

  /** A tap: VOLTAR and CONTROLES open right away; on the others, the label picks the row and the value changes it. */
  private touchRow(tap: Point): void {
    const i = this.rowUnder(tap);
    if (i < 0) return;
    const row = this.rows[i];
    if (row === 'back') return this.leave();
    const moved = i !== this.row;
    this.row = i;
    if (row === 'controls') return this.openPanel('controls');
    if (row === 'update') {
      // only the button itself: it restarts the game
      if (tap.x >= VALUE_RIGHT - VALUE_W) restartToUpdate();
      else if (moved) blip();
      return;
    }
    if (row === 'fullscreen' && needsInstall) return this.openPanel('install');
    if (!this.touchValue(row, tap.x) && moved) blip();
  }

  /** Changes the row to what is drawn at `x`; false when that isn't a change. */
  private touchValue(row: Row, x: number): boolean {
    const x0 = VALUE_RIGHT - VALUE_W;
    let now: number;
    let to: number | null;
    if (row === 'resolution') {
      now = RESOLUTIONS.findIndex(r => r.id === settings.resolution);
      to = pickerAt(x, x0, VALUE_W, now, RESOLUTIONS.length);
    } else if (row === 'quality') {
      now = QUALITIES.findIndex(q => q.id === settings.quality);
      to = segmentAt(x, x0, VALUE_W, QUALITIES.length);
    } else if (row === 'music' || row === 'sfx' || row === 'voice') {
      now = settings[row];
      to = meterAt(x, x0, VALUE_W - VOLUME_NUM_W, VOLUME_STEPS);
    } else {
      const on = row === 'fullscreen' ? document.fullscreenElement : isToggle(row) && settings[row];
      now = on ? 1 : 0;
      to = segmentAt(x, x0, VALUE_W, 2);
    }
    if (to === null || to === now) return false;
    this.change(row, to - now);
    return true;
  }

  private move(d: number): void {
    this.row = (this.row + d + this.rows.length) % this.rows.length;
    blip();
  }

  private openPanel(panel: 'controls' | 'install'): void {
    this.panel = panel;
    confirmHit(0.3);
  }

  /** `wrap`: pressing confirm on the last resolution goes back to the first (holding ← → stops at the ends) */
  private change(row: Row, d: number, wrap = false): void {
    if (row === 'controls') {
      if (d > 0) this.openPanel('controls');
    } else if (row === 'fullscreen' && needsInstall) {
      if (d > 0) this.openPanel('install');
    } else if (row === 'fullscreen') {
      // not a saved option: browsers only enter full screen right after a key press or touch, never on load
      void toggleFullscreen();
      blip();
    } else if (isToggle(row)) {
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
    if (this.panel) return this.drawPanel(ctx, this.panel);

    const panel = panelOf(this.rows.length);
    drawMenuTitle(ctx, 'OPÇÕES', panel.y - 20);

    drawFrameBack(ctx, panel);
    // highlight band: slides to the selected row
    const target = this.rowY(this.row);
    this.hy += (target - this.hy) * 0.35;
    if (Math.abs(target - this.hy) < 0.2) this.hy = target;
    drawMenuRows(
      ctx,
      panel,
      this.hy,
      this.rows.map((_, i) => this.rowY(i)),
      pitchOf(this.rows.length),
      true,
    );

    drawFrameEdges(ctx, panel);
    this.drawGpuWarning(ctx);

    this.rows.forEach((row, i) => {
      const y = this.rowY(i);
      const selected = i === this.row;
      const color = selected ? '#facc15' : '#a1a1aa';
      if (row === 'back') {
        drawText(ctx, LABELS[row], W / 2, y, { size: 7, color, shadow: false });
        return;
      }
      drawText(ctx, LABELS[row], LABEL_X + (selected ? 3 : 0), y, { size: 7, align: 'left', color, shadow: false });
      if (isToggle(row)) this.drawSegments(ctx, y, ['NÃO', 'SIM'], settings[row] ? 1 : 0, selected);
      else if (row === 'resolution') this.drawPicker(ctx, y, selected);
      else if (row === 'quality')
        this.drawSegments(
          ctx,
          y,
          QUALITIES.map(q => q.label),
          QUALITIES.findIndex(q => q.id === settings.quality),
          selected,
        );
      else if (row === 'fullscreen' && needsInstall) this.drawOpen(ctx, y, 'COMO', selected);
      else if (row === 'fullscreen')
        this.drawSegments(ctx, y, ['NÃO', 'SIM'], document.fullscreenElement ? 1 : 0, selected);
      else if (row === 'controls') this.drawOpen(ctx, y, 'VER', selected);
      else if (row === 'update') this.drawOpen(ctx, y, 'REINICIAR', selected);
      else this.drawVolume(ctx, y, settings[row], selected);
    });
  }

  /** The controls panel (the same one that used to be on the title screen), in place of the list. */
  private drawPanel(ctx: CanvasRenderingContext2D, panel: 'controls' | 'install'): void {
    // the frame fits what's in it (the button names change with the kind of gamepad)
    const layout =
      panel === 'install'
        ? INSTALL_STEPS
        : controlsLayout(controlsKind(this.game), this.game.input.padFamily(0) ?? 'xbox');
    const { w, h } = controlsPanelSize(ctx, layout);
    const top = (H - h) / 2;
    drawMenuTitle(ctx, panel === 'install' ? LABELS.fullscreen : LABELS.controls, top - 22);
    // the frame's edges are a few pixels thick: 4 more above and below keeps the rows clear of them
    const box = { x: Math.round((W - w) / 2) - 20, y: top - 4, w: w + 40, h: h + 8 };
    drawFrameBack(ctx, box);
    drawFrameEdges(ctx, box);
    drawControlsPanel(ctx, box.x + 20, top, layout);
    drawRichText(ctx, this.game.touch ? 'toque para voltar' : '{P} ou {K} volta', W / 2, H - 22, {
      size: 6,
      color: '#71717a',
      shadow: false,
    });
  }

  /** ◀ value ▶ in the value column, for the resolution; the arrows dim at the ends of the list. */
  private drawPicker(ctx: CanvasRenderingContext2D, y: number, selected: boolean): void {
    const i = RESOLUTIONS.findIndex(r => r.id === settings.resolution);
    const last = i === RESOLUTIONS.length - 1;
    drawPicker(ctx, VALUE_RIGHT - VALUE_W, VALUE_W, y, RESOLUTIONS[i].label, i === 0, last, selected);
  }

  /** "VER" button in the value column (opens a screen on top, or restarts the game). */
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
  /**
   * Across the top (the bottom is the FPS counter's): this resolution is too much for the graphics the
   * browser is using (see gpuInUse).
   */
  private drawGpuWarning(ctx: CanvasRenderingContext2D): void {
    if (Math.round(view.scale * H) <= WEAK_GPU_LINES) return;
    const gpu = gpuInUse();
    if (gpu === 'ok') return;
    const text =
      gpu === 'none'
        ? 'AVISO: navegador sem aceleração gráfica. Ligue-a ou use 1080p.'
        : 'AVISO: jogo na placa de vídeo integrada. Use a dedicada ou 1080p.';
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(-sideRoom(), 0, view.w, 12);
    drawText(ctx, text, W / 2, 6, { size: 6, font: 'body', shadow: false, color: '#facc15' });
  }

  private drawBackground(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#07040a';
    fillScreen(ctx);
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
    drawSegments(ctx, VALUE_RIGHT - VALUE_W, VALUE_W, y, labels, active, selected);
  }

  /** Volume meter with VOLUME_STEPS blocks and the number on the right, in the value column. */
  private drawVolume(ctx: CanvasRenderingContext2D, y: number, value: number, selected: boolean): void {
    const gap = 1.5;
    const total = VALUE_W - VOLUME_NUM_W;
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
