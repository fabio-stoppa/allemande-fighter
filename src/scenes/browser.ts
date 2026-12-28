// Notice shown after "INSIRA UMA FICHA" on browsers that aren't Chromium-based (Firefox, Safari, and every
// browser on iPhone, which all run on WebKit): the game is made and tested on Chromium, elsewhere it can run
// much worse. It can't be skipped: it stays up for a few seconds, then the FABCOM intro follows as usual.
import { H, W } from '../core/config.ts';
import { drawText } from '../engine/render.ts';
import { fillScreen } from '../engine/view.ts';
import type { Game, Scene } from './scene.ts';

const FADE = 20;
const END = 360; // 6 s

interface BrandsNavigator {
  userAgentData?: { brands?: { brand: string }[] };
}

/**
 * Is this a Chromium browser (Chrome, Edge, Opera, Brave, Samsung Internet...)? Uses the brands where the
 * browser gives them (only Chromium does), otherwise the user agent. Chrome on iPhone (CriOS) is WebKit.
 */
export function isChromium(nav: Navigator = navigator): boolean {
  const brands = (nav as BrandsNavigator).userAgentData?.brands;
  if (brands?.some(b => b.brand === 'Chromium')) return true;
  return /\bChrome\//.test(nav.userAgent) && !/CriOS|FxiOS|EdgiOS/.test(nav.userAgent);
}

export class BrowserNoticeScene implements Scene {
  private readonly game: Game;
  private t = 0;

  constructor(game: Game) {
    this.game = game;
  }

  update(): void {
    if (++this.t === END) this.game.goSplash();
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#000';
    fillScreen(ctx);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, this.t / FADE, (END - this.t) / FADE));
    const body = { size: 7, font: 'body', color: '#d4d4d8', shadow: false } as const;
    drawText(ctx, 'AVISO', W / 2, H / 2 - 40, { size: 12, color: '#facc15' });
    drawText(ctx, 'Este jogo foi feito e testado em navegadores baseados no Chromium.', W / 2, H / 2 - 14, body);
    drawText(ctx, 'Neste navegador a experiência pode ser bem pior:', W / 2, H / 2 + 2, body);
    drawText(ctx, 'som, vídeos e desempenho podem falhar.', W / 2, H / 2 + 14, body);
    drawText(ctx, 'Para jogar melhor, use Chrome, Edge, Opera ou Brave.', W / 2, H / 2 + 34, {
      ...body,
      color: '#a1a1aa',
    });
    // how long until it moves on (it can't be skipped)
    const bw = 120;
    ctx.fillStyle = '#27272a';
    ctx.fillRect(W / 2 - bw / 2, H / 2 + 56, bw, 2);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(W / 2 - bw / 2, H / 2 + 56, bw * Math.min(1, this.t / (END - FADE)), 2);
    ctx.restore();
  }
}
