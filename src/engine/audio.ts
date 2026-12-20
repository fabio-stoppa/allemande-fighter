// Sounds: uses the teacher/stage files when they exist,
// and sounds synthesized on the fly (sfx.ts) when they don't.
import type { SoundKey } from '../core/types.ts';
import { musicLevel, onSettingsChange, sfxLevel } from './settings.ts';

const MUSIC_VOLUME = 0.45;

let ac: AudioContext | null = null;
let music: HTMLAudioElement | null = null;

const musicVolume = () => MUSIC_VOLUME * musicLevel();

/** The AudioContext only while it's running; null while the browser blocks sound. */
export function audioContext(): AudioContext | null {
  return ac?.state === 'running' ? ac : null;
}

/** Is sound already unlocked? (the browser blocks it until the first key/touch, unless it already trusts the site) */
export function audioReady(): boolean {
  return ac?.state === 'running';
}

/**
 * Creates the AudioContext as soon as the page opens. If the browser allows it (e.g. on a site the
 * person has interacted with before), sound plays from the intro; otherwise it stays suspended until the first touch.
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
  // the music that was blocked before the first touch starts now
  if (music?.paused) music.play().catch(() => {});
}

/** Plays the teacher's `key` sound; if they don't have it, plays the synthesized `fallback` sound. */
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
    // it's already the current music: continues from where it is (e.g. title → select)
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

/** Pauses (true) or resumes (false) the current music from where it stopped. */
export function pauseMusic(paused: boolean): void {
  if (!music) return;
  if (paused) music.pause();
  else music.play().catch(() => {});
}

export function stopMusic(): void {
  music?.pause();
  music = null;
}

// volume changed on the options screen: the music that's playing changes right away
onSettingsChange(() => {
  if (music) music.volume = musicVolume();
});
