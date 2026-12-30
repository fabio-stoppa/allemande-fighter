import '@fontsource/press-start-2p/400.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import '@fontsource/alfa-slab-one/400.css';
import '@fontsource/anton/400.css';
import pkg from '../package.json';
import { H, W } from './core/config.ts';
import { FpsMeter, SlowWatch, WindowAverage } from './core/fps.ts';
import { loadContent, type Content } from './content/loader.ts';
import { initAudio, playMusic } from './engine/audio.ts';
import { onMenuSound, setSamples } from './engine/sfx.ts';
import { Crt } from './engine/crt.ts';
import { activeRipples, drawRippleFallback } from './engine/ripple.ts';
import { Input, type Shortcut } from './engine/input.ts';
import { toggleFullscreen } from './engine/fullscreen.ts';
import { keepOffline, prepareOffline } from './engine/pwa.ts';
import { gpuInUse } from './engine/gpu.ts';
import { loadFonts } from './engine/fonts.ts';
import { drawText, textWidth } from './engine/render.ts';
import { drawSlant, preloadButtonIcons } from './engine/ui.ts';
import {
  lowQuality,
  onSettingsChange,
  renderScale,
  resetMatchRules,
  screenWidth,
  settings,
  updateSettings,
} from './engine/settings.ts';
import { sideRoom, view } from './engine/view.ts';
import { BonusScene } from './scenes/bonus.ts';
import { FightScene } from './scenes/fight.ts';
import { OptionsScene } from './scenes/options.ts';
import { CreditsScene } from './scenes/credits.ts';
import type { Game, Mode, Scene, TitleItem } from './scenes/scene.ts';
import { SelectScene } from './scenes/select.ts';
import { IntroScene } from './scenes/intro.ts';
import { SplashScene } from './scenes/splash.ts';
import { StartScene } from './scenes/start.ts';
import { BrowserNoticeScene } from './scenes/browser.ts';

/** a phone or tablet: on-screen buttons, and AUTO quality means BAIXA */
const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

// With the tube-TV filter on, the page shows a WebGL canvas (crt.ts) that runs the game's frame
// through the filter. The game itself always draws on a 2D canvas; with the filter off, that canvas
// is the one on the page, so nothing is copied to WebGL. Without WebGL, it's the only canvas.
// If copying the frame to WebGL ever fails, the filter is dropped for the rest of the visit (present).
const screen = document.querySelector<HTMLCanvasElement>('#game')!;
let crtFilter = Crt.create(screen);
const canvas = crtFilter ? document.createElement('canvas') : screen;
if (canvas !== screen) {
  canvas.id = 'game-2d';
  screen.after(canvas);
}
// opaque: every screen paints the whole frame, and an opaque canvas is cheaper to show and to upload
const ctx = canvas.getContext('2d', { alpha: false })!;

/** A ripple (ripple.ts) is bending the frame: it goes through WebGL even with the filter off. */
let bending = false;

/** The canvas the page shows: the WebGL one only while the filter is on (or a ripple bends the frame). */
function shown(): HTMLCanvasElement {
  return crtFilter && (settings.crt || bending) ? screen : canvas;
}

/** Shows the canvas `shown()` names and hides the other one. */
function showCanvas(): void {
  if (canvas === screen) return;
  screen.style.display = shown() === screen ? '' : 'none';
  canvas.style.display = shown() === canvas ? '' : 'none';
}

/** new game frames shown per second (the game steps at 60) */
const fpsMeter = new FpsMeter();
/** how often the browser draws: the monitor's refresh rate, or less when drawing can't keep up */
const refreshMeter = new FpsMeter();
/** always running (not only with the counter on): AUTO quality drops to BAIXA when it stays low */
const qualityMeter = new FpsMeter();
const slowWatch = new SlowWatch();
/** CPU time per drawn frame, in ms: game logic, drawing, and handing the frame to the screen (CRT upload) */
const cpu = { logic: new WindowAverage(), draw: new WindowAverage(), screen: new WindowAverage() };

// F4 toggles the filter (shortcut; also available on the options screen)
addEventListener('keydown', e => {
  if (e.code === 'F4') {
    e.preventDefault();
    if (!e.repeat) updateSettings({ crt: !settings.crt });
  }
  // F3: FPS counter (the browser's own F3 is "find next": not useful here)
  if (e.code === 'F3') {
    e.preventDefault();
    if (!e.repeat) updateSettings({ fps: !settings.fps });
  }
});
/** Gamepad shortcuts (R3 + Y / X / A): the same toggles as F3, F4 and the options screen. */
function runShortcut(shortcut: Shortcut): void {
  if (shortcut === 'fps') updateSettings({ fps: !settings.fps });
  else if (shortcut === 'crt') updateSettings({ crt: !settings.crt });
  else if (document.fullscreenEnabled)
    void toggleFullscreen().then(ok => {
      if (!ok) input.say('TELA CHEIA: APERTE F11');
    });
}

// the counter starts fresh each time it's turned on (F3 or the options screen)
let fpsShown = settings.fps;
onSettingsChange(() => {
  if (settings.fps && !fpsShown) {
    fpsMeter.reset();
    refreshMeter.reset();
    for (const a of Object.values(cpu)) a.reset();
  }
  fpsShown = settings.fps;
});

/**
 * "60 FPS · 17 ms · 144 Hz" at the bottom center, in place of the version label (which moves into
 * its third line, with the size actually drawn). FPS counts frames that show a new game state
 * (a 144 Hz monitor still only gets 60 of those); ms is the longest wait between two of them, so
 * stutters show; Hz is how often the browser draws. Green, yellow, red, by the FPS.
 */
function drawFps(): void {
  const { fps, worstMs } = fpsMeter;
  const color = fps >= 58 ? '#86efac' : fps >= 45 ? '#fde047' : '#fca5a5';
  const hz = refreshMeter.fps ? ` · ${Math.round(refreshMeter.fps)} Hz` : '';
  const label = fps ? `${Math.round(fps)} FPS · ${Math.round(worstMs)} ms${hz}` : '-- FPS';
  // second line: where the CPU time goes. If these add up to far less than a frame (16.7 ms)
  // and the FPS is still low, the GPU is the one that can't keep up
  const ms = (v: number) => v.toFixed(1);
  const detail = `lógica ${ms(cpu.logic.value)} · desenho ${ms(cpu.draw.value)} · tela ${ms(cpu.screen.value)} ms`;
  const info = `${canvas.width}×${canvas.height} · ${GPU_LABELS[gpuInUse()]} · ${VERSION_LABEL}`;
  const w = Math.max(...[label, detail, info].map(t => textWidth(ctx, t, 6, 'body'))) + 8;
  const top = H - 31;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(W / 2 - w / 2, top, w, 29);
  const line = (text: string, y: number, c: string) =>
    drawText(ctx, text, W / 2, top + y, { size: 6, font: 'body', align: 'center', color: c, shadow: false });
  line(label, 6, color);
  line(detail, 15, '#d4d4d8');
  line(info, 24, '#a1a1aa');
}

/**
 * The graphics card on the counter: "SEM GPU" when the browser draws on the CPU (drawing costs many times
 * more), "GPU INTEGRADA" on the processor's own graphics (too slow for the high resolutions).
 */
const GPU_LABELS = { none: 'SEM GPU', integrated: 'GPU INTEGRADA', ok: 'GPU' } as const;

/** set when the canvas was cleared (resize): the next animation frame draws even without a game step */
let redraw = true;

// The page canvas has the screen's real resolution (size on page x devicePixelRatio).
// The game always thinks in W x H (with TELA LARGA the picture is view.w wide: the backgrounds fill it and the
// panels stay in its middle). In 16-bit it really draws at that size and the image is scaled up
// in blocks, like a console; the other resolutions draw at that many lines (OPÇÕES › RESOLUÇÃO).
/** most real pixels per game pixel for the WebGL canvas in BAIXA quality (CSS stretches the rest) */
const LITE_SCREEN_MAX = 3;

function resize(): void {
  view.lite = lowQuality(settings.quality, touch, slowWatch.slow);
  showCanvas();
  view.w = screenWidth(settings.wide, innerWidth, innerHeight);
  document.documentElement.style.setProperty('--ratio', String(view.w / H));
  const cssWidth = shown().getBoundingClientRect().width || view.w * 2;
  const real = Math.max(1, (cssWidth * (window.devicePixelRatio || 1)) / view.w);
  // below the screen's resolution, the WebGL filter (or, without it, the browser) scales the frame up
  view.scale = renderScale(settings.resolution, real, !!crtFilter && settings.crt);
  canvas.width = Math.round(view.w * view.scale);
  canvas.height = Math.round(H * view.scale);
  if (screen !== canvas) {
    const out = view.lite ? Math.min(real, Math.max(view.scale, LITE_SCREEN_MAX)) : real;
    screen.width = Math.round(view.w * out);
    screen.height = Math.round(H * out);
  }
  // blocky for 16-bit and for exact multiples (1080p on a 4K screen: exactly 2×); smooth otherwise
  const stretch = real / view.scale;
  const blocky = settings.resolution === '16bit' || Math.abs(stretch - Math.round(stretch)) < 0.01;
  // both: a ripple can show the WebGL canvas for a moment with the filter off
  for (const c of new Set([screen, canvas])) c.style.imageRendering = blocky ? 'pixelated' : '';
  redraw = true; // changing the canvas size wiped it
  crt = null;
}

/**
 * Shows the drawn frame: through the WebGL filter or, without it, with simple scanlines on top.
 * Live ripples bend it: in WebGL (switching to the WebGL canvas for their short life when the filter
 * is off), or, without WebGL, with the cheap strip wobble.
 */
function present(now: number): void {
  const live = activeRipples(now);
  if (crtFilter) {
    const bend = !settings.crt && live.length > 0;
    if (bend !== bending) {
      bending = bend;
      showCanvas();
    }
    if (!settings.crt && !bending) return; // filter off: the 2D canvas is already on the page
    try {
      crtFilter.render(canvas, now, live, settings.crt);
      return;
    } catch (err) {
      // e.g. the canvas drew something the browser counts as another site's (it can't be copied
      // to WebGL any more): the 2D canvas goes back on the page, with the 2D scanlines and ripples
      console.error('WebGL filter off for this visit:', err);
      crtFilter = null;
      bending = false;
      resize();
    }
  }
  drawRippleFallback(ctx, live, view.scale);
  if (!settings.crt) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(crtOverlay(), 0, 0);
}

// Fallback without WebGL: light scanlines and darkened corners, prepared on a canvas and pasted on top.
let crt: HTMLCanvasElement | null = null;
function crtOverlay(): HTMLCanvasElement {
  if (crt) return crt;
  crt = document.createElement('canvas');
  crt.width = canvas.width;
  crt.height = canvas.height;
  const c = crt.getContext('2d')!;
  const k = canvas.height / H; // real pixels per game pixel
  c.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < H; y++) c.fillRect(0, Math.round((y + 0.55) * k), crt.width, Math.max(1, Math.round(k * 0.4)));
  const g = c.createRadialGradient(
    crt.width / 2,
    crt.height / 2,
    crt.height * 0.45,
    crt.width / 2,
    crt.height / 2,
    crt.width * 0.62,
  );
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.42)');
  c.fillStyle = g;
  c.fillRect(0, 0, crt.width, crt.height);
  return crt;
}
resize();
const observer = new ResizeObserver(resize);
observer.observe(screen);
if (canvas !== screen) observer.observe(canvas);
window.addEventListener('resize', resize); // browser zoom / monitor change
onSettingsChange(resize);

/** Runs `draw` with the origin at the centered W-wide area (all of the picture, unless it's wide). */
function centered(draw: () => void): void {
  ctx.save();
  ctx.translate(sideRoom(), 0);
  draw();
  ctx.restore();
}

function begin(): void {
  const sx = canvas.width / view.w;
  const sy = canvas.height / H;
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  ctx.imageSmoothingEnabled = false;
}

// Screen transition: two slanted gold blades, top and bottom, sweep in from opposite sides and meet; the
// screen changes while covered, and they carry on across and out the other side. Each blade is a stack of
// layers that move at different speeds: coming in, the pale ones lead and the deep gold catches up; leaving,
// the deep gold goes first and the pale ones trail. They shoot in and settle, then ease off and speed out.
const WIPE = 15;
interface Wipe {
  t: number;
  next: (() => Scene) | null;
}

/** how far past the screen edge a blade starts, and how much its edge leans across the half height */
const BLADE_OFF = 4;
const BLADE_LEAN = 44;
/** each blade's layers, back to front, and how late each starts (fraction of the sweep): the later, the faster */
const BLADE_LAYERS = [
  { colors: ['#fef08a', '#fde68a'], lag: 0 },
  { colors: ['#fde047', '#fbbf24'], lag: 0.12 },
  { colors: ['#facc15', '#eab308'], lag: 0.24 },
] as const;
/** the bottom blade trails the top one by this fraction */
const BOTTOM_LAG = 0.08;

function drawWipe(w: Wipe): void {
  // 0 → closing, WIPE → closed (switch), 2*WIPE → open; while opening the blades keep going the same way
  const closing = w.t < WIPE;
  const p = closing ? w.t / WIPE : (w.t - WIPE) / WIPE;
  // distance a blade travels: across the screen and its lean, so it covers (and clears) everything
  const span = view.w + BLADE_OFF * 2 + BLADE_LEAN;
  const last = BLADE_LAYERS[BLADE_LAYERS.length - 1].lag;
  for (const [half, top, from] of [
    [0, 0, -1],
    [1, H / 2, 1],
  ] as const) {
    for (const layer of BLADE_LAYERS) {
      // leaving, the order flips: the front layer goes first and the back one trails
      const lag = half * BOTTOM_LAG + (closing ? layer.lag : last - layer.lag);
      const q = Math.max(0, Math.min(1, (p - lag) / (1 - lag)));
      // coming in: fast, then settling (ease-out); leaving: slow start, then speeding away (ease-in)
      const k = closing ? 1 - (1 - q) ** 2 : q ** 2;
      // covered stretch, measured from the side the blade comes from: coming in it grows, leaving it shrinks
      const tail = closing ? 0 : k * span;
      const head = closing ? k * span : span;
      if (head <= tail) continue;
      // in screen x (mirrored for the blade from the right); the edge leans further ahead at the seam
      const x = (d: number, y: number) => {
        const sx = from < 0 ? -BLADE_OFF - BLADE_LEAN + d : view.w + BLADE_OFF + BLADE_LEAN - d;
        return sx - from * BLADE_LEAN * (half === 0 ? y / (H / 2) : 1 - y / (H / 2));
      };
      ctx.fillStyle = layer.colors[half];
      ctx.beginPath();
      ctx.moveTo(x(tail, 0), top);
      ctx.lineTo(x(head, 0), top);
      ctx.lineTo(x(head, H / 2), top + H / 2);
      ctx.lineTo(x(tail, H / 2), top + H / 2);
      ctx.closePath();
      ctx.fill();
    }
  }
}

/** "BETA v0.1.0" at the bottom center. The version comes from package.json. */
const VERSION_LABEL = `BETA v${pkg.version}`;
function drawVersion(): void {
  drawText(ctx, VERSION_LABEL, W / 2, H - 5, {
    size: 6,
    font: 'body',
    align: 'center',
    color: 'rgba(255,255,255,0.4)',
    shadow: false,
  });
}

/** "CONTROLE 1P CONECTADO", at the top of the screen for a few seconds. */
function drawPadNotice(): void {
  const n = input.notice;
  if (!n) return;
  const fade = Math.min(1, n.life / 20);
  const w = textWidth(ctx, n.text, 6, 'arcade') + 24;
  ctx.save();
  ctx.globalAlpha = fade;
  drawSlant(ctx, (W - w) / 2, 6, w, 14, { skew: 5, stroke: '#facc15' });
  drawText(ctx, n.text, W / 2, 13, { size: 6, color: '#facc15', shadow: false });
  ctx.restore();
}

const touchRoot = document.querySelector<HTMLElement>('#touch')!;
const input = new Input(touch);
input.bindTouch(touchRoot);
// the picture is centered, as big as fits (style.css); the menus think in its middle W x H
input.toGame = (x, y) => {
  const k = Math.min(innerWidth / view.w, innerHeight / H);
  return { x: (x - (innerWidth - W * k) / 2) / k, y: (y - (innerHeight - H * k) / 2) / k };
};
// menu blip = light rumble on the gamepad of whoever pressed
onMenuSound(kind => input.menuRumble(kind));

function message(lines: string[], color = '#fff'): void {
  begin();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, view.w, H);
  lines.forEach((line, i) =>
    drawText(ctx, line, view.w / 2, H / 2 - (lines.length - 1) * 7 + i * 14, {
      size: 8,
      color,
      font: i === 0 ? 'arcade' : 'body',
    }),
  );
  present(performance.now());
}

/** the menu music's quieter version ("selectMusic" in game.json) */
const SELECT_LAYER = 1;

class App implements Game {
  readonly input = input;
  readonly content: Content;
  /** playing by touch (until a key or gamepad press) */
  get touch(): boolean {
    return input.touchActive;
  }
  mode: Mode = 'cpu';
  scene: Scene;
  wipe: Wipe | null = null;

  constructor(content: Content) {
    this.content = content;
    // starts at "INSIRA UMA FICHA": the press unlocks sound for the intros.
    // the menu music comes in with the intro ("Allemande apresenta"), after the FABCOM intro
    this.scene = new StartScene(this);
  }

  /** Changes screen with the transition; the new screen is only created halfway through (with the screen covered). */
  private go(next: () => Scene): void {
    if (this.wipe?.next) return; // already switching
    this.wipe = { t: 0, next };
  }

  transition(change: () => void): void {
    this.go(() => {
      change();
      return this.scene;
    });
  }

  /** Notice about non-Chromium browsers, between "INSIRA UMA FICHA" and the FABCOM intro (both on black). */
  goBrowserNotice(): void {
    this.scene = new BrowserNoticeScene(this);
  }

  goSplash(): void {
    this.scene = new SplashScene(this);
  }

  /** From the FABCOM intro to the opening: both end/start on black, so it switches directly. */
  goIntro(): void {
    this.scene = new IntroScene(this);
  }

  goTitle(o: { focus?: TitleItem } = {}): void {
    this.go(() => {
      playMusic(this.content.menuMusic);
      return new IntroScene(this, { ready: true, focus: o.focus });
    });
  }

  goOptions(): void {
    this.go(() => new OptionsScene(this));
  }

  goCredits(): void {
    this.go(() => new CreditsScene(this));
  }

  goSelect(o: { newGame?: boolean; training?: boolean; bonus?: boolean } = {}): void {
    if (o.newGame) {
      this.mode = o.bonus ? 'bonus' : o.training ? 'training' : 'cpu';
      resetMatchRules(); // the rules (REGRAS) start from the defaults in every new game
    }
    this.go(() => {
      playMusic(this.content.menuMusic, SELECT_LAYER);
      return new SelectScene(this);
    });
  }

  goFight(...[fighters, stage, setup]: Parameters<Game['goFight']>): void {
    this.go(() => new FightScene(this, fighters, stage, setup));
  }

  goBonus(...[fighter, stage]: Parameters<Game['goBonus']>): void {
    this.go(() => new BonusScene(this, fighter, stage));
  }

  /** The screen being played (the fight or the bonus stage), or null in the menus. */
  private get playing(): FightScene | BonusScene | null {
    return this.scene instanceof FightScene || this.scene instanceof BonusScene ? this.scene : null;
  }

  /** Is the gamepad in a menu (A confirms, B goes back) or fighting (six buttons)? */
  get inMenu(): boolean {
    return !this.playing || !!this.wipe || this.playing.inMenu;
  }

  update(): void {
    const w = this.wipe;
    if (!w) return this.scene.update();
    w.t++;
    if (w.t === WIPE && w.next) {
      this.scene = w.next();
      w.next = null;
    }
    if (w.t >= WIPE * 2) this.wipe = null;
    // the new screen already runs while opening; the old one stays frozen while closing
    else if (!w.next) this.scene.update();
  }

  /** the version label shows on every screen but the fight (and inside the FPS counter, when it's on) */
  get showsVersion(): boolean {
    return !settings.fps && !this.playing;
  }

  draw(): void {
    // the fight lays itself out over the whole picture; the menus around its centered W-wide area
    if (this.playing) this.playing.draw(ctx);
    else centered(() => this.scene.draw(ctx));
    // version at the bottom, outside of fights
    if (this.showsVersion) centered(drawVersion);
    if (this.wipe) drawWipe(this.wipe);
    centered(drawPadNotice);
  }
}

/** Feeds AUTO quality: once the frame rate stays low, it switches to BAIXA for the rest of the visit. */
function watchSpeed(now: number): void {
  if (slowWatch.slow || settings.quality !== 'auto') return;
  qualityMeter.tick(now);
  slowWatch.add(now, qualityMeter.fps);
  if (slowWatch.slow) resize();
}
// a hidden tab draws nothing: the pause must not read as a slow frame rate
document.addEventListener('visibilitychange', () => {
  qualityMeter.reset();
  slowWatch.reset();
});

async function start(): Promise<void> {
  initAudio();
  message(['CARREGANDO...']);
  // a new version installed last time: switch to it now, before anything loads
  if (await prepareOffline()) return;
  let content: Content;
  try {
    preloadButtonIcons();
    // the small background videos where the canvas is small anyway, or on a phone
    const sd = touch || settings.resolution === '16bit' || settings.resolution === '480p';
    // the half-size art there too, and in BAIXA quality
    const smallArt = sd || lowQuality(settings.quality, touch, false);
    // the full-size sprite sheet only pays off above 720 lines
    const smallSheet = smallArt || settings.resolution === '720p';
    [content] = await Promise.all([loadContent({ sd, smallArt, smallSheet }), loadFonts()]);
  } catch (err) {
    console.error(err);
    const text = err instanceof Error ? err.message : String(err);
    message(
      [
        'ERRO AO CARREGAR O JOGO',
        '',
        ...text.split('\n'),
        '',
        'Rode com "npm run dev" (abrir o index.html direto não funciona).',
      ],
      '#ff8787',
    );
    return;
  }
  document.title = content.game.title;
  setSamples(content.sfx);
  keepOffline(
    [content.menuMusic, content.menuVideo, ...content.stages.flatMap(s => [s.musicAudio, s.backgroundVideo])]
      .filter(m => m !== null)
      .flatMap(m => ('srcs' in m ? m.srcs : m.src)),
  );
  const app = new App(content);
  (window as unknown as { game: App }).game = app; // handy for debugging in the console

  const STEP = 1000 / 60;
  let last = performance.now();
  let acc = 0;
  /** the last error a frame threw, so the same one isn't logged 60 times a second */
  let lastError = '';
  const frame = (now: number) => {
    // asked first: a frame that throws must not stop the game (it would freeze on that frame)
    requestAnimationFrame(frame);
    try {
      tick(now);
    } catch (err) {
      acc = 0; // the steps the failed frame owed are dropped, not run all at once later
      const text = String(err);
      if (text !== lastError) console.error(err);
      lastError = text;
    }
  };
  const tick = (now: number) => {
    acc += Math.min(now - last, 250);
    last = now;
    let stepped = false;
    const t0 = performance.now();
    while (acc >= STEP) {
      input.menu = app.inMenu;
      input.update();
      for (const shortcut of input.takeShortcuts()) runShortcut(shortcut);
      app.update();
      acc -= STEP;
      stepped = true;
    }
    if (settings.fps) refreshMeter.tick(now);
    // the on-screen buttons are only for fighting: the menus take taps
    const buttons = input.touchActive && !app.inMenu;
    if (touchRoot.hidden === buttons) {
      touchRoot.hidden = !buttons;
      if (!buttons) input.releaseTouch();
    }
    // no game step since the last draw (a monitor faster than 60 Hz): the frame on screen is still
    // right, so don't draw it again. A resize clears the canvas, so it forces one draw.
    if (stepped || redraw) {
      // before drawing: a switch to BAIXA resizes the canvas, which wipes it (a black frame, if already drawn)
      if (stepped) watchSpeed(now);
      redraw = false;
      const t1 = performance.now();
      begin();
      app.draw();
      const t2 = performance.now();
      if (settings.fps) {
        if (stepped) fpsMeter.tick(now);
        centered(drawFps);
      }
      const t3 = performance.now();
      present(now);
      if (settings.fps) {
        cpu.logic.add(now, t1 - t0);
        cpu.draw.add(now, t2 - t1);
        cpu.screen.add(now, performance.now() - t3);
      }
    }
  };
  requestAnimationFrame(frame);
}

void start();
