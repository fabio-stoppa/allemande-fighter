// How loud a recording is and when: lets the game play different recordings at one level, right on the blow.

/** Seconds into a recording where it first gets about as loud as it ever does (within 3 dB, in 10 ms steps). */
export function loudPoint(samples: Float32Array, rate: number): number {
  const size = Math.max(1, Math.round(rate / 100));
  const energy = blocks(samples, size);
  const top = energy.reduce((a, b) => Math.max(a, b), 0);
  return top > 0 ? (energy.findIndex(e => e >= top / 2) * size) / rate : 0;
}

/** Lows under this count less (Hz): the ear barely hears them, small speakers don't play them. */
const LOWS = 150;

/** Loudness of the loudest 100 ms (dB, 0 = full scale): what makes a short sound feel loud. -Infinity: silence. */
export function loudLevel(samples: Float32Array, rate: number): number {
  const size = Math.max(1, Math.round(rate / 100));
  const keep = Math.exp((-2 * Math.PI * LOWS) / rate);
  let low = 0;
  const high = samples.map(x => {
    low = keep * low + (1 - keep) * x;
    return x - low;
  });
  const energy = blocks(high, size);
  let top = 0;
  for (let i = 0; i < energy.length; i++) {
    let sum = 0;
    for (let j = i; j < Math.min(i + 10, energy.length); j++) sum += energy[j];
    top = Math.max(top, sum);
  }
  return 10 * Math.log10(top / (size * 10));
}

/** Most a quiet recording is turned up (dB): past this its noise would come up too. */
const MAX_BOOST = 10;

/** The gain that plays a recording of `level` dB at `target` dB. */
export function evenGain(level: number, target: number): number {
  return Number.isFinite(level) ? 10 ** (Math.min(MAX_BOOST, target - level) / 20) : 1;
}

/** The energy of each `size` samples in a row. */
function blocks(samples: Float32Array, size: number): number[] {
  const energy: number[] = [];
  for (let i = 0; i < samples.length; i += size) {
    let sum = 0;
    for (let j = i; j < Math.min(i + size, samples.length); j++) sum += samples[j] ** 2;
    energy.push(sum);
  }
  return energy;
}
