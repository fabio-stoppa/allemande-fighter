import type { Content, LoadedFighter, LoadedStage } from '../content/loader.ts';
import type { Input } from '../engine/input.ts';

export type Mode = 'cpu' | 'versus';
export type TitleItem = 'play' | 'options';

export interface Scene {
  update(): void;
  draw(ctx: CanvasRenderingContext2D): void;
}

/** O que as telas podem usar. Implementado em main.ts (evita imports circulares). */
export interface Game {
  readonly input: Input;
  readonly content: Content;
  readonly touch: boolean;
  mode: Mode;
  /** Volta para a abertura já pronta (emblema, controles e o menu JOGAR / OPÇÕES). focus: o item já escolhido no menu */
  goTitle(o?: { focus?: TitleItem }): void;
  /** Tela de opções: filtro de TV e volumes. */
  goOptions(): void;
  goSplash(): void;
  goIntro(): void;
  /** newGame: começa como 1 jogador contra a CPU (o 2º jogador entra apertando START) */
  goSelect(o?: { newGame?: boolean }): void;
  goFight(fighters: [LoadedFighter, LoadedFighter], stage: LoadedStage): void;
}
