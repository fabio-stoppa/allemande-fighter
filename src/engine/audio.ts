// Sounds: uses the teacher/stage files when they exist,
// and sounds synthesized on the fly (sfx.ts) when they don't.
// Everything (music, SFX, announcer) goes out through one mix node, so pausing the fight can
// let the whole mix ring out in a big hall reverb (the reverb only exists while the tail rings).
import { evenGain, loudLevel } from '../core/loudness.ts';
import type { SoundKey } from '../core/types.ts';
import type { MusicTrack } from './music.ts';
import { musicLevel, onSettingsChange, sfxLevel } from './settings.ts';

/** The music at full volume: level with the effects when both options are the same. */
const MUSIC_VOLUME = 0.64;
/** Pause tail: how long the mix keeps feeding the hall (s), the music fade, the tail length and level. */
const TAIL_FEED = 0.14;
const TAIL_FADE = 0.1;
const TAIL_TIME = 4.5;
const TAIL_LEVEL = 0.9;

let ac: AudioContext | null = null;
let music: MusicTrack | null = null;
/** the game itself paused the music (the fight's pause menu): only pauseMusic(false) brings it back */
let musicHeld = false;

const musicVolume = () => MUSIC_VOLUME * musicLevel();

/** The AudioContext only while it's running; null while the browser blocks sound. */
export function audioContext(): AudioContext | null {
  return ac?.state === 'running' ? ac : null;
}

/** Is sound already unlocked? (the browser blocks it until the first key/touch, unless it already trusts the site) */
export function audioReady(): boolean {
  return ac?.state === 'running';
}

/** Is the browser holding sound back until a key, click or touch? (false without Web Audio: nothing to unlock) */
export function audioBlocked(): boolean {
  return !!ac && ac.state !== 'running';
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

// ---------- shared output and the pause reverb ----------

let mix: GainNode | null = null;
/** Where every sound connects (instead of ac.destination). */
export function mixOutput(ctx: AudioContext): AudioNode {
  if (!mix || mix.context !== ctx) {
    mix = ctx.createGain();
    mix.connect(ctx.destination);
  }
  return mix;
}

/** Plays the current music from where it stopped (silent without Web Audio, like everything else). */
function startMusic(): void {
  if (!music || !ac) return;
  music.setVolume(musicVolume());
  void music.play(ac, mixOutput(ac));
}

let hallBuf: AudioBuffer | null = null;
/** Big hall: stereo noise that decays over TAIL_TIME and gets darker. */
function hall(ctx: AudioContext): AudioBuffer {
  if (hallBuf && hallBuf.sampleRate === ctx.sampleRate) return hallBuf;
  const len = Math.round(ctx.sampleRate * TAIL_TIME);
  hallBuf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = hallBuf.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      low += (Math.random() * 2 - 1 - low) * (0.5 - k * 0.42); // darker as it fades
      d[i] = low * (1 - k) ** 2.2;
    }
  }
  return hallBuf;
}

let tail: { wet: GainNode; nodes: AudioNode[]; timer: number } | null = null;
/** Changes on every pause/resume, so a late "pause the music" from ringOut knows it's stale. */
let pauseToken = 0;

function endTail(fade = 0.1): void {
  if (!tail) return;
  const t = tail;
  tail = null;
  clearTimeout(t.timer);
  const now = t.wet.context.currentTime;
  t.wet.gain.cancelScheduledValues(now);
  t.wet.gain.setTargetAtTime(0, now, fade / 3);
  setTimeout(
    () => {
      mix?.disconnect(t.nodes[0]);
      t.nodes.forEach(n => n.disconnect());
    },
    fade * 1000 + 50,
  );
}

/** The mix feeds the hall for a moment, the music fades and pauses, and the reverb rings out. */
function ringOut(track: MusicTrack | null): void {
  const ctx = audioContext();
  if (!ctx) return track?.pause();
  endTail(0.02);
  const now = ctx.currentTime;
  const send = ctx.createGain();
  send.gain.setValueAtTime(1, now);
  send.gain.setTargetAtTime(0, now + TAIL_FEED, 0.03);
  const conv = ctx.createConvolver();
  conv.buffer = hall(ctx);
  const wet = ctx.createGain();
  wet.gain.value = TAIL_LEVEL;
  mixOutput(ctx).connect(send).connect(conv).connect(wet).connect(ctx.destination);
  const timer = window.setTimeout(() => endTail(0.3), (TAIL_FEED + TAIL_TIME) * 1000);
  tail = { wet, nodes: [send, conv, wet], timer };
  track?.fadeOut(TAIL_FADE);
  const token = pauseToken;
  setTimeout(
    () => {
      if (token === pauseToken) track?.pause();
    },
    (TAIL_FADE + 0.02) * 1000,
  );
}

export function unlockAudio(): void {
  initAudio();
  if (!ac) return;
  // not only 'suspended': iOS also has 'interrupted' (a call, the screen locked)
  if (ac.state !== 'running') ac.resume().catch(() => {});
  // the music asked for before there was a context starts now (a blocked one starts with the context)
  if (!musicHeld) startMusic();
}

/**
 * The game went to the background (another app or tab, the screen locked) or came back. The browser freezes
 * the game there but not its sound, so everything is silenced, and continues from the same spot on return.
 * If the browser wants a touch before sound comes back, the next one does it (unlockAudio).
 */
function setAway(away: boolean): void {
  if (away) {
    // the context's clock stops, and the music with it
    if (ac?.state === 'running') ac.suspend().catch(() => {});
  } else unlockAudio();
}
document.addEventListener('visibilitychange', () => setAway(document.hidden));
// some phones skip visibilitychange when the page is put away whole
addEventListener('pagehide', () => setAway(true));
addEventListener('pageshow', e => e.persisted && setAway(false));

/** the take each list of teacher takes played last, so the next one is a different one */
const lastTeacherTake = new WeakMap<AudioBuffer[], AudioBuffer>();

/** How loud each recording is (dB), measured the first time it's asked. */
const levels = new WeakMap<AudioBuffer, number>();
/** The gain that plays `clip` at `target` dB, however loud it was recorded (see core/loudness.ts). */
export function levelGain(clip: AudioBuffer, target: number): number {
  let level = levels.get(clip);
  if (level === undefined) levels.set(clip, (level = loudLevel(clip.getChannelData(0), clip.sampleRate)));
  return evenGain(level, target);
}

/**
 * Plays the teacher's `key` sound (a random take, never the same twice in a row); if they don't
 * have it, plays the synthesized `fallback` sound. A file that didn't load stays silent.
 * `len` cuts it after that many s, with a short fade.
 */
export function playSfx(
  sounds: Partial<Record<SoundKey, AudioBuffer[]>>,
  key: SoundKey,
  fallback?: () => void,
  len?: number,
): void {
  const takes = sounds[key];
  if (!takes) return fallback?.();
  const fresh = takes.length > 1 ? takes.filter(b => b !== lastTeacherTake.get(takes)) : takes;
  const clip = fresh[Math.floor(Math.random() * fresh.length)];
  const ctx = audioContext();
  const vol = 0.9 * sfxLevel();
  if (!clip || !ctx || vol <= 0) return;
  lastTeacherTake.set(takes, clip);
  const src = ctx.createBufferSource();
  src.buffer = clip;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(g).connect(mixOutput(ctx));
  src.start();
  if (len !== undefined) {
    const t = ctx.currentTime;
    g.gain.setValueAtTime(vol, t + Math.max(0, len - 0.12));
    g.gain.linearRampToValueAtTime(0, t + len);
    src.stop(t + len + 0.02);
  }
}

/**
 * Loops `track` from the start, with `layer` heard; the one already playing just goes on, crossfading to
 * that layer (e.g. title → select).
 */
export function playMusic(track: MusicTrack | null, layer = 0): void {
  if (!track || music !== track) {
    stopMusic();
    track?.rewind();
    music = track;
  }
  track?.setLayer(layer);
  musicHeld = false;
  startMusic();
}

/**
 * Pauses (true) or resumes (false) the current music from where it stopped. With `ringOut`, the
 * whole mix rings out in a big reverb as it pauses (the fight's pause menu).
 */
export function pauseMusic(paused: boolean, ringTail = false): void {
  pauseToken++;
  musicHeld = paused;
  if (paused && ringTail) return ringOut(music);
  endTail();
  if (paused) return music?.pause();
  // a quick pause and resume: it may still be fading out
  music?.pause();
  startMusic();
}

export function stopMusic(): void {
  pauseToken++;
  endTail();
  music?.pause();
  music = null;
}

// volume changed on the options screen: the music that's playing changes right away
onSettingsChange(() => {
  music?.setVolume(musicVolume());
});
