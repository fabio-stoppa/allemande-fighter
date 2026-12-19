// Opções do jogador (tela OPÇÕES): filtro de TV, gráficos e volumes. Ficam salvas no navegador.

export interface Settings {
  /** filtro de TV de tubo ligado */
  crt: boolean;
  /** 16 bits: a tela inteira é desenhada em 480 x 270 e ampliada em blocos; desligado, em alta resolução */
  pixels: boolean;
  /** volume da música, de 0 a VOLUME_STEPS */
  music: number;
  /** volume dos efeitos sonoros e do locutor, de 0 a VOLUME_STEPS */
  sfx: number;
}

export const VOLUME_STEPS = 10;
const KEY = 'options';

function load(): Settings {
  const s: Settings = { crt: true, pixels: true, music: 8, sfx: 8 };
  try {
    // a chave antiga 'crt' vinha da tecla C, antes de existir a tela de opções
    if (localStorage.getItem('crt') === 'off') s.crt = false;
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    if (typeof saved.crt === 'boolean') s.crt = saved.crt;
    if (typeof saved.pixels === 'boolean') s.pixels = saved.pixels;
    for (const k of ['music', 'sfx'] as const) {
      const v = saved[k];
      if (typeof v === 'number' && Number.isFinite(v)) s[k] = Math.max(0, Math.min(VOLUME_STEPS, Math.round(v)));
    }
  } catch {
    // localStorage bloqueado ou com lixo: fica com o padrão
  }
  return s;
}

export const settings: Settings = load();

const listeners: (() => void)[] = [];

/** Chama `fn` sempre que uma opção mudar. */
export function onSettingsChange(fn: () => void): void {
  listeners.push(fn);
}

export function updateSettings(change: Partial<Settings>): void {
  Object.assign(settings, change);
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
    localStorage.removeItem('crt');
  } catch {
    // sem localStorage: vale só até fechar a página
  }
  for (const fn of listeners) fn();
}

/** Volume da música de 0 a 1. */
export const musicLevel = (): number => settings.music / VOLUME_STEPS;
/** Volume dos efeitos de 0 a 1. */
export const sfxLevel = (): number => settings.sfx / VOLUME_STEPS;
