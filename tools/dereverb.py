#!/usr/bin/env python3
"""Takes the room's echo off a voice recording (clean-voice.sh runs it with DRY=1).

  uv run --with numpy tools/dereverb.py input.ogg output.wav

The late echo at each moment is close to a faded copy of the sound a little earlier: it is estimated per
frequency from the past frames and turned down. Needs ffmpeg.
"""
import subprocess
import sys

import numpy as np

RATE = 48000
SIZE = 1024
HOP = 256
T60 = 0.5  # how long the room takes to fade 60 dB (s)
DELAY = 0.04  # sound older than this counts as echo (s)
AMOUNT = 1.6  # how hard the estimated echo is taken off
FLOOR = 0.08  # the most a frequency is turned down (-22 dB): lower starts to sound watery


def dereverb(x: np.ndarray) -> np.ndarray:
    win = np.sqrt(np.hanning(SIZE + 1)[:-1])
    padded = np.pad(x, (SIZE, SIZE + HOP))
    count = (len(padded) - SIZE) // HOP + 1
    spec = np.array([np.fft.rfft(win * padded[i * HOP : i * HOP + SIZE]) for i in range(count)])
    power = np.abs(spec) ** 2
    smooth = power.copy()
    for i in range(1, count):
        smooth[i] = 0.6 * smooth[i - 1] + 0.4 * power[i]
    late = np.zeros_like(power)
    frames = round(DELAY * RATE / HOP)
    late[frames:] = smooth[:-frames] * 10 ** (-6 * DELAY / T60)
    gain = np.sqrt(np.clip(1 - AMOUNT * late / (smooth + 1e-12), FLOOR**2, 1))
    for i in range(1, count):  # no fluttering: the gain closes gradually, opens at once
        gain[i] = np.maximum(gain[i], 0.6 * gain[i - 1])
    out = np.zeros(len(padded))
    for i in range(count):
        out[i * HOP : i * HOP + SIZE] += win * np.fft.irfft(spec[i] * gain[i], SIZE)
    return out[SIZE : SIZE + len(x)] * HOP / (SIZE / 2)


def main() -> None:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    src, dst = sys.argv[1:]
    raw = ["-f", "f32le", "-ar", str(RATE), "-ac", "1"]
    pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", src, *raw, "-"], capture_output=True, check=True).stdout
    dry = dereverb(np.frombuffer(pcm, np.float32).astype(float)).astype(np.float32)
    subprocess.run(["ffmpeg", "-v", "error", "-y", *raw, "-i", "-", "-c:a", "pcm_f32le", dst], input=dry.tobytes(), check=True)


if __name__ == "__main__":
    main()
