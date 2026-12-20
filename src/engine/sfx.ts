// Sound effects for the intro sequences, synthesized on the fly (no files):
// bells, distorted guitars, wind hiss, sword swings, hit impacts, tension risers,
// distorted guitar chords and a drum cymbal. Everything goes through a compressor
// (the "bus"), so the hits sound strong without clipping.
import { audioContext } from './audio.ts';
import { onSettingsChange, sfxLevel } from './settings.ts';

const VOLUME = 0.5;

/** Frequency in Hz from the MIDI note number (60 = middle C). */
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

let noiseBuf: AudioBuffer | null = null;
function noise(ac: AudioContext): AudioBufferSourceNode {
  if (!noiseBuf) {
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ac.createBufferSource();
  src.buffer = noiseBuf;
  return src;
}

/** Common output: compressor + an optional short echo (for the big hits). */
// and, at the end, the effects volume chosen on the options screen
const buses = new WeakMap<AudioContext, { main: AudioNode; echo: AudioNode }>();
let master: GainNode | null = null;
onSettingsChange(() => {
  if (master) master.gain.value = sfxLevel();
});
function bus(ac: AudioContext): { main: AudioNode; echo: AudioNode } {
  let b = buses.get(ac);
  if (!b) {
    master = ac.createGain();
    master.gain.value = sfxLevel();
    master.connect(ac.destination);
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 6;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    comp.connect(master);
    // echo: 0.16 s delay that comes back a bit weaker on each repeat
    const echo = ac.createGain();
    echo.gain.value = 0.5;
    const delay = ac.createDelay(1);
    delay.delayTime.value = 0.16;
    const feedback = ac.createGain();
    feedback.gain.value = 0.38;
    const dark = ac.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 2600;
    echo.connect(delay);
    delay.connect(dark).connect(feedback).connect(delay);
    dark.connect(comp);
    b = { main: comp, echo };
    buses.set(ac, b);
  }
  return b;
}

/** Envelope: rises fast to `peak` and decays to silence over `dur` seconds. */
function env(ac: AudioContext, start: number, peak: number, dur: number, attack = 0.005, echo = false): GainNode {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(peak * VOLUME, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  const b = bus(ac);
  g.connect(b.main);
  if (echo) g.connect(b.echo);
  return g;
}

/** Distortion (saturation): makes the wave "square" and full of harmonics. */
let driveCurve: Float32Array<ArrayBuffer> | null = null;
function drive(ac: AudioContext, amount = 6): WaveShaperNode {
  if (!driveCurve) {
    driveCurve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      driveCurve[i] = Math.tanh(x * amount);
    }
  }
  const w = ac.createWaveShaper();
  w.curve = driveCurve;
  w.oversample = '2x';
  return w;
}

/** A bell note (sine with harmonics). */
export function bell(midi: number, vol = 0.12, dur = 0.9, delay = 0): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
  for (const [mult, v, type] of [
    [1, vol, 'sine'],
    [2, vol * 0.3, 'sine'],
    [3.01, vol * 0.12, 'triangle'],
  ] as const) {
    const osc = ac.createOscillator();
    osc.type = type;
    osc.frequency.value = hz(midi) * mult;
    osc.connect(env(ac, t, v, dur * (mult === 1 ? 1 : 0.5)));
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }
}

/** Chime for the FABCOM intro: a rising chord of bells. */
export function chime(): void {
  [79, 83, 86, 91].forEach((n, i) => bell(n, 0.14, 1.4, i * 0.07));
}

/** Sparkle: fast high notes rising (for the glint sweeping across the letters). */
export function sparkle(notes = [84, 88, 91, 96], gap = 0.05, vol = 0.05): void {
  notes.forEach((n, i) => bell(n, vol, 0.5, i * gap));
}

/** Wind hiss passing by: filtered noise with the filter sweeping from `from` to `to` Hz. */
export function whoosh(dur = 0.4, from = 400, to = 3000, vol = 0.14, delay = 0): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
  const src = noise(ac);
  const f = ac.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.2;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  src.connect(f).connect(env(ac, t, vol, dur, dur * 0.6));
  src.start(t);
  src.stop(t + dur + 0.05);
}

/** Drum cymbal: high noise with a long tail. */
export function crash(vol = 0.16, dur = 1.6): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime;
  const src = noise(ac);
  const f = ac.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = 5000;
  src.connect(f).connect(env(ac, t, vol, dur, 0.002));
  src.start(t);
  src.stop(t + dur + 0.05);
}

// ---------- fight sounds ----------

/** Sword swing: high hiss sweeping upward. */
export function slash(vol = 0.22, delay = 0): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
  const src = noise(ac);
  const f = ac.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 2;
  f.frequency.setValueAtTime(1500, t);
  f.frequency.exponentialRampToValueAtTime(9000, t + 0.14);
  src.connect(f).connect(env(ac, t, vol, 0.18, 0.02));
  src.start(t);
  src.stop(t + 0.2);
}

/**
 * Hit impact: a snappy "pah!" (mid noise that dies fast) with a short low punch underneath.
 * `big` makes it fuller and with echo (for the big moments).
 */
export function hit(vol = 0.6, big = false, delay = 0): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
  // the snap: two noise bands, one mid and one high
  for (const [freq, q, v, dur] of [
    [1100, 0.9, 1, big ? 0.2 : 0.12],
    [3800, 1.2, 0.5, 0.07],
  ] as const) {
    const src = noise(ac);
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    src
      .connect(drive(ac, 3))
      .connect(f)
      .connect(env(ac, t, vol * v, dur, 0.001, big));
    src.start(t);
    src.stop(t + dur + 0.02);
  }
  // the body: very short low punch (short on purpose, so it doesn't become a drum)
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(120, t);
  osc.frequency.exponentialRampToValueAtTime(55, t + 0.08);
  osc.connect(env(ac, t, vol * (big ? 0.8 : 0.5), big ? 0.16 : 0.1, 0.001));
  osc.start(t);
  osc.stop(t + 0.2);
}

/** Distorted guitar chord (fifth + octave), like the "stabs" of fighting-game screens. */
/** `mute`: palm-muted pick (lower and drier). */
export function stab(rootMidi: number, vol = 0.22, dur = 1.2, delay = 0, mute = false): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
  const f = ac.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(mute ? 1200 : 4200, t);
  f.frequency.exponentialRampToValueAtTime(mute ? 400 : 700, t + dur);
  const out = env(ac, t, vol, dur, 0.004, true);
  const dist = drive(ac, 8);
  dist.connect(f).connect(out);
  for (const interval of [0, 7, 12]) {
    for (const detune of [-9, 9]) {
      const osc = ac.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = hz(rootMidi + interval);
      osc.detune.value = detune;
      const g = ac.createGain();
      g.gain.value = 0.22;
      osc.connect(g).connect(dist);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    }
  }
}

/** Tension riser: noise and a hum rising in pitch and volume until `dur` seconds (then cuts). */
export function riser(dur: number, vol = 0.14, delay = 0): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol * VOLUME, t + dur);
  g.gain.setValueAtTime(0.0001, t + dur + 0.01);
  g.connect(bus(ac).main);
  const src = noise(ac);
  const f = ac.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 3;
  f.frequency.setValueAtTime(300, t);
  f.frequency.exponentialRampToValueAtTime(7000, t + dur);
  src.connect(f).connect(g);
  src.start(t);
  src.stop(t + dur + 0.02);
  const osc = ac.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(70, t);
  osc.frequency.exponentialRampToValueAtTime(560, t + dur);
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1800;
  const og = ac.createGain();
  og.gain.value = 0.5;
  osc.connect(lp).connect(og).connect(g);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

// ---------- arcade-style fight sounds ----------
// "Fat" hits like in 90s fighting games: a low thud that drops in pitch,
// a dry snap on top and, on heavy hits, a full slap with echo.

/** A tone with the pitch dropping from `from` to `to` Hz (the "body" of the hits). */
function thump(
  ac: AudioContext,
  t: number,
  from: number,
  to: number,
  dur: number,
  vol: number,
  wave: OscillatorType = 'sine',
  echo = false,
  amount = 2,
): void {
  const osc = ac.createOscillator();
  osc.type = wave;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + dur * 0.7);
  osc.connect(drive(ac, amount)).connect(env(ac, t, vol, dur, 0.001, echo));
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

/** A short burst of filtered noise. */
function burst(
  ac: AudioContext,
  t: number,
  type: BiquadFilterType,
  freq: number,
  q: number,
  dur: number,
  vol: number,
  echo = false,
  amount = 0,
): void {
  const src = noise(ac);
  const f = ac.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const head = amount > 0 ? src.connect(drive(ac, amount)) : src;
  head.connect(f).connect(env(ac, t, vol, dur, 0.001, echo));
  src.start(t, Math.random() * 1.5);
  src.stop(t + dur + 0.02);
}

/** A bit of variation so two consecutive punches don't sound identical. */
const vary = (x: number, amount = 0.08) => x * (1 + (Math.random() * 2 - 1) * amount);

/**
 * Hit landing, arcade style. `power` goes from 0 (light punch: a dry, quick slap)
 * to 1 (heavy kick: a low, snappy "POW!" with echo).
 */
export function punch(power = 0.5, vol = 0.7, delay = 0): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
  const p = Math.max(0, Math.min(1, power));
  const heavy = p > 0.6;
  // low thud: drops in pitch (the stronger, the lower and longer)
  thump(ac, t, vary(220 - p * 90), 38, 0.09 + p * 0.16, vol * (0.7 + p * 0.3), 'sine', heavy, 3);
  // middle of the body: saturated triangle wave, gives the "punch"
  thump(ac, t, vary(480 - p * 200), 90, 0.05 + p * 0.06, vol * 0.45, 'triangle', false, 6);
  // dry snap: very short saturated noise
  burst(ac, t, 'bandpass', vary(2600 - p * 1300), 0.8, 0.035 + p * 0.03, vol * 0.9, false, 4);
  // full slap (medium and heavy hits)
  if (p > 0.3) burst(ac, t, 'lowpass', 2200, 0.7, 0.08 + p * 0.14, vol * 0.55 * p, heavy, 2);
  // high impact "hiss"
  burst(ac, t, 'highpass', 6000, 0.7, 0.03, vol * 0.25);
}

/** Attack cutting the air (before hitting): short and high on light ones, longer and lower on heavy ones. */
export function swing(power = 0.5, vol = 0.16, delay = 0): void {
  const p = Math.max(0, Math.min(1, power));
  whoosh(0.1 + p * 0.12, vary(1400 - p * 800), vary(4200 - p * 1600), vol * (0.7 + p * 0.5), delay);
}

/** Block: a dry, bright "tchk!", without lows (to sound different from getting hit). */
export function guard(vol = 0.5): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime;
  burst(ac, t, 'bandpass', vary(3400), 1.6, 0.05, vol, false, 3);
  burst(ac, t, 'highpass', 7000, 0.7, 0.025, vol * 0.4);
  thump(ac, t, 900, 500, 0.05, vol * 0.35, 'square', false, 1);
  thump(ac, t, 160, 90, 0.05, vol * 0.4);
}

/** Two attacks clashing: snap + a metallic "tiiing" (detuned partials that fade slowly). */
export function clang(vol = 0.45): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime;
  guard(vol);
  for (const [f, v] of [
    [1180, 1],
    [1873, 0.6],
    [2647, 0.45],
    [3911, 0.3],
  ] as const) {
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = vary(f, 0.02);
    osc.connect(env(ac, t, vol * 0.18 * v, 0.5, 0.001, true));
    osc.start(t);
    osc.stop(t + 0.55);
  }
}

/** Special move being launched: a descending energy roar + a rising zap + wind. */
export function energy(vol = 0.4, delay = 0): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
  // roar: saturated saw descending, with the filter opening and closing
  const f = ac.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 6;
  f.frequency.setValueAtTime(400, t);
  f.frequency.exponentialRampToValueAtTime(3200, t + 0.08);
  f.frequency.exponentialRampToValueAtTime(300, t + 0.55);
  const out = env(ac, t, vol * 0.55, 0.6, 0.01, true);
  const dist = drive(ac, 7);
  dist.connect(f).connect(out);
  for (const detune of [-14, 0, 14]) {
    const osc = ac.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(70, t + 0.55);
    osc.detune.value = detune;
    osc.connect(dist);
    osc.start(t);
    osc.stop(t + 0.65);
  }
  // zap: square rising fast
  const zap = ac.createOscillator();
  zap.type = 'square';
  zap.frequency.setValueAtTime(320, t);
  zap.frequency.exponentialRampToValueAtTime(1900, t + 0.12);
  zap.connect(env(ac, t, vol * 0.22, 0.16, 0.002));
  zap.start(t);
  zap.stop(t + 0.2);
  whoosh(0.45, 2400, 500, vol * 0.4, delay);
}

/** Knockout: the strongest hit, with a low rumble that takes a while to fade, and the cymbal. */
export function knockout(vol = 0.8): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime;
  punch(1, vol);
  thump(ac, t, 110, 28, 1.1, vol * 0.9, 'sine', true, 2);
  burst(ac, t, 'lowpass', 900, 0.7, 0.5, vol * 0.5, true, 3);
  crash(0.12, 2);
}

/**
 * Meme "boom": a huge low tone that drops slowly and keeps ringing, with a muffled
 * hit in front and a saturated layer on top (the speaker "blowing out").
 */
export function boom(vol = 0.9): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime;
  thump(ac, t, 150, 42, 2.2, vol, 'sine', true, 1.5);
  thump(ac, t, 300, 84, 1.2, vol * 0.25, 'triangle', false, 8);
  burst(ac, t, 'lowpass', 400, 0.7, 0.25, vol * 0.6, false, 4);
}

/** Menus: whoever wants to react to the blip and the confirm (main.ts rumbles the gamepad). */
type MenuFeel = 'move' | 'confirm';
let menuFeel: ((kind: MenuFeel) => void) | null = null;
export function onMenuSound(fn: (kind: MenuFeel) => void): void {
  menuFeel = fn;
}
/** For when the screen plays its own sound instead of the blip or the confirm. */
export function menuFeedback(kind: MenuFeel): void {
  menuFeel?.(kind);
}

/** Menu cursor moving: a very short, bright square blip. */
export function blip(vol = 0.1): void {
  // before the sound: the gamepad rumbles even while audio is still blocked
  menuFeel?.('move');
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime;
  for (const [f, v] of [
    [1568, 1],
    [3136, 0.3],
  ] as const) {
    const osc = ac.createOscillator();
    osc.type = 'square';
    osc.frequency.value = f;
    osc.connect(env(ac, t, vol * v, 0.06, 0.001));
    osc.start(t);
    osc.stop(t + 0.08);
  }
}

/** Confirm choice: medium hit + short guitar chord. */
export function confirmHit(vol = 0.5): void {
  menuFeel?.('confirm');
  punch(0.55, vol);
  stab(45, 0.16, 0.5, 0, true);
}

/** Fight start: hit with echo and the cymbal, to go with "LUTEM!". */
export function fightHit(): void {
  punch(0.9, 0.6);
  crash(0.12, 1.4);
}
