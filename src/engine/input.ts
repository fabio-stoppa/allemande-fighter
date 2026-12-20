// Teclado, controle (gamepad) e botões de toque, unificados por jogador.
import { Controls, stickDirections } from '../core/controls.ts';
import { ATTACKS, type Button, type ButtonState } from '../core/types.ts';
import { unlockAudio } from './audio.ts';

const BUTTONS: Button[] = ['left', 'right', 'up', 'down', ...ATTACKS, 'special', 'start'];

// Seis botões em duas fileiras, socos em cima e chutes embaixo (fraco, médio, forte da esquerda para a direita).
// Sem tecla de especial no teclado: ele sai com ↓ ↘ → + soco (no controle, o LT solta direto).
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

/** Botões do layout padrão (navigator.getGamepads, mapping 'standard'). */
const PAD = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, up: 12, down: 13, left: 14, right: 15 } as const;

/** Na luta: X Y RB = socos, A B RT = chutes, LB = agarrão (soco + chute fracos), LT = especial. */
const FIGHT_PAD: [number, Button[]][] = [
  [PAD.x, ['lp']], [PAD.y, ['mp']], [PAD.rb, ['hp']],
  [PAD.a, ['lk']], [PAD.b, ['mk']], [PAD.rt, ['hk']],
  [PAD.lb, ['lp', 'lk']], [PAD.lt, ['special']], [PAD.start, ['start']],
];
/** Nos menus as telas confirmam com soco e voltam com chute: no controle, A confirma e B (ou BACK) volta. */
const MENU_PAD: [number, Button[]][] = [
  [PAD.a, ['lp']], [PAD.x, ['lp']], [PAD.b, ['lk']], [PAD.back, ['lk']], [PAD.start, ['start']],
];
interface Rumble { duration: number; strongMagnitude: number; weakMagnitude: number }
type Haptics = { playEffect?: (type: 'dual-rumble', params: Rumble) => Promise<unknown> };

export class Input {
  readonly players: [Controls, Controls] = [new Controls(), new Controls()];
  /**
   * Menu (A confirma, B volta) ou luta (layout de seis botões). main.ts troca a cada quadro.
   * Botões do controle que estavam apertados na troca ficam ignorados até soltar,
   * para o A que escolheu o lutador não sair como chute.
   */
  menu = true;
  /** aviso de controle ligado/desligado (main.ts desenha; life em quadros) */
  notice: { text: string; life: number } | null = null;
  private keys = new Set<string>();
  /** teclas apertadas desde o último quadro (um toque rápido não se perde) */
  private tapped = new Set<string>();
  /** as teclas apertadas neste quadro (para teclas que não são botões, como o Esc) */
  private justTapped = new Set<string>();
  private touch: ButtonState = {};
  private touchTapped: ButtonState = {};
  /** índice (em getGamepads) do controle de cada jogador: na ordem em que foram ligados */
  private pads: number[] = [];
  private padMenu = new Map<number, boolean>();
  /** botões ignorados até soltar, por controle */
  private latched = new Map<number, Set<number>>();
  /** o que cada controle apertava no quadro anterior, e se apertou algo novo neste */
  private padPrev: [ButtonState, ButtonState] = [{}, {}];
  private padTapped = [false, false];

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
    addEventListener('gamepadconnected', e => {
      const { index } = (e as GamepadEvent).gamepad;
      if (!this.pads.includes(index)) this.pads.push(index);
      // o botão que acordou o controle não vale como aperto
      this.padMenu.delete(index);
      this.say(`CONTROLE ${this.pads.indexOf(index) + 1}P CONECTADO`);
    });
    addEventListener('gamepaddisconnected', e => {
      const { index } = (e as GamepadEvent).gamepad;
      const slot = this.pads.indexOf(index);
      if (slot < 0) return;
      this.pads.splice(slot, 1);
      this.padMenu.delete(index);
      this.latched.delete(index);
      this.say(`CONTROLE ${slot + 1}P DESCONECTADO`);
    });
  }

  private say(text: string): void {
    this.notice = { text, life: 150 };
  }

  /** Quantos controles estão ligados. */
  get padCount(): number {
    return this.pads.length;
  }

  /** O jogador (0 = 1P, 1 = 2P) tem um controle? */
  hasPad(player: number): boolean {
    return this.pads[player] !== undefined;
  }

  /** Vibra o controle do jogador (se ele tiver um e o navegador deixar). strength de 0 a 1. */
  rumble(player: number, strength: number, ms: number): void {
    const index = this.pads[player];
    if (index === undefined) return;
    const gp = navigator.getGamepads?.()[index];
    const haptics = (gp as (Gamepad & { vibrationActuator?: Haptics }) | null)?.vibrationActuator;
    const k = Math.min(1, Math.max(0, strength));
    haptics?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: k, weakMagnitude: Math.min(1, k * 1.3) })?.catch(() => {});
  }

  /**
   * Vibração leve de menu, só no controle de quem acabou de apertar algo
   * (a roleta de cenário e a escolha da CPU fazem bipe sozinhas e não vibram).
   */
  menuRumble(kind: 'move' | 'confirm'): void {
    this.padTapped.forEach((tapped, i) => {
      if (!tapped) return;
      if (kind === 'move') this.rumble(i, 0.2, 40);
      else this.rumble(i, 0.45, 90);
    });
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

  /** Os botões que o controle do jogador aperta agora. */
  private readPad(player: number, pads: readonly (Gamepad | null)[]): ButtonState {
    const index = this.pads[player];
    const gp = index === undefined ? null : pads[index];
    if (!gp?.connected) return {};
    const down = (n: number) => !!gp.buttons[n]?.pressed || (gp.buttons[n]?.value ?? 0) > 0.5;
    let latched = this.latched.get(index) ?? new Set<number>();
    if (this.padMenu.get(index) !== this.menu) {
      // trocou de menu para luta (ou o contrário): o que está apertado espera soltar
      latched = new Set(gp.buttons.flatMap((_, n) => (down(n) ? [n] : [])));
      this.padMenu.set(index, this.menu);
    }
    for (const n of latched) if (!down(n)) latched.delete(n);
    this.latched.set(index, latched);
    const live = (n: number) => down(n) && !latched.has(n);

    const s = stickDirections(gp.axes[0] ?? 0, gp.axes[1] ?? 0);
    s.left ||= down(PAD.left);
    s.right ||= down(PAD.right);
    s.up ||= down(PAD.up);
    s.down ||= down(PAD.down);
    for (const [n, buttons] of this.menu ? MENU_PAD : FIGHT_PAD) if (live(n)) for (const b of buttons) s[b] = true;
    return s;
  }

  /** Lê tudo uma vez por quadro. */
  update(): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    // controles que já estavam ligados antes da página abrir (alguns navegadores não avisam)
    for (const gp of pads) if (gp?.connected && !this.pads.includes(gp.index)) this.pads.push(gp.index);
    if (this.notice && --this.notice.life <= 0) this.notice = null;
    this.players.forEach((player, i) => {
      const pad = this.readPad(i, pads);
      this.padTapped[i] = BUTTONS.some(b => pad[b] && !this.padPrev[i][b]);
      this.padPrev[i] = pad;
      const s: ButtonState = { ...pad };
      for (const b of BUTTONS) s[b] ||= KEYS[i][b].some(code => this.keys.has(code) || this.tapped.has(code));
      if (i === 0) for (const b of BUTTONS) s[b] ||= !!this.touch[b] || !!this.touchTapped[b];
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
