#!/usr/bin/env bash
# Cuts Tio Gui's fight shouts again from his WhatsApp voice notes (kept outside the repo).
#
#   tools/cut-shouts-tio-gui.sh [folder with the .ogg files]
#
# One line per shout: file, recording (time in its name), start, end (s) and, when it isn't the usual, the treble
# (AIR: the ones with a "tch" are bright already). The first take of each recording has background hum: not used.
# Each ends where the voice does: the room answers about 0.15 s later.
# Guide: 10.42.54 light, 10.41.55 medium, 10.42.37 heavy, 10.43.13 projectile, 10.43.26 uppercut (rising)
# and K.O., 10.42.19 spin (rush).
set -euo pipefail
cd "$(dirname "$0")/.."
from=${1:-"../allemande-fighter-media/downloads/voices tio gui"}

export DRY=1 PUNCH=1 LUFS=-16
pids=()
while read -r name note start end air; do
  AIR=${air:-6} tools/clean-voice.sh "$from/WhatsApp Ptt 2026-12-29 at $note.ogg" \
    "public/fighters/tio-gui/sounds/voice-$name.mp3" "$start" "$end" </dev/null &
  pids+=($!)
  # a few at a time
  if [ ${#pids[@]} -ge 6 ]; then
    wait "${pids[0]}"
    pids=("${pids[@]:1}")
  fi
done <<'CUTS'
light-1 10.42.54 2.830 3.010
light-2 10.42.54 4.915 5.085
light-3 10.42.54 4.185 4.365
medium-1 10.41.55 6.275 6.475 -5
medium-2 10.41.55 7.445 7.615 -5
medium-3 10.41.55 4.370 4.630 -5
heavy-1 10.42.37 7.215 7.645
heavy-2 10.42.37 4.535 4.965
heavy-3 10.42.37 2.940 3.550 -5
projectile 10.43.13 3.210 3.570
rising 10.43.26 5.105 5.635
rush 10.42.19 5.500 5.830
ko 10.43.26 3.230 3.790
CUTS
for p in "${pids[@]}"; do wait "$p"; done
