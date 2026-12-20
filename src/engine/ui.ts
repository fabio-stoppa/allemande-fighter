// Peças de interface no estilo fliperama: retratos, caixas de aviso, botões e teclas.
import { sheetFrame } from '../core/animation.ts';
import { H, W } from '../core/config.ts';
import type { LoadedFighter } from '../content/loader.ts';
import { drawFighterSprite, drawText, textWidth, type TextFont } from './render.ts';
import { keepPlaying, videoReady } from './video.ts';

type Ctx = CanvasRenderingContext2D;

interface Region {
  img: CanvasImageSource;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

// ---------- retratos ----------

const faces = new WeakMap<LoadedFighter, Region | null>();

/** A imagem da pose parada: o quadro do idle na sheet.png, ou a idle.png. */
function idleRegion(f: LoadedFighter): Region | null {
  if (f.sheet && f.sheetImage) {
    const img = f.sheetImage;
    const cw = img.width / f.sheet.cols;
    const ch = img.height / f.sheet.rows;
    const frame = sheetFrame(f.sheet, 'idle', 0).frame;
    return { img, sx: (frame % f.sheet.cols) * cw, sy: Math.floor(frame / f.sheet.cols) * ch, sw: cw, sh: ch };
  }
  const img = f.images.idle;
  return img ? { img, sx: 0, sy: 0, sw: img.width, sh: img.height } : null;
}

/** Recorte quadrado em volta da cabeça, achado pelos pixels não transparentes da pose parada. */
function faceRegion(f: LoadedFighter): Region | null {
  if (faces.has(f)) return faces.get(f)!;
  const r = idleRegion(f);
  let face: Region | null = null;
  if (r) {
    const w = Math.round(r.sw);
    const h = Math.round(r.sh);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    c.drawImage(r.img, r.sx, r.sy, r.sw, r.sh, 0, 0, w, h);
    const data = c.getImageData(0, 0, w, h).data;
    const solid = (x: number, y: number) => data[(y * w + x) * 4 + 3] > 40;
    let top = -1,
      bottom = -1;
    for (let y = 0; y < h && top < 0; y++)
      for (let x = 0; x < w; x++)
        if (solid(x, y)) {
          top = y;
          break;
        }
    for (let y = h - 1; y >= 0 && bottom < 0; y--)
      for (let x = 0; x < w; x++)
        if (solid(x, y)) {
          bottom = y;
          break;
        }
    if (top >= 0) {
      const side = (bottom - top) * 0.3;
      // o centro da cabeça: média das colunas com pixels na faixa de cima
      let sum = 0,
        count = 0;
      for (let y = top; y < top + side * 0.6; y++)
        for (let x = 0; x < w; x++)
          if (solid(x, y)) {
            sum += x;
            count++;
          }
      const cx = count ? sum / count : w / 2;
      face = { img: r.img, sx: r.sx + cx - side / 2, sy: r.sy + top - side * 0.08, sw: side, sh: side };
    }
  }
  faces.set(f, face);
  return face;
}

export interface PortraitOptions {
  /** vira o retrato (o da direita olha para o centro) */
  mirror?: boolean;
  pixelArt?: boolean;
  /** largura da moldura dourada; 0 = sem moldura */
  border?: number;
  borderColor?: string;
  /** só a imagem, sem o fundo colorido (para a parte que sai da moldura) */
  imageOnly?: boolean;
}

/** Retrato: a arte de corpo inteiro (art.png) recortada no hudFace; sem ela, o rosto recortado da pose parada; sem imagens, o boneco provisório. */
export function drawPortrait(
  ctx: Ctx,
  f: LoadedFighter,
  x: number,
  y: number,
  w: number,
  h: number,
  o: PortraitOptions = {},
): void {
  const { mirror = false, pixelArt = true, border = 2, borderColor = '#facc15', imageOnly = false } = o;
  ctx.save();
  if (!imageOnly) {
    ctx.fillStyle = f.colors.shirt;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x, y + h / 2, w, h / 2);
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }
  if (mirror) {
    ctx.translate(x * 2 + w, 0);
    ctx.scale(-1, 1);
  }
  ctx.imageSmoothingEnabled = !pixelArt;
  const art = f.hudFace ? f.images.art : undefined;
  const face = art ? null : faceRegion(f);
  if (art && f.hudFace) {
    // o quadrado do rosto ocupa a largura da caixa; o resto do corpo continua em volta
    // (quem chama decide o que cortar)
    const { x: fx, y: fy, size } = f.hudFace;
    const s = w / size;
    if (s * ctx.getTransform().a < 1) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
    }
    ctx.drawImage(art, x - fx * s, y + (h - w) * 0.2 - fy * s, art.width * s, art.height * s);
  } else if (face) {
    // corta o recorte quadrado para a proporção da caixa, sem esticar
    const sw = w >= h ? face.sw : face.sw * (w / h);
    const sh = w >= h ? face.sh * (h / w) : face.sh;
    ctx.drawImage(face.img, face.sx + (face.sw - sw) / 2, face.sy + (face.sh - sh) * 0.4, sw, sh, x, y, w, h);
  } else {
    // boneco provisório: mostra do peito para cima
    const k = (h / 30) * (80 / f.height);
    drawFighterSprite(ctx, f, 'idle', x + w / 2, y + 2 + 78 * (f.height / 80) * k, 1, { scale: k });
  }
  ctx.restore();
  if (border > 0) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = border;
    ctx.strokeRect(x, y, w, h);
  }
}

// ---------- formas inclinadas (o visual "moderno") ----------

/** Paralelogramo: a caixa (x, y, w, h) com o topo deslocado `skew` para a direita (negativo: esquerda). */
export function slantPath(ctx: Ctx, x: number, y: number, w: number, h: number, skew: number): void {
  ctx.beginPath();
  ctx.moveTo(x + Math.max(0, skew), y);
  ctx.lineTo(x + w + Math.min(0, skew), y);
  ctx.lineTo(x + w - Math.max(0, skew), y + h);
  ctx.lineTo(x - Math.min(0, skew), y + h);
  ctx.closePath();
}

export interface SlantOptions {
  skew?: number;
  fill?: string | CanvasGradient;
  stroke?: string | null;
  lineWidth?: number;
  /** sombra dura deslocada para baixo, em pixels */
  drop?: number;
}

/** Paralelogramo cheio, com contorno e sombra dura opcionais. */
export function drawSlant(ctx: Ctx, x: number, y: number, w: number, h: number, o: SlantOptions = {}): void {
  const { skew = h * 0.5, fill = 'rgba(10,10,14,0.88)', stroke = null, lineWidth = 1, drop = 0 } = o;
  ctx.save();
  if (drop) {
    slantPath(ctx, x + drop, y + drop, w, h, skew);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fill();
  }
  slantPath(ctx, x, y, w, h, skew);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Retrato recortado em paralelogramo, com contorno.
 * popOut: a moldura começa `popOut` pixels abaixo do topo da caixa, e a cabeça (art.png com fundo
 * transparente) sai por cima dela; acima da moldura nada corta (só a borda da tela).
 * image: onde desenhar o retrato, se não for na própria caixa (maior, para a cabeça sair da tela
 * e o corte do arquivo ficar fora dela).
 */
export function drawSlantPortrait(
  ctx: Ctx,
  f: LoadedFighter,
  x: number,
  y: number,
  w: number,
  h: number,
  skew: number,
  o: PortraitOptions & {
    stroke?: string;
    popOut?: number;
    image?: { x: number; y: number; w: number; h: number };
  } = {},
): void {
  const pop = o.popOut ?? 0;
  const img = o.image ?? { x, y, w, h };
  const lw = o.border ?? 1.5;
  const k = skew / h; // quanto a lateral anda por pixel para cima
  // a borda esquerda do paralelogramo na altura yy (vale também prolongada para cima)
  const leftAt = (yy: number) => x + Math.max(0, -skew) + (y + h - yy) * k;
  /** a moldura encurtada por cima: mesma caixa de largura w, igual dos dois lados (um é o espelho do outro) */
  const band = (top: number, bottom: number) => slantPath(ctx, x, top, w, bottom - top, (bottom - top) * k);

  ctx.save();
  band(y + pop, y + h);
  ctx.clip();
  // o fundo cobre a moldura toda (o retrato pode estar deslocado dela)
  ctx.fillStyle = f.colors.shirt;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillRect(x, y + h / 2, w, h / 2);
  drawPortrait(ctx, f, img.x, img.y, img.w, img.h, { ...o, border: 0, imageOnly: true });
  ctx.restore();
  ctx.save();
  band(y + pop, y + h);
  ctx.strokeStyle = o.stroke ?? '#fff';
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.restore();
  if (pop <= 0) return;
  // a cabeça por cima do filete de cima da moldura: do lado da borda da tela nada corta; do lado de
  // dentro, vai só um pouco além da quina da moldura (o resto da arte, como um instrumento, não invade a barra)
  const innerTop = skew > 0 ? leftAt(y + pop) + w - Math.abs(skew) + POP_INNER : leftAt(y + pop) - POP_INNER;
  ctx.save();
  ctx.beginPath();
  if (skew > 0) ctx.rect(img.x - img.w, y - 200, innerTop - (img.x - img.w), 200 + pop + lw);
  else ctx.rect(innerTop, y - 200, img.x + img.w * 2 - innerTop, 200 + pop + lw);
  ctx.clip();
  drawPortrait(ctx, f, img.x, img.y, img.w, img.h, { ...o, border: 0, imageOnly: true });
  ctx.restore();

  // do lado de fora (entre a lateral inclinada da moldura e a borda da tela) nada corta: o retrato
  // inteiro aparece ali, até o pé da moldura. A moldura inclina para longe da borda da tela:
  // topo para a direita = encostada na borda esquerda.
  const outerLeft = skew > 0;
  const rightAt = (yy: number) => leftAt(yy) + w - Math.abs(skew);
  const top = y + pop + lw;
  const bottom = y + h;
  const far = outerLeft ? img.x - img.w : img.x + img.w * 2;
  ctx.save();
  ctx.beginPath();
  // começa um pouco para dentro, por cima do filete da lateral: o retrato cobre a linha inteira
  // (senão a metade de dentro do filete aparece por cima do rosto)
  const side = outerLeft ? (yy: number) => leftAt(yy) + lw : (yy: number) => rightAt(yy) - lw;
  ctx.moveTo(far, top);
  ctx.lineTo(side(top), top);
  ctx.lineTo(side(bottom), bottom);
  ctx.lineTo(far, bottom);
  ctx.closePath();
  ctx.clip();
  drawPortrait(ctx, f, img.x, img.y, img.w, img.h, { ...o, border: 0, imageOnly: true });
  ctx.restore();
}

/** Até onde a cabeça pode passar da quina de dentro da moldura, acima dela (pixels de jogo). */
const POP_INNER = 10;

// ---------- arte de corpo inteiro (tela de seleção) ----------

const silhouettes = new WeakMap<CanvasImageSource, Map<string, HTMLCanvasElement>>();

/** A arte pintada numa cor só (para a sombra colorida e o clarão). Guardada por imagem e cor. */
function silhouette(img: HTMLImageElement, color: string): HTMLCanvasElement {
  let byColor = silhouettes.get(img);
  if (!byColor) silhouettes.set(img, (byColor = new Map<string, HTMLCanvasElement>()));
  let c = byColor.get(color);
  if (!c) {
    c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    byColor.set(color, c);
  }
  return c;
}

const glows = new WeakMap<CanvasImageSource, Map<string, { c: HTMLCanvasElement; pad: number }>>();

/** A silhueta borrada (brilho em volta da figura), pronta uma vez por imagem e cor. */
function glowOf(img: HTMLImageElement, color: string): { c: HTMLCanvasElement; pad: number } {
  let byColor = glows.get(img);
  if (!byColor) glows.set(img, (byColor = new Map<string, { c: HTMLCanvasElement; pad: number }>()));
  let out = byColor.get(color);
  if (!out) {
    const pad = Math.round(img.height * 0.05);
    const c = document.createElement('canvas');
    c.width = img.width + pad * 2;
    c.height = img.height + pad * 2;
    const g = c.getContext('2d')!;
    const sil = silhouette(img, color);
    g.filter = `blur(${pad / 2}px)`;
    if (g.filter && g.filter !== 'none') {
      g.drawImage(sil, pad, pad);
    } else {
      // navegador sem filtro: espalha cópias em volta
      g.globalAlpha = 0.14;
      for (let r = pad / 3; r <= pad; r += pad / 3) {
        for (let a = 0; a < 12; a++) g.drawImage(sil, pad + Math.cos(a * 0.52) * r, pad + Math.sin(a * 0.52) * r);
      }
    }
    byColor.set(color, (out = { c, pad }));
  }
  return out;
}

const artLayers: HTMLCanvasElement[] = [];
const echoLayers: HTMLCanvasElement[] = [];

function layerCanvas(list: HTMLCanvasElement[], i: number, w: number, h: number): CanvasRenderingContext2D {
  const c = (list[i] ??= document.createElement('canvas'));
  if (c.width < w || c.height < h) {
    c.width = Math.max(c.width, w);
    c.height = Math.max(c.height, h);
  }
  const g = c.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.filter = 'none';
  g.clearRect(0, 0, c.width, c.height);
  return g;
}

export interface ArtOptions {
  /** vira a arte (o da direita olha para o centro) */
  mirror?: boolean;
  /** 0..1, transparência só da figura (a sombra fica) */
  alpha?: number;
  /** cor da sombra atrás da figura */
  echo?: string;
  /** deslocamento da sombra, em pixels de jogo, para trás da figura */
  echoOffset?: number;
  /** 0..1, força do brilho borrado em volta da sombra */
  glow?: number;
  /** 0..1, posição da faixa de luz que atravessa a sombra; fora disso, sem faixa */
  sweep?: number;
  /** 0..1, clarão branco por cima (ao confirmar) */
  flash?: number;
  /** opcional: a partir de qual y a arte some até a borda de baixo (sem ele, não some) */
  fadeFrom?: number;
  /** relógio (quadros) do tremor de TV de tubo; sem ele, a arte fica firme */
  shake?: number;
  /** número da camada auxiliar (uma por lado da tela) */
  layer?: number;
}

/**
 * art.png: arte grande do professor, com os pés em `bottom` e a altura `height`.
 * A figura fica parada; o movimento fica na sombra colorida atrás dela.
 * Com `shake`, treme como imagem de TV de tubo. Devolve false se o professor não tem arte.
 */
export function drawArt(
  ctx: Ctx,
  f: LoadedFighter,
  cx: number,
  bottom: number,
  height: number,
  o: ArtOptions = {},
): boolean {
  const img = f.images.art;
  if (!img) return false;
  const {
    mirror = false,
    alpha = 1,
    echo,
    echoOffset = 6,
    glow = 0,
    sweep = -1,
    flash = 0,
    fadeFrom,
    shake,
    layer = 0,
  } = o;
  const h = height;
  const s = h / img.height;
  const w = img.width * s;
  const glowPad = echo && glow > 0 ? glowOf(img, echo).pad * s : 0;
  const pad = Math.abs(echoOffset) + glowPad + 2;
  const left = Math.floor(cx - w / 2 - pad);
  const top = Math.floor(bottom - h - pad);
  const bw = Math.ceil(w + pad * 2);
  const bh = Math.ceil(h + pad * 2);

  // desenha em camadas à parte na resolução real, para os efeitos e o degradê pegarem só na arte
  const k = ctx.getTransform().a;
  const cw = Math.ceil(bw * k);
  const ch = Math.ceil(bh * k);
  const place = (g: CanvasRenderingContext2D): void => {
    g.setTransform(k, 0, 0, k, -left * k, -top * k);
    if (mirror) {
      g.translate(cx * 2, 0);
      g.scale(-1, 1);
    }
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
  };
  const x = cx - w / 2;
  const y = bottom - h;

  const g = layerCanvas(artLayers, layer, cw, ch);
  if (echo) {
    // sombra: brilho borrado + silhueta deslocada + faixa de luz passando por ela
    const e = layerCanvas(echoLayers, layer, cw, ch);
    place(e);
    if (glow > 0) {
      const gl = glowOf(img, echo);
      e.globalAlpha = Math.min(1, glow);
      e.drawImage(gl.c, x - echoOffset - gl.pad * s, y - 2 - gl.pad * s, gl.c.width * s, gl.c.height * s);
    }
    e.globalAlpha = 0.6;
    e.drawImage(silhouette(img, echo), x - echoOffset, y - 2, w, h);
    e.globalAlpha = 1;
    if (sweep >= 0 && sweep <= 1) {
      const sx = x - w * 0.6 + sweep * w * 2.2;
      const band = e.createLinearGradient(sx - 30, y, sx + 30, y + 60);
      band.addColorStop(0, 'rgba(255,255,255,0)');
      band.addColorStop(0.5, 'rgba(255,255,255,0.55)');
      band.addColorStop(1, 'rgba(255,255,255,0)');
      e.globalCompositeOperation = 'source-atop';
      e.fillStyle = band;
      e.fillRect(x - w, y - h, w * 3, h * 3);
    }
    g.drawImage(e.canvas, 0, 0, cw, ch, 0, 0, cw, ch);
  }
  place(g);
  g.globalAlpha = alpha;
  g.drawImage(img, x, y, w, h);
  g.globalAlpha = 1;
  if (flash > 0) {
    g.globalAlpha = Math.min(1, flash) * alpha;
    g.drawImage(silhouette(img, '#ffffff'), x, y, w, h);
    g.globalAlpha = 1;
  }
  if (fadeFrom !== undefined) {
    g.setTransform(k, 0, 0, k, -left * k, -top * k);
    g.globalCompositeOperation = 'destination-in';
    const fade = g.createLinearGradient(0, fadeFrom, 0, bottom);
    fade.addColorStop(0, 'rgba(0,0,0,1)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = fade;
    g.fillRect(left, top, bw, bh);
  }

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (shake === undefined) ctx.drawImage(g.canvas, 0, 0, cw, ch, left, top, cw / k, ch / k);
  else drawShaken(ctx, g.canvas, cw, ch, left, top, k, shake, layer);
  ctx.restore();
  return true;
}

/** Sorteio fixo: o mesmo n dá sempre o mesmo valor entre 0 e 1. */
function hash(n: number): number {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/**
 * Tremor de TV de tubo: a imagem é colada em fatias horizontais finas. Todas ondulam de leve
 * para os lados, sem parar; de tempos em tempos vem um "solavanco" de sincronismo, que dá um
 * tranco na imagem inteira e arrasta uma faixa de linhas para o lado.
 */
function drawShaken(
  ctx: Ctx,
  src: HTMLCanvasElement,
  cw: number,
  ch: number,
  left: number,
  top: number,
  k: number,
  t: number,
  seed: number,
): void {
  const PERIOD = 260; // ~4 s entre solavancos
  const local = t + seed * 130; // os dois lados não tremem juntos
  const cycle = Math.floor(local / PERIOD);
  const burst = local % PERIOD < 6;
  const step = Math.floor(t / 2) + seed * 13;
  const bh = ch / k;
  const bandY = top + hash(cycle * 7 + step) * bh;
  const bandH = 4 + hash(step + 3) * 14;
  const amp = (hash(step + 9) - 0.5) * 4;
  const jolt = burst ? (hash(step + 5) - 0.5) * 1 : 0;
  const sl = Math.max(1, Math.round(k * 1.5)); // fatia de ~1,5 pixel de jogo
  for (let sy = 0; sy < ch; sy += sl) {
    const h = Math.min(sl, ch - sy);
    const gy = top + sy / k;
    let dx = Math.sin(t * 0.05 + gy * 0.03) * 0.12 + jolt;
    if (burst && gy > bandY && gy < bandY + bandH) dx += amp;
    ctx.drawImage(src, 0, sy, cw, h, left + dx, gy, cw / k, h / k);
  }
}

const sceneLayers: HTMLCanvasElement[] = [];

/**
 * Desenha a tela inteira (o que `draw` pintar) numa camada à parte e cola com o tremor de TV de tubo,
 * o mesmo das artes dos professores. `seed` separa os ritmos de camadas diferentes.
 */
export function drawShakenScene(ctx: Ctx, t: number, seed: number, draw: (g: CanvasRenderingContext2D) => void): void {
  const k = ctx.getTransform().a;
  const cw = Math.ceil(W * k);
  const ch = Math.ceil(H * k);
  const g = layerCanvas(sceneLayers, seed, cw, ch);
  g.setTransform(k, 0, 0, k, 0, 0);
  draw(g);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  drawShaken(ctx, g.canvas, cw, ch, 0, 0, k, t, seed + 2);
  ctx.restore();
}

/** Faixa horizontal de lado a lado com filetes coloridos em cima e embaixo (letreiros do locutor). */
export function drawBand(
  ctx: Ctx,
  y: number,
  h: number,
  o: { color?: string; alpha?: number; reveal?: number } = {},
): void {
  const { color = '#facc15', alpha = 0.72, reveal = 1 } = o;
  const hh = (h / 2) * reveal;
  ctx.save();
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.18, `rgba(0,0,0,${alpha})`);
  g.addColorStop(0.82, `rgba(0,0,0,${alpha})`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, y - hh, W, hh * 2);
  const line = ctx.createLinearGradient(0, 0, W, 0);
  line.addColorStop(0, 'rgba(0,0,0,0)');
  line.addColorStop(0.25, color);
  line.addColorStop(0.75, color);
  line.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = line;
  ctx.fillRect(0, y - hh - 1.5, W, 1.5);
  ctx.fillRect(0, y + hh, W, 1.5);
  ctx.restore();
}

/**
 * Vídeo de fundo dos menus, cobrindo a tela inteira, com um véu escuro por cima para o texto ler bem,
 * e os efeitos: cor neon, partículas subindo, uma faixa de luz de tempos em tempos e as bordas escuras.
 * Toca enquanto alguma tela o desenha; quando ninguém desenha por um instante (a luta), pausa sozinho.
 * t: relógio em quadros, para os efeitos andarem.
 */
export function drawMenuVideo(
  ctx: Ctx,
  video: HTMLVideoElement | null,
  o: { alpha?: number; veil?: number; t?: number } = {},
): void {
  if (!video) return;
  const { alpha = 1, veil = 0.5, t = 0 } = o;
  keepPlaying(video);
  if (!videoReady(video) || alpha <= 0) return;
  const s = Math.max(W / video.videoWidth, H / video.videoHeight);
  const w = video.videoWidth * s;
  const h = video.videoHeight * s;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(video, (W - w) / 2, (H - h) / 2, w, h);
  ctx.fillStyle = `rgba(7,4,10,${veil})`;
  ctx.fillRect(0, 0, W, H);

  // cor: rosa em cima, azul embaixo, misturados por cima da imagem
  ctx.globalCompositeOperation = 'soft-light';
  const tint = ctx.createLinearGradient(0, 0, 0, H);
  tint.addColorStop(0, 'rgba(236,72,153,0.55)');
  tint.addColorStop(1, 'rgba(56,189,248,0.45)');
  ctx.fillStyle = tint;
  ctx.fillRect(0, 0, W, H);

  // luz somada: partículas que sobem devagar e uma faixa que atravessa a tela a cada ~7 s
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 36; i++) {
    const speed = 0.12 + hash(i * 3.1) * 0.25;
    const y = H + 10 - ((t * speed + hash(i * 7.7) * (H + 20)) % (H + 20));
    const x = hash(i * 1.3) * W + Math.sin(t * 0.01 + i) * 8;
    const r = 0.6 + hash(i * 5.9) * 1.2;
    const twinkle = 0.5 + 0.5 * Math.sin(t * 0.05 + i * 2);
    ctx.fillStyle = i % 3 === 0 ? `rgba(56,189,248,${0.5 * twinkle})` : `rgba(244,114,182,${0.5 * twinkle})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const sweep = (t % 420) / 140; // 0..1 passando; depois descansa
  if (sweep < 1) {
    const sx = -120 + sweep * (W + 240);
    const band = ctx.createLinearGradient(sx - 60, 0, sx + 60, 0);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.5, 'rgba(255,240,250,0.07)');
    band.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = band;
    ctx.setTransform(ctx.getTransform().skewXSelf(-20));
    ctx.fillRect(sx - 60 + H * 0.18, 0, 120, H);
  }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha;
  // bordas escuras
  const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.62);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.65)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
  // mais escuro embaixo, onde ficam as dicas de controle
  const g = ctx.createLinearGradient(0, H - 80, 0, H);
  g.addColorStop(0, 'rgba(7,4,10,0)');
  g.addColorStop(1, 'rgba(7,4,10,0.7)');
  ctx.fillStyle = g;
  ctx.fillRect(0, H - 80, W, 80);
  ctx.restore();
}

/** Listras diagonais finas que correm devagar (fundo dos menus). */
export function drawSpeedLines(ctx: Ctx, t: number, color = 'rgba(255,255,255,0.035)', gap = 14): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = gap * 0.35;
  const off = (t * 0.4) % gap;
  ctx.beginPath();
  for (let x = -H - gap; x < W + gap; x += gap) {
    ctx.moveTo(x + off, H);
    ctx.lineTo(x + off + H, 0);
  }
  ctx.stroke();
  ctx.restore();
}

// ---------- caixas, botões e teclas ----------

/** Painel escuro, com a quina de cima à esquerda cortada e um título opcional numa aba. */
export function drawPanel(ctx: Ctx, x: number, y: number, w: number, h: number, alpha = 0.85, title?: string): void {
  const cut = Math.min(8, h / 3);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
  ctx.fillStyle = `rgba(8,8,12,${alpha})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  if (title) {
    const tw = textWidth(ctx, title, 6) + 16;
    drawSlant(ctx, x + 10, y - 5, tw, 10, { skew: 4, fill: '#facc15' });
    drawText(ctx, title, x + 10 + tw / 2, y + 0.5, { size: 6, color: '#111', shadow: false });
  }
}

/** Tecla (ex.: [WASD]). Devolve a largura, para pôr o texto ao lado. */
export function drawKey(ctx: Ctx, label: string, x: number, y: number, font: TextFont = 'body'): number {
  const size = font === 'body' ? 7 : 5;
  const w = Math.max(9, textWidth(ctx, label, size, font) + 6);
  ctx.save();
  ctx.fillStyle = '#0a0a0a';
  ctx.beginPath();
  ctx.roundRect(x, y - 4, w, 10, 2);
  ctx.fill();
  ctx.fillStyle = '#3f3f46';
  ctx.beginPath();
  ctx.roundRect(x, y - 5, w, 9, 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x + 1.5, y - 4.5, w - 3, 1);
  ctx.restore();
  drawText(ctx, label, x + w / 2, y - 0.5, { size, color: '#fafafa', shadow: false, font });
  return w;
}

// ---------- identidade dos menus (título, opções, pausa) ----------

/** Título de menu: amarelo, com um filete curto embaixo. */
export function drawMenuTitle(ctx: Ctx, text: string, y: number, size = 14): void {
  drawText(ctx, text, W / 2, y, { size, color: '#facc15' });
  const k = size / 14;
  ctx.fillStyle = '#facc15';
  ctx.fillRect(W / 2 - 16 * k, y + 13 * k, 32 * k, 1.5);
}

export interface MenuCardOptions {
  w?: number;
  h?: number;
  /** etiqueta do jogador na carta escolhida (padrão 1P) */
  tag?: string;
  /** cor da moldura e da etiqueta (padrão vermelho do 1P) */
  color?: string;
  /** onde fica a etiqueta: em cima da carta (padrão) ou à esquerda (listas verticais) */
  tagSide?: 'top' | 'left';
}

/**
 * Item de menu no estilo das cartas da escolha de professores: carta inclinada escura; a escolhida
 * fica acesa, com a moldura pulsando e a etiqueta do jogador flutuando.
 */
export function drawMenuCard(
  ctx: Ctx,
  label: string,
  cx: number,
  cy: number,
  selected: boolean,
  t: number,
  o: MenuCardOptions = {},
): void {
  const { w = 92, h = 20, tag = '1P', color = '#ef4444', tagSide = 'top' } = o;
  const skew = 8;
  const x = cx - w / 2;
  const y = cy - h / 2;
  slantPath(ctx, x, y, w, h, skew);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, selected ? 'rgba(70,24,34,0.95)' : 'rgba(40,40,58,0.9)');
  g.addColorStop(1, 'rgba(10,10,18,0.95)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = selected ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 1;
  ctx.stroke();
  drawText(ctx, label, cx, cy + 0.5, { size: 7, color: selected ? '#fff' : '#a1a1aa', shadow: selected });
  if (!selected) return;
  const pulse = (Math.sin(t * 0.25) + 1) * 0.8;
  ctx.save();
  slantPath(ctx, x - 2 - pulse, y - 2 - pulse, w + 4 + pulse * 2, h + 4 + pulse * 2, skew);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  const bob = Math.sin(t * 0.15);
  const tx = tagSide === 'top' ? cx : x - 14 + bob;
  const ty = tagSide === 'top' ? y - 8 + bob : cy;
  drawSlant(ctx, tx - 12, ty - 5, 24, 10, { skew: 3, fill: color, drop: 1 });
  drawText(ctx, tag, tx, ty, { size: 5, color: '#fff', shadow: false });
}

/** Inclinação dos quadros de menu, como o da tela de seleção. */
export const FRAME_SKEW = 12;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Quadro inclinado: sombra dura preta e fundo (os contornos vêm por cima, com drawFrameEdges). */
export function drawFrameBack(ctx: Ctx, b: Box): void {
  drawSlant(ctx, b.x + 5, b.y + 5, b.w, b.h, { skew: FRAME_SKEW, fill: '#000' });
  drawSlant(ctx, b.x, b.y, b.w, b.h, { skew: FRAME_SKEW, fill: 'rgba(10,10,14,0.96)' });
}

/** Contornos do quadro: borda preta grossa por fora, filete claro por dentro e o topo amarelo. */
export function drawFrameEdges(ctx: Ctx, b: Box): void {
  ctx.save();
  ctx.lineJoin = 'miter';
  slantPath(ctx, b.x, b.y, b.w, b.h, FRAME_SKEW);
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 3;
  ctx.stroke();
  const k = FRAME_SKEW / b.h;
  slantPath(ctx, b.x + 2.5 + 2.5 * k, b.y + 2.5, b.w - 5 - 5 * k, b.h - 5, FRAME_SKEW - 5 * k);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
  drawSlant(ctx, b.x + FRAME_SKEW - 2 * k, b.y - 1, b.w - FRAME_SKEW, 2, { skew: 2 * k, fill: '#facc15' });
}
