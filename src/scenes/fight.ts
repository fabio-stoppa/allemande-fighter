import { CpuControls } from '../core/ai.ts';
import { PUNCHES } from '../core/types.ts';
import { H, W } from '../core/config.ts';
import type { Fighter } from '../core/fighter.ts';
import { INTRO_FRAMES, Match, WIN_POSE_FRAME, type MatchEvent } from '../core/match.ts';
import type { LoadedFighter, LoadedStage } from '../content/loader.ts';
import { playMusic, playSfx, stopMusic } from '../engine/audio.ts';
import { announce, roundCall, silenceAnnouncer, type Call } from '../engine/announcer.ts';
import { clang, energy, fightHit, guard, knockout, punch, swing } from '../engine/sfx.ts';
import { drawFighterShadow, drawFighterSprite, drawProjectile, drawText, textWidth } from '../engine/render.ts';
import { cameraFor, drawStage } from '../engine/stage.ts';
import { SLAB } from '../engine/fonts.ts';
import { PALETTE } from '../engine/logo.ts';
import { drawBand, drawCallout, drawSlant, drawSlantPortrait, slantPath } from '../engine/ui.ts';
import type { Game, Scene } from './scene.ts';

interface Particle { x: number; y: number; vx: number; vy: number; size: number; color: string; life: number; maxLife: number }
interface FloatText { text: string; x: number; y: number; color: string; size: number; life: number }
interface Callout { side: 0 | 1; text: string; bg: string; life: number }
interface Ring { x: number; y: number; color: string; life: number; maxLife: number; size: number }
interface ComboShow { hits: number; life: number }
type AnnounceKind = 'round' | 'fight' | 'ko' | 'winner' | 'end';

/** Força do golpe de 0 (fraco) a 1 (forte), pelo dano, para o som acompanhar. */
const power = (damage: number) => Math.max(0, Math.min(1, (damage - 4) / 10));

// HUD
const BAR_H = 12;
const BAR_SKEW = 5;
/** inclinação das barras (quanto anda para o lado a cada pixel para cima); o retrato usa a mesma */
const SLOPE = BAR_SKEW / BAR_H;
const PORTRAIT = 34;
const PORTRAIT_W = 46;
const PORTRAIT_SKEW = PORTRAIT * SLOPE;
/** quanto a moldura do retrato desce para a cabeça sair por cima */
const PORTRAIT_POP = 8;
/** quanto o retrato anda para o centro da tela dentro da moldura */
const PORTRAIT_SHIFT = 6;
// a barra começa logo depois do retrato, com uma folga igual de cima a baixo (as duas bordas são paralelas)
const BAR_X = 6 + PORTRAIT_W + 4 - (9 - 6) * SLOPE - BAR_SKEW;
const BAR_W = 216 - BAR_X;
const METER_W = 104;
const SIDE_COLORS = ['#ef4444', '#38bdf8'];
const METER_COLORS = [['#60a5fa', '#2563eb'], ['#c084fc', '#7c3aed']];
const COMBO_LIFE = 70;
const HIT_COLORS = ['#facc15', '#f97316', '#fff7d6'];
const BLOCK_COLORS = ['#38bdf8', '#e0f2fe'];

/** A câmera sobe no máximo isso (pixels de jogo) acompanhando um pulo. */
const CAM_Y_MAX = 32;
/** Espaço que a câmera deixa entre a cabeça de quem pula e o topo da tela. */
const CAM_Y_ROOM = 4;

export class FightScene implements Scene {
  private readonly game: Game;
  private readonly stage: LoadedStage;
  private readonly defs: [LoadedFighter, LoadedFighter];
  private readonly match: Match;
  private readonly cpu: CpuControls | null;
  private particles: Particle[] = [];
  private texts: FloatText[] = [];
  private callouts: Callout[] = [];
  private rings: Ring[] = [];
  private comboShow: [ComboShow, ComboShow] = [{ hits: 0, life: 0 }, { hits: 0, life: 0 }];
  /** clarão branco na tela toda (LUTEM!, K.O.) */
  private flash = 0;
  /** golpes seguidos de cada lado (sem o outro se recuperar) */
  private combo: [number, number] = [0, 0];
  private shake = 0;
  private shownHp: [number, number];
  private announced = '';
  private announcedT = 0;
  /** a última frase que o locutor falou (para falar cada uma uma vez só) */
  private spoken = '';
  private t = 0;
  /** quanto a câmera andou para a direita, em pixels de jogo */
  private camX = 0;
  /** quanto a câmera subiu (pixels): no pulo alto, para a cabeça não sair da tela */
  private camY = 0;

  constructor(game: Game, defs: [LoadedFighter, LoadedFighter], stage: LoadedStage) {
    this.game = game;
    this.defs = defs;
    this.stage = stage;
    this.cpu = game.mode === 'cpu' ? new CpuControls() : null;
    const [p1, p2] = game.input.players;
    this.match = new Match(defs, [p1, this.cpu ?? p2], { width: stage.width, screen: W });
    this.camX = this.cameraTarget();
    this.shownHp = [defs[0].stats.hp, defs[1].stats.hp];
    playMusic(stage.musicAudio);
  }

  private loaded(f: Fighter): LoadedFighter {
    return this.defs[f.side];
  }

  /** A câmera mira o ponto entre os dois lutadores. */
  private cameraTarget(): number {
    const [a, b] = this.match.fighters;
    return cameraFor(this.stage, (a.x + b.x) / 2);
  }

  /** Sobe a câmera só o bastante para a cabeça de quem pula alto caber na tela. */
  private cameraTargetY(): number {
    const tops = this.match.fighters.map(f => this.floorY(f) - f.def.spriteHeight * 0.9);
    return Math.min(CAM_Y_MAX, Math.max(0, CAM_Y_ROOM - Math.min(...tops)));
  }

  private floorY(f: { y: number }): number {
    return this.stage.floor - f.y;
  }

  update(): void {
    this.t++;
    const m = this.match;
    if (this.cpu) this.cpu.think(m.fighters[1], m.fighters[0], m);
    for (const e of m.step()) this.onEvent(e);
    this.speak();
    // segue com um pouco de atraso, para não dar tranco
    this.camX += (this.cameraTarget() - this.camX) * 0.15;
    if (Math.abs(this.cameraTarget() - this.camX) < 0.05) this.camX = this.cameraTarget();
    this.camY += (this.cameraTargetY() - this.camY) * 0.2;

    m.fighters.forEach((f, i) => {
      const diff = this.shownHp[i] - f.hp;
      if (f.flash === 0 && diff > 0) this.shownHp[i] -= Math.max(0.4, diff * 0.08);
      if (this.shownHp[i] < f.hp) this.shownHp[i] = f.hp;
      // o combo acaba quando quem apanhava se recupera
      if (f.state !== 'hit') this.combo[1 - i] = 0;
    });

    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.18;
      p.life--;
    }
    this.particles = this.particles.filter(p => p.life > 0);
    for (const ft of this.texts) {
      ft.y -= 0.45;
      ft.life--;
    }
    this.texts = this.texts.filter(ft => ft.life > 0);
    this.callouts = this.callouts.filter(c => --c.life > 0);
    for (const r of this.rings) r.life--;
    this.rings = this.rings.filter(r => r.life > 0);
    for (const c of this.comboShow) if (c.life > 0) c.life--;
    if (this.flash > 0) this.flash = Math.max(0, this.flash - 0.08);
    this.shake = this.shake > 0.3 ? this.shake * 0.82 : 0;

    if (m.phase === 'end' && m.phaseT > 40 && this.game.input.anyPressed(...PUNCHES, 'start')) {
      stopMusic();
      silenceAnnouncer();
      this.game.goSelect();
    }
  }

  private onEvent(e: MatchEvent): void {
    switch (e.type) {
      case 'round':
        this.shownHp = [this.defs[0].stats.hp, this.defs[1].stats.hp];
        this.combo = [0, 0];
        this.comboShow = [{ hits: 0, life: 0 }, { hits: 0, life: 0 }];
        this.camX = this.cameraTarget();
        break;
      case 'fight':
        fightHit();
        this.flash = 0.5;
        break;
      case 'attack':
        playSfx(this.loaded(e.fighter).audio, 'attack', () => swing(power(e.fighter.attack?.damage ?? 8)));
        break;
      case 'special': {
        const f = e.fighter;
        playSfx(this.loaded(f).audio, 'special', () => energy());
        this.callouts = this.callouts.filter(c => c.side !== f.side);
        this.callouts.push({ side: f.side, text: e.name.toUpperCase() + '!', bg: f.def.special.color, life: 70 });
        break;
      }
      case 'hit': {
        const y = this.stage.floor - e.y;
        playSfx(this.loaded(e.target).audio, 'hit', () => punch(power(e.damage)));
        const heavy = e.damage >= 10;
        this.burst(e.x, y, HIT_COLORS, heavy ? 16 : 10, heavy ? 3.2 : 2.4);
        this.ring(e.x, y, heavy ? '#fde68a' : '#ffffff', heavy ? 26 : 14);
        this.shake = Math.max(this.shake, heavy ? 6 : 3);
        // já estava apanhando: é combo
        const attacker = (1 - e.target.side) as 0 | 1;
        this.combo[attacker] = e.target.state === 'hit' ? this.combo[attacker] + 1 : 1;
        const n = this.combo[attacker];
        // contador de combo no canto de quem bate, como nos jogos de hoje
        if (n >= 2) this.comboShow[attacker] = { hits: n, life: COMBO_LIFE };
        break;
      }
      case 'block':
        guard();
        this.burst(e.x, this.stage.floor - e.y, BLOCK_COLORS, 6, 1.6);
        this.ring(e.x, this.stage.floor - e.y, '#38bdf8', 12);
        this.float('DEFENDEU!', e.x, this.stage.floor - e.y - 14, '#7dd3fc', 6);
        break;
      case 'clash':
        clang();
        this.burst(e.x, this.stage.floor - e.y, ['#ffffff', '#facc15'], 14, 2.8);
        this.ring(e.x, this.stage.floor - e.y, '#ffffff', 22);
        break;
      case 'ko':
        playSfx(this.loaded(e.target).audio, 'ko', knockout);
        this.burst(e.target.x, this.floorY(e.target) - e.target.def.height / 2, ['#ef4444', '#facc15', '#ffffff'], 26, 4);
        this.ring(e.target.x, this.floorY(e.target) - e.target.def.height / 2, '#fff', 40);
        this.shake = 11;
        this.flash = 0.8;
        break;
      case 'win':
        playSfx(this.loaded(e.fighter).audio, 'win');
        break;
      case 'roundOver':
        break;
    }
  }

  /** Quadradinhos que espirram e caem. */
  private burst(x: number, y: number, colors: string[], count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      const life = 14 + Math.random() * 14;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 0.8,
        size: 1.5 + Math.random() * 2.5,
        color: colors[i % colors.length],
        life,
        maxLife: life,
      });
    }
  }

  /** Anel que abre e some (impacto). */
  private ring(x: number, y: number, color: string, size: number): void {
    this.rings.push({ x, y, color, size, life: 12, maxLife: 12 });
  }

  private float(text: string, x: number, y: number, color: string, size: number): void {
    this.texts.push({ text, x: Math.max(this.camX + 40, Math.min(this.camX + W - 40, x)), y, color, size, life: 45 });
  }

  // ---------- desenho ----------

  draw(ctx: CanvasRenderingContext2D): void {
    const m = this.match;
    const pixelArt = this.game.content.game.pixelArt;

    ctx.save();
    // o mesmo tremor vale para o cenário e para quem passa por cima das barras de vida
    const shakeX = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    const shakeY = this.shake > 0 ? (Math.random() - 0.5) * this.shake : 0;
    ctx.translate(shakeX, shakeY);
    // em pixels inteiros, como nos fliperamas: a pixel art continua nítida
    const cam = Math.round(this.camX);
    // câmera subindo: tudo desce, e a faixa que sobra em cima (atrás das barras de vida) fica escura
    const camY = Math.round(this.camY);
    if (camY > 0) {
      ctx.fillStyle = this.stage.colors.top;
      ctx.fillRect(-20, -20, W + 40, camY + 21);
      ctx.translate(0, camY);
    }
    drawStage(ctx, this.stage, this.t, cam);
    // daqui em diante, tudo em posições do cenário (a câmera desloca)
    ctx.save();
    ctx.translate(-cam, 0);

    // sombras (diminuem quando o lutador pula), na linha das solas
    for (const f of m.fighters) {
      const def = this.loaded(f);
      const sole = def.sheet && def.sheetImage ? def.sheet.feet * (def.spriteHeight / (def.sheetImage.height / def.sheet.rows)) : 0;
      drawFighterShadow(ctx, def, f.pose, f.x, this.stage.floor + sole, f.facing, { ...this.poseTiming(f), air: f.y });
    }

    // quem está atacando fica na frente
    const order = [...m.fighters].sort((a, b) => Number(a.state === 'attack') - Number(b.state === 'attack'));
    for (const f of order) this.drawFighter(ctx, f, pixelArt);

    for (const p of m.projectiles) drawProjectile(ctx, p, this.loaded(p.owner), this.stage.floor - p.y, pixelArt);
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    for (const r of this.rings) {
      const k = 1 - r.life / r.maxLife;
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 3 * (1 - k) + 0.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 3 + r.size * (1 - (1 - k) ** 3), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const ft of this.texts) {
      ctx.globalAlpha = Math.min(1, ft.life / 18);
      drawText(ctx, ft.text, ft.x, ft.y, { size: ft.size, color: ft.color });
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    for (const c of this.callouts) {
      const f = m.fighters[c.side];
      const top = this.floorY(f) - Math.max(f.def.height + 26, f.def.spriteHeight * 0.95);
      ctx.globalAlpha = Math.min(1, c.life / 12);
      drawCallout(ctx, c.text, f.x - cam, Math.max(58, top), { bg: c.bg, color: '#111' });
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    this.drawHud(ctx);
    // no pulo, o lutador passa na frente das barras de vida e dos retratos
    const jumping = order.filter(f => f.airborne);
    if (jumping.length) {
      ctx.save();
      ctx.translate(shakeX - cam, shakeY + camY);
      for (const f of jumping) this.drawFighter(ctx, f, pixelArt);
      ctx.restore();
    }
    this.drawCombos(ctx);
    this.drawAnnouncer(ctx);
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${this.flash * 0.6})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /** Em que ponto da animação o lutador está (o mesmo para o sprite e a sombra). */
  private poseTiming(f: Fighter): { t: number; progress: number } {
    return { t: f.t + f.side * 17, progress: f.state === 'jump' ? f.jumpProgress : f.attackProgress };
  }

  private drawFighter(ctx: CanvasRenderingContext2D, f: Fighter, pixelArt: boolean): void {
    drawFighterSprite(ctx, this.loaded(f), f.pose, f.x, this.floorY(f), f.facing, {
      ...this.poseTiming(f),
      flash: f.flash > 0 && f.flash % 4 < 2,
      glow: f.state === 'special' ? f.def.special.color : undefined,
      pixelArt,
    });
  }

  private drawHud(ctx: CanvasRenderingContext2D): void {
    const m = this.match;
    const pixelArt = this.game.content.game.pixelArt;
    m.fighters.forEach((f, i) => {
      const left = i === 0;
      const def = this.defs[i];
      // o lado direito é o esquerdo espelhado
      const X = (x: number, w: number) => (left ? x : W - x - w);
      const sk = (k: number) => (left ? k : -k);

      // retrato inclinado (o da direita olha para o centro)
      // a moldura começa PORTRAIT_POP mais abaixo e a cabeça sai por cima dela
      const panelH = PORTRAIT + 6 - PORTRAIT_POP;
      softShadow(ctx, () => drawSlant(ctx, X(2, PORTRAIT_W + 8), 3 + PORTRAIT_POP, PORTRAIT_W + 8, panelH, { skew: sk(panelH * SLOPE), fill: 'rgba(0,0,0,0.65)' }));
      drawSlantPortrait(ctx, def, X(6, PORTRAIT_W), 6, PORTRAIT_W, PORTRAIT, sk(PORTRAIT_SKEW), {
        mirror: !left, pixelArt, stroke: '#facc15', border: 1.5, popOut: PORTRAIT_POP,
        // mesmo tamanho da moldura, deslocado PORTRAIT_SHIFT para o centro da tela
        image: { x: X(6 + PORTRAIT_SHIFT, PORTRAIT_W), y: 6, w: PORTRAIT_W, h: PORTRAIT },
      });

      // vida
      const bx = X(BAR_X, BAR_W);
      const by = 9;
      this.drawLifeBar(ctx, f, bx, by, left);

      // nome numa aba embaixo da barra, com a etiqueta do jogador
      const name = def.name.toUpperCase();
      const tag = !left && this.cpu ? 'CPU' : `${i + 1}P`;
      const tagW = textWidth(ctx, tag, 5) + 8;
      const nameW = textWidth(ctx, name, 7) + 14;
      const tabW = tagW + nameW;
      const tx = X(BAR_X + 2, tabW);
      softShadow(ctx, () => drawSlant(ctx, tx, by + BAR_H + 2, tabW, 11, { skew: sk(-4), fill: 'rgba(0,0,0,0.75)' }));
      const tagX = left ? tx + 3 : tx + tabW - 3 - tagW;
      drawSlant(ctx, tagX, by + BAR_H + 4, tagW, 7, { skew: sk(-2), fill: SIDE_COLORS[i] });
      drawText(ctx, tag, tagX + tagW / 2, by + BAR_H + 7.5, { size: 5, shadow: false });
      drawText(ctx, name, left ? tagX + tagW + 5 : tagX - 5, by + BAR_H + 7.5, { size: 7, align: left ? 'left' : 'right' });

      // rounds ganhos: losangos do lado do relógio
      for (let r = 0; r < m.roundsToWin; r++) {
        const cx = left ? BAR_X + BAR_W - 6 - r * 11 : W - BAR_X - BAR_W + 6 + r * 11;
        drawDiamond(ctx, cx, by + BAR_H + 7, 4, r < f.roundsWon);
      }

      // carga do especial, no rodapé
      this.drawMeter(ctx, f, X(10, METER_W), H - 13, left);
    });

    // relógio num escudo no estilo da faixa ALLEMANDE do logotipo: vermelho, filete creme e números
    // na serifada grossa, creme com sombra vinho
    const secs = m.secondsLeft;
    const low = secs <= 10;
    const blink = low && this.t % 20 < 10;
    const cx = W / 2;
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
    softShadow(ctx, () => {
      shield(0);
      ctx.fillStyle = PALETTE.wine;
      ctx.fill();
    }, 4);
    shield(1.5);
    const g = ctx.createLinearGradient(0, 5, 0, 36);
    g.addColorStop(0, blink ? '#f87171' : '#e0303f');
    g.addColorStop(0.5, PALETTE.red);
    g.addColorStop(1, '#a3172a');
    ctx.fillStyle = g;
    ctx.fill();
    // brilho de cima
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(cx - 20, 4, 40, 9);
    ctx.restore();
    ctx.save();
    shield(3.2);
    ctx.strokeStyle = PALETTE.cream;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    // números
    ctx.font = `18px ${SLAB}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const text = String(secs).padStart(2, '0');
    ctx.fillStyle = PALETTE.wine;
    ctx.fillText(text, cx + 1.2, 19.5 + 1.6);
    ctx.fillStyle = low ? PALETTE.gold : PALETTE.cream;
    ctx.fillText(text, cx, 19.5);
    ctx.restore();
  }

  /** Barra de vida inclinada: vazio escuro, dano recente em vermelho, vida em amarelo; esvazia em direção ao relógio. */
  private drawLifeBar(ctx: CanvasRenderingContext2D, f: Fighter, x: number, y: number, left: boolean): void {
    const skew = left ? BAR_SKEW : -BAR_SKEW;
    const shown = Math.max(0, this.shownHp[f.side] / f.maxHp) * BAR_W;
    const real = Math.max(0, f.hp / f.maxHp) * BAR_W;
    const danger = f.hp / f.maxHp <= 0.25;

    // placa escura atrás (como a dos retratos), com sombra macia e larga
    softShadow(ctx, () => {
      slantPath(ctx, x - 5, y - 4, BAR_W + 10, BAR_H + 8, skew * (BAR_H + 8) / BAR_H);
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fill();
    }, 5);
    // moldura escura por fora
    slantPath(ctx, x - 2, y - 2, BAR_W + 4, BAR_H + 4, skew);
    ctx.fillStyle = '#000';
    ctx.fill();

    ctx.save();
    slantPath(ctx, x, y, BAR_W, BAR_H, skew);
    ctx.clip();
    const empty = ctx.createLinearGradient(0, y, 0, y + BAR_H);
    empty.addColorStop(0, '#3b0a0a');
    empty.addColorStop(1, '#1c0505');
    ctx.fillStyle = empty;
    ctx.fillRect(x - 10, y, BAR_W + 20, BAR_H);
    // dano recente (vai sumindo devagar); a barra é mais larga que a caixa por causa da inclinação
    const over = BAR_SKEW;
    const fill = (w: number) => (left ? [x + BAR_W - w, w + over] : [x - over, w + over]) as [number, number];
    if (shown > real) {
      const [sx, sw] = fill(shown);
      ctx.fillStyle = f.flash > 0 ? '#fff' : '#ef4444';
      ctx.fillRect(sx, y, sw, BAR_H);
    }
    if (real > 0) {
      const life = ctx.createLinearGradient(0, y, 0, y + BAR_H);
      if (danger) {
        const pulse = (Math.sin(this.t * 0.3) + 1) / 2;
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
    // brilho em cima
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x - 10, y + 1, BAR_W + 20, 2);
    ctx.restore();

    slantPath(ctx, x, y, BAR_W, BAR_H, skew);
    ctx.strokeStyle = '#e5e5e5';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  /** Carga do especial: enche devagar; cheia, pisca "MAX" e brilha. */
  private drawMeter(ctx: CanvasRenderingContext2D, f: Fighter, x: number, y: number, left: boolean): void {
    const charge = Math.max(0, Math.min(1, 1 - f.cooldown / f.def.special.cooldown));
    const full = charge >= 1;
    const skew = left ? 3 : -3;
    const h = 7;
    slantPath(ctx, x - 1.5, y - 1.5, METER_W + 3, h + 3, skew);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.save();
    slantPath(ctx, x, y, METER_W, h, skew);
    ctx.clip();
    ctx.fillStyle = '#18181b';
    ctx.fillRect(x - 5, y, METER_W + 10, h);
    const w = METER_W * charge;
    const [c0, c1] = full ? (this.t % 10 < 5 ? ['#fde047', '#f59e0b'] : ['#fff7d6', '#facc15']) : METER_COLORS[f.side];
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    ctx.fillStyle = g;
    ctx.fillRect(left ? x - 5 : x + METER_W - w, y, w + 5, h);
    // setinhas correndo dentro da barra cheia
    if (full) {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      const dir = left ? 1 : -1;
      for (let k = -1; k < METER_W / 10 + 1; k++) {
        const ax = x + ((k * 10 + dir * this.t * 0.6) % (METER_W + 10) + METER_W + 10) % (METER_W + 10) - 5;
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
    ctx.restore();
    slantPath(ctx, x, y, METER_W, h, skew);
    ctx.strokeStyle = full ? '#facc15' : '#71717a';
    ctx.lineWidth = 0.75;
    ctx.stroke();
    const lx = left ? x + METER_W + 6 : x - 6;
    const align = left ? 'left' : 'right';
    if (full) drawText(ctx, 'MAX', lx, y + h / 2, { size: 7, color: this.t % 20 < 10 ? '#facc15' : '#fff', align });
    else drawText(ctx, 'ESPECIAL', lx, y + h / 2, { size: 6, color: '#a1a1aa', align, font: 'body', shadow: false });
  }

  /** Contador de combo que entra pela lateral de quem está batendo. */
  private drawCombos(ctx: CanvasRenderingContext2D): void {
    this.comboShow.forEach((c, i) => {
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
      const bw = 96;
      const bx = left ? -10 : W - bw + 10;
      const g = ctx.createLinearGradient(left ? bx : bx + bw, 0, left ? bx + bw : bx, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.75)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      drawSlant(ctx, bx, y - 14, bw, 30, { skew: left ? 8 : -8, fill: g });
      ctx.fillStyle = SIDE_COLORS[i];
      ctx.fillRect(left ? 0 : W - 3, y - 14, 3, 30);
      const nx = left ? 10 : W - 10;
      ctx.save();
      ctx.translate(nx, y - 2);
      ctx.scale(pop, pop);
      const num = ctx.createLinearGradient(0, -9, 0, 9);
      num.addColorStop(0, '#fef08a');
      num.addColorStop(1, '#f97316');
      drawText(ctx, String(c.hits), 0, 0, { size: 18, color: num, outline: '#111', align: left ? 'left' : 'right' });
      ctx.restore();
      const digits = textWidth(ctx, String(c.hits), 18) + 4;
      drawText(ctx, 'HITS', left ? nx + digits : nx - digits, y + 3, { size: 8, color: '#fff', align: left ? 'left' : 'right' });
      if (c.hits >= 5) drawText(ctx, 'COMBO MONSTRO!', nx, y + 13, { size: 7, color: '#facc15', align: left ? 'left' : 'right', font: 'body' });
      ctx.restore();
    });
  }

  /** O que o letreiro do meio da tela mostra agora (vazio: nada). */
  private announcement(): { text: string; kind: AnnounceKind } {
    const m = this.match;
    if (m.phase === 'intro') {
      if (m.phaseT < INTRO_FRAMES - 45) return { text: `ROUND ${m.round}`, kind: 'round' };
      return { text: 'LUTEM!', kind: 'fight' };
    }
    if (m.phase === 'ko') {
      if (m.phaseT < WIN_POSE_FRAME) return { text: m.roundEndReason === 'ko' ? 'K.O.' : 'TEMPO!', kind: 'ko' };
      return { text: m.roundWinner ? `${m.roundWinner.def.name.toUpperCase()} VENCE!` : 'EMPATE!', kind: 'winner' };
    }
    if (m.phase === 'end' && m.matchWinner) return { text: `${m.matchWinner.def.name.toUpperCase()} VENCEU!`, kind: 'end' };
    return { text: '', kind: 'round' };
  }

  /** O locutor fala cada letreiro novo, no momento em que ele aparece. */
  private speak(): void {
    const { text, kind } = this.announcement();
    if (text === this.spoken) return;
    this.spoken = text;
    const m = this.match;
    const calls: Call[] = [];
    switch (kind) {
      case 'round': {
        // round final: os dois estão a uma vitória de levar a luta
        const final = m.fighters.every(f => f.roundsWon === m.roundsToWin - 1);
        calls.push(roundCall(m.round, final));
        break;
      }
      case 'fight':
        calls.push({ text: 'Lutem!', rate: 1.05, pitch: 0.5 });
        break;
      case 'ko':
        calls.push(m.roundEndReason === 'ko' ? { text: 'Nocaute!', rate: 0.8, pitch: 0.45 } : { text: 'Tempo!', rate: 0.9 });
        break;
      case 'winner': {
        const w = m.roundWinner;
        if (!w) {
          calls.push({ text: 'Empate!' });
          break;
        }
        calls.push({ text: `${w.def.name} vence!` });
        // venceu sem levar nenhum golpe
        if (w.hp >= w.maxHp) calls.push({ text: 'Perfeito!', rate: 0.8, pitch: 0.5 });
        break;
      }
      case 'end':
        // o "vence!" do último round já disse quem ganhou
        return;
    }
    if (calls.length) announce(...calls);
  }

  private drawAnnouncer(ctx: CanvasRenderingContext2D): void {
    const { text, kind } = this.announcement();
    const m = this.match;
    if (text !== this.announced) {
      this.announced = text;
      this.announcedT = 0;
    }
    this.announcedT++;
    if (!text) return;
    const at = this.announcedT;
    const reveal = Math.min(1, at / 6);
    const cy = kind === 'end' ? H / 2 - 16 : H / 2 - 12;

    const lineColor = kind === 'ko' ? '#ef4444' : '#facc15';
    if (kind === 'end') drawBand(ctx, H / 2, 92, { color: lineColor, alpha: 0.8, reveal });
    else drawBand(ctx, cy, kind === 'round' || kind === 'winner' ? 34 : 50, { color: lineColor, reveal });

    if (kind === 'end' && m.matchWinner) {
      drawText(ctx, `"${m.matchWinner.def.quotes.win}"`, W / 2, H / 2 + 12, { size: 8, font: 'body' });
      if (m.phaseT > 40 && Math.floor(m.phaseT / 24) % 2 === 0) drawText(ctx, 'SOCO PARA CONTINUAR', W / 2, H / 2 + 30, { size: 7, color: '#facc15' });
    }

    // entra grande e encolhe, como nos fliperamas
    const pop = Math.max(0, 1 - at / 8);
    const scale = 1 + pop * 0.9;
    const base = kind === 'fight' ? 30 : kind === 'ko' ? 36 : kind === 'round' ? 18 : 16;
    const size = Math.min(base, (W - 40) / text.length);
    const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
    if (kind === 'ko') {
      g.addColorStop(0, '#fecaca');
      g.addColorStop(0.5, '#ef4444');
      g.addColorStop(1, '#7f1d1d');
    } else if (kind === 'round') {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#a1a1aa');
    } else {
      g.addColorStop(0, '#fef9c3');
      g.addColorStop(0.5, '#facc15');
      g.addColorStop(1, '#ea580c');
    }
    // K.O. treme um pouco
    const jitter = kind === 'ko' && at < 20 ? (Math.random() - 0.5) * 3 : 0;
    ctx.save();
    ctx.globalAlpha = 1 - pop * 0.7;
    ctx.translate(W / 2 + jitter, cy + jitter);
    ctx.scale(scale, scale);
    drawText(ctx, text, 0, 0, { size, color: g, outline: '#111' });
    ctx.restore();
  }
}

function drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, on: boolean): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  ctx.fillStyle = on ? '#facc15' : 'rgba(0,0,0,0.7)';
  if (on) {
    ctx.shadowColor = '#facc15';
    ctx.shadowBlur = 6;
  }
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = on ? '#fff7d6' : '#71717a';
  ctx.lineWidth = 0.75;
  ctx.stroke();
  ctx.restore();
}

/** Desenha com uma sombra macia e escura um pouco abaixo (o desfoque do canvas conta em pixels reais). */
function softShadow(ctx: CanvasRenderingContext2D, draw: () => void, size = 3): void {
  const k = ctx.getTransform().a;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = size * 2 * k;
  ctx.shadowOffsetY = size * 0.6 * k;
  draw();
  ctx.restore();
}
