// CRÉDITOS screen (opened from the title screen): the names roll up over the school's video.
// The sections from game.json ("credits") come first, then the teachers and the stages, read from the content.
// ↓ speeds the roll up, ↑ rolls it back; punch, kick or START goes back to the title.
import { H, W } from '../core/config.ts';
import { KICKS, PUNCHES } from '../core/types.ts';
import { drawText } from '../engine/render.ts';
import { cancelHit } from '../engine/sfx.ts';
import { PALETTE } from '../engine/logo.ts';
import { drawMenuTitle, drawMenuVideo, drawRichText, drawShakenScene } from '../engine/ui.ts';
import type { Game, Scene } from './scene.ts';

/** One line of the roll: a section heading, a name, or a blank gap. */
interface Line {
  text: string;
  kind: 'heading' | 'name' | 'gap';
}

/** the roll shows between these rows (under the title, over the help line), fading in and out at the edges */
const TOP = 44;
const BOTTOM = H - 34;
const FADE = 18;
const LINE_H: Record<Line['kind'], number> = { heading: 14, name: 13, gap: 16 };
/** pixels per frame: on its own, and while holding ↓ (or ↑, backwards) */
const SPEED = 0.4;
const FAST = 2.4;

/** The roll's lines: the game.json sections, the teachers, the stages and a closing line. */
function creditLines(game: Game): Line[] {
  const { game: info, fighters, stages } = game.content;
  const sections = [
    ...info.credits,
    { title: 'PROFESSORES', names: fighters.map(f => f.name) },
    { title: 'ARENAS', names: stages.map(s => s.name) },
  ];
  const lines: Line[] = [];
  for (const s of sections) {
    if (!s.names.length) continue;
    lines.push({ text: s.title.toUpperCase(), kind: 'heading' });
    for (const name of s.names) lines.push({ text: name, kind: 'name' });
    lines.push({ text: '', kind: 'gap' });
  }
  lines.push({ text: 'OBRIGADO POR JOGAR!', kind: 'heading' });
  return lines;
}

export class CreditsScene implements Scene {
  private readonly game: Game;
  private readonly lines: Line[];
  /** total height of the roll */
  private readonly length: number;
  private t = 0;
  /** how far the roll has moved up: it starts just under the bottom edge */
  private scroll = 0;

  constructor(game: Game) {
    this.game = game;
    this.lines = creditLines(game);
    this.length = this.lines.reduce((sum, l) => sum + LINE_H[l.kind], 0);
  }

  update(): void {
    this.t++;
    const input = this.game.input;
    if (input.anyPressed(...PUNCHES, ...KICKS, 'start')) {
      cancelHit();
      this.game.goTitle({ focus: 'credits' });
      return;
    }
    const holding = (b: 'up' | 'down') => input.players.some(p => p.held[b]);
    const speed = holding('down') ? FAST : holding('up') ? -FAST : SPEED;
    // once the last line has left the top, the roll starts again from the bottom
    const span = this.length + (BOTTOM - TOP);
    this.scroll = (((this.scroll + speed) % span) + span) % span;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#07040a';
    ctx.fillRect(0, 0, W, H);
    drawMenuVideo(ctx, this.game.content.menuVideo, { veil: 0.7, t: this.t });
    drawShakenScene(ctx, this.t, 0, g => this.drawUI(g));
  }

  private drawUI(ctx: CanvasRenderingContext2D): void {
    drawMenuTitle(ctx, 'CRÉDITOS', 24);
    let y = BOTTOM - this.scroll;
    for (const line of this.lines) {
      const h = LINE_H[line.kind];
      const mid = y + h / 2;
      y += h;
      if (line.kind === 'gap' || mid < TOP - 4 || mid > BOTTOM + 4) continue;
      const alpha = Math.max(0, Math.min(1, (mid - TOP) / FADE, (BOTTOM - mid) / FADE));
      if (alpha <= 0) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      if (line.kind === 'heading') drawText(ctx, line.text, W / 2, mid, { size: 7, color: '#facc15', shadow: false });
      else drawText(ctx, line.text, W / 2, mid, { size: 8, font: 'body', color: PALETTE.cream, shadow: false });
      ctx.restore();
    }
    drawRichText(ctx, '↑ ↓ rola · {P} ou {K} volta', W / 2, H - 14, { size: 6, color: '#71717a', shadow: false });
  }
}
