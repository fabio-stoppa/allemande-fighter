// Fight announcer ("ROUND 1... LUTEM!").
// With recordings (public/announcer/ and each teacher's "select"), plays the recorded voice through
// a modern fighting-game announcer effect: centered but widened into a fake stereo,
// full and compressed, in a large stereo arena reverb, with a subtle echo that
// bounces side to side ("Nocaute!" gets more echo and arena). The recordings stay "dry"
// (tools/clean-voice.sh only cleans them); the effect is done entirely here, on the fly.
// A line without a recording stays silent (the on-screen banner still shows).
import { audioContext, mixOutput } from './audio.ts';
import { onSettingsChange, voiceLevel } from './settings.ts';

// ---------- recordings ----------

/** Volume of the recorded voice (before the effects volume from the options). */
const VOICE_VOLUME = 0.35;
/** How much of the signal goes to the echo and the reverb. */
const ECHO_SEND = 0.14;
const REVERB_SEND = 0.36;
/** Time between echo repeats (s) and how much each repeat comes back (0 to 1). */
const ECHO_TIME = 0.16;
const ECHO_FEEDBACK = 0.3;
/** Reverb tail length (s) and pre-delay (s; larger = bigger room). */
const REVERB_TIME = 3;
const PRE_DELAY = 0.045;
/** Low-end weight of the voice, at ~140 Hz (dB). */
const WEIGHT_DB = 3;
/** Big lines ("Nocaute!"): how much extra goes to the echo and the reverb. */
const BIG_ECHO = 0.35;
const BIG_REVERB = 0.3;
/** Mid boost at ~1 kHz, PA-system voice (dB). */
const HORN_DB = 3;
/** High boost above ~5.5 kHz (dB). */
const AIR_DB = 4;
/** How much of the exciter (saturated highs) goes into the voice (0 = off). */
const EXCITER = 0.12;
/**
 * Fake stereo: a delayed copy of the voice (above WIDTH_HZ) goes in at +WIDTH on the left and -WIDTH
 * on the right. It sounds wider and cancels out in mono. 0 = mono; above ~0.7 it starts to sound phasey.
 */
const WIDTH = 0.5;
const WIDTH_DELAY = 0.013;
const WIDTH_HZ = 350;
/** Pause between two consecutive recorded lines (s). */
const GAP = 0.08;

/**
 * Downloads and decodes a recording. null if the file doesn't exist or isn't audio.
 * Decodes in an OfflineAudioContext: works before the first touch (with sound still blocked).
 */
export async function loadClip(url: string): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bytes = await res.arrayBuffer();
    return await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes);
  } catch {
    return null;
  }
}

/** Synthetic reverb: noise decaying in volume and getting duller; one noise per channel, to open up in stereo. */
function hallImpulse(ac: AudioContext): AudioBuffer {
  const len = Math.round(ac.sampleRate * REVERB_TIME);
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      // one-pole low-pass filter, closing over time: the end of the tail goes dark
      const a = 0.55 - 0.47 * k;
      low += a * (Math.random() * 2 - 1 - low);
      d[i] = low * (1 - k) ** 3.2;
    }
  }
  return buf;
}

interface Chain {
  input: AudioNode;
  /** direct inputs of the echo and reverb (so the big lines can send more) */
  echoIn: AudioNode;
  reverbIn: AudioNode;
  master: GainNode;
}
const chains = new WeakMap<AudioContext, Chain>();
let master: GainNode | null = null;
onSettingsChange(() => {
  if (master) master.gain.value = VOICE_VOLUME * voiceLevel();
});

/** Builds (once) the announcer effect. */
function chain(ac: AudioContext): Chain {
  let c = chains.get(ac);
  if (c) return c;
  const out = ac.createGain();
  out.gain.value = VOICE_VOLUME * voiceLevel();
  out.connect(mixOutput(ac));
  master = out;

  // voice: cuts the lows, boosts presence, saturates lightly and compresses hard (the voice "in your face")
  const input = ac.createGain();
  const hp = ac.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 85;
  const body = ac.createBiquadFilter();
  body.type = 'peaking';
  body.frequency.value = 140;
  body.Q.value = 0.8;
  body.gain.value = WEIGHT_DB;
  const presence = ac.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 2800;
  presence.Q.value = 1;
  presence.gain.value = 4;
  const grit = ac.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 1.6) / Math.tanh(1.6);
  }
  grit.curve = curve;
  grit.oversample = '2x';
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -20;
  comp.knee.value = 4;
  comp.ratio.value = 5;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  // brightness: high shelf (the "air" of the announcer voice)
  const air = ac.createBiquadFilter();
  air.type = 'highshelf';
  air.frequency.value = 5500;
  air.gain.value = AIR_DB;
  // "horn": a slight mid boost, like a voice coming out of the gym's PA system
  const horn = ac.createBiquadFilter();
  horn.type = 'peaking';
  horn.frequency.value = 1000;
  horn.Q.value = 1.2;
  horn.gain.value = HORN_DB;
  input.connect(hp).connect(body).connect(horn).connect(presence).connect(air).connect(grit).connect(comp);
  // exciter: the saturated highs separately and summed back very quietly; they create bright
  // harmonics that make the voice "cut" over the music, without just raising the hiss
  const exHp = ac.createBiquadFilter();
  exHp.type = 'highpass';
  exHp.frequency.value = 3000;
  const exDrive = ac.createWaveShaper();
  const exCurve = new Float32Array(1024);
  for (let i = 0; i < exCurve.length; i++) {
    const x = (i / (exCurve.length - 1)) * 2 - 1;
    exCurve[i] = Math.tanh(x * 5);
  }
  exDrive.curve = exCurve;
  exDrive.oversample = '4x';
  const exGain = ac.createGain();
  exGain.gain.value = EXCITER;
  presence.connect(exHp).connect(exDrive).connect(exGain).connect(comp);
  // the dry voice is mono: it comes out the same on both sides (center)
  comp.connect(out);

  // width: side signal = delayed highs, +left / -right (mid/side: the mono sum stays the plain voice)
  const sideHp = ac.createBiquadFilter();
  sideHp.type = 'highpass';
  sideHp.frequency.value = WIDTH_HZ;
  const sideDelay = ac.createDelay(0.05);
  sideDelay.delayTime.value = WIDTH_DELAY;
  const sideL = ac.createGain();
  sideL.gain.value = WIDTH;
  const sideR = ac.createGain();
  sideR.gain.value = -WIDTH;
  const sides = ac.createChannelMerger(2);
  comp.connect(sideHp).connect(sideDelay);
  sideDelay.connect(sideL).connect(sides, 0, 0);
  sideDelay.connect(sideR).connect(sides, 0, 1);
  sides.connect(out);

  // ping-pong echo: each repeat alternates left/right and comes back weaker and duller
  const echoSend = ac.createGain();
  echoSend.gain.value = ECHO_SEND;
  const echoHp = ac.createBiquadFilter();
  echoHp.type = 'highpass';
  echoHp.frequency.value = 300;
  const left = ac.createDelay(1);
  left.delayTime.value = ECHO_TIME;
  const right = ac.createDelay(1);
  right.delayTime.value = ECHO_TIME;
  const dark = ac.createBiquadFilter();
  dark.type = 'lowpass';
  dark.frequency.value = 3200;
  const feedback = ac.createGain();
  feedback.gain.value = ECHO_FEEDBACK;
  const merge = ac.createChannelMerger(2);
  comp.connect(echoSend).connect(echoHp).connect(left);
  left.connect(right);
  right.connect(dark).connect(feedback).connect(left);
  left.connect(merge, 0, 0);
  right.connect(merge, 0, 1);
  merge.connect(out);

  // large stereo arena reverb, with pre-delay (the voice arrives before the room)
  const revSend = ac.createGain();
  revSend.gain.value = REVERB_SEND;
  const pre = ac.createDelay(0.1);
  pre.delayTime.value = PRE_DELAY;
  const reverb = ac.createConvolver();
  reverb.buffer = hallImpulse(ac);
  comp.connect(revSend).connect(pre).connect(reverb).connect(out);
  // the echo also reverberates a bit (the repeats don't sound "glued" to the wall)
  const echoToRev = ac.createGain();
  echoToRev.gain.value = 0.5;
  merge.connect(echoToRev).connect(pre);

  c = { input, echoIn: echoHp, reverbIn: pre, master: out };
  chains.set(ac, c);
  return c;
}

let playing: AudioBufferSourceNode[] = [];

/** Plays a recording through the announcer effect `delay` s from now. Returns when it ends (s from now). */
function playClip(ac: AudioContext, clip: AudioBuffer, delay: number, big = false): number {
  const src = ac.createBufferSource();
  src.buffer = clip;
  const c = chain(ac);
  src.connect(c.input);
  if (big) {
    for (const [to, amount] of [
      [c.echoIn, BIG_ECHO],
      [c.reverbIn, BIG_REVERB],
    ] as const) {
      const g = ac.createGain();
      g.gain.value = amount;
      src.connect(g).connect(to);
    }
  }
  src.start(ac.currentTime + delay);
  src.onended = () => {
    playing = playing.filter(s => s !== src);
  };
  playing.push(src);
  return delay + clip.duration;
}

// ---------- the announcer ----------

export interface Call {
  /** the line's recording; without it, the line stays silent */
  clip?: AudioBuffer | null;
  /** big line ("Nocaute!"): more echo and more arena */
  big?: boolean;
}

/** Plays the recorded lines in sequence. The previous one ends underneath ("Round threee" flows into "Lutem!", as in the arcade). */
export function announce(...calls: Call[]): void {
  if (voiceLevel() <= 0) return;
  const ac = audioContext();
  if (!ac) return;
  let at = 0; // when the next line starts (s from now)
  for (const c of calls) if (c.clip) at = playClip(ac, c.clip, at, c.big) + GAP;
}

/** Silences the announcer (when leaving the fight or pausing). */
export function silenceAnnouncer(): void {
  for (const s of playing) {
    try {
      s.stop();
    } catch {
      // hadn't started yet
    }
  }
  playing = [];
}

/**
 * "Round dois", or "Round final!" when whoever wins this one takes the fight. Uses the recording
 * "round-final" (on the final round) or "round-N" if they exist.
 */
export function roundCall(round: number, final: boolean, clips: AnnouncerClips): Call {
  return { clip: (final ? clips['round-final'] : undefined) ?? clips[`round-${round}`] ?? null };
}

/** Announcer recordings, by line name in public/announcer/announcer.json. */
export type AnnouncerClips = Partial<Record<string, AudioBuffer>>;
