// Teclado, controle (gamepad) e botões de toque, unificados por jogador.
import { Controls } from '../core/controls.ts';
import { ATTACKS, type Button, type ButtonState } from '../core/types.ts';
import { unlockAudio } from './audio.ts';

const BUTTONS: Button[] = ['left', 'right', 'up', 'down', ...ATTACKS, 'special', 'start'];

// Seis botões em duas fileiras, socos em cima e chutes embaixo (fraco, médio, forte da esquerda para a direita).
// Sem tecla de especial: no teclado e no controle ele sai com ↓ ↘ → + soco.
export const KEYS: [Record<Button, string[]>, Record<Button, string[]>] = [
  { // Jogador 1: WASD + R T Y / F G H
    left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'],
    lp: ['KeyR'], mp: ['KeyT'], hp: ['KeyY'],
    lk: ['KeyF'], mk: ['KeyG'], hk: ['KeyH'],
    special: [], start: ['Enter', 'Space'],
  },
  { // Jogador 2: setas + teclado numérico 4 5 6 / 1 2 3 (ou I O P / K L Ç)
    left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
    lp: ['Numpad4', 'KeyI'], mp: ['Numpad5', 'KeyO'], hp: ['Numpad6', 'KeyP'],
    lk: ['Numpad1', 'KeyK'], mk: ['Numpad2', 'KeyL'], hk: ['Numpad3', 'Semicolon'],
    special: [], start: ['NumpadEnter', 'Backspace'],
  },
];

export class Input {
  readonly players: [Controls, Controls] = [new Controls(), new Controls()];
  private keys = new Set<string>();
  /** teclas apertadas desde o último quadro (um toque rápido não se perde) */
  private tapped = new Set<string>();
  /** as teclas apertadas neste quadro (para teclas que não são botões, como o Esc) */
  private justTapped = new Set<string>();
  private touch: ButtonState = {};
  private touchTapped: ButtonState = {};

  constructor() {
    addEventListener('keydown', e => {
      unlockAudio();
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      this.keys.add(e.code);
      this.tapped.add(e.code);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this.touch = {};
    });
    addEventListener('pointerdown', unlockAudio);
  }

  bindTouch(root: HTMLElement): void {
    root.querySelectorAll<HTMLElement>('[data-btn]').forEach(el => {
      const button = el.dataset.btn as Button;
      const set = (value: boolean) => (e: Event) => {
        e.preventDefault();
        this.touch[button] = value;
        if (value) this.touchTapped[button] = true;
      };
      el.addEventListener('pointerdown', set(true));
      el.addEventListener('pointerup', set(false));
      el.addEventListener('pointercancel', set(false));
      el.addEventListener('pointerleave', set(false));
      el.addEventListener('contextmenu', e => e.preventDefault());
    });
  }

  /** Lê tudo uma vez por quadro. */
  update(): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    this.players.forEach((player, i) => {
      const s: ButtonState = {};
      for (const b of BUTTONS) s[b] = KEYS[i][b].some(code => this.keys.has(code) || this.tapped.has(code));
      if (i === 0) for (const b of BUTTONS) s[b] = s[b] || !!this.touch[b] || !!this.touchTapped[b];
      const gp = pads[i];
      if (gp) {
        const btn = (n: number) => !!gp.buttons[n]?.pressed;
        s.left ||= gp.axes[0] < -0.5 || btn(14);
        s.right ||= gp.axes[0] > 0.5 || btn(15);
        s.up ||= gp.axes[1] < -0.5 || btn(12);
        s.down ||= gp.axes[1] > 0.5 || btn(13);
        // layout padrão de controle: X Y RB = socos, A B RT = chutes
        s.lp ||= btn(2);
        s.mp ||= btn(3);
        s.hp ||= btn(5);
        s.lk ||= btn(0);
        s.mk ||= btn(1);
        s.hk ||= btn(7) || (gp.buttons[7]?.value ?? 0) > 0.5;
        s.start ||= btn(9);
      }
      player.set(s);
    });
    this.justTapped = new Set(this.tapped);
    this.tapped.clear();
    this.touchTapped = {};
  }

  /** A tecla (código, ex.: 'Escape') foi apertada neste quadro. */
  keyPressed(code: string): boolean {
    return this.justTapped.has(code);
  }

  anyPressed(...buttons: Button[]): boolean {
    return this.players.some(p => buttons.some(b => p.pressed(b)));
  }
}
