#!/usr/bin/env python3
"""Layers downloaded sound effects into finished game sounds (needs ffmpeg and numpy).

    uv run --with numpy tools/mix_sfx.py [--src ~/Downloads/sfx] [--only tio-gui] [--out public]

Each recipe below is one output file: its length, its level and its layers. Every layer is first brought to the
same loudness (its loudest 50 ms), so the dB written here are the real balance between layers. Edit and re-run.
"""

import argparse
import re
import subprocess
from pathlib import Path

import numpy as np

RATE = 44100
STEP = RATE // 100  # 10 ms
# Teacher files skip the effects bus, so they are matched by loudness (LUFS). The spin plays along with a special.
TEACHER = -20.4
RUSH = -23.0
PEAK = 10 ** (-1 / 20)

# Keeps the electric layers audible on small speakers: most of their energy is sub-bass.
ELECTRIC = "highpass=f=90,treble=g=5:f=3000"


def layer(name, db=0.0, at=0.0, start=None, af="highpass=f=35"):
    """name: glob in the source folder; at: when it comes in (s); start: where in the file (default: its onset)."""
    return {"name": name, "db": db, "at": at, "start": start, "af": af}


GUI = "fighters/tio-gui/sounds/"
CHAMY = "fighters/chamy/sounds/"

# output: (length in s, fade-out in s, layers)
RECIPES = {
    # Tio Gui: electricity and power beams
    GUI + "special-1.mp3": (1.4, 0.5, [layer("eletric_anime_projec_#1*"), layer("eletric,_sparks*#2*", -4, af=ELECTRIC)]),
    GUI + "special-2.mp3": (1.4, 0.5, [layer("power_beam*#2*"), layer("Fast,_energetic*#2*", -3, af=ELECTRIC)]),
    GUI + "special-3.mp3": (1.4, 0.5, [layer("power_beam*#3*", -2), layer("eletric,_sparks*#1*", af=ELECTRIC)]),
    GUI + "super-1.mp3": (3.0, 1.0, [
        layer("power_beam*#1*"),
        layer("eletric,_sparks*#3*", -2, af=ELECTRIC),
        layer("whoosh_orchestra_hit*#3*", -5),
    ]),
    GUI + "super-2.mp3": (3.0, 1.0, [
        layer("orchestra_hit*#4*"),
        layer("Anime_electric_whirl*#1*", -3, af=ELECTRIC),
        layer("*Devastating*", -6),
    ]),
    GUI + "rush-1.mp3": (2.6, 0.6, [layer("Anime_electric_whirl*#2*", af=ELECTRIC), layer("*Whirring*", -7)]),
    GUI + "rush-2.mp3": (2.6, 0.6, [layer("electric_whirl_anime*#1*", af=ELECTRIC), layer("*Whirring*", -6, start=2.0)]),
    # Chamy: lute, guitar and orchestra
    CHAMY + "special-1.mp3": (1.5, 0.6, [layer("Rapid,_multi*#2*"), layer("orchestra_hit*#1*", -6)]),
    CHAMY + "special-2.mp3": (1.5, 0.6, [layer("rapid_,_multi*#3*"), layer("spinning_guitar_soun*#1*", -5)]),
    CHAMY + "special-3.mp3": (1.5, 0.6, [layer("literally_throwing*"), layer("cinematic_attack*#2*", -5)]),
    CHAMY + "super-1.mp3": (3.0, 1.0, [
        layer("orchestra_hit*#3*"),
        layer("crashing_acou*#1*", -2, at=0.35),
        layer("*Devastating*", -7),
    ]),
    CHAMY + "super-2.mp3": (3.0, 1.0, [
        layer("Rapid,_multi*#2*"),
        layer("whoosh_orchestra_hit*#3*", -3),
        layer("Violent*634696*", -4, at=0.55),
    ]),
    CHAMY + "rush-1.mp3": (2.6, 0.6, [layer("spinning_guitar_soun*#3*"), layer("cinematic_spinning*#3*", -5)]),
    CHAMY + "rush-2.mp3": (2.6, 0.6, [layer("spinning_guitar_soun*#2*"), layer("cinematic_spinning*#1*", -4)]),
    # both: shared effects
    "sfx/jump-1.mp3": (0.5, 0.2, [layer("Realistic_jump*#1*")]),
    "sfx/jump-2.mp3": (0.5, 0.2, [layer("Realistic_jump*#2*")]),
    "sfx/jump-3.mp3": (0.5, 0.2, [layer("Realistic_jump*#3*")]),
    "sfx/parry-1.mp3": (0.8, 0.4, [layer("Anime_sword_parry*#3*", af="highpass=f=1200")]),
    "sfx/clash-2.mp3": (0.7, 0.3, [layer("Anime_sword_parry*#3*"), layer("*Sharp splinteri*", -6)]),
    "sfx/hit-heavy-6.mp3": (0.45, 0.2, [layer("Punching*#1*", start="hit1"), layer("Fast_whooshing*", -7, start="peak")]),
    "sfx/hit-heavy-7.mp3": (0.45, 0.2, [layer("Punching*#2*", start="hit1"), layer("Fast_whooshing*", -7, start="peak")]),
    "sfx/hit-medium-5.mp3": (0.4, 0.2, [layer("Punching*#3*", start="hit1")]),
    "sfx/hit-medium-6.mp3": (0.4, 0.2, [layer("Punching*#3*", start="hit2")]),
}


def rms(x, size):
    n = max(1, len(x) // size)
    return np.sqrt(np.array([np.mean(x[i * size : (i + 1) * size] ** 2) for i in range(n)]) + 1e-12)


def onset(env, k):
    """Walks back from step k to where the sound rises out of the quiet (-22 dB from it, at most 150 ms)."""
    low = max(0, k - 15)
    i = k
    while i > low and env[i - 1] > env[k] * 0.08:
        i -= 1
    return i


def begin(x, start):
    if isinstance(start, float):
        return int(start * RATE)
    env = rms(x, STEP)
    if start is None:
        return int(np.argmax(env > env.max() * 0.08)) * STEP
    # the loudest moment, or the nth hit in the file (hits are at least 250 ms apart)
    hits = []
    for k in np.argsort(-env):
        if env[k] < env.max() * 0.35:
            break
        if all(abs(k - h) > 25 for h in hits):
            hits.append(int(k))
    if start == "peak":
        return onset(env, hits[0]) * STEP
    return onset(env, sorted(hits)[int(start[3:]) - 1]) * STEP


def read(src, spec):
    found = sorted(src.glob(spec["name"]))
    if not found:
        raise SystemExit(f"no file matches {spec['name']} in {src}")
    if len(found) > 1 and not spec["name"].startswith("cinematic_attack"):
        raise SystemExit(f"{spec['name']} matches {len(found)} files")
    cmd = ["ffmpeg", "-v", "error", "-i", str(found[0]), "-af", spec["af"], "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"]
    x = np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, np.float32).astype(np.float64)
    return x[begin(x, spec["start"]) :]


def mix(src, length, fade, layers):
    out = np.zeros(int(length * RATE))
    for spec in layers:
        at = int(spec["at"] * RATE)
        x = read(src, spec)[: len(out) - at]
        out[at : at + len(x)] += x * 0.2 / rms(x, STEP * 5).max() * 10 ** (spec["db"] / 20)
    n = int(fade * RATE)
    out[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    out[:88] *= np.linspace(0, 1, 88)
    return out


def loudness(x):
    """Integrated loudness, in LUFS."""
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-"]
    run = subprocess.run([*cmd, "-af", "ebur128", "-f", "null", "-"], input=x.astype(np.float32).tobytes(), capture_output=True)
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", run.stderr.decode())[-1])


def soft_limit(x):
    """Rounds off only the peaks over -6 dB, never past PEAK."""
    y = x.copy()
    over = np.abs(x) > 0.5
    y[over] = np.sign(x[over]) * (0.5 + (PEAK - 0.5) * np.tanh((np.abs(x[over]) - 0.5) / (PEAK - 0.5)))
    return y


def to_loudness(x, target):
    gain = target - loudness(x)
    for _ in range(3):  # the limiter takes some loudness away: correct for it
        y = soft_limit(x * 10 ** (gain / 20))
        gain += target - loudness(y)
    return y


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--src", type=Path, default=Path.home() / "Downloads/sfx")
    ap.add_argument("--out", type=Path, default=Path("public"))
    ap.add_argument("--only", default="", help="only the outputs whose path has this text")
    args = ap.parse_args()
    for name, (length, fade, layers) in RECIPES.items():
        if args.only not in name:
            continue
        x = mix(args.src, length, fade, layers)
        if name.startswith("fighters/"):
            x = to_loudness(x, RUSH if "/rush-" in name else TEACHER)
        else:
            x *= PEAK / np.abs(x).max()
        path = args.out / name
        path.parent.mkdir(parents=True, exist_ok=True)
        cmd = ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-"]
        subprocess.run([*cmd, "-c:a", "libmp3lame", "-b:a", "128k", str(path)], input=x.astype(np.float32).tobytes(), check=True)
        print(f"{name}: {length} s, peak {20 * np.log10(np.abs(x).max()):.1f} dB")


if __name__ == "__main__":
    main()
