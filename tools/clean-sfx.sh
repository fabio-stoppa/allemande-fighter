#!/usr/bin/env bash
# Prepares a downloaded sound effect for public/sfx/: cuts the silence before and after,
# mixes to mono (CH=2: stereo), normalizes the peak to -1 dBFS, caps the length and writes an mp3.
#
#   tools/clean-sfx.sh input.mp3 public/sfx/hit-heavy-1.mp3        # max 0.9 s
#   tools/clean-sfx.sh input.wav public/sfx/fall.mp3 1.2           # custom max length (s)
#   CH=2 tools/clean-sfx.sh boom.mp3 public/sfx/boom-1.mp3 4      # stereo
#   FADE=1 tools/clean-sfx.sh long.mp3 out.mp3 4                    # cut a long tail with a 1 s fade
set -euo pipefail

in=${1:?input file}
out=${2:?output file}
max=${3:-0.9}
ch=${CH:-1} # CH=2 keeps stereo (cinematic impacts)
fo=${FADE:-0.08} # fade-out length (s), at the end of the max length

trim="silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.004,areverse,silenceremove=start_periods=1:start_threshold=-60dB,areverse"
fade="afade=t=in:d=0.002,afade=t=out:st=$(awk "BEGIN{print $max-$fo}"):d=$fo"

peak=$(ffmpeg -hide_banner -nostats -i "$in" -af "$trim,volumedetect" -ac "$ch" -f null - 2>&1 |
  sed -n 's/.*max_volume: \(-\?[0-9.]*\) dB/\1/p')
gain=$(awk "BEGIN{print -1 - ($peak)}")

ffmpeg -hide_banner -loglevel error -y -i "$in" \
  -af "$trim,volume=${gain}dB,atrim=0:$max,$fade" \
  -ac "$ch" -ar 44100 -c:a libmp3lame -b:a "$((ch * 96))k" "$out"

dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$out")
echo "$out: peak was ${peak} dB, gain ${gain} dB, ${dur}s"
