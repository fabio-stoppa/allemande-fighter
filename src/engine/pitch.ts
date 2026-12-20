// Changes a recording's pitch without changing its duration (deeper announcer voice, without dragging).
// In two steps:
//   1. resample: playing slower makes the voice deeper, but also longer;
//   2. WSOLA: returns to the original duration by joining ~40 ms chunks with overlap; each chunk
//      is searched for nearby, where it "fits" best with the previous one, so no buzz appears.
// Pure function (no browser), so it can be tested.

/** Negative `semitones` = deeper. Returns a signal the same length as `x`. */
export function pitchShift(
  x: Float32Array<ArrayBuffer>,
  sampleRate: number,
  semitones: number,
): Float32Array<ArrayBuffer> {
  if (!semitones || x.length < 4) return x;
  const r = 2 ** (semitones / 12);

  // 1. resampling (linear interpolation): reads `x` at r samples per sample
  const yLen = Math.max(2, Math.floor((x.length - 1) / r));
  const y = new Float32Array(yLen);
  for (let i = 0; i < yLen; i++) {
    const p = i * r;
    const k = Math.floor(p);
    const f = p - k;
    y[i] = x[k] * (1 - f) + (x[k + 1] ?? 0) * f;
  }

  // 2. WSOLA: stretches/shrinks `y` back to the length of `x`
  const N = Math.max(64, Math.round(sampleRate * 0.04) & ~1); // ~40 ms window
  const hs = N / 2; // output hop (a Hann window with 50% overlap sums to 1)
  const ha = hs / r; // read hop
  const search = Math.round(sampleRate * 0.01); // searches for the fit within ±10 ms
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);

  const outLen = x.length;
  const out = new Float32Array(outLen + N);
  const maxPos = Math.max(0, yLen - N);
  let prev = 0;
  for (let m = 0; m * hs < outLen; m++) {
    let pos = 0;
    if (m > 0) {
      // what would naturally come after the previous chunk
      const target = Math.min(prev + hs, maxPos);
      const nominal = Math.round(m * ha);
      const lo = Math.max(0, nominal - search);
      const hi = Math.min(maxPos, nominal + search);
      let best = -Infinity;
      pos = Math.min(Math.max(nominal, 0), maxPos);
      // correlation (sampling every 4th sample, and positions every 2nd: fast and good enough for voice)
      for (let k = lo; k <= hi; k += 2) {
        let c = 0;
        for (let i = 0; i < N; i += 4) c += y[k + i] * y[target + i];
        if (c > best) {
          best = c;
          pos = k;
        }
      }
    }
    const at = m * hs;
    for (let i = 0; i < N; i++) out[at + i] += (y[pos + i] ?? 0) * win[i];
    prev = pos;
  }
  return out.slice(0, outLen);
}
