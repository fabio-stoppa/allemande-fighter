import type { Content, LoadedFighter, LoadedStage } from '../content/loader.ts';
import type { Input } from '../engine/input.ts';
import type { MatchSetup } from '../core/setup.ts';

/** cpu: 1 player against the CPU; versus: 2 players; training: 1 player against a CPU that stands still or fires its specials */
export type Mode = 'cpu' | 'versus' | 'training';
export type TitleItem = 'play' | 'training' | 'options' | 'credits';

export interface Scene {
  update(): void;
  draw(ctx: CanvasRenderingContext2D): void;
}

/** What the screens can use. Implemented in main.ts (avoids circular imports). */
export interface Game {
  readonly input: Input;
  readonly content: Content;
  readonly touch: boolean;
  mode: Mode;
  /** Returns to the opening, already done (emblem, controls and the JOGAR / TREINO / OPÇÕES / CRÉDITOS menu). focus: the item already selected in the menu */
  goTitle(o?: { focus?: TitleItem }): void;
  /** Options screen: TV filter and volumes. */
  goOptions(): void;
  /** Credits screen: the names rolling up. */
  goCredits(): void;
  /** Unskippable notice that this browser isn't Chromium-based; moves on to the FABCOM intro by itself. */
  goBrowserNotice(): void;
  goSplash(): void;
  /** Plays the screen transition and runs `change` while the screen is covered (a change inside one screen). */
  transition(change: () => void): void;
  goIntro(): void;
  /**
   * newGame: starts as 1 player against the CPU (player 2 joins by pressing START), or in training
   * with `training` (alone: nobody joins)
   */
  goSelect(o?: { newGame?: boolean; training?: boolean }): void;
  /** setup: rounds and CPU level picked after the stage (DEFAULT_SETUP when left out) */
  goFight(fighters: [LoadedFighter, LoadedFighter], stage: LoadedStage, setup?: MatchSetup): void;
}
