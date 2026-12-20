// Muda o tom de uma gravação sem mudar a duração (voz de locutor mais grave, sem ficar arrastada).
// Em dois passos:
//   1. reamostra: tocar mais devagar deixa a voz mais grave, mas também mais longa;
//   2. WSOLA: volta à duração original juntando pedacinhos de ~40 ms com sobreposição; cada pedaço
//      é procurado ali perto, onde ele "encaixa" melhor no anterior, para não aparecer zumbido.
// Função pura (sem navegador), para dar para testar.

/** `semitones` negativo = mais grave. Devolve um sinal do mesmo tamanho de `x`. */
export function pitchShift(
  x: Float32Array<ArrayBuffer>,
  sampleRate: number,
  semitones: number,
): Float32Array<ArrayBuffer> {
  if (!semitones || x.length < 4) return x;
  const r = 2 ** (semitones / 12);

  // 1. reamostragem (interpolação linear): lê `x` a r amostras por amostra
  const yLen = Math.max(2, Math.floor((x.length - 1) / r));
  const y = new Float32Array(yLen);
  for (let i = 0; i < yLen; i++) {
    const p = i * r;
    const k = Math.floor(p);
    const f = p - k;
    y[i] = x[k] * (1 - f) + (x[k + 1] ?? 0) * f;
  }

  // 2. WSOLA: estica/encolhe `y` de volta para o tamanho de `x`
  const N = Math.max(64, Math.round(sampleRate * 0.04) & ~1); // janela de ~40 ms
  const hs = N / 2; // passo de saída (janela de Hann com 50% de sobreposição soma 1)
  const ha = hs / r; // passo de leitura
  const search = Math.round(sampleRate * 0.01); // procura o encaixe até ±10 ms
  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);

  const outLen = x.length;
  const out = new Float32Array(outLen + N);
  const maxPos = Math.max(0, yLen - N);
  let prev = 0;
  for (let m = 0; m * hs < outLen; m++) {
    let pos = 0;
    if (m > 0) {
      // o que viria naturalmente depois do pedaço anterior
      const target = Math.min(prev + hs, maxPos);
      const nominal = Math.round(m * ha);
      const lo = Math.max(0, nominal - search);
      const hi = Math.min(maxPos, nominal + search);
      let best = -Infinity;
      pos = Math.min(Math.max(nominal, 0), maxPos);
      // correlação (em amostras pulando de 4 em 4, e posições de 2 em 2: rápido e suficiente para voz)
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
