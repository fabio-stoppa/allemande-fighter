import { CpuControls } from '../core/ai.ts';
import { KICKS, PUNCHES, type Pose } from '../core/types.ts';
import { H, W } from '../core/config.ts';
import type { Fighter } from '../core/fighter.ts';
import { INTRO_FRAMES, Match, WIN_POSE_FRAME, type MatchEvent } from '../core/match.ts';
import type { LoadedFighter, LoadedStage } from '../content/loader.ts';
import { pauseMusic, playMusic, playSfx, stopMusic } from '../engine/audio.ts';
import { announce, roundCall, silenceAnnouncer, type Call } from '../engine/announcer.ts';
import { blip, boom, clang, confirmHit, energy, fightHit, guard, knockout, punch, swing } from '../engine/sfx.ts';
import { hasSpinFrames } from '../core/animation.ts';
import {
  drawFighterShadow,
  drawFighterSprite,
  drawProjectile,
  drawSpecialFx,
  drawText,
  textWidth,
  type SpecialFx,
} from '../engine/render.ts';
import { cameraFor, drawStage } from '../engine/stage.ts';
import { SLAB } from '../engine/fonts.ts';
import { PALETTE } from '../engine/logo.ts';
import {
  drawBand,
  drawFrameBack,
  drawFrameEdges,
  drawMenuCard,
  drawMenuTitle,
  drawShakenScene,
  drawSlant,
  drawSlantPortrait,
  slantPath,
} from '../engine/ui.ts';
import { OptionsScene } from './options.ts';
import type { Game, Scene } from './scene.ts';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  /** queda por quadro (padrão 0,18; a poeira quase não cai) */
  gravity?: number;
  /** freio na horizontal (1 = sem freio) */
  drag?: number;
  /** quanto cresce por quadro (a poeira se espalha) */
  grow?: number;
  /** opacidade máxima */
  alpha?: number;
}
interface Ring {
  x: number;
  y: number;
  color: string;
  life: number;
  maxLife: number;
  size: number;
  kind?: 'ring' | 'star';
}
/** Uma posição antiga do lutador, para os rastros (imagens fantasma) dos especiais. */
interface Ghost {
  x: number;
  y: number;
  pose: Pose;
  t: number;
  progress: number;
  facing: 1 | -1;
}
interface ComboShow {
  hits: number;
  life: number;
}
type AnnounceKind = 'round' | 'fight' | 'ko' | 'winner' | 'end';

// Menu de pausa (START ou Esc durante a luta)
const PAUSE_ITEMS = ['continue', 'restart', 'select', 'options', 'title'] as const;
type PauseItem = (typeof PAUSE_ITEMS)[number];
const PAUSE_LABELS: Record<PauseItem, string> = {
  continue: 'CONTINUAR',
  restart: 'RECOMEÇAR',
  select: 'TROCAR LUTADOR',
  options: 'OPÇÕES',
  title: 'SAIR',
};
const PAUSE_PANEL = { w: 200, h: 148 };
/** desfoque da luta atrás do menu, em pixels de jogo */
const PAUSE_BLUR = 2.5;
const PAUSE_ROW = 26;
/** cor da etiqueta de quem pausou (1P vermelho, 2P azul, como na escolha de professores) */
const PAUSE_COLORS = ['#ef4444', '#38bdf8'];

/** Força do golpe de 0 (fraco) a 1 (forte), pelo dano, para o som acompanhar. */
const power = (damage: number) => Math.max(0, Math.min(1, (damage - 4) / 10));

/** Câmera lenta do nocaute: quadros de tela que dura, quanto fica no mais lento e a velocidade mínima. */
const SLOWMO_FRAMES = 120;
const SLOWMO_HOLD = 70;
const SLOWMO_RATE = 0.25;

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
const METER_COLORS = [
  ['#60a5fa', '#2563eb'],
  ['#c084fc', '#7c3aed'],
];
const COMBO_LIFE = 70;
/** combo a partir do qual aparece "COMBO MONSTRO!" (e o locutor grita) */
const MONSTER_COMBO = 5;
/** gravações do locutor para o combo monstro (public/announcer/announcer.json) */
const MONSTER_SHOUTS = ['eita', 'oloko'];
const HIT_COLORS = ['#facc15', '#f97316', '#fff7d6'];
const BLOCK_COLORS = ['#38bdf8', '#e0f2fe'];
// poeira quente, puxando para a cor da madeira: some no chão em vez de parecer um defeito
const DUST_COLORS = ['#d8b48a', '#b88c64', '#ecd2b0'];
/** Rastro dos especiais: quantos fantasmas, e de quantos em quantos quadros para trás. */
const GHOSTS = 3;
/** Fim da luta: quanto a câmera aproxima do vencedor (1 = nada) e a velocidade com que chega lá. */
const VICTORY_ZOOM = 1.4;
const VICTORY_EASE = 0.05;
/** Raios girando atrás do vencedor, na cor do especial dele. */
const VICTORY_RAYS = 14;
/** Fundo da vitória: quanto escurece, quanto pinta com a cor do vencedor, a ondulação (px) e o chuvisco. */
const VICTORY_DARK = 0.55;
const VICTORY_TINT = 0.6;
const VICTORY_WOBBLE = 3;
const VICTORY_STATIC = 0.14;
/** Resolução do chuvisco (é ampliado sem suavizar, dá aquele grão de TV velha). */
const STATIC_W = 160;
const STATIC_H = 90;
const GHOST_STEP = 3;
/** Quadros que o cenário fica escuro quando sai um especial. */
const SPECIAL_DIM = 26;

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
  private rings: Ring[] = [];
  private comboShow: [ComboShow, ComboShow] = [
    { hits: 0, life: 0 },
    { hits: 0, life: 0 },
  ];
  /** clarão branco na tela toda (LUTEM!, K.O.) */
  private flash = 0;
  /** golpes seguidos de cada lado (sem o outro se recuperar) */
  private combo: [number, number] = [0, 0];
  private shake = 0;
  /** tremida da barra de vida e do retrato de cada lado, quando aquele lutador apanha */
  private hudShake: [number, number] = [0, 0];
  /** cenário escurecido quando sai um especial (1 = começo, some até 0) */
  private dim = 0;
  /** posições recentes de cada lutador (para os fantasmas dos especiais) */
  private trails: [Ghost[], Ghost[]] = [[], []];
  /** como cada lutador estava no quadro anterior (para soltar poeira ao pular, cair...) */
  private before: { state: string; air: boolean }[] = [];
  private shownHp: [number, number];
  private announced = '';
  private announcedT = 0;
  /** a última frase que o locutor falou (para falar cada uma uma vez só) */
  private spoken = '';
  /** último segundo do relógio que o locutor contou ("três, dois, um") */
  private counted = 0;
  private t = 0;
  /** quadros de câmera lenta que faltam (nocaute) */
  private slowmo = 0;
  /** 0 → 1: entrada do zoom e do fundo de vitória no fim da luta */
  private victory = 0;
  /** lado da tela em que o vencedor fica no fim da luta (-1 esquerda, 1 direita); o letreiro vai para o outro */
  private victorySide = 0;
  /** cópia da tela para a ondulação, e o chuvisco */
  private wobbleBuf: HTMLCanvasElement | null = null;
  private staticBuf: HTMLCanvasElement | null = null;
  /** fração de quadro de luta acumulada na câmera lenta */
  private slowAcc = 0;
  /** quanto a câmera andou para a direita, em pixels de jogo */
  private camX = 0;
  /** quanto a câmera subiu (pixels): no pulo alto, para a cabeça não sair da tela */
  private camY = 0;
  /** menu de pausa aberto: a luta fica congelada */
  private paused = false;
  private pauseRow = 0;
  /** quadros desde que pausou (anima as setinhas do menu) */
  private pauseT = 0;
  /** quem apertou START (0 = 1P, 1 = 2P); Esc conta como 1P */
  private pausedBy: 0 | 1 = 0;
  /** já escolheu sair da luta (espera a transição) */
  private leaving = false;
  /** tela de opções aberta por cima da pausa */
  private options: OptionsScene | null = null;
  /** a luta congelada e desfocada, feita uma vez quando pausa (a luta não anda) */
  private frozen: HTMLCanvasElement | null = null;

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

  /** Pausado ou no fim da luta: o controle usa o layout de menu (A confirma, B volta). */
  get inMenu(): boolean {
    return this.paused || this.match.phase === 'end';
  }

  /** Vibra o controle de quem está neste lado (a CPU não tem controle). */
  private rumble(side: 0 | 1, strength: number, ms: number): void {
    if (side === 1 && this.cpu) return;
    this.game.input.rumble(side, strength, ms);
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
    if (this.paused) return this.updatePause();
    const m = this.match;
    if (
      m.phase !== 'end' &&
      !this.leaving &&
      (this.game.input.anyPressed('start') || this.game.input.keyPressed('Escape'))
    ) {
      this.pausedBy =
        this.game.input.players[1].pressed('start') && !this.game.input.players[0].pressed('start') ? 1 : 0;
      return this.setPaused(true);
    }
    this.t++;
    // na câmera lenta a luta (e os efeitos dela) anda só uma fração de quadro por quadro de tela
    let ticks = 1;
    if (this.slowmo > 0) {
      this.slowAcc += this.slowmoRate();
      this.slowmo--;
      ticks = Math.floor(this.slowAcc);
      this.slowAcc -= ticks;
    }
    for (let i = 0; i < ticks; i++) {
      // o letreiro e o locutor do K.O. esperam a câmera lenta (e o gemido do nocauteado) acabar
      m.holdPhase = this.slowmo > 0;
      this.tick();
    }
    this.speak();
    this.countdown();
    // segue com um pouco de atraso, para não dar tranco
    this.camX += (this.cameraTarget() - this.camX) * 0.15;
    if (Math.abs(this.cameraTarget() - this.camX) < 0.05) this.camX = this.cameraTarget();
    this.camY += (this.cameraTargetY() - this.camY) * 0.2;
    if (m.phase === 'end' && m.matchWinner) {
      // decide uma vez: o vencedor fica do lado em que já estava em relação ao outro
      if (!this.victorySide) {
        const other = m.fighters.find(f => f !== m.matchWinner);
        this.victorySide = other && m.matchWinner.x > other.x ? 1 : -1;
      }
      this.victory += (1 - this.victory) * VICTORY_EASE;
    }

    m.fighters.forEach((f, i) => {
      const diff = this.shownHp[i] - f.hp;
      if (f.flash === 0 && diff > 0) this.shownHp[i] -= Math.max(0.4, diff * 0.08);
      if (this.shownHp[i] < f.hp) this.shownHp[i] = f.hp;
      // o combo acaba quando quem apanhava se recupera
      if (f.state !== 'hit' && f.state !== 'knockdown') this.combo[1 - i] = 0;
    });
    this.hudShake = this.hudShake.map(v => (v > 0.3 ? v * 0.85 : 0)) as [number, number];
    for (const c of this.comboShow) if (c.life > 0) c.life--;

    if (m.phase === 'end' && m.phaseT > 40 && this.game.input.anyPressed(...PUNCHES, 'start')) {
      stopMusic();
      silenceAnnouncer();
      this.game.goSelect();
    }
  }

  /** Velocidade da luta agora (1 = normal): segura no mais lento e depois volta aos poucos. */
  private slowmoRate(): number {
    const ramp = SLOWMO_FRAMES - SLOWMO_HOLD;
    if (this.slowmo > ramp) return SLOWMO_RATE;
    const k = 1 - this.slowmo / ramp;
    return SLOWMO_RATE + (1 - SLOWMO_RATE) * k * k;
  }

  /** Um quadro de luta: lutadores, partículas, tremidas e clarões. */
  private tick(): void {
    const m = this.match;
    if (this.cpu) this.cpu.think(m.fighters[1], m.fighters[0], m);
    for (const e of m.step()) this.onEvent(e);
    this.fighterEffects();

    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity ?? 0.18;
      p.vx *= p.drag ?? 1;
      p.size += p.grow ?? 0;
      p.life--;
    }
    if (this.dim > 0) this.dim = Math.max(0, this.dim - 1 / SPECIAL_DIM);
    this.particles = this.particles.filter(p => p.life > 0);
    for (const r of this.rings) r.life--;
    this.rings = this.rings.filter(r => r.life > 0);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - 0.08);
    this.shake = this.shake > 0.3 ? this.shake * 0.82 : 0;
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    this.pauseRow = 0;
    this.pauseT = 0;
    this.options = null;
    this.frozen = null;
    pauseMusic(paused);
    if (paused) silenceAnnouncer();
    blip();
  }

  /** ↑ ↓ escolhe, soco/START confirma, chute ou Esc volta para a luta. */
  private updatePause(): void {
    if (this.leaving) return;
    this.pauseT++;
    const input = this.game.input;
    if (this.options) {
      if (input.keyPressed('Escape')) return this.closeOptions();
      return this.options.update();
    }
    if (input.keyPressed('Escape') || input.anyPressed(...KICKS)) return this.setPaused(false);
    if (input.anyPressed('up')) this.movePause(-1);
    if (input.anyPressed('down')) this.movePause(1);
    if (input.anyPressed(...PUNCHES, 'start')) this.choosePause(PAUSE_ITEMS[this.pauseRow]);
  }

  private movePause(d: number): void {
    this.pauseRow = (this.pauseRow + d + PAUSE_ITEMS.length) % PAUSE_ITEMS.length;
    blip();
  }

  private closeOptions(): void {
    this.options = null;
    blip();
  }

  private choosePause(item: PauseItem): void {
    if (item === 'continue') return this.setPaused(false);
    if (item === 'options') {
      confirmHit(0.3);
      this.options = new OptionsScene(this.game, { overlay: true, onBack: () => (this.options = null) });
      return;
    }
    confirmHit(0.3);
    this.leaving = true;
    stopMusic();
    silenceAnnouncer();
    if (item === 'restart') this.game.goFight(this.defs, this.stage);
    else if (item === 'select') this.game.goSelect();
    else this.game.goTitle();
  }

  /**
   * A luta parada, desfocada. A foto é tirada no primeiro quadro da pausa e refeita
   * se o tamanho do canvas mudar (janela, ou GRÁFICOS 16-BIT/HD nas opções).
   */
  private drawFrozen(ctx: CanvasRenderingContext2D): void {
    const src = ctx.canvas;
    if (!this.frozen || this.frozen.width !== src.width || this.frozen.height !== src.height) {
      this.drawFight(ctx);
      this.frozen = blurred(src, (PAUSE_BLUR * src.width) / W);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.frozen, 0, 0);
    ctx.restore();
  }

  private drawPause(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = 'rgba(4,3,8,0.5)';
    ctx.fillRect(0, 0, W, H);
    if (this.options) return this.options.draw(ctx);
    // mesma cara do título e das opções: quadro inclinado, cartas e o tremor de TV de tubo
    drawShakenScene(ctx, this.pauseT, 0, g => this.drawPauseUI(g));
  }

  private drawPauseUI(ctx: CanvasRenderingContext2D): void {
    const { w, h } = PAUSE_PANEL;
    const box = { x: (W - w) / 2, y: (H - h) / 2 + 10, w, h };
    drawMenuTitle(ctx, 'PAUSA', box.y - 30);
    drawFrameBack(ctx, box);
    drawFrameEdges(ctx, box);
    const tag = `${this.pausedBy + 1}P`;
    const color = PAUSE_COLORS[this.pausedBy];
    const top = box.y + h / 2 - ((PAUSE_ITEMS.length - 1) * PAUSE_ROW) / 2;
    PAUSE_ITEMS.forEach((item, i) => {
      drawMenuCard(ctx, PAUSE_LABELS[item], W / 2 + 6, top + i * PAUSE_ROW, i === this.pauseRow, this.pauseT, {
        w: 120,
        h: 18,
        tag,
        color,
        tagSide: 'left',
      });
    });
    const help = this.game.touch
      ? '▲ ▼ escolhe · soco confirma · chute volta'
      : this.game.input.padCount
        ? '↑ ↓ escolhe · A confirma · B volta'
        : '↑ ↓ escolhe · soco confirma · chute ou Esc volta';
    drawText(ctx, help, W / 2, H - 22, { size: 6, font: 'body', color: '#71717a', shadow: false });
  }

  private onEvent(e: MatchEvent): void {
    switch (e.type) {
      case 'round':
        this.shownHp = [this.defs[0].stats.hp, this.defs[1].stats.hp];
        this.combo = [0, 0];
        this.comboShow = [
          { hits: 0, life: 0 },
          { hits: 0, life: 0 },
        ];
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
        // o cenário escurece um instante e o lutador brilha na cor do especial
        this.dim = 1;
        const chest = this.floorY(f) - f.def.height * 0.6;
        this.burst(f.x, chest, [specialColor(f), '#ffffff'], 18, 3);
        this.ring(f.x, chest, specialColor(f), 34);
        break;
      }
      case 'hit': {
        const y = this.stage.floor - e.y;
        // a barra de vida de quem apanhou treme (golpe forte, mais)
        this.hudShake[e.target.side] = Math.max(this.hudShake[e.target.side], Math.min(7, 2 + e.damage * 0.35));
        // golpe forte: estrela de riscos, como nos fliperamas
        if (e.damage >= 10)
          this.rings.push({ x: e.x, y, color: '#fff7d6', size: 30, life: 10, maxLife: 10, kind: 'star' });
        playSfx(this.loaded(e.target).audio, 'hit', () => punch(power(e.damage)));
        const heavy = e.damage >= 10;
        this.rumble(e.target.side, heavy ? 0.7 : 0.35, heavy ? 160 : 90);
        this.burst(e.x, y, HIT_COLORS, heavy ? 16 : 10, heavy ? 3.2 : 2.4);
        this.ring(e.x, y, heavy ? '#fde68a' : '#ffffff', heavy ? 26 : 14);
        this.shake = Math.max(this.shake, heavy ? 6 : 3);
        // já estava apanhando: é combo
        const attacker = (1 - e.target.side) as 0 | 1;
        this.combo[attacker] =
          this.combo[attacker] > 0 && ['hit', 'knockdown'].includes(e.target.state) ? this.combo[attacker] + 1 : 1;
        const n = this.combo[attacker];
        // contador de combo no canto de quem bate, como nos jogos de hoje
        if (n >= 2) this.comboShow[attacker] = { hits: n, life: COMBO_LIFE };
        // COMBO MONSTRO!: o locutor se espanta (uma vez por combo)
        if (n === MONSTER_COMBO) this.monsterShout();
        break;
      }
      case 'block':
        this.hudShake[e.target.side] = Math.max(this.hudShake[e.target.side], 1.2);
        guard();
        this.rumble(e.target.side, 0.15, 60);
        this.burst(e.x, this.stage.floor - e.y, BLOCK_COLORS, 6, 1.6);
        this.ring(e.x, this.stage.floor - e.y, '#38bdf8', 12);
        break;
      case 'throw': {
        // agarrão: impacto no peito de quem foi agarrado, sem texto
        const y = this.floorY(e.target) - e.target.def.height * 0.6;
        this.ring(e.target.x, y, '#fde68a', 30);
        this.burst(e.target.x, y, HIT_COLORS, 12, 2.6);
        break;
      }
      case 'tech':
        // os dois agarraram ao mesmo tempo e se soltaram
        clang();
        this.ring(e.x, this.stage.floor - e.y, '#ffffff', 24);
        this.burst(e.x, this.stage.floor - e.y, ['#ffffff', '#e0f2fe'], 10, 2.4);
        break;
      case 'clash':
        clang();
        this.burst(e.x, this.stage.floor - e.y, ['#ffffff', '#facc15'], 14, 2.8);
        this.ring(e.x, this.stage.floor - e.y, '#ffffff', 22);
        break;
      case 'ko':
        playSfx(this.loaded(e.target).audio, 'ko', knockout);
        this.rumble(e.target.side, 1, 500);
        this.rumble((1 - e.target.side) as 0 | 1, 0.5, 300);
        this.burst(
          e.target.x,
          this.floorY(e.target) - e.target.def.height / 2,
          ['#ef4444', '#facc15', '#ffffff'],
          26,
          4,
        );
        this.ring(e.target.x, this.floorY(e.target) - e.target.def.height / 2, '#fff', 40);
        this.shake = 11;
        this.flash = 0.8;
        this.slowmo = SLOWMO_FRAMES;
        this.slowAcc = 0;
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
        x,
        y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 0.8,
        size: 1.5 + Math.random() * 2.5,
        color: colors[i % colors.length],
        life,
        maxLife: life,
      });
    }
  }

  /**
   * Poeira no chão: nuvenzinhas que se espalham e sobem devagar.
   * dir: para que lado vai (0 = para os dois lados).
   */
  private dust(x: number, count: number, dir: -1 | 0 | 1 = 0, power = 1): void {
    const y = this.stage.floor;
    for (let i = 0; i < count; i++) {
      const side = dir === 0 ? (i % 2 ? 1 : -1) : dir;
      const life = 18 + Math.random() * 16;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 10,
        y: y - Math.random() * 3,
        vx: side * (0.4 + Math.random() * 1.4) * power,
        vy: -(0.15 + Math.random() * 0.5) * power,
        size: 1 + Math.random() * 2 * power,
        color: DUST_COLORS[i % DUST_COLORS.length],
        life,
        maxLife: life,
        gravity: 0.005,
        drag: 0.92,
        grow: 0.07,
        alpha: 0.4,
      });
    }
  }

  /** Efeitos que dependem de como o lutador mudou: pular, cair, levantar, girar, rastros. */
  private fighterEffects(): void {
    this.match.fighters.forEach((f, i) => {
      const was = this.before[i] ?? { state: f.state, air: f.airborne };
      if (!was.air && f.airborne) this.dust(f.x, 6, (-Math.sign(f.vx) || 0) as -1 | 0 | 1, 0.8);
      if (was.air && !f.airborne) {
        const hard = f.state === 'knockdown' || f.state === 'ko';
        this.dust(f.x, hard ? 18 : 8, 0, hard ? 1.6 : 1);
        if (hard) this.shake = Math.max(this.shake, 5);
      }
      if (f.state === 'getup' && was.state !== 'getup') this.dust(f.x, 6, 0, 0.7);
      // o giro levanta poeira atrás; a rasteira, onde o pé raspa o chão
      if (f.rushing && this.t % 4 === 0) this.dust(f.x - f.facing * 10, 2, -f.facing as -1 | 1, 0.9);
      if (f.state === 'attack' && f.attackName === 'chk' && f.attack && f.t === f.attack.startup + 1) {
        this.dust(f.x + f.facing * f.attack.reach * 0.8, 10, f.facing, 1.2);
      }
      this.before[i] = { state: f.state, air: f.airborne };

      const trail = this.trails[i];
      trail.unshift({ x: f.x, y: this.floorY(f), pose: f.pose, ...this.poseTiming(f), facing: this.shownFacing(f) });
      trail.length = Math.min(trail.length, GHOSTS * GHOST_STEP + 1);
    });
  }

  /** Os fantasmas aparecem no gancho, no giro e no agarrão. */
  private hasGhosts(f: Fighter): boolean {
    return (f.state === 'special' && f.specialKind !== 'projectile' && f.t > 2) || f.state === 'throw';
  }

  /** Anel que abre e some (impacto). */
  private ring(x: number, y: number, color: string, size: number): void {
    this.rings.push({ x, y, color, size, life: 12, maxLife: 12 });
  }

  // ---------- desenho ----------

  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.paused) return this.drawFight(ctx);
    this.drawFrozen(ctx);
    this.drawPause(ctx);
  }

  private drawFight(ctx: CanvasRenderingContext2D): void {
    const m = this.match;
    const pixelArt = this.game.content.game.pixelArt;

    ctx.save();
    // o mesmo tremor vale para o cenário e para quem passa por cima das barras de vida
    // pausado, a tela para de tremer
    const shaking = this.shake > 0 && !this.paused;
    const shakeX = shaking ? (Math.random() - 0.5) * this.shake : 0;
    const shakeY = shaking ? (Math.random() - 0.5) * this.shake : 0;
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
    // o que fica parado na tela (letreiro, raios da vitória) não entra no zoom
    const screen = ctx.getTransform();
    const zoom = this.victoryZoom(cam);
    if (zoom) this.applyZoom(ctx, zoom);
    drawStage(ctx, this.stage, this.t, cam);
    if (this.dim > 0) {
      ctx.fillStyle = `rgba(6, 4, 16, ${0.5 * this.dim})`;
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }
    ctx.save();
    ctx.setTransform(screen);
    if (zoom) this.drawVictoryBackdrop(ctx, zoom);
    ctx.restore();
    // daqui em diante, tudo em posições do cenário (a câmera desloca)
    ctx.save();
    ctx.translate(-cam, 0);

    // sombras (diminuem quando o lutador pula), na linha das solas
    for (const f of m.fighters) {
      const def = this.loaded(f);
      const sole =
        def.sheet && def.sheetImage
          ? def.sheet.feet * (def.spriteHeight / (def.sheetImage.height / def.sheet.rows))
          : 0;
      drawFighterShadow(ctx, def, f.pose, f.x, this.stage.floor + sole, this.shownFacing(f), {
        ...this.poseTiming(f),
        air: f.y,
      });
    }

    // quem foi nocauteado fica atrás do letreiro; quem está de pé, na frente
    const down = (f: Fighter) => f.state === 'ko';
    for (const f of m.fighters.filter(down)) this.drawFighter(ctx, f, pixelArt);

    // os letreiros ficam no lugar de sempre na tela (só tremem junto)
    ctx.save();
    ctx.setTransform(screen);
    this.tickAnnouncer();
    ctx.translate(0, -camY);
    this.drawAnnouncer(ctx);
    ctx.restore();

    // quem está atacando fica na frente
    const front = (f: Fighter) => Number(f.state === 'attack' || f.state === 'throw');
    const order = m.fighters.filter(f => !down(f)).sort((a, b) => front(a) - front(b));
    for (const f of order) this.drawGhosts(ctx, f, pixelArt);
    for (const f of order) this.drawFighter(ctx, f, pixelArt);

    for (const p of m.projectiles) drawProjectile(ctx, p, this.loaded(p.owner), this.stage.floor - p.y, pixelArt);
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife) * (p.alpha ?? 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x - p.size / 2), Math.round(p.y - p.size / 2), Math.round(p.size), Math.round(p.size));
    }
    for (const r of this.rings) {
      const k = 1 - r.life / r.maxLife;
      ctx.globalAlpha = 1 - k;
      if (r.kind === 'star') {
        // riscos saindo do ponto do impacto: abrem rápido e afinam
        const reach = r.size * (1 - (1 - k) ** 2);
        ctx.fillStyle = r.color;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + 0.3;
          const len = i % 2 ? reach * 0.6 : reach;
          const w = Math.max(1, 4 * (1 - k));
          ctx.save();
          ctx.translate(r.x, r.y);
          ctx.rotate(a);
          ctx.fillRect(len * 0.35, -w / 2, len * 0.65, w);
          ctx.restore();
        }
        continue;
      }
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 3 * (1 - k) + 0.5;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 3 + r.size * (1 - (1 - k) ** 3), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    ctx.restore();

    this.drawHud(ctx);
    // no pulo, o lutador passa na frente das barras de vida e dos retratos
    const jumping = order.filter(f => f.airborne);
    if (jumping.length) {
      ctx.save();
      ctx.translate(shakeX, shakeY + camY);
      if (zoom) this.applyZoom(ctx, zoom);
      ctx.translate(-cam, 0);
      for (const f of jumping) this.drawFighter(ctx, f, pixelArt);
      ctx.restore();
    }
    this.drawCombos(ctx);
    if (this.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${this.flash * 0.6})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  /**
   * Zoom do fim da luta, centrado no vencedor: `f` é o ponto do vencedor na tela sem zoom,
   * `a` onde ele vai parar (perto do meio, mas sem mostrar além das bordas do cenário).
   */
  private victoryZoom(cam: number): { k: number; z: number; fx: number; fy: number; ax: number; ay: number } | null {
    const w = this.match.matchWinner;
    const k = this.victory;
    if (!w || k < 0.001) return null;
    const z = 1 + (VICTORY_ZOOM - 1) * k;
    const fx = w.x - cam;
    const fy = this.floorY(w) - w.def.height * 0.55;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    // a parte do cenário que aparece, [f - a/z, f + (tela - a)/z], tem de caber na tela original
    // o vencedor vai para um lado da tela; o letreiro fica do outro
    const tx = W / 2 + this.victorySide * W * 0.22;
    const ax = clamp(fx + (tx - fx) * k, W - z * (W - fx), z * fx);
    const ay = clamp(fy + (H * 0.5 - fy) * k, H - z * (H - fy), z * fy);
    return { k, z, fx, fy, ax, ay };
  }

  private applyZoom(
    ctx: CanvasRenderingContext2D,
    zoom: { z: number; fx: number; fy: number; ax: number; ay: number },
  ): void {
    ctx.translate(zoom.ax, zoom.ay);
    ctx.scale(zoom.z, zoom.z);
    ctx.translate(-zoom.fx, -zoom.fy);
  }

  /** Fundo da vitória: cenário ondulando, pintado na cor do vencedor, raios girando, chuvisco e bordas escuras. */
  private drawVictoryBackdrop(ctx: CanvasRenderingContext2D, zoom: { k: number; ax: number; ay: number }): void {
    const w = this.match.matchWinner;
    if (!w) return;
    const { k, ax, ay } = zoom;
    this.wobble(ctx, k);
    ctx.save();
    // pinta o cenário com a cor do especial do vencedor e escurece
    ctx.globalCompositeOperation = 'color';
    ctx.globalAlpha = VICTORY_TINT * k;
    ctx.fillStyle = w.def.special.color;
    ctx.fillRect(-20, -20, W + 40, H + 40);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(6, 4, 16, ${VICTORY_DARK * k})`;
    ctx.fillRect(-20, -20, W + 40, H + 40);

    const reach = Math.hypot(W, H);
    const glow = ctx.createRadialGradient(ax, ay, 0, ax, ay, reach * 0.6);
    glow.addColorStop(0, w.def.special.color);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(ax, ay);
    ctx.rotate(this.t * 0.004);
    ctx.globalAlpha = 0.35 * k;
    const half = Math.PI / VICTORY_RAYS / 2;
    for (let i = 0; i < VICTORY_RAYS; i++) {
      const a = (i / VICTORY_RAYS) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, reach, a - half, a + half);
      ctx.closePath();
      ctx.save();
      ctx.rotate(-this.t * 0.004);
      ctx.translate(-ax, -ay);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    // bordas escuras, puxando o olho para o vencedor
    ctx.save();
    const vignette = ctx.createRadialGradient(ax, ay, H * 0.35, ax, ay, reach * 0.65);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, `rgba(0,0,0,${0.6 * k})`);
    ctx.fillStyle = vignette;
    ctx.fillRect(-20, -20, W + 40, H + 40);
    ctx.restore();
    this.drawStatic(ctx, k);
  }

  /** O cenário já desenhado ondula de lado, faixa por faixa, como imagem de TV mal sintonizada. */
  private wobble(ctx: CanvasRenderingContext2D, k: number): void {
    const c = ctx.canvas;
    if (!this.wobbleBuf || this.wobbleBuf.width !== c.width || this.wobbleBuf.height !== c.height) {
      this.wobbleBuf = document.createElement('canvas');
      this.wobbleBuf.width = c.width;
      this.wobbleBuf.height = c.height;
    }
    const buf = this.wobbleBuf;
    const bctx = buf.getContext('2d');
    if (!bctx) return;
    bctx.clearRect(0, 0, buf.width, buf.height);
    bctx.drawImage(c, 0, 0);
    const px = c.width / W;
    const band = Math.max(1, Math.round(2 * px));
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (let y = 0; y < c.height; y += band) {
      const v = y / c.height;
      const dx =
        Math.sin(v * Math.PI * 5 + this.t * 0.1) * VICTORY_WOBBLE * px * k +
        Math.sin(v * Math.PI * 17 - this.t * 0.23) * VICTORY_WOBBLE * 0.35 * px * k;
      ctx.drawImage(buf, 0, y, c.width, band, Math.round(dx), y, c.width, band);
    }
    ctx.restore();
  }

  /** Chuvisco de TV por cima do fundo (renovado a cada 2 quadros), com linhas de varredura. */
  private drawStatic(ctx: CanvasRenderingContext2D, k: number): void {
    if (!this.staticBuf) {
      this.staticBuf = document.createElement('canvas');
      this.staticBuf.width = STATIC_W;
      this.staticBuf.height = STATIC_H;
    }
    const sctx = this.staticBuf.getContext('2d');
    if (!sctx) return;
    if (this.t % 2 === 0) {
      const img = sctx.createImageData(STATIC_W, STATIC_H);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() * 255;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      sctx.putImageData(img, 0, 0);
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = VICTORY_STATIC * k;
    ctx.globalCompositeOperation = 'overlay';
    ctx.drawImage(this.staticBuf, 0, 0, W, H);
    ctx.globalCompositeOperation = 'source-over';
    // linhas de varredura descendo devagar
    ctx.globalAlpha = 0.18 * k;
    ctx.fillStyle = '#000';
    const off = (this.t * 0.5) % 3;
    for (let y = off; y < H; y += 3) ctx.fillRect(0, y, W, 1);
    ctx.restore();
  }

  /** Em que ponto da animação o lutador está (o mesmo para o sprite e a sombra). */
  private poseTiming(f: Fighter): { t: number; progress: number } {
    return { t: f.t + f.side * 17, progress: f.state === 'jump' ? f.jumpProgress : f.attackProgress };
  }

  /** Imagens fantasma atrás do lutador, na cor do especial, cada vez mais fracas. */
  private drawGhosts(ctx: CanvasRenderingContext2D, f: Fighter, pixelArt: boolean): void {
    if (!this.hasGhosts(f)) return;
    const color = f.state === 'special' ? specialColor(f) : '#ffffff';
    const trail = this.trails[f.side];
    for (let k = GHOSTS; k >= 1; k--) {
      const g = trail[k * GHOST_STEP];
      if (!g) continue;
      drawFighterSprite(ctx, this.loaded(f), g.pose, g.x, g.y, g.facing, {
        t: g.t,
        progress: g.progress,
        pixelArt,
        alpha: 0.42 * (1 - (k - 1) / GHOSTS),
        filter: `brightness(1.4) drop-shadow(0 0 3px ${color})`,
      });
    }
  }

  private drawFighter(ctx: CanvasRenderingContext2D, f: Fighter, pixelArt: boolean): void {
    const fx = this.specialFx(f);
    // quem acabou de apanhar treme durante a pausa do impacto
    const jitter = this.match.hitstop > 0 && f.flash > 0 ? (this.t % 2 ? 2 : -2) : 0;
    // o gancho deixa o rastro atrás do corpo; o redemoinho passa na frente
    if (fx?.kind === 'rising') drawSpecialFx(ctx, this.loaded(f), fx, f.x, this.floorY(f), f.facing, pixelArt);
    drawFighterSprite(ctx, this.loaded(f), f.pose, f.x + jitter, this.floorY(f), this.shownFacing(f), {
      ...this.poseTiming(f),
      flash: f.flash > 0 && f.flash % 4 < 2,
      // o brilho atrás do corpo é só do tiro; o gancho e o giro já têm os seus efeitos
      glow: f.state === 'special' && f.specialKind === 'projectile' ? specialColor(f) : undefined,
      pixelArt,
    });
    if (fx?.kind === 'rush') drawSpecialFx(ctx, this.loaded(f), fx, f.x, this.floorY(f), f.facing, pixelArt);
  }

  /** No avanço girando, o sprite vira para um lado e para o outro: parece que está rodando. */
  private shownFacing(f: Fighter): 1 | -1 {
    if (!f.rushing || hasSpinFrames(this.loaded(f).sheet)) return f.facing;
    return Math.floor(f.t / 5) % 2 === 1 ? (-f.facing as 1 | -1) : f.facing;
  }

  /** O efeito do gancho (subindo e um pouco depois) ou do avanço girando (enquanto avança). */
  private specialFx(f: Fighter): SpecialFx | null {
    if (f.state !== 'special') return null;
    const base = { color: specialColor(f), height: f.def.height, air: f.y };
    if (f.specialKind === 'rising') {
      const t = f.t - f.def.rising.startup;
      if (t < 0) return null;
      // forte enquanto sobe, some na queda
      const alpha = f.vy > 0 ? 1 : Math.max(0, 1 + f.vy / 4);
      return { ...base, kind: 'rising', t, reach: f.def.rising.reach, alpha };
    }
    if (f.specialKind === 'rush' && f.rushing) {
      return { ...base, kind: 'rush', t: f.t - f.def.rush.startup, reach: f.def.rush.reach, alpha: 1 };
    }
    return null;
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

      // tremida de quem apanhou: retrato, barra, nome e rounds (a carga do especial fica parada)
      const shake = this.hudShake[i];
      ctx.save();
      if (shake > 0)
        ctx.translate(Math.round((Math.random() - 0.5) * 2 * shake), Math.round((Math.random() - 0.5) * shake));

      // retrato inclinado (o da direita olha para o centro)
      // a moldura começa PORTRAIT_POP mais abaixo e a cabeça sai por cima dela
      const panelH = PORTRAIT + 6 - PORTRAIT_POP;
      softShadow(ctx, () =>
        drawSlant(ctx, X(2, PORTRAIT_W + 8), 3 + PORTRAIT_POP, PORTRAIT_W + 8, panelH, {
          skew: sk(panelH * SLOPE),
          fill: 'rgba(0,0,0,0.65)',
        }),
      );
      drawSlantPortrait(ctx, def, X(6, PORTRAIT_W), 6, PORTRAIT_W, PORTRAIT, sk(PORTRAIT_SKEW), {
        mirror: !left,
        pixelArt,
        stroke: '#facc15',
        border: 1.5,
        popOut: PORTRAIT_POP,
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
      drawText(ctx, name, left ? tagX + tagW + 5 : tagX - 5, by + BAR_H + 7.5, {
        size: 7,
        align: left ? 'left' : 'right',
      });

      // rounds ganhos: losangos do lado do relógio
      for (let r = 0; r < m.roundsToWin; r++) {
        const cx = left ? BAR_X + BAR_W - 6 - r * 11 : W - BAR_X - BAR_W + 6 + r * 11;
        drawDiamond(ctx, cx, by + BAR_H + 7, 4, r < f.roundsWon);
      }

      ctx.restore();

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
    softShadow(
      ctx,
      () => {
        shield(0);
        ctx.fillStyle = PALETTE.wine;
        ctx.fill();
      },
      4,
    );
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
    softShadow(
      ctx,
      () => {
        slantPath(ctx, x - 5, y - 4, BAR_W + 10, BAR_H + 8, (skew * (BAR_H + 8)) / BAR_H);
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fill();
      },
      5,
    );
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
    const fill = (w: number) => (left ? [x + BAR_W - w, w + over] : [x - over, w + over]);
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
        const ax = x + ((((k * 10 + dir * this.t * 0.6) % (METER_W + 10)) + METER_W + 10) % (METER_W + 10)) - 5;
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
      drawText(ctx, 'HITS', left ? nx + digits : nx - digits, y + 3, {
        size: 8,
        color: '#fff',
        align: left ? 'left' : 'right',
      });
      if (c.hits >= MONSTER_COMBO)
        drawText(ctx, 'COMBO MONSTRO!', nx, y + 13, {
          size: 7,
          color: '#facc15',
          align: left ? 'left' : 'right',
          font: 'body',
        });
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
      if (this.slowmo > 0) return { text: '', kind: 'ko' };
      const text = m.roundEndReason === 'ko' ? 'K.O.' : 'TEMPO!';
      if (m.phaseT < WIN_POSE_FRAME) return { text, kind: 'ko' };
      // na pose de vitória: "PERFEITO!" se o vencedor não levou nenhum golpe; senão o K.O./TEMPO! continua
      const w = m.roundWinner;
      return { text: w && w.hp >= w.maxHp ? 'PERFEITO!' : text, kind: 'winner' };
    }
    if (m.phase === 'end' && m.matchWinner)
      return { text: `${m.matchWinner.def.name.toUpperCase()} VENCEU!`, kind: 'end' };
    return { text: '', kind: 'round' };
  }

  /** Últimos 3 segundos do relógio: o locutor conta "três, dois, um" (só com as gravações). */
  private countdown(): void {
    const m = this.match;
    const sec = m.phase === 'fight' ? m.secondsLeft : 0;
    if (sec === this.counted) return;
    this.counted = sec;
    const clip = sec >= 1 && sec <= 3 ? this.game.content.announcer[`contagem-${sec}`] : undefined;
    if (clip) announce({ clip });
  }

  /** "Eita!" ou "Oloko!" (sorteado entre as gravações que existirem). */
  private monsterShout(): void {
    const clips = this.game.content.announcer;
    const options = MONSTER_SHOUTS.map(k => clips[k]).filter(c => c !== undefined);
    const clip = options[Math.floor(Math.random() * options.length)];
    if (clip) announce({ clip });
  }

  /** O locutor fala cada letreiro novo, no momento em que ele aparece. */
  private speak(): void {
    const { text, kind } = this.announcement();
    // o K.O. e a pose de vitória mostram o mesmo texto: o que muda é a fala
    const key = `${kind}:${text}`;
    if (key === this.spoken) return;
    this.spoken = key;
    // letreiro sumiu (luta rolando, câmera lenta do K.O.): não há nada para falar
    if (!text) return;
    const m = this.match;
    const clips = this.game.content.announcer;
    const calls: Call[] = [];
    switch (kind) {
      case 'round': {
        // round final: os dois estão a uma vitória de levar a luta
        const final = m.fighters.every(f => f.roundsWon === m.roundsToWin - 1);
        calls.push(roundCall(m.round, final, clips));
        break;
      }
      case 'fight':
        calls.push({ clip: clips.lutem });
        break;
      case 'ko':
        calls.push(m.roundEndReason === 'ko' ? { clip: clips.nocaute, big: true } : { clip: clips.tempo });
        break;
      case 'winner': {
        const w = m.roundWinner;
        if (!w) {
          calls.push({ clip: clips.empate });
          break;
        }
        // venceu sem levar nenhum golpe
        if (w.hp >= w.maxHp) {
          boom();
          calls.push({ clip: clips.perfeito });
        }
        break;
      }
      case 'end': {
        // fim da luta: "Fulano venceu!" gravado
        const clip = m.matchWinner ? clips[`venceu-${this.loaded(m.matchWinner).id}`] : undefined;
        if (clip) calls.push({ clip });
        break;
      }
    }
    if (calls.length) announce(...calls);
  }

  /** Conta há quantos quadros o letreiro atual está na tela (uma vez por quadro). */
  private tickAnnouncer(): void {
    const { text } = this.announcement();
    if (text !== this.announced) {
      this.announced = text;
      this.announcedT = 0;
    }
    this.announcedT++;
  }

  /** Letreiro do meio da tela, atrás dos lutadores. */
  private drawAnnouncer(ctx: CanvasRenderingContext2D): void {
    const { text, kind: shown } = this.announcement();
    const m = this.match;
    if (!text) return;
    // na pose de vitória sem "PERFEITO!", o letreiro continua sendo o do K.O.
    const kind = shown === 'winner' && text !== 'PERFEITO!' ? 'ko' : shown;
    const at = this.announcedT;
    const reveal = Math.min(1, at / 6);
    const cy = kind === 'end' ? H / 2 - 16 : H / 2 - 12;
    // fim da luta: o letreiro vai para a metade da tela oposta à do vencedor, para não ficar atrás dele
    const cx = kind === 'end' ? W / 2 - this.victorySide * W * 0.24 : W / 2;
    const room = kind === 'end' ? W / 2 - 24 : W - 40;

    const lineColor = kind === 'ko' ? '#ef4444' : '#facc15';
    if (kind === 'end') drawBand(ctx, H / 2, 92, { color: lineColor, alpha: 0.8, reveal });
    else drawBand(ctx, cy, kind === 'round' ? 34 : 50, { color: lineColor, reveal });

    if (kind === 'end' && m.matchWinner) {
      const quote = `"${m.matchWinner.def.quotes.win}"`;
      const quoteSize = Math.min(8, (8 * room) / textWidth(ctx, quote, 8, 'body'));
      drawText(ctx, quote, cx, H / 2 + 12, { size: quoteSize, font: 'body' });
      const prompt = 'SOCO PARA CONTINUAR';
      const promptSize = Math.min(7, (7 * room) / textWidth(ctx, prompt, 7));
      if (m.phaseT > 40 && Math.floor(m.phaseT / 24) % 2 === 0)
        drawText(ctx, prompt, cx, H / 2 + 30, { size: promptSize, color: '#facc15' });
    }

    // entra grande e encolhe, como nos fliperamas
    const pop = Math.max(0, 1 - at / 8);
    const scale = 1 + pop * 0.9;
    const base = kind === 'fight' || kind === 'winner' ? 30 : kind === 'ko' ? 36 : kind === 'round' ? 18 : 16;
    const size = Math.min(base, room / text.length);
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
    ctx.translate(cx + jitter, cy + jitter);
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

/**
 * Cópia desfocada de um canvas (raio em pixels do canvas). Usa o filtro do canvas;
 * sem ele (navegadores antigos), encolhe e amplia de novo, que dá um desfoque parecido.
 */
function blurred(src: HTMLCanvasElement, radius: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = src.width;
  out.height = src.height;
  const g = out.getContext('2d')!;
  // fundo escuro: a borda desfocada escurece em vez de ficar transparente
  g.fillStyle = '#000';
  g.fillRect(0, 0, out.width, out.height);
  // Safari só tem o filtro no canvas a partir da versão 18
  if (typeof (g as { filter?: unknown }).filter === 'string') {
    g.filter = `blur(${radius}px)`;
    g.drawImage(src, 0, 0);
    g.filter = 'none';
    return out;
  }
  const k = Math.max(1, radius * 1.5);
  const small = document.createElement('canvas');
  small.width = Math.max(1, Math.round(src.width / k));
  small.height = Math.max(1, Math.round(src.height / k));
  const sg = small.getContext('2d')!;
  sg.imageSmoothingEnabled = true;
  sg.drawImage(src, 0, 0, small.width, small.height);
  g.imageSmoothingEnabled = true;
  g.drawImage(small, 0, 0, out.width, out.height);
  return out;
}

/** A cor do especial que o lutador está fazendo (o tiro, o gancho ou o avanço girando). */
function specialColor(f: Fighter): string {
  if (f.specialKind === 'rising') return f.def.rising.color;
  if (f.specialKind === 'rush') return f.def.rush.color;
  return f.def.special.color;
}
