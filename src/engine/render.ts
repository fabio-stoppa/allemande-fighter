// Desenho no canvas. Se não houver imagem, desenha um boneco provisório
// com as cores do fighter.json, para dar para jogar desde o primeiro dia.
import { pickPose, poseFallbacks, poseFamily, sheetFrame } from '../core/animation.ts';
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
  /** filtro do canvas (ex.: os fantasmas dos especiais) */
  filter?: string;
}

/** Pose agachada sem desenho próprio: a pose em pé fica com esta fração da altura. */
const CROUCH_SQUASH = 0.7;
/** Poses que o boneco provisório sabe desenhar. */
const PLACEHOLDER_POSES: readonly Pose[] = [
  'idle',
  'walk',
  'jump',
  'punch',
  'kick',
  'special',
  'hit',
  'block',
  'ko',
  'win',
];

/** Para os movimentos de "faltou a imagem" (deitar no K.O., inclinar ao apanhar): a pose parecida mais próxima. */
function motionPose(pose: Pose, used: Pose, missing: boolean): Pose {
  if (!missing) return poseFamily(used);
  const chain = poseFallbacks(pose);
  return poseFamily(chain[Math.max(0, chain.length - 2)]);
}

/** Desenha o lutador com os pés em (x, y). */
export function drawFighterSprite(
  ctx: Ctx,
  f: LoadedFighter,
  pose: Pose,
  x: number,
  y: number,
  facing: 1 | -1,
  o: SpriteOptions = {},
): void {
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
  if (o.filter) ctx.filter = o.filter;
  else if (o.flash) ctx.filter = 'brightness(1.8)';
  else if (pose === 'block') ctx.filter = 'brightness(1.25)';

  const picked = pickPose(pose, p => !!f.images[p]);
  const imagePick = { ...picked, img: f.images[picked.used] };
  if (f.sheet && f.sheetImage) {
    const { sheet, sheetImage: sheetImg } = f;
    const { frame, used, missing, squash } = sheetFrame(sheet, pose, t, progress);
    const general = motionPose(pose, used, missing);
    if (squash) ctx.scale(1, CROUCH_SQUASH);
    const still = !Array.isArray(sheet.frames[used]);
    const cw = sheetImg.width / sheet.cols;
    const ch = sheetImg.height / sheet.rows;
    const k = f.spriteHeight / ch;
    const sx = (frame % sheet.cols) * cw;
    const sy = Math.floor(frame / sheet.cols) * ch;
    const left = (-cw * k) / 2;
    const top = -(ch - sheet.feet) * k;
    if (still && general === 'idle') {
      // respira: o tronco sobe 1 pixel e volta, devagar; pernas paradas e nada esticado
      pickSmoothing(ctx, k, o.pixelArt ?? true);
      const lift = breathLift(t);
      const waist = Math.round(ch * 0.55);
      const row = 1 / k; // 1 pixel de jogo, em pixels da folha
      ctx.drawImage(
        sheetImg,
        sx,
        sy + waist - row,
        cw,
        ch - waist + row,
        left,
        top + (waist - row) * k,
        cw * k,
        (ch - waist + row) * k,
      );
      ctx.drawImage(sheetImg, sx, sy, cw, waist, left, top - lift, cw * k, waist * k);
    } else {
      poseMotion(ctx, general, t, still, missing);
      pickSmoothing(ctx, k, o.pixelArt ?? true);
      ctx.drawImage(sheetImg, sx, sy, cw, ch, left, top, cw * k, ch * k);
    }
  } else if (imagePick.img) {
    const { used, missing, squash, img } = imagePick;
    const ref = f.images.idle ?? img;
    const k = f.spriteHeight / ref.height;
    if (squash) ctx.scale(1, CROUCH_SQUASH);
    poseMotion(ctx, motionPose(pose, used, missing), t, true, missing);
    pickSmoothing(ctx, k, o.pixelArt ?? true);
    ctx.drawImage(img, (-img.width * k) / 2, -img.height * k, img.width * k, img.height * k);
  } else {
    const { used, squash } = pickPose(pose, p => PLACEHOLDER_POSES.includes(p));
    if (squash) ctx.scale(1, CROUCH_SQUASH);
    drawPlaceholder(ctx, f, used, t, progress);
  }
  ctx.restore();
}

export interface ShadowOptions {
  t?: number;
  progress?: number;
  /** altura do lutador acima do chão (pulo), em pixels de jogo */
  air?: number;
}

/** A sombra é montada em pixels de jogo, para ficar "em blocos" como os sprites. */
const SHADOW_W = 240;
const SHADOW_H = 44;
/** onde ficam os pés dentro da sombra */
const SHADOW_X = 100;
const SHADOW_Y = 36;
/** quanto da altura do corpo vira comprimento da sombra no chão (para trás) */
const SHADOW_SQUASH = 0.2;
/** inclinação da sombra: a luz vem da frente e um pouco da esquerda */
const SHADOW_SKEW = 1.1;
/** opacidade de cada parte (0 a 255): a silhueta e a mancha em volta dos pés, e o miolo embaixo deles */
const SHADOW_SOFT = 150;
const SHADOW_CORE = 255;
let shadowCanvas: HTMLCanvasElement | null = null;

/**
 * Sombra no chão: o próprio quadro do lutador deitado para trás (segue chutes, capa, queda),
 * uma mancha em volta dos pés e um miolo mais escuro bem embaixo deles. Tudo com bordas
 * duras, em pixels de jogo. Diminui e clareia no pulo. (x, y) é o ponto do chão embaixo das solas.
 */
export function drawFighterShadow(
  ctx: Ctx,
  f: LoadedFighter,
  pose: Pose,
  x: number,
  y: number,
  facing: 1 | -1,
  o: ShadowOptions = {},
): void {
  const air = Math.max(0, o.air ?? 0);
  const shrink = Math.max(0.45, 1 - air / 130);
  const fade = Math.max(0.35, 1 - air / 110);
  if (!shadowCanvas) {
    shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = SHADOW_W;
    shadowCanvas.height = SHADOW_H;
  }
  const s = shadowCanvas.getContext('2d', { willReadFrequently: true })!;
  s.setTransform(1, 0, 0, 1, 0, 0);
  s.clearRect(0, 0, SHADOW_W, SHADOW_H);

  if (f.sheet && f.sheetImage) {
    const { sheet, sheetImage: img } = f;
    const { frame, squash } = sheetFrame(sheet, pose, o.t ?? 0, o.progress ?? 1);
    const cw = img.width / sheet.cols;
    const ch = img.height / sheet.rows;
    const k = (f.spriteHeight / ch) * shrink;
    const kv = k * (squash ? CROUCH_SQUASH : 1);
    s.save();
    s.translate(SHADOW_X, SHADOW_Y);
    // a altura vira distância no chão: a cabeça fica para trás (acima na tela) e de lado
    s.transform(facing * k, 0, -SHADOW_SKEW * SHADOW_SQUASH * kv, SHADOW_SQUASH * kv, 0, 0);
    s.drawImage(img, (frame % sheet.cols) * cw, Math.floor(frame / sheet.cols) * ch, cw, ch, -cw / 2, -ch, cw, ch);
    s.restore();
  }

  const data = s.getImageData(0, 0, SHADOW_W, SHADOW_H);
  const px = data.data;
  const rx = f.width * 1.1 * shrink;
  const ry = 4.5 * shrink;
  const crx = f.width * 0.6 * shrink;
  const cry = 2.5 * shrink;
  for (let j = 0; j < SHADOW_H; j++) {
    for (let i = 0; i < SHADOW_W; i++) {
      const n = (j * SHADOW_W + i) * 4;
      const dx = i + 0.5 - SHADOW_X;
      const dy = j + 0.5 - SHADOW_Y;
      let a = px[n + 3] >= 128 ? SHADOW_SOFT : 0;
      if ((dx / rx) ** 2 + (dy / ry) ** 2 <= 1) a = SHADOW_SOFT;
      if ((dx / crx) ** 2 + (dy / cry) ** 2 <= 1) a = SHADOW_CORE;
      px[n] = px[n + 1] = px[n + 2] = 0;
      px[n + 3] = a;
    }
  }
  s.putImageData(data, 0, 0);

  ctx.save();
  ctx.globalAlpha *= 0.62 * fade;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(shadowCanvas, Math.round(x) - SHADOW_X, Math.round(y) - SHADOW_Y);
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

/** Uma respiração a cada ~1,7 s (o jogo roda a 60 quadros por segundo). */
const BREATH_SPEED = 0.06;

/** Quanto o tronco sobe na respiração, em pixels de jogo: 0 ou 1, sem meio-termo. */
function breathLift(t: number): number {
  return Math.sin(t * BREATH_SPEED) > 0 ? 1 : 0;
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
    // respira: estica de leve para cima, com os pés parados no chão
    const breath = Math.sin(t * BREATH_SPEED);
    ctx.scale(1 - breath * 0.004, 1 + breath * 0.008);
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

  const bob =
    pose === 'idle'
      ? Math.round(Math.sin(t * 0.1))
      : pose === 'walk'
        ? -Math.round(Math.abs(Math.sin(t * 0.25)) * 2)
        : 0;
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

/** Efeito de um especial, desenhado pelo jogo (fica fora do sprite). */
export interface SpecialFx {
  kind: 'rising' | 'rush';
  /** quadros desde que o golpe começou a valer */
  t: number;
  color: string;
  /** altura do corpo e alcance do golpe, em pixels de jogo */
  height: number;
  reach: number;
  /** altura acima do chão (o gancho sobe) */
  air: number;
  /** opacidade (o efeito some aos poucos no fim) */
  alpha: number;
}

/**
 * Gancho: uma coluna de fogo da cor do especial, do chão até o punho.
 * Avanço girando: um redemoinho na cintura, com riscos de velocidade atrás.
 * Com rising-fx.png / rush-fx.png na pasta do professor, usa essas imagens no lugar.
 * (x, y) são os pés do lutador na tela.
 */
export function drawSpecialFx(
  ctx: Ctx,
  f: LoadedFighter,
  fx: SpecialFx,
  x: number,
  y: number,
  facing: 1 | -1,
  pixelArt = true,
): void {
  if (fx.alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha *= fx.alpha;
  ctx.imageSmoothingEnabled = !pixelArt;
  const B = 3; // tamanho do "pixel" dos efeitos
  const block = (px: number, py: number, size: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(px - size / 2), Math.round(py - size / 2), size, size);
  };

  if (fx.kind === 'rising') {
    const fistX = x + facing * fx.reach * 0.55;
    const floor = y + fx.air;
    const top = y - fx.height * 1.05;
    const img = f.images['rising-fx'];
    if (img) {
      const h = floor - top;
      const w = (img.width / img.height) * h;
      ctx.translate(fistX, floor);
      ctx.scale(facing, 1);
      ctx.drawImage(img, -w / 2, -h, w, h);
    } else {
      const len = floor - top;
      for (let j = 0; j <= len; j += B) {
        const k = j / len; // 0 no chão, 1 no punho
        const wob = Math.sin(j * 0.25 - fx.t * 0.7) * 3 * (1 - k);
        const w = Math.round((3 + k * 7) / B) * B;
        ctx.globalAlpha = fx.alpha * (0.15 + k * 0.7);
        block(fistX + wob, floor - j, w, fx.color);
        if (k > 0.4) block(fistX + wob, floor - j, B, '#ffffff');
      }
      ctx.globalAlpha = fx.alpha;
      for (let i = 0; i < 4; i++) {
        const a = fx.t * 0.9 + i * 1.7;
        block(fistX + Math.cos(a) * 10, top + Math.sin(a) * 6, B, i % 2 ? '#ffffff' : fx.color);
      }
    }
  } else {
    const cy = y - fx.height * 0.5;
    const rx = fx.reach;
    const ry = Math.max(4, fx.height * 0.12);
    const img = f.images['rush-fx'];
    if (img) {
      // gira: espelha a imagem a cada poucos quadros
      const w = rx * 2;
      const h = (img.height / img.width) * w;
      ctx.translate(x, cy);
      ctx.scale(Math.floor(fx.t / 4) % 2 ? -1 : 1, 1);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
    } else {
      // riscos de velocidade atrás
      ctx.fillStyle = fx.color;
      for (let i = 0; i < 3; i++) {
        const lx = x - facing * (rx + 6 + ((fx.t * 5 + i * 11) % 22));
        ctx.globalAlpha = fx.alpha * 0.5;
        ctx.fillRect(Math.round(Math.min(lx, lx - facing * 14)), Math.round(cy - ry + i * ry), 14, 2);
      }
      // redemoinho: pontos numa elipse girando; os da frente mais fortes
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2 + fx.t * 0.55 * facing;
        const front = Math.sin(a) > 0;
        ctx.globalAlpha = fx.alpha * (front ? 0.85 : 0.35) * (0.4 + (i % 6) / 10);
        block(x + Math.cos(a) * rx, cy + Math.sin(a) * ry, i % 3 === 0 ? B * 2 : B, i % 4 === 0 ? '#ffffff' : fx.color);
      }
    }
  }
  ctx.restore();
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
