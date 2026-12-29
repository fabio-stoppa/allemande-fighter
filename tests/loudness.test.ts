import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { evenGain, loudLevel, loudPoint } from '../src/core/loudness.ts';

describe('loudPoint', () => {
  it('finds where a recording reaches its full volume', () => {
    // 1 kHz: 50 ms of silence, 50 ms quiet, then loud
    const samples = Float32Array.from({ length: 300 }, (_, i) => (i < 50 ? 0 : i < 100 ? 0.2 : 0.9));
    assert.equal(loudPoint(samples, 1000), 0.1);
  });

  it('takes silence as starting at once', () => {
    assert.equal(loudPoint(new Float32Array(100), 1000), 0);
    assert.equal(loudPoint(new Float32Array(0), 1000), 0);
  });
});

describe('loudLevel', () => {
  const tone = (hz: number, vol: number, seconds = 0.3) =>
    Float32Array.from({ length: 8000 * seconds }, (_, i) => vol * Math.sin((2 * Math.PI * hz * i) / 8000));

  it('goes up 6 dB when the sound doubles', () => {
    const up = loudLevel(tone(1000, 0.8), 8000) - loudLevel(tone(1000, 0.4), 8000);
    assert.ok(Math.abs(up - 6.02) < 0.01);
  });

  it('goes by the loudest moment, not by the silence around it', () => {
    const alone = tone(1000, 0.5);
    const padded = new Float32Array(8000);
    padded.set(alone, 4000);
    assert.ok(Math.abs(loudLevel(padded, 8000) - loudLevel(alone, 8000)) < 0.1);
  });

  it('counts deep lows less', () => {
    assert.ok(loudLevel(tone(50, 0.5), 8000) < loudLevel(tone(1000, 0.5), 8000) - 6);
  });
});

describe('evenGain', () => {
  it('brings a recording to the target level', () => {
    assert.ok(Math.abs(evenGain(-10, -16) - 0.501) < 0.001);
    assert.equal(evenGain(-16, -16), 1);
  });

  it('turns a very quiet one up only so far, and leaves silence alone', () => {
    assert.equal(evenGain(-60, -16), evenGain(-40, -16));
    assert.equal(evenGain(loudLevel(new Float32Array(100), 1000), -16), 1);
  });
});
