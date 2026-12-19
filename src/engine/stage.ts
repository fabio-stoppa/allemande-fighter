// Cenário. É mais largo que a tela: a câmera segue os lutadores e o fundo rola para os lados.
// Com background.png/.jpg, usa a imagem. Sem ela, desenha uma sala de ensaio
// com as cores do stage.json: parede de tijolo, espuma acústica, letreiro neon,
// amplificadores, bateria, chão de tábuas e holofotes coloridos.
import { H, W } from '../core/config.ts';
import { view } from './view.ts';
import type { LoadedStage } from '../content/loader.ts';

type Ctx = CanvasRenderingContext2D;

const BEAMS = ['#ff4fd8', '#4dd8ff', '#ffd43b', '#4dd8ff', '#ff4fd8'];
/** A parede do fundo anda mais devagar que o chão (parallax), dando profundidade. */
const WALL_PARALLAX = 0.6;

/** onde a parede encontra o chão */
const horizon = (stage: LoadedStage) => stage.floor - 34;

/** Até onde a câmera anda (0 = cenário do tamanho da tela). */
export const cameraRange = (stage: LoadedStage) => Math.max(0, stage.width - W);

/** Posição da câmera que deixa o ponto x do cenário no meio da tela. */
export function cameraFor(stage: LoadedStage, x: number): number {
  return Math.min(cameraRange(stage), Math.max(0, x - W / 2));
}

const wallWidth = (stage: LoadedStage) => W + cameraRange(stage) * WALL_PARALLAX;

/** Refletores espalhados pela parede inteira, um a cada ~96 px. */
function lightsX(stage: LoadedStage): number[] {
  const w = wallWidth(stage);
  const n = Math.max(5, Math.round(w / 96));
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) * w) / n));
}

/**
 * @param camX quanto a câmera andou para a direita (0 até stage.width - 480).
 *             Sem ela, mostra o meio do cenário.
 */
export function drawStage(ctx: Ctx, stage: LoadedStage, t: number, camX = cameraRange(stage) / 2): void {
  const range = cameraRange(stage);
  const along = range > 0 ? Math.min(1, Math.max(0, camX / range)) : 0.5;
  const img = stage.background;
  if (img) {
    // altura da imagem = altura da tela; a sobra na largura é o quanto ela rola
    let s = H / img.height;
    if (img.width * s < W) s = W / img.width;
    const w = img.width * s;
    const h = img.height * s;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, -(w - W) * along, (H - h) / 2, w, h);
    ctx.imageSmoothingEnabled = false;
    // fundo mais escuro e cantos apagados: os lutadores ficam em destaque
    ctx.fillStyle = 'rgba(6,3,14,0.42)';
    ctx.fillRect(0, 0, W, H);
    const v = ctx.createRadialGradient(W / 2, stage.floor - 50, 40, W / 2, stage.floor - 50, W * 0.7);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  } else {
    const wallX = -(wallWidth(stage) - W) * along;
    ctx.drawImage(wallLayer(stage), wallX, 0, wallWidth(stage), H);
    ctx.drawImage(floorLayer(stage), -camX, 0, stage.width, H);
    // fundo mais escuro: os lutadores ficam em destaque
    ctx.fillStyle = 'rgba(8,4,18,0.34)';
    ctx.fillRect(0, 0, W, horizon(stage) + 14);
    ctx.save();
    ctx.translate(wallX, 0);
    drawNeon(ctx, stage, t, wallWidth(stage) / 2);
    drawBeams(ctx, stage, t);
    ctx.restore();
  }
  // escurece o alto da tela para a barra de vida aparecer bem
  const g = ctx.createLinearGradient(0, 0, 0, 48);
  g.addColorStop(0, 'rgba(0,0,0,0.5)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, 48);
}

// ---------- partes paradas (desenhadas uma vez por cenário) ----------

// refeitas quando a escala muda (janela redimensionada), para continuarem nítidas
const cache = new Map<string, { scale: number; canvas: HTMLCanvasElement }>();

function cached(key: string, width: number, draw: (ctx: Ctx) => void): HTMLCanvasElement {
  const scale = view.scale;
  const hit = cache.get(key);
  if (hit && hit.scale === scale) return hit.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  draw(ctx);
  cache.set(key, { scale, canvas });
  return canvas;
}

/** Parede, espuma e treliça: anda devagar. */
function wallLayer(stage: LoadedStage): HTMLCanvasElement {
  const w = wallWidth(stage);
  return cached(stage.id + ':wall', w, ctx => {
    drawWall(ctx, stage, w);
    drawFoam(ctx, 26, 58);
    drawFoam(ctx, w - 26 - 76, 58);
    drawTruss(ctx, stage, w);
  });
}

/** Chão, amplificadores e bateria: anda junto com os lutadores. */
function floorLayer(stage: LoadedStage): HTMLCanvasElement {
  const w = stage.width;
  return cached(stage.id + ':floor', w, ctx => {
    drawFloor(ctx, stage, w);
    drawAmp(ctx, 20, horizon(stage) + 12);
    drawAmp(ctx, w - 20 - 64, horizon(stage) + 12);
    drawDrums(ctx, stage, w / 2, horizon(stage) + 8);
  });
}

/** Número "aleatório" fixo para cada posição (o desenho sai sempre igual). */
function noise(x: number, y: number): number {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function drawWall(ctx: Ctx, stage: LoadedStage, width: number): void {
  const hz = horizon(stage);
  const g = ctx.createLinearGradient(0, 0, 0, hz);
  g.addColorStop(0, stage.colors.top);
  g.addColorStop(1, stage.colors.bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, hz);

  // tijolos
  const bw = 24;
  const bh = 9;
  for (let row = 0, y = 22; y < hz; row++, y += bh) {
    const offset = row % 2 ? bw / 2 : 0;
    for (let x = -offset; x < width; x += bw) {
      const n = noise(x, y);
      ctx.fillStyle = n > 0.5 ? `rgba(255,255,255,${(n - 0.5) * 0.09})` : `rgba(0,0,0,${(0.5 - n) * 0.22})`;
      ctx.fillRect(x + 1, y + 1, bw - 1, bh - 1);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, y, width, 1);
    for (let x = -offset; x < width; x += bw) ctx.fillRect(x, y, 1, bh);
  }
  // rodapé
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, hz - 6, width, 6);
}

/** Painel de espuma acústica (4 × 4 quadrados em cunha). */
function drawFoam(ctx: Ctx, x: number, y: number): void {
  const n = 4;
  const s = 19;
  ctx.fillStyle = '#0d0b12';
  ctx.fillRect(x - 2, y - 2, n * s + 4, n * s + 4);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const tx = x + i * s;
      const ty = y + j * s;
      const vertical = (i + j) % 2 === 0;
      ctx.fillStyle = '#2b2536';
      ctx.fillRect(tx, ty, s - 1, s - 1);
      ctx.fillStyle = '#1b1723';
      ctx.beginPath();
      if (vertical) {
        ctx.moveTo(tx + (s - 1) / 2, ty);
        ctx.lineTo(tx + s - 1, ty);
        ctx.lineTo(tx + s - 1, ty + s - 1);
        ctx.lineTo(tx + (s - 1) / 2, ty + s - 1);
      } else {
        ctx.moveTo(tx, ty + (s - 1) / 2);
        ctx.lineTo(tx + s - 1, ty + (s - 1) / 2);
        ctx.lineTo(tx + s - 1, ty + s - 1);
        ctx.lineTo(tx, ty + s - 1);
      }
      ctx.fill();
    }
  }
}

/** Treliça de luz no teto, com os refletores. */
function drawTruss(ctx: Ctx, stage: LoadedStage, width: number): void {
  const y = 8;
  ctx.fillStyle = '#3b3b45';
  ctx.fillRect(0, y, width, 2);
  ctx.fillRect(0, y + 8, width, 2);
  ctx.fillStyle = '#2a2a32';
  for (let x = 0; x < width; x += 10) {
    ctx.beginPath();
    ctx.moveTo(x, y + 2);
    ctx.lineTo(x + 2, y + 2);
    ctx.lineTo(x + 7, y + 8);
    ctx.lineTo(x + 5, y + 8);
    ctx.fill();
  }
  for (const x of lightsX(stage)) {
    ctx.fillStyle = '#18181d';
    ctx.fillRect(x - 6, y + 10, 12, 10);
    ctx.fillStyle = '#3d3d47';
    ctx.fillRect(x - 6, y + 10, 12, 2);
    ctx.fillStyle = '#fffbe6';
    ctx.fillRect(x - 4, y + 19, 8, 2);
  }
}

function drawFloor(ctx: Ctx, stage: LoadedStage, width: number): void {
  const hz = horizon(stage);
  ctx.fillStyle = stage.colors.floor;
  ctx.fillRect(0, hz, width, H - hz);

  // tábuas em perspectiva: linhas que fogem para um ponto acima do centro
  const vx = width / 2;
  const vy = hz - 300;
  ctx.strokeStyle = stage.colors.floorLine;
  ctx.lineWidth = 1;
  for (let x = -900; x <= width + 900; x += 34) {
    const top = vx + ((x - vx) * (hz - vy)) / (H - vy);
    ctx.beginPath();
    ctx.moveTo(top, hz);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  // emendas das tábuas, cada vez mais espaçadas perto da tela
  for (let i = 1, y = hz + 3; y < H; i++, y += 2 + i * 1.6) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, Math.round(y), width, 1);
  }
  // brilho do verniz perto da parede
  const g = ctx.createLinearGradient(0, hz, 0, H);
  g.addColorStop(0, 'rgba(255,220,170,0.16)');
  g.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = g;
  ctx.fillRect(0, hz, width, H - hz);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, hz, width, 2);
}

/** Caixa de amplificador com cabeçote (base em y). */
function drawAmp(ctx: Ctx, x: number, y: number): void {
  const w = 64;
  const cab = 34;
  for (let k = 0; k < 2; k++) {
    const top = y - cab * (k + 1);
    ctx.fillStyle = '#121216';
    ctx.fillRect(x, top, w, cab - 1);
    ctx.fillStyle = '#26262e';
    ctx.fillRect(x + 4, top + 4, w - 8, cab - 9);
    // tela
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let gx = x + 4; gx < x + w - 4; gx += 3) ctx.fillRect(gx, top + 4, 1, cab - 9);
    for (let gy = top + 4; gy < top + cab - 5; gy += 3) ctx.fillRect(x + 4, gy, w - 8, 1);
  }
  const head = y - cab * 2 - 16;
  ctx.fillStyle = '#121216';
  ctx.fillRect(x, head, w, 15);
  ctx.fillStyle = '#c9a227';
  ctx.fillRect(x + 4, head + 3, w - 8, 3);
  ctx.fillStyle = '#e9e9ef';
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.arc(x + 9 + i * 9, head + 10, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Bateria vista de frente, no fundo do palco (base em y). */
function drawDrums(ctx: Ctx, stage: LoadedStage, cx: number, y: number): void {
  ctx.save();
  ctx.globalAlpha = 0.85;
  const stand = '#6b6b76';
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  ctx.strokeStyle = stand;
  ctx.lineWidth = 1.5;
  // pratos (estantes e discos)
  for (const [x, top, w] of [[cx - 44, y - 64, 15], [cx + 46, y - 72, 18], [cx - 30, y - 46, 10]] as const) {
    line(x, top, x, y);
    ctx.fillStyle = '#d4a72c';
    ctx.beginPath();
    ctx.ellipse(x, top, w, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // surdo e caixa
  ctx.fillStyle = '#1e1e24';
  ctx.fillRect(cx + 22, y - 26, 18, 26);
  ctx.fillStyle = '#ececf2';
  ctx.fillRect(cx + 22, y - 28, 18, 3);
  ctx.fillStyle = '#9a9aa6';
  ctx.fillRect(cx - 40, y - 30, 16, 9);
  ctx.fillStyle = '#ececf2';
  ctx.fillRect(cx - 40, y - 32, 16, 3);
  // tons
  for (const x of [cx - 13, cx + 13]) {
    ctx.fillStyle = '#1e1e24';
    ctx.fillRect(x - 8, y - 46, 16, 12);
    ctx.fillStyle = '#ececf2';
    ctx.fillRect(x - 8, y - 48, 16, 3);
  }
  // bumbo
  ctx.fillStyle = '#1e1e24';
  ctx.beginPath();
  ctx.arc(cx, y - 19, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ececf2';
  ctx.beginPath();
  ctx.arc(cx, y - 19, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = stage.colors.bottom;
  ctx.beginPath();
  ctx.arc(cx, y - 19, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ececf2';
  ctx.font = '900 8px "Courier New", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('♪', cx, y - 19);
  ctx.restore();
}

// ---------- parte que mexe ----------

function drawNeon(ctx: Ctx, stage: LoadedStage, t: number, x: number): void {
  // de vez em quando o neon dá uma piscada
  const flicker = t % 240 > 228 && t % 4 < 2 ? 0.35 : 1;
  const text = stage.name.toUpperCase();
  ctx.save();
  ctx.font = 'italic 900 17px Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 34;
  const y = 72;
  ctx.globalAlpha = flicker;
  ctx.shadowColor = '#4dd8ff';
  ctx.shadowBlur = 8;
  ctx.strokeStyle = '#a9f1ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x - w / 2, y - 16, w, 32, 8);
  ctx.stroke();
  ctx.shadowColor = '#ff4fd8';
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#ffd6f6';
  ctx.fillText(text, x, y + 1);
  ctx.fillText('♪', x - w / 2 + 10, y + 1);
  ctx.fillText('♪', x + w / 2 - 10, y + 1);
  ctx.restore();
}

function drawBeams(ctx: Ctx, stage: LoadedStage, t: number): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  lightsX(stage).forEach((x, i) => {
    const sway = Math.sin(t * 0.013 + i * 1.7) * 60;
    const bottom = stage.floor + 6;
    const g = ctx.createLinearGradient(0, 30, 0, bottom);
    g.addColorStop(0, hexAlpha(BEAMS[i % BEAMS.length], 0.22));
    g.addColorStop(1, hexAlpha(BEAMS[i % BEAMS.length], 0.04));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x - 4, 29);
    ctx.lineTo(x + 4, 29);
    ctx.lineTo(x + sway + 34, bottom);
    ctx.lineTo(x + sway - 34, bottom);
    ctx.fill();
    // mancha de luz no chão
    ctx.fillStyle = hexAlpha(BEAMS[i % BEAMS.length], 0.12);
    ctx.beginPath();
    ctx.ellipse(x + sway, bottom - 2, 40, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();
}

function hexAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}
