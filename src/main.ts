import '@fontsource/press-start-2p/400.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import '@fontsource/alfa-slab-one/400.css';
import '@fontsource/anton/400.css';
import pkg from '../package.json';
import { H, W } from './core/config.ts';
import { loadContent, type Content } from './content/loader.ts';
import { initAudio, playMusic } from './engine/audio.ts';
import { onMenuSound } from './engine/sfx.ts';
import { Crt } from './engine/crt.ts';
import { Input } from './engine/input.ts';
import { loadFonts } from './engine/fonts.ts';
import { drawText, textWidth } from './engine/render.ts';
import { drawSlant } from './engine/ui.ts';
import { onSettingsChange, settings, updateSettings } from './engine/settings.ts';
import { view } from './engine/view.ts';
import { FightScene } from './scenes/fight.ts';
import { OptionsScene } from './scenes/options.ts';
import type { Game, Mode, Scene, TitleItem } from './scenes/scene.ts';
import { SelectScene } from './scenes/select.ts';
import { IntroScene } from './scenes/intro.ts';
import { SplashScene } from './scenes/splash.ts';
import { StartScene } from './scenes/start.ts';

// O canvas da página mostra o jogo passando pelo filtro de TV de tubo (crt.ts, WebGL).
// O jogo em si desenha num canvas escondido, com 2D normal. Sem WebGL, desenha direto na página.
const screen = document.querySelector<HTMLCanvasElement>('#game')!;
const crtFilter = Crt.create(screen);
const canvas = crtFilter ? document.createElement('canvas') : screen;
const ctx = canvas.getContext('2d')!;

// C liga e desliga o filtro (atalho; também dá na tela de opções)
addEventListener('keydown', e => {
  if (e.code === 'KeyC' && !e.repeat) updateSettings({ crt: !settings.crt });
});

// O canvas da página tem a resolução real da tela (tamanho na página x devicePixelRatio).
// O jogo sempre pensa em W x H. Em 16 bits ele desenha em W x H mesmo e a imagem é ampliada
// em blocos, como num console; em HD desenha direto na resolução da tela.
function resize(): void {
  const cssWidth = screen.getBoundingClientRect().width || W * 2;
  const real = Math.max(1, (cssWidth * (window.devicePixelRatio || 1)) / W);
  view.scale = settings.pixels ? 1 : real;
  canvas.width = Math.round(W * view.scale);
  canvas.height = Math.round(H * view.scale);
  if (screen !== canvas) {
    screen.width = Math.round(W * real);
    screen.height = Math.round(H * real);
  }
  screen.style.imageRendering = settings.pixels ? 'pixelated' : '';
  crt = null;
}

/** Mostra o quadro desenhado: pelo filtro WebGL ou, sem ele, com linhas de varredura simples por cima. */
function present(now: number): void {
  if (crtFilter) return crtFilter.render(canvas, now);
  if (!settings.crt) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(crtOverlay(), 0, 0);
}

// Plano B sem WebGL: linhas de varredura leves e cantos escurecidos, prontos num canvas e colados por cima.
let crt: HTMLCanvasElement | null = null;
function crtOverlay(): HTMLCanvasElement {
  if (crt) return crt;
  crt = document.createElement('canvas');
  crt.width = canvas.width;
  crt.height = canvas.height;
  const c = crt.getContext('2d')!;
  const k = canvas.height / H; // pixels reais por pixel de jogo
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
new ResizeObserver(resize).observe(screen);
window.addEventListener('resize', resize); // zoom do navegador / troca de monitor
onSettingsChange(resize);

function begin(): void {
  const sx = canvas.width / W;
  const sy = canvas.height / H;
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  ctx.imageSmoothingEnabled = false;
}

// Troca de tela: duas lâminas inclinadas fecham, a tela muda, e elas abrem de novo.
const WIPE = 14;
interface Wipe {
  t: number;
  next: (() => Scene) | null;
}

function drawWipe(w: Wipe): void {
  // 0 → fechando, WIPE → fechada (troca), 2*WIPE → aberta
  const p = w.t < WIPE ? w.t / WIPE : 1 - (w.t - WIPE) / WIPE;
  const e = 1 - (1 - p) ** 3;
  const reach = (W + 60) * e;
  const dir = w.t < WIPE ? 1 : -1; // abre para o outro lado
  for (const [top, from] of [
    [0, -1],
    [H / 2, 1],
  ] as const) {
    const side = from * dir;
    ctx.fillStyle = '#0a0a0f';
    ctx.beginPath();
    if (side < 0) {
      ctx.moveTo(-60, top);
      ctx.lineTo(-60 + reach + 30, top);
      ctx.lineTo(-60 + reach, top + H / 2);
      ctx.lineTo(-60, top + H / 2);
    } else {
      ctx.moveTo(W + 60, top);
      ctx.lineTo(W + 60 - reach, top);
      ctx.lineTo(W + 60 - reach - 30, top + H / 2);
      ctx.lineTo(W + 60, top + H / 2);
    }
    ctx.closePath();
    ctx.fill();
    // filete amarelo na ponta da lâmina
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (side < 0) {
      ctx.moveTo(-60 + reach + 30, top);
      ctx.lineTo(-60 + reach, top + H / 2);
    } else {
      ctx.moveTo(W + 60 - reach, top);
      ctx.lineTo(W + 60 - reach - 30, top + H / 2);
    }
    ctx.stroke();
  }
}

/** "BETA v0.1.0" no canto de baixo à esquerda. A versão vem do package.json. */
const VERSION_LABEL = `BETA v${pkg.version}`;
function drawVersion(): void {
  drawText(ctx, VERSION_LABEL, 5, H - 5, {
    size: 6,
    font: 'body',
    align: 'left',
    color: 'rgba(255,255,255,0.4)',
    shadow: false,
  });
}

/** "CONTROLE 1P CONECTADO", no alto da tela por uns segundos. */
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

const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const touchRoot = document.querySelector<HTMLElement>('#touch')!;
touchRoot.hidden = !touch;

const input = new Input();
input.bindTouch(touchRoot);
// bipe de menu = vibração leve no controle de quem apertou
onMenuSound(kind => input.menuRumble(kind));

function message(lines: string[], color = '#fff'): void {
  begin();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  lines.forEach((line, i) =>
    drawText(ctx, line, W / 2, H / 2 - (lines.length - 1) * 7 + i * 14, {
      size: 8,
      color,
      font: i === 0 ? 'arcade' : 'body',
    }),
  );
  present(performance.now());
}

class App implements Game {
  readonly input = input;
  readonly content: Content;
  readonly touch = touch;
  mode: Mode = 'cpu';
  scene: Scene;
  wipe: Wipe | null = null;

  constructor(content: Content) {
    this.content = content;
    // começa no "INSIRA UMA FICHA": o aperto libera o som para as vinhetas.
    // a música do menu entra na abertura ("Allemande apresenta"), depois da vinheta FABCOM
    this.scene = new StartScene(this);
  }

  /** Troca de tela com a transição; a tela nova só é criada no meio dela (com a tela coberta). */
  private go(next: () => Scene): void {
    if (this.wipe?.next) return; // já está trocando
    this.wipe = { t: 0, next };
  }

  goSplash(): void {
    this.scene = new SplashScene(this);
  }

  /** Da vinheta FABCOM para a abertura: as duas terminam/começam no preto, então troca direto. */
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

  goSelect(o: { newGame?: boolean } = {}): void {
    if (o.newGame) this.mode = 'cpu';
    this.go(() => {
      playMusic(this.content.menuMusic);
      return new SelectScene(this);
    });
  }

  goFight(fighters: Parameters<Game['goFight']>[0], stage: Parameters<Game['goFight']>[1]): void {
    this.go(() => new FightScene(this, fighters, stage));
  }

  /** O controle está num menu (A confirma, B volta) ou lutando (seis botões)? */
  get inMenu(): boolean {
    return !(this.scene instanceof FightScene) || !!this.wipe || this.scene.inMenu;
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
    // a tela nova já anda enquanto abre; a velha fica parada enquanto fecha
    else if (!w.next) this.scene.update();
  }

  draw(): void {
    this.scene.draw(ctx);
    // versão no canto, fora das lutas
    if (!(this.scene instanceof FightScene)) drawVersion();
    if (this.wipe) drawWipe(this.wipe);
    drawPadNotice();
  }
}

async function start(): Promise<void> {
  initAudio();
  message(['CARREGANDO...']);
  let content: Content;
  try {
    [content] = await Promise.all([loadContent(), loadFonts()]);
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
  const app = new App(content);
  (window as unknown as { game: App }).game = app; // útil para depurar no console

  const STEP = 1000 / 60;
  let last = performance.now();
  let acc = 0;
  const frame = (now: number) => {
    acc += Math.min(now - last, 250);
    last = now;
    while (acc >= STEP) {
      input.menu = app.inMenu;
      input.update();
      app.update();
      acc -= STEP;
    }
    begin();
    app.draw();
    present(now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

void start();
