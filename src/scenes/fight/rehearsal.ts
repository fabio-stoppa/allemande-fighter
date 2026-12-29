// While the round is announced, every kind of move is played once out of sight: the first time a pose, a
// shadow, a spark color or an effect is drawn costs the most (the browser prepares its images and code),
// and in the middle of a fight that first time was a visible hitch (30-50 ms at 4K).
import { FLOOR, H } from '../../core/config.ts';
import { Controls } from '../../core/controls.ts';
import type { Fighter } from '../../core/fighter.ts';
import { INTRO_FRAMES, Match } from '../../core/match.ts';
import type { LoadedFighter } from '../../content/loader.ts';
import { Effects } from '../../engine/fx.ts';
import { drawFighterShadow, drawFighterSprite, drawProjectile, drawSpecialFx } from '../../engine/render.ts';
import { view } from '../../engine/view.ts';
import { specialColor, specialFx } from './specials.ts';

/** The hidden canvas, in game pixels: wide enough for the two fighters and a shot between them. */
const STAGE_W = 320;
/** half the distance between them: close enough for the blows to land */
const NEAR = 24;
/** one drawing every this many frames, so the intro itself stays smooth */
const EVERY = 2;

/** A move to play: how it starts, and at which of its frames it's drawn. */
interface Move {
  start: (f: Fighter, m: Match) => void;
  at: number[];
}
const MOVES: Move[] = [
  { start: (f, m) => f.startAttack('mp', m), at: [3, 9] },
  { start: (f, m) => f.startAttack('hp', m), at: [4, 13] },
  { start: (f, m) => f.startAttack('hk', m), at: [4, 13] },
  { start: (f, m) => f.startSpecial(1, m), at: [6, 18, 26] },
  { start: (f, m) => f.startRising(1, m), at: [6, 16, 30] },
  { start: (f, m) => f.startRush(1, m), at: [10, 18, 26] },
];

export class Rehearsal {
  private readonly defs: readonly [LoadedFighter, LoadedFighter];
  private readonly colors: string[];
  private readonly pixelArt: boolean;
  private readonly match: Match;
  private readonly fx = new Effects();
  private readonly ctx: CanvasRenderingContext2D;
  private readonly todo: { side: 0 | 1; move: Move }[];
  private wait = 0;
  /** what's being played, and how many of its frames went by */
  private now: { side: 0 | 1; move: Move; t: number; drawn: number } | null = null;

  /** `colors`: the hit sparks'. */
  constructor(defs: readonly [LoadedFighter, LoadedFighter], colors: string[], pixelArt: boolean) {
    this.defs = defs;
    this.colors = colors;
    this.pixelArt = pixelArt;
    // a match of its own, with nobody at the controls
    this.match = new Match([defs[0], defs[1]], [new Controls(), new Controls()], { width: STAGE_W, screen: STAGE_W });
    for (let i = 0; i < INTRO_FRAMES; i++) this.match.step();
    const c = document.createElement('canvas');
    c.width = Math.round(STAGE_W * view.scale);
    c.height = Math.round(H * view.scale);
    this.ctx = c.getContext('2d')!;
    this.todo = MOVES.flatMap(move => [
      { side: 0 as const, move },
      { side: 1 as const, move },
    ]);
  }

  /** Plays on up to the next drawing; false once there's nothing left. `screen`: the canvas on the page. */
  step(screen: CanvasRenderingContext2D): boolean {
    if (this.wait++ % EVERY) return true;
    if (!this.now) {
      const next = this.todo.shift();
      if (!next) return false;
      this.now = { ...next, t: 0, drawn: 0 };
      this.begin(next.side, next.move);
    }
    const now = this.now;
    for (; now.t < now.move.at[now.drawn]; now.t++) {
      this.match.step();
      this.fx.update();
    }
    this.draw(now.side, now.drawn);
    if (++now.drawn === now.move.at.length) this.now = null;
    // one pixel of it on the page's canvas, under the stage: without that, the browser may never really draw it
    screen.drawImage(this.ctx.canvas, 0, 0, 1, 1, 0, 0, 0.1, 0.1);
    return true;
  }

  private begin(side: 0 | 1, move: Move): void {
    const m = this.match;
    m.projectiles.length = 0;
    m.fighters.forEach((f, i) => {
      f.hp = f.maxHp;
      f.reset(STAGE_W / 2 + (i ? NEAR : -NEAR));
      f.facing = i ? -1 : 1;
      f.cooldown = 0;
      f.cooldowns = { rising: 0, rush: 0 };
    });
    move.start(m.fighters[side], m);
  }

  /** The two fighters with everything that can come with a move: ghosts, flash, glow, sparks. */
  private draw(side: 0 | 1, nth: number): void {
    const { ctx, fx, match } = this;
    const by = match.fighters[side];
    const dir = side ? -1 : 1;
    const x = STAGE_W / 2;
    const y = FLOOR - by.def.height * 0.6;
    const color = specialColor(by);
    if (nth === 0) {
      fx.clear();
      fx.flare(x, y, this.colors[0], 48);
      fx.hitSpark(x, y, 76, dir, true);
      fx.hitSpark(x, y, 60, dir);
      fx.sparks(x, y, [...this.colors, color, '#ffffff'], 16, 3, dir);
      fx.embers(x, y, color, 4);
      fx.focusLines(x, y, '#ffffff', 8);
    } else {
      fx.guardSpark(x, y, 60, dir);
      fx.slash(x, y, color, 116, dir);
      fx.burst(x, y, color, 115, dir, false, by.def.vfx);
      fx.impact('charge', x, y, 60, 0, 12, color, by.def.vfx);
    }
    ctx.setTransform(view.scale, 0, 0, view.scale, 0, 0);
    ctx.clearRect(0, 0, STAGE_W, H);
    match.fighters.forEach((f, i) => {
      const def = this.defs[i];
      const floorY = FLOOR - f.y;
      const special = specialFx(f, def.spin);
      const time = f.animTime;
      const look = { ...time, pixelArt: this.pixelArt };
      drawFighterShadow(ctx, def, f.pose, f.x, FLOOR, f.facing, { ...time, air: f.y });
      if (special) {
        drawSpecialFx(ctx, special, f.x, floorY, f.facing, 'back');
        const color = specialColor(f);
        drawFighterSprite(ctx, def, f.pose, f.x, floorY, f.facing, {
          ...look,
          tint: color,
          brightness: 1.4,
          halo: color,
        });
      }
      const glow = f.state === 'special' && f.specialKind === 'projectile' ? specialColor(f) : undefined;
      drawFighterSprite(ctx, def, f.pose, f.x, floorY, f.facing, { ...look, glow });
      if (f.state === 'hit' || f.state === 'knockdown')
        drawFighterSprite(ctx, def, f.pose, f.x, floorY, f.facing, { ...look, flash: true });
      if (special?.kind === 'rush') drawSpecialFx(ctx, special, f.x, floorY, f.facing, 'front');
    });
    for (const p of match.projectiles) drawProjectile(ctx, p, this.defs[p.owner.side], FLOOR - p.y);
    fx.draw(ctx);
  }
}
