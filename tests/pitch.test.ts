// Announcer pitch shift: same duration, deeper pitch.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pitchShift } from '../src/engine/pitch.ts';

const SR = 48000;
const sine = (hz: number, seconds: number) =>
  Float32Array.from({ length: SR * seconds }, (_, i) => Math.sin((2 * Math.PI * hz * i) / SR));

/** Frequency estimated from (rising) zero crossings, away from the ends. */
function frequency(x: Float32Array): number {
  const a = Math.floor(x.length * 0.2);
  const b = Math.floor(x.length * 0.8);
  let n = 0;
  for (let i = a + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) n++;
  return n / ((b - a) / SR);
}

describe('pitchShift', () => {
  it('keeps the duration', () => {
    const x = sine(220, 1.3);
    assert.equal(pitchShift(x, SR, -2.5).length, x.length);
  });

  it('lowers the pitch by the requested amount', () => {
    const out = pitchShift(sine(220, 1), SR, -12);
    assert.ok(Math.abs(frequency(out) - 110) < 4, `expected ~110 Hz, got ${frequency(out)}`);
  });

  it('does not clip the volume', () => {
    const out = pitchShift(sine(300, 1), SR, -2.5);
    const peak = out.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak < 1.3, `peak ${peak}`);
  });

  it('zero semitones returns the same signal', () => {
    const x = sine(220, 0.2);
    assert.equal(pitchShift(x, SR, 0), x);
  });
});
