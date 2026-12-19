// Desenho no canvas. Se não houver imagem, desenha um boneco provisório
// com as cores do fighter.json, para dar para jogar desde o primeiro dia.
import { poseFamily, sheetFrame } from '../core/animation.ts';
import type { Projectile } from '../core/match.ts';
import type { Pose } from '../core/types.ts';
import type { LoadedFighter } from '../content/loader.ts';
import { BODY, DISPLAY, IMPACT } from './fonts.ts';

type Ctx = CanvasRenderingContext2D;

export type TextFont = 'arcade' | 'body' | 'logo';

export interface TextOptions {
  size?: number;
  color?: string | CanvasGradient;
  align?: CanvasTextAlign;
  /** sombra preta deslocada, como nos fliperamas (padrão: sim) */
  shadow?: boolean;
  /** contorno (para letreiros grandes) */
  outline?: string | null;
  /** arcade: fonte de pixel dos letreiros; body: pixel estreita, para textos pequenos; logo: letreiro do título */
  font?: TextFont;
}

export function fontFor(font: TextFont, size: number): string {
  if (font === 'logo') return `italic ${size}px ${IMPACT}`;
  if (font === 'body') return `${size}px ${BODY}`;
  return `${size}px ${DISPLAY}`;
}

/** Largura do texto na fonte dada, em pixels de jogo. */
export function textWidth(ctx: Ctx, text: string, size: number, font: TextFont = 'arcade'): number {
  ctx.save();
  ctx.font = fontFor(font, size);
  const w = ctx.measureText(text).width;
  ctx.restore();
  return w;
}

export function drawText(ctx: Ctx, text: string, x: number, y: number, o: TextOptions = {}): void {
  const { size = 10, color = '#fff', align = 'center', shadow = true, outline = null, font = 'arcade' } = o;
  ctx.save();
  ctx.font = fontFor(font, size);
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // a Press Start 2P fica um pouco acima do meio; desce para alinhar com o resto
  if (font === 'arcade') y += size * 0.06;
  const d = Math.max(1, Math.round(size / 9));
  const line = Math.max(2, size / 4);
  if (shadow) {
    ctx.fillStyle = '#000';
    if (outline) {
      ctx.lineWidth = line;
      ctx.strokeStyle = '#000';
      ctx.strokeText(text, x + d, y + d);
    }
    ctx.fillText(text, x + d, y + d);
  }
  if (outline) {
    ctx.lineWidth = line;
    ctx.strokeStyle = outline;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

export interface SpriteOptions {
  t?: number;
  progress?: number;
  alpha?: number;
  scale?: number;
  pixelArt?: boolean;
  /** pisca em branco (acabou de apanhar) */
  flash?: boolean;
  /** brilho atrás do lutador (cor), por exemplo durante o especial */
  glow?: string;
}

/** Desenha o lutador com os pés em (x, y). */
export function drawFighterSprite(ctx: Ctx, f: LoadedFighter, pose: Pose, x: number, y: number, facing: 1 | -1, o: SpriteOptions = {}): void {
  const t = o.t ?? 0;
  const scale = o.scale ?? 1;
  const progress = o.progress ?? 1;
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale(scale, scale);
  if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
  if (o.glow) drawGlow(ctx, o.glow, f.height, t);
  ctx.scale(facing, 1);
  ctx.imageSmoothingEnabled = !(o.pixelArt ?? true);
  if (o.flash) ctx.filter = 'brightness(1.8)';
  else if (pose === 'block') ctx.filter = 'brightness(1.25)';

  const general = poseFamily(pose);
  const own = f.images[pose] ?? f.images[general];
  const img = own ?? f.images.idle;
  if (f.sheet && f.sheetImage) {
    const { sheet, sheetImage: sheetImg } = f;
    const { frame, used, missing } = sheetFrame(sheet, pose, t, progress);
    const still = !Array.isArray(sheet.frames[used]);
    const cw = sheetImg.width / sheet.cols;
    const ch = sheetImg.height / sheet.rows;
    const k = f.spriteHeight / ch;
    poseMotion(ctx, general, t, still, missing);
    pickSmoothing(ctx, k, o.pixelArt ?? true);
    ctx.drawImage(
      sheetImg,
      (frame % sheet.cols) * cw, Math.floor(frame / sheet.cols) * ch, cw, ch,
      (-cw * k) / 2, -(ch - sheet.feet) * k, cw * k, ch * k,
    );
  } else if (img) {
    const ref = f.images.idle ?? img;
    const k = f.spriteHeight / ref.height;
    poseMotion(ctx, general, t, true, !own);
    pickSmoothing(ctx, k, o.pixelArt ?? true);
    ctx.drawImage(img, (-img.width * k) / 2, -img.height * k, img.width * k, img.height * k);
  } else {
    drawPlaceholder(ctx, f, general, t, progress);
  }
  ctx.restore();
}

/**
 * Pixel art só fica bonita "em blocos" quando cada pixel da imagem vira um número inteiro
 * de pixels da tela (2, 3, 4...). Fora disso, o modo em blocos duplica umas linhas e some
 * com outras, e a imagem parece borrada e "tremendo" (principalmente na respiração).
 * Então: blocos só na escala inteira; no resto, suavização de alta qualidade.
 */
function pickSmoothing(ctx: Ctx, k: number, pixelArt: boolean): void {
  const m = ctx.getTransform();
  const sx = Math.hypot(m.a, m.b) * k;
  const sy = Math.hypot(m.c, m.d) * k;
  const whole = (v: number) => v >= 1.9 && Math.abs(v - Math.round(v)) < 0.04;
  const blocks = pixelArt && whole(sx) && whole(sy);
  ctx.imageSmoothingEnabled = !blocks;
  if (!blocks) ctx.imageSmoothingQuality = 'high';
}

/** Movimento extra para imagens paradas: respiração, balanço ao andar e poses que faltam. */
function poseMotion(ctx: Ctx, pose: Pose, t: number, still: boolean, missing: boolean): void {
  if (missing && pose === 'ko') {
    ctx.translate(0, -12);
    ctx.rotate(-Math.PI / 2);
    return;
  }
  if (missing && pose === 'hit') {
    ctx.translate(-3, 0);
    ctx.rotate(-0.15);
    return;
  }
  if (!still) return;
  if (pose === 'idle') {
    // respira: estica um pouco para cima e afina, com os pés parados no chão
    const breath = Math.sin(t * 0.16);
    ctx.scale(1 - breath * 0.012, 1 + breath * 0.02);
  } else if (pose === 'walk') {
    ctx.translate(0, -Math.round(Math.abs(Math.sin(t * 0.25)) * 2));
  }
}

function drawGlow(ctx: Ctx, color: string, height: number, t: number): void {
  ctx.save();
  ctx.globalAlpha *= 0.32;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, -height * 0.55, height * 0.36 + Math.sin(t * 0.4) * 3, height * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPlaceholder(ctx: Ctx, f: LoadedFighter, pose: Pose, t: number, progress: number): void {
  const c = f.colors;
  const k = f.height / 80;
  ctx.scale(k, k);
  const R = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };

  if (pose === 'ko') {
    ctx.translate(0, -9);
    ctx.rotate(-Math.PI / 2);
  }
  if (pose === 'hit') {
    ctx.translate(-4, 0);
    ctx.rotate(-0.12);
  }

  // pernas
  const shoe = '#1a1a1a';
  if (pose === 'kick' && progress >= 1) {
    R(c.pants, -9, -30, 7, 30);
    R(c.pants, 0, -34, 38, 8);
    R(shoe, 36, -35, 6, 10);
  } else if (pose === 'jump') {
    R(c.pants, -9, -30, 7, 16);
    R(c.pants, 2, -30, 7, 12);
  } else if (pose === 'walk') {
    const s = Math.round(Math.sin(t * 0.25) * 4);
    R(c.pants, -9 + s, -30, 7, 30);
    R(c.pants, 2 - s, -30, 7, 30);
  } else {
    R(c.pants, -10, -30, 7, 30);
    R(c.pants, 3, -30, 7, 30);
  }

  const bob = pose === 'idle' ? Math.round(Math.sin(t * 0.1)) : pose === 'walk' ? -Math.round(Math.abs(Math.sin(t * 0.25)) * 2) : 0;
  ctx.translate(0, bob);

  // tronco e cabeça
  R(c.shirt, -10, -58, 20, 30);
  R('rgba(0,0,0,0.25)', -10, -34, 20, 4);
  R(c.skin, -7, -74, 14, 16);
  R(c.hair, -8, -78, 16, 6);
  R(c.hair, -8, -74, 4, 7);
  R('#111', 3, -69, 2, 2);

  // braços
  switch (pose) {
    case 'punch':
      if (progress >= 1) {
        R(c.shirt, 4, -57, 10, 7);
        R(c.skin, 14, -56, 18, 5);
        R(c.skin, 30, -58, 6, 8);
      } else R(c.skin, 2, -54, 8, 8);
      break;
    case 'special':
      R(c.skin, 4, -58, 20, 5);
      R(c.skin, 4, -50, 20, 5);
      if (progress >= 1) {
        ctx.globalAlpha *= 0.6;
        R(f.special.color, 22, -62, 10, 16);
        ctx.globalAlpha /= 0.6;
      }
      break;
    case 'block':
      R(c.skin, 8, -72, 6, 22);
      R(c.skin, 12, -66, 6, 16);
      break;
    case 'win':
      R(c.skin, 4, -98, 6, 42);
      R(c.skin, 2, -104, 10, 8);
      break;
    case 'hit':
    case 'ko':
      R(c.skin, -16, -70, 6, 16);
      R(c.skin, 10, -70, 6, 16);
      break;
    default:
      R(c.skin, 6, -56, 6, 10);
      R(c.skin, 10, -64, 7, 8);
  }
}

export function drawProjectile(ctx: Ctx, p: Projectile, owner: LoadedFighter, screenY: number, pixelArt = true): void {
  const wobble = Math.sin(p.t * 0.4) * 2;
  const img = owner.images.projectile;
  ctx.save();
  ctx.translate(p.x, screenY + wobble);
  if (img) {
    ctx.imageSmoothingEnabled = !pixelArt;
    ctx.scale(Math.sign(p.vx) || 1, 1);
    const s = p.special.size / Math.max(img.width, img.height);
    ctx.drawImage(img, (-img.width * s) / 2, (-img.height * s) / 2, img.width * s, img.height * s);
  } else {
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = p.special.color;
    ctx.beginPath();
    ctx.arc(0, 0, 11 + Math.sin(p.t * 0.6) * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    drawText(ctx, p.special.symbol, 0, 0, { size: 20, color: p.special.color, outline: '#000', shadow: false });
  }
  ctx.restore();
}
