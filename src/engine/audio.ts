// Sons: usa os arquivos do professor/cenário quando existem,
// e sons sintetizados na hora (sfx.ts) quando não existem.
import type { SoundKey } from '../core/types.ts';
import { musicLevel, onSettingsChange, sfxLevel } from './settings.ts';

const MUSIC_VOLUME = 0.45;

let ac: AudioContext | null = null;
let music: HTMLAudioElement | null = null;

const musicVolume = () => MUSIC_VOLUME * musicLevel();

/** O AudioContext só quando ele está tocando; null enquanto o navegador bloqueia o som. */
export function audioContext(): AudioContext | null {
  return ac?.state === 'running' ? ac : null;
}

/** O som já está liberado? (o navegador bloqueia até a primeira tecla/toque, a não ser que já confie no site) */
export function audioReady(): boolean {
  return ac?.state === 'running';
}

/**
 * Cria o AudioContext logo ao abrir a página. Se o navegador deixar (por exemplo, num site em que
 * a pessoa já mexeu antes), o som toca desde a vinheta; se não, ele fica suspenso até o primeiro toque.
 */
export function initAudio(): void {
  if (ac) return;
  try {
    ac = new AudioContext();
    if (ac.state === 'suspended') ac.resume().catch(() => {});
  } catch {
    ac = null;
  }
}

export function unlockAudio(): void {
  initAudio();
  if (!ac) return;
  if (ac.state === 'suspended') void ac.resume();
  // a música que foi barrada antes do primeiro toque começa agora
  if (music?.paused) music.play().catch(() => {});
}

/** Toca o som `key` do professor; se ele não tiver esse som, toca o som sintetizado `fallback`. */
export function playSfx(
  sounds: Partial<Record<SoundKey, HTMLAudioElement>>,
  key: SoundKey,
  fallback?: () => void,
): void {
  const audio = sounds[key];
  if (audio) {
    const copy = audio.cloneNode() as HTMLAudioElement;
    copy.volume = 0.9 * sfxLevel();
    if (copy.volume <= 0) return;
    copy.play().catch(() => {});
  } else {
    fallback?.();
  }
}

export function playMusic(audio: HTMLAudioElement | null): void {
  if (audio && music === audio) {
    // já é a música atual: continua de onde está (ex.: título → seleção)
    if (audio.paused) audio.play().catch(() => {});
    return;
  }
  stopMusic();
  if (!audio) return;
  music = audio;
  music.loop = true;
  music.volume = musicVolume();
  music.currentTime = 0;
  music.play().catch(() => {});
}

/** Pausa (true) ou continua (false) a música atual de onde parou. */
export function pauseMusic(paused: boolean): void {
  if (!music) return;
  if (paused) music.pause();
  else music.play().catch(() => {});
}

export function stopMusic(): void {
  music?.pause();
  music = null;
}

// mexeu no volume na tela de opções: a música que está tocando muda na hora
onSettingsChange(() => {
  if (music) music.volume = musicVolume();
});
