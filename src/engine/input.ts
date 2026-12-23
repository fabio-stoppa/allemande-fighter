// Keyboard, gamepad and touch buttons, unified per player.
import { Controls, padFamily, stickDirections, type PadFamily } from '../core/controls.ts';
import { ATTACKS, type Button, type ButtonState } from '../core/types.ts';
import { unlockAudio } from './audio.ts';

const BUTTONS: Button[] = ['left', 'right', 'up', 'down', ...ATTACKS, 'special', 'start'];

// Hitbox-style: the left hand moves on A S D with Space to jump, the right hand has six buttons in two
// rows, punches on top and kicks below (light, medium, heavy from left to right), plus one special key
// (the motion ↓ ↘ → + punch still works too; on the gamepad, LT is the special).
export const KEYS: [Record<Button, string[]>, Record<Button, string[]>] = [
  {
    // Player 1: A S D + Space (W also jumps) · U I O / J K L · P special
    left: ['KeyA'],
    right: ['KeyD'],
    up: ['Space', 'KeyW'],
    down: ['KeyS'],
    lp: ['KeyU'],
    mp: ['KeyI'],
    hp: ['KeyO'],
    lk: ['KeyJ'],
    mk: ['KeyK'],
    hk: ['KeyL'],
    special: ['KeyP'],
    start: ['Enter'],
  },
  {
    // Player 2: arrows · numpad 4 5 6 / 1 2 3 · numpad 0 special
    left: ['ArrowLeft'],
    right: ['ArrowRight'],
    up: ['ArrowUp'],
    down: ['ArrowDown'],
    lp: ['Numpad4'],
    mp: ['Numpad5'],
    hp: ['Numpad6'],
    lk: ['Numpad1'],
    mk: ['Numpad2'],
    hk: ['Numpad3'],
    special: ['Numpad0'],
    start: ['NumpadEnter', 'Backspace'],
  },
];

/**
 * In menus Space confirms, like Enter (it's player 1's jump in the fight, where moving up a menu
 * with it would only get in the way).
 */
const MENU_KEYS: Partial<Record<string, Button>> = { Space: 'start' };

/** Buttons of the standard layout (navigator.getGamepads, mapping 'standard'). */
const PAD = {
  a: 0,
  b: 1,
  x: 2,
  y: 3,
  lb: 4,
  rb: 5,
  lt: 6,
  rt: 7,
  back: 8,
  start: 9,
  rs: 11,
  up: 12,
  down: 13,
  left: 14,
  right: 15,
} as const;

/** In the fight: X Y RB = punches, A B RT = kicks, LB = throw (light punch + kick), LT = special. */
const FIGHT_PAD: [number, Button[]][] = [
  [PAD.x, ['lp']],
  [PAD.y, ['mp']],
  [PAD.rb, ['hp']],
  [PAD.a, ['lk']],
  [PAD.b, ['mk']],
  [PAD.rt, ['hk']],
  [PAD.lb, ['lp', 'lk']],
  [PAD.lt, ['special']],
  [PAD.start, ['start']],
];
/** In menus the screens confirm with punch and go back with kick: on the gamepad, A confirms and B (or BACK) goes back. */
const MENU_PAD: [number, Button[]][] = [
  [PAD.a, ['lp']],
  [PAD.x, ['lp']],
  [PAD.b, ['lk']],
  [PAD.back, ['lk']],
  [PAD.start, ['start']],
];

/** Console shortcuts: hold the right stick down (R3) and press a face button. */
export type Shortcut = 'fps' | 'crt' | 'fullscreen';
const SHORTCUT_PAD: [number, Shortcut][] = [
  [PAD.y, 'fps'],
  [PAD.x, 'crt'],
  [PAD.a, 'fullscreen'],
];
/** face buttons with R3 held belong to the shortcuts, never to the game */
const FACE: readonly number[] = [PAD.a, PAD.b, PAD.x, PAD.y];

export class Input {
  readonly players: [Controls, Controls] = [new Controls(), new Controls()];
  /**
   * Menu (A confirms, B goes back) or fight (six-button layout). main.ts switches it every frame.
   * Gamepad buttons held during the switch are ignored until released,
   * so the A that picked the fighter doesn't come out as a kick.
   */
  menu = true;
  /** gamepad connected/disconnected notice (main.ts draws it; life in frames) */
  notice: { text: string; life: number } | null = null;
  private keys = new Set<string>();
  /** keys pressed since the last frame (a quick tap isn't lost) */
  private tapped = new Set<string>();
  /** the keys pressed this frame (for keys that aren't buttons, like Esc) */
  private justTapped = new Set<string>();
  /**
   * The on-screen buttons are showing (main.ts hides them when false). A key or gamepad press
   * hides them; touching the screen anywhere brings them back, so a player is never left without controls.
   */
  touchActive = false;
  private touch: ButtonState = {};
  private touchTapped: ButtonState = {};
  /** index (in getGamepads) of each player's gamepad: in the order they were connected */
  private pads: number[] = [];
  private padMenu = new Map<number, boolean>();
  /** buttons ignored until released, per gamepad */
  private latched = new Map<number, Set<number>>();
  /** what each gamepad was pressing in the previous frame, and whether it pressed something new in this one */
  private padPrev: [ButtonState, ButtonState] = [{}, {}];
  private padTapped = [false, false];
  /** shortcuts pressed since the last takeShortcuts() */
  private shortcuts: Shortcut[] = [];

  /** `touchDevice`: a phone or tablet, where the on-screen buttons start out showing. */
  constructor(touchDevice = false) {
    this.touchActive = touchDevice;
    addEventListener('keydown', e => {
      unlockAudio();
      this.leaveTouch();
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
      this.keys.add(e.code);
      this.tapped.add(e.code);
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this.touch = {};
    });
    addEventListener('pointerdown', e => {
      unlockAudio();
      if (e.pointerType === 'touch' && !this.touchActive) {
        this.touchActive = true;
        // the touch that brought the buttons back isn't a press
        this.touch = {};
      }
    });
    addEventListener('gamepadconnected', e => {
      const { index } = e.gamepad;
      if (!this.pads.includes(index)) this.pads.push(index);
      // the button that woke the gamepad doesn't count as a press
      this.padMenu.delete(index);
      this.say(`CONTROLE ${this.pads.indexOf(index) + 1}P CONECTADO`);
    });
    addEventListener('gamepaddisconnected', e => {
      const { index } = e.gamepad;
      const slot = this.pads.indexOf(index);
      if (slot < 0) return;
      this.pads.splice(slot, 1);
      this.padMenu.delete(index);
      this.latched.delete(index);
      this.say(`CONTROLE ${slot + 1}P DESCONECTADO`);
    });
  }

  /** A key or gamepad press: the on-screen buttons step aside (a touch brings them back). */
  private leaveTouch(): void {
    if (!this.touchActive) return;
    this.touchActive = false;
    this.touch = {};
    this.say('TOQUE NA TELA PARA OS BOTÕES');
  }

  say(text: string): void {
    this.notice = { text, life: 150 };
  }

  /** How many gamepads are connected. */
  get padCount(): number {
    return this.pads.length;
  }

  /** Does the player (0 = 1P, 1 = 2P) have a gamepad? */
  hasPad(player: number): boolean {
    return this.pads[player] !== undefined;
  }

  /** The kind of gamepad the player (0 = 1P) has, for the button names; null without one. */
  padFamily(player: number): PadFamily | null {
    const index = this.pads[player];
    const gp = index === undefined ? null : navigator.getGamepads?.()[index];
    return gp ? padFamily(gp.id) : null;
  }

  /** Rumbles the player's gamepad (if they have one and the browser allows it). strength from 0 to 1. */
  rumble(player: number, strength: number, ms: number): void {
    const index = this.pads[player];
    if (index === undefined) return;
    const gp = navigator.getGamepads?.()[index];
    const haptics = gp?.vibrationActuator;
    const k = Math.min(1, Math.max(0, strength));
    haptics
      ?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: k, weakMagnitude: Math.min(1, k * 1.3) })
      ?.catch(() => {});
  }

  /**
   * Light menu rumble, only on the gamepad of whoever just pressed something
   * (the stage roulette and the CPU's pick blip by themselves and don't rumble).
   */
  menuRumble(kind: 'move' | 'confirm'): void {
    this.padTapped.forEach((tapped, i) => {
      if (!tapped) return;
      if (kind === 'move') this.rumble(i, 0.2, 40);
      else this.rumble(i, 0.45, 90);
    });
  }

  bindTouch(root: HTMLElement): void {
    const stick = root.querySelector<HTMLElement>('[data-stick]');
    if (stick) this.bindStick(stick);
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

  /**
   * The on-screen analog stick. A touch anywhere in its zone puts the base under the thumb (kept whole
   * on screen); dragging moves the knob up to the rim and turns the offset into 8 directions, like a
   * gamepad's stick (stickDirections). Letting go sends the base back to its rest spot.
   */
  private bindStick(zone: HTMLElement): void {
    const base = zone.querySelector<HTMLElement>('.stick-base')!;
    const knob = zone.querySelector<HTMLElement>('.stick-knob')!;
    const DIRS = ['left', 'right', 'up', 'down'] as const;
    let finger: number | null = null;
    let cx = 0;
    let cy = 0;
    const setDirs = (next: ButtonState) => {
      for (const d of DIRS) {
        if (next[d] && !this.touch[d]) this.touchTapped[d] = true;
        this.touch[d] = !!next[d];
      }
    };
    const move = (e: PointerEvent) => {
      const radius = base.offsetWidth / 2;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > radius) {
        dx *= radius / len;
        dy *= radius / len;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      setDirs(stickDirections(dx / radius, dy / radius));
    };
    const release = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      finger = null;
      zone.classList.remove('active');
      base.style.left = base.style.top = base.style.bottom = '';
      knob.style.transform = '';
      setDirs({});
    };
    zone.addEventListener('pointerdown', e => {
      e.preventDefault();
      if (finger !== null) return;
      finger = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      zone.classList.add('active');
      // the base centers under the thumb, but stays whole inside the zone
      const box = zone.getBoundingClientRect();
      const r = base.offsetWidth / 2;
      cx = Math.min(Math.max(e.clientX, box.left + r), box.right - r);
      cy = Math.min(Math.max(e.clientY, box.top + r), box.bottom - r);
      base.style.left = `${cx - box.left - r}px`;
      base.style.top = `${cy - box.top - r}px`;
      base.style.bottom = 'auto';
      move(e);
    });
    zone.addEventListener('pointermove', e => {
      if (e.pointerId === finger) move(e);
    });
    zone.addEventListener('pointerup', release);
    zone.addEventListener('pointercancel', release);
    zone.addEventListener('contextmenu', e => e.preventDefault());
  }

  /** The buttons the player's gamepad is pressing now. */
  private readPad(player: number, pads: readonly (Gamepad | null)[]): ButtonState {
    const index = this.pads[player];
    const gp = index === undefined ? null : pads[index];
    if (!gp?.connected) return {};
    const down = (n: number) => !!gp.buttons[n]?.pressed || (gp.buttons[n]?.value ?? 0) > 0.5;
    let latched = this.latched.get(index) ?? new Set<number>();
    if (this.padMenu.get(index) !== this.menu) {
      // switched from menu to fight (or the other way around): whatever is held waits to be released
      latched = new Set(gp.buttons.flatMap((_, n) => (down(n) ? [n] : [])));
      this.padMenu.set(index, this.menu);
    }
    for (const n of latched) if (!down(n)) latched.delete(n);
    this.latched.set(index, latched);
    if (down(PAD.rs)) {
      // R3 + face button: a shortcut. The button then waits to be released, so letting go of R3
      // first doesn't turn it into a jump or a confirm.
      for (const [n, shortcut] of SHORTCUT_PAD) if (down(n) && !latched.has(n)) this.shortcuts.push(shortcut);
      for (const n of FACE) if (down(n)) latched.add(n);
    }
    const live = (n: number) => down(n) && !latched.has(n);

    const s = stickDirections(gp.axes[0] ?? 0, gp.axes[1] ?? 0);
    s.left ||= down(PAD.left);
    s.right ||= down(PAD.right);
    s.up ||= down(PAD.up);
    s.down ||= down(PAD.down);
    for (const [n, buttons] of this.menu ? MENU_PAD : FIGHT_PAD) if (live(n)) for (const b of buttons) s[b] = true;
    return s;
  }

  /** Reads everything once per frame. */
  update(): void {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    // gamepads that were already connected before the page opened (some browsers don't notify)
    for (const gp of pads) if (gp?.connected && !this.pads.includes(gp.index)) this.pads.push(gp.index);
    if (this.notice && --this.notice.life <= 0) this.notice = null;
    this.players.forEach((player, i) => {
      const pad = this.readPad(i, pads);
      this.padTapped[i] = BUTTONS.some(b => pad[b] && !this.padPrev[i][b]);
      if (this.padTapped[i]) this.leaveTouch();
      this.padPrev[i] = pad;
      const s: ButtonState = { ...pad };
      const held = (code: string) => (this.keys.has(code) || this.tapped.has(code)) && !(this.menu && MENU_KEYS[code]);
      for (const b of BUTTONS) s[b] ||= KEYS[i][b].some(held);
      if (i === 0 && this.menu)
        for (const [code, b] of Object.entries(MENU_KEYS))
          if (this.keys.has(code) || this.tapped.has(code)) s[b!] = true;
      if (i === 0) for (const b of BUTTONS) s[b] ||= !!this.touch[b] || !!this.touchTapped[b];
      player.set(s);
    });
    this.justTapped = new Set(this.tapped);
    this.tapped.clear();
    this.touchTapped = {};
  }

  /** The gamepad shortcuts pressed since the last call (R3 + Y / X / A). */
  takeShortcuts(): Shortcut[] {
    const taken = this.shortcuts;
    this.shortcuts = [];
    return taken;
  }

  /** The key (code, e.g. 'Escape') was pressed this frame. */
  keyPressed(code: string): boolean {
    return this.justTapped.has(code);
  }

  /** Anything pressed this frame: any key, any gamepad button, any touch button. */
  anyInput(): boolean {
    return this.justTapped.size > 0 || this.padTapped.some(Boolean) || this.anyPressed(...BUTTONS);
  }

  anyPressed(...buttons: Button[]): boolean {
    return this.players.some(p => buttons.some(b => p.pressed(b)));
  }
}
