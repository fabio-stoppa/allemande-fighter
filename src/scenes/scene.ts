import type { Content, LoadedFighter, LoadedStage } from '../content/loader.ts';
import type { Input } from '../engine/input.ts';

export type Mode = 'cpu' | 'versus';
export type TitleItem = 'play' | 'options';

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
  /** Returns to the opening, already done (emblem, controls and the JOGAR / OPÇÕES menu). focus: the item already selected in the menu */
  goTitle(o?: { focus?: TitleItem }): void;
  /** Options screen: TV filter and volumes. */
  goOptions(): void;
  goSplash(): void;
  /** Plays the screen transition and runs `change` while the screen is covered (a change inside one screen). */
  transition(change: () => void): void;
  goIntro(): void;
  /** newGame: starts as 1 player against the CPU (player 2 joins by pressing START) */
  goSelect(o?: { newGame?: boolean }): void;
  goFight(fighters: [LoadedFighter, LoadedFighter], stage: LoadedStage): void;
}
