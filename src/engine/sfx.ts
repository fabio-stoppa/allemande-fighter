// Sound effects. Everything plays the recordings in public/sfx/ (sfx.json); a kind without files
// stays silent, except punch() and swing(), which synthesize an arcade hit and an air sweep then.
// The menu blip, confirm and cancel, and the parry, are synthesized on purpose. Everything goes through a compressor
// (the "bus"), so the hits sound strong without clipping.
import { audioContext, fighterSpot, levelGain, mixOutput, type Side } from './audio.ts';
import { onSettingsChange, sfxLevel } from './settings.ts';

const VOLUME = 0.5;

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
    master.connect(mixOutput(ac));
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

/** The fighter the effects being played come from (null: no place, they fill the screen). */
let from: Side | null = null;

/** The effects `play` starts come from where that side's fighter stands (see placeFighter in audio.ts). */
export function playFrom(side: Side, play: () => void): void {
  from = side;
  try {
    play();
  } finally {
    from = null;
  }
}

/** Envelope: rises fast to `peak` and decays to silence over `dur` seconds. */
function env(ac: AudioContext, start: number, peak: number, dur: number, attack = 0.005, echo = false): GainNode {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(peak * VOLUME, start + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  const b = bus(ac);
  g.connect(from === null ? b.main : fighterSpot(ac, from, b.main));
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

/** Wind hiss passing by: filtered noise with the filter sweeping from `from` to `to` Hz (swing without recordings). */
function airSweep(dur: number, from: number, to: number, vol: number, delay = 0): void {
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

// ---------- recorded SFX (public/sfx/) ----------

/** Kinds listed in public/sfx/sfx.json; each has one or more takes, picked at random. */
export type SampleKind =
  | 'hit-light'
  | 'hit-medium'
  | 'hit-heavy'
  | 'swing-light'
  | 'swing-heavy'
  | 'fall'
  | 'impact'
  | 'impact-big'
  | 'riser'
  | 'sub-drop'
  | 'boom'
  | 'logo'
  | 'slash'
  | 'block'
  | 'clash'
  | 'special'
  | 'guitar'
  | 'whoosh'
  | 'coin'
  | 'victory'
  | 'meter-full'
  | 'spin'
  | 'jump'
  | 'parry';
export type SampleBank = Partial<Record<SampleKind, AudioBuffer[]>>;

/** Recording volume relative to the `vol` the synth functions take. */
const HIT_GAIN = 0.85;
/** Every hit recording is brought to this level (dB) first, so no take is louder than another. */
const HIT_LEVEL = -11;
const SWING_GAIN = 2.2;
const FALL_GAIN = 0.9;
const IMPACT_GAIN = 0.9;
/** When the knocked-out fighter hits the floor, after the blow (s). */
const FALL_DELAY = 0.45;

/** Cinematic sounds, which fill the screen even as part of a fighter's (see playFrom). */
const WIDE: readonly SampleKind[] = ['impact', 'impact-big', 'boom', 'sub-drop'];

let samples: SampleBank = {};
const lastTake = new Map<SampleKind, AudioBuffer>();

/** Recordings loaded by content/loader.ts. Kinds without takes keep the synthesized sound. */
export function setSamples(bank: SampleBank): void {
  samples = bank;
  lastTake.clear();
}

interface Play {
  delay?: number;
  /** also into the short echo (heavy hits) */
  echo?: boolean;
  /** the take must end exactly this many s from now (risers): starts partway in, or later */
  endIn?: number;
  /** playback speed (pitch); default: a slight random variation */
  rate?: number;
  /** cut it after this many s, with a short fade */
  len?: number;
}

/**
 * Plays a random take of `kind` (never the same one twice in a row). false when there's no
 * recording (only punch() and swing() synthesize then).
 */
function sample(kind: SampleKind, vol: number, { delay = 0, echo = false, endIn, rate, len }: Play = {}): boolean {
  const takes = samples[kind];
  if (!takes?.length) return false;
  const ac = audioContext();
  if (!ac) return true;
  const fresh = takes.length > 1 ? takes.filter(b => b !== lastTake.get(kind)) : takes;
  const buf = fresh[Math.floor(Math.random() * fresh.length)];
  lastTake.set(kind, buf);
  const src = ac.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate ?? (endIn === undefined ? vary(1, 0.04) : 1);
  const skip = endIn === undefined ? 0 : Math.max(0, buf.duration - endIn);
  const t = ac.currentTime + delay + (endIn === undefined ? 0 : Math.max(0, endIn - buf.duration));
  const g = ac.createGain();
  if (kind.startsWith('hit-')) vol *= levelGain(buf, HIT_LEVEL);
  g.gain.setValueAtTime(vol * VOLUME, t);
  if (len !== undefined) {
    g.gain.setValueAtTime(vol * VOLUME, t + Math.max(0, len - 0.12));
    g.gain.linearRampToValueAtTime(0, t + len);
  }
  const b = bus(ac);
  src.connect(g).connect(from === null || WIDE.includes(kind) ? b.main : fighterSpot(ac, from, b.main));
  if (echo) g.connect(b.echo);
  src.start(t, skip);
  if (len !== undefined) src.stop(t + len + 0.02);
  return true;
}

/** Recording only, silent without the file. */
export function cue(kind: SampleKind, vol = 0.8, delay = 0, len?: number): void {
  sample(kind, vol, { delay, len });
}

/** how much of the combo impact plays (s): the hit of it, without the long tail */
const COMBO_IMPACT_LEN = 0.9;

/**
 * Cinematic impact layered under the hit on every 5th hit of a combo: always the same, the shortest
 * recording, kept low and cut short so it adds weight without taking over (recording only).
 */
export function comboImpact(vol = 0.45): void {
  cue('impact-big', vol * IMPACT_GAIN, 0, COMBO_IMPACT_LEN);
}

/** Recorded sub-bass drop as a MAX special is called: a deep tone sinking through the freeze. */
export function subDrop(vol = 0.9): void {
  cue('sub-drop', vol);
}

/** Tension rising until `dur` s from now, when the recorded riser cuts off. */
export function riserTo(dur: number, vol = 0.5, delay = 0): void {
  sample('riser', vol, { delay, endIn: dur });
}

/** Recorded cinematic whoosh; `len` cuts it shorter. */
export function whoosh(vol = 0.4, delay = 0, len?: number): void {
  sample('whoosh', vol, { delay, len });
}

/**
 * Recorded guitar strum (an Em chord), `semitones` above or below it; rings `dur` s and fades,
 * like the "stabs" of fighting-game screens.
 */
export function stab(semitones: number, vol = 0.5, dur = 1.2, delay = 0): void {
  sample('guitar', vol, { delay, rate: 2 ** (semitones / 12), len: dur });
}

/**
 * Hit landing, arcade style. `power` goes from 0 (light punch: a dry, quick slap)
 * to 1 (heavy kick: a low, snappy "POW!" with echo).
 */
export function punch(power = 0.5, vol = 0.7, delay = 0): void {
  const p = Math.max(0, Math.min(1, power));
  const heavy = p > 0.6;
  const kind = heavy ? 'hit-heavy' : p > 0.3 ? 'hit-medium' : 'hit-light';
  const v = vol * HIT_GAIN * (0.8 + p * 0.25);
  if (!sample(kind, v, { delay, echo: heavy })) synthPunch(p, vol, delay);
}

/** The synthesized arcade hit: the menu confirm, and punch() without recordings. */
function synthPunch(p: number, vol: number, delay = 0): void {
  const heavy = p > 0.6;
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime + delay;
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
  if (sample(p > 0.5 ? 'swing-heavy' : 'swing-light', vol * SWING_GAIN * (0.8 + p * 0.3), { delay })) return;
  airSweep(0.1 + p * 0.12, vary(1400 - p * 800), vary(4200 - p * 1600), vol * (0.7 + p * 0.5), delay);
}

/** Block (recorded). */
export function guard(vol = 0.6): void {
  sample('block', vol);
}

/**
 * Parry (synthesized): a bright glassy ring, a few detuned bells fading with echo, over a dry tick and
 * a soft thud, so it reads as "caught" and not as a hit or a block. A recorded blade ring sits under it.
 */
export function parryRing(vol = 0.5): void {
  cue('parry', vol * 0.7);
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime;
  burst(ac, t, 'highpass', 7000, 0.8, 0.025, vol * 0.5);
  thump(ac, t, 320, 140, 0.09, vol * 0.4);
  for (const [f, v, dur] of [
    [1760, 1, 0.55],
    [2637, 0.6, 0.45],
    [3520, 0.35, 0.35],
    [5274, 0.18, 0.25],
  ] as const) {
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(vary(f, 0.01), t);
    // a slight wobble, like a struck glass
    const lfo = ac.createOscillator();
    const depth = ac.createGain();
    lfo.frequency.value = 7;
    depth.gain.value = f * 0.004;
    lfo.connect(depth).connect(osc.frequency);
    osc.connect(env(ac, t, vol * 0.35 * v, dur, 0.002, true));
    osc.start(t);
    lfo.start(t);
    osc.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
  }
}

/** Two attacks clashing, or a throw broken (recorded). */
export function clang(vol = 0.7): void {
  sample('clash', vol);
}

/** Special move being launched (recorded). */
export function energy(vol = 0.7, delay = 0): void {
  sample('special', vol, { delay });
}

/** Knockout: the strongest hit, the recorded cinematic impact and, a moment later, the body falling. */
export function knockout(vol = 0.8): void {
  punch(1, vol);
  cue('impact', vol * IMPACT_GAIN);
  cue('fall', vol * FALL_GAIN, FALL_DELAY);
}

/** "Perfect" boom: the recorded cinematic boom. */
export function boom(vol = 0.9): void {
  cue('boom', vol);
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

/** Confirm in the menus, synthesized on purpose: medium arcade hit + short palm-muted guitar chord. */
export function confirmHit(vol = 0.5): void {
  menuFeel?.('confirm');
  synthPunch(0.55, vol);
  mutedStab(45, 0.16, 0.5);
}

/** Back / cancel in the menus (synthesized): two quick square notes falling, softer than the confirm. */
export function cancelHit(vol = 0.11): void {
  menuFeel?.('move');
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime;
  for (const [f, at] of [
    [1318, 0],
    [784, 0.065],
  ] as const) {
    const osc = ac.createOscillator();
    osc.type = 'square';
    osc.frequency.value = f;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    osc.connect(lp).connect(env(ac, t + at, vol, 0.09, 0.001));
    osc.start(t + at);
    osc.stop(t + at + 0.11);
  }
}

/** Synth guitar chord (fifth + octave), palm-muted: low and dry. */
function mutedStab(rootMidi: number, vol: number, dur: number): void {
  const ac = audioContext();
  if (!ac) return;
  const t = ac.currentTime;
  const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
  const f = ac.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(1200, t);
  f.frequency.exponentialRampToValueAtTime(400, t + dur);
  const dist = drive(ac, 8);
  dist.connect(f).connect(env(ac, t, vol, dur, 0.004, true));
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

/** Fight start: the recorded cinematic impact, to go with "LUTEM!". */
export function fightHit(): void {
  cue('impact', 0.75);
}
