// Locutor da luta ("ROUND 1... LUTEM!").
// Com gravação (public/announcer/ e o "select" de cada professor), toca a voz gravada passando
// por um efeito de locutor de jogo de luta moderno: voz mais grave (tom abaixado), mono no meio,
// encorpada e comprimida, numa reverberação grande de arena em estéreo, com um eco discreto que
// pula de um lado para o outro (o "Nocaute!" ganha mais eco e arena). As gravações ficam "secas"
// (tools/clean-voice.sh só limpa); o efeito é todo feito aqui, na hora.
// Frase sem gravação fica em silêncio (o letreiro na tela continua aparecendo).
import { audioContext } from './audio.ts';
import { pitchShift } from './pitch.ts';
import { onSettingsChange, sfxLevel } from './settings.ts';

// ---------- gravações ----------

/** Volume da voz gravada (antes do volume de efeitos das opções). */
const VOICE_VOLUME = 0.35;
/** Tom da voz em semitons (negativo = mais grave; a duração não muda). */
const PITCH = -2.5;
/** Quanto do sinal vai para o eco e para a reverberação. */
const ECHO_SEND = 0.14;
const REVERB_SEND = 0.36;
/** Tempo entre as repetições do eco (s) e quanto cada repetição volta (0 a 1). */
const ECHO_TIME = 0.16;
const ECHO_FEEDBACK = 0.3;
/** Duração da cauda da reverberação (s) e o pré-atraso (s; maior = sala maior). */
const REVERB_TIME = 3;
const PRE_DELAY = 0.045;
/** Peso no grave da voz, em ~140 Hz (dB). */
const WEIGHT_DB = 3;
/** Falas grandes (o "Nocaute!"): quanto a mais vai para o eco e para a reverberação. */
const BIG_ECHO = 0.35;
const BIG_REVERB = 0.3;
/** Realce dos médios em ~1 kHz, voz de sistema de som (dB). */
const HORN_DB = 3;
/** Reforço dos agudos acima de ~5,5 kHz (dB). */
const AIR_DB = 4;
/** Quanto do excitador (agudos saturados) entra na voz (0 = desligado). */
const EXCITER = 0.12;
/** Pausa entre duas falas gravadas seguidas (s). */
const GAP = 0.08;

/**
 * Baixa e decodifica uma gravação. null se o arquivo não existir ou não for áudio.
 * Decodifica num OfflineAudioContext: funciona antes do primeiro toque (com o som ainda bloqueado).
 */
export async function loadClip(url: string): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bytes = await res.arrayBuffer();
    const clip = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes);
    // voz mais grave, já na hora de carregar (uma vez só)
    const low = pitchShift(clip.getChannelData(0), clip.sampleRate, PITCH);
    const shifted = new AudioBuffer({ length: low.length, sampleRate: clip.sampleRate, numberOfChannels: 1 });
    shifted.copyToChannel(low, 0);
    return shifted;
  } catch {
    return null;
  }
}

/** Reverberação sintética: ruído caindo de volume e ficando mais abafado; um ruído por canal, para abrir em estéreo. */
function hallImpulse(ac: AudioContext): AudioBuffer {
  const len = Math.round(ac.sampleRate * REVERB_TIME);
  const buf = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      // filtro passa-baixa de um polo, fechando com o tempo: o fim da cauda fica escuro
      const a = 0.55 - 0.47 * k;
      low += a * (Math.random() * 2 - 1 - low);
      d[i] = low * (1 - k) ** 3.2;
    }
  }
  return buf;
}

interface Chain {
  input: AudioNode;
  /** entradas diretas do eco e da reverberação (para as falas grandes mandarem mais) */
  echoIn: AudioNode;
  reverbIn: AudioNode;
  master: GainNode;
}
const chains = new WeakMap<AudioContext, Chain>();
let master: GainNode | null = null;
onSettingsChange(() => {
  if (master) master.gain.value = VOICE_VOLUME * sfxLevel();
});

/** Monta (uma vez) o efeito de locutor. */
function chain(ac: AudioContext): Chain {
  let c = chains.get(ac);
  if (c) return c;
  const out = ac.createGain();
  out.gain.value = VOICE_VOLUME * sfxLevel();
  out.connect(ac.destination);
  master = out;

  // voz: corta o grave, realça a presença, satura de leve e comprime forte (a voz "na cara")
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
  // brilho: prateleira de agudos (o "ar" da voz de locutor)
  const air = ac.createBiquadFilter();
  air.type = 'highshelf';
  air.frequency.value = 5500;
  air.gain.value = AIR_DB;
  // "corneta": um leve realce nos médios, como voz saindo do sistema de som do ginásio
  const horn = ac.createBiquadFilter();
  horn.type = 'peaking';
  horn.frequency.value = 1000;
  horn.Q.value = 1.2;
  horn.gain.value = HORN_DB;
  input.connect(hp).connect(body).connect(horn).connect(presence).connect(air).connect(grit).connect(comp);
  // excitador: os agudos saturados à parte e somados de volta bem baixinho; criam harmônicos
  // brilhantes que deixam a voz "cortando" por cima da música, sem só aumentar o chiado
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
  // a voz seca é mono: sai igual nos dois lados (no meio)
  comp.connect(out);

  // eco pingue-pongue: cada repetição alterna esquerda/direita e volta mais fraca e abafada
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

  // reverberação grande de arena, em estéreo, com pré-atraso (a voz chega antes da sala)
  const revSend = ac.createGain();
  revSend.gain.value = REVERB_SEND;
  const pre = ac.createDelay(0.1);
  pre.delayTime.value = PRE_DELAY;
  const reverb = ac.createConvolver();
  reverb.buffer = hallImpulse(ac);
  comp.connect(revSend).connect(pre).connect(reverb).connect(out);
  // o eco também reverbera um pouco (as repetições não soam "coladas" na parede)
  const echoToRev = ac.createGain();
  echoToRev.gain.value = 0.5;
  merge.connect(echoToRev).connect(pre);

  c = { input, echoIn: echoHp, reverbIn: pre, master: out };
  chains.set(ac, c);
  return c;
}

let playing: AudioBufferSourceNode[] = [];

/** Toca uma gravação no efeito de locutor daqui a `delay` s. Devolve quando ela termina (s a partir de agora). */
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

// ---------- o locutor ----------

export interface Call {
  /** a gravação da frase; sem ela, a frase fica em silêncio */
  clip?: AudioBuffer | null;
  /** fala grande (o "Nocaute!"): mais eco e mais arena */
  big?: boolean;
}

/** Toca as frases gravadas em sequência. A anterior termina por cima (o "Round trêês" emenda no "Lutem!", como no fliperama). */
export function announce(...calls: Call[]): void {
  if (sfxLevel() <= 0) return;
  const ac = audioContext();
  if (!ac) return;
  let at = 0; // quando a próxima frase começa (s a partir de agora)
  for (const c of calls) if (c.clip) at = playClip(ac, c.clip, at, c.big) + GAP;
}

/** Cala o locutor (ao sair da luta ou pausar). */
export function silenceAnnouncer(): void {
  for (const s of playing) {
    try {
      s.stop();
    } catch {
      // ainda não tinha começado
    }
  }
  playing = [];
}

/**
 * "Round dois", ou "Round final!" quando quem vencer esse leva a luta. Usa a gravação
 * "round-final" (no round final) ou "round-N" se existirem.
 */
export function roundCall(round: number, final: boolean, clips: AnnouncerClips): Call {
  return { clip: (final ? clips['round-final'] : undefined) ?? clips[`round-${round}`] ?? null };
}

/** Gravações do locutor, pelo nome da frase em public/announcer/announcer.json. */
export type AnnouncerClips = Partial<Record<string, AudioBuffer>>;
