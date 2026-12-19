// Locutor da luta ("ROUND 1... LUTEM!"), falado pela voz do próprio navegador (Web Speech API).
// Usa a voz em português se tiver; fala grave e devagar, como locutor de fliperama.
// Se o navegador não tiver nenhuma voz, o jogo segue em silêncio.
import { sfxLevel } from './settings.ts';

const synth: SpeechSynthesis | null = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
let voice: SpeechSynthesisVoice | null = null;

/** Escolhe a melhor voz: português do Brasil > português > a padrão. Prefere as vozes "naturais"/online, que soam melhor. */
function pickVoice(): void {
  if (!synth) return;
  const all = synth.getVoices();
  const score = (v: SpeechSynthesisVoice) => {
    const lang = v.lang.toLowerCase().replace('_', '-');
    let s = lang === 'pt-br' ? 100 : lang.startsWith('pt') ? 60 : 0;
    if (/natural|neural|google|online/i.test(v.name)) s += 10;
    if (/male|masculin|daniel|antonio|ricardo|felipe/i.test(v.name)) s += 3;
    return s;
  };
  voice = all.sort((a, b) => score(b) - score(a))[0] ?? null;
}
if (synth) {
  pickVoice();
  // no Chrome a lista de vozes chega depois de a página abrir
  synth.addEventListener?.('voiceschanged', pickVoice);
}

export interface Call {
  /** o que falar */
  text: string;
  /** velocidade (1 = normal) */
  rate?: number;
  /** tom (1 = normal; menor = mais grave) */
  pitch?: number;
}

/** Fala as frases em sequência, cortando o que o locutor ainda estivesse falando. */
export function announce(...calls: Call[]): void {
  if (!synth) return;
  synth.cancel();
  if (sfxLevel() <= 0) return;
  for (const c of calls) {
    const u = new SpeechSynthesisUtterance(c.text);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = 'pt-BR';
    }
    u.rate = c.rate ?? 0.9;
    u.pitch = c.pitch ?? 0.55;
    u.volume = sfxLevel();
    synth.speak(u);
  }
}

/** Cala o locutor (ao sair da luta). */
export function silenceAnnouncer(): void {
  synth?.cancel();
}

const NUMBERS = ['um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];

/** "Round dois", ou "Round final!" quando quem vencer esse leva a luta. */
export function roundCall(round: number, final: boolean): Call {
  return final ? { text: 'Round final!', rate: 0.85 } : { text: `Round ${NUMBERS[round - 1] ?? round}`, rate: 0.85 };
}
