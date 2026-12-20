#!/usr/bin/env bash
# Cleans a voice recording (announcer, teacher's name) for use in the game.
#
#   tools/clean-voice.sh input.mp4 public/announcer/lutem.mp3
#   tools/clean-voice.sh input.mp4 output.mp3 0.40 1.75   # manual trim (start and end in seconds)
#
# What it does, in order:
#   1. removes low rumble (high-pass filter) and background hiss (noise reduction + a soft
#      gate that lowers the hiss between syllables)
#   2. finds where the speech is and cuts the rest (including clicks from pressing/releasing the record button)
#   3. removes some low-mid "mud" and adds brightness to the voice
#   4. light compressor, so the syllables are even
#   5. normalizes loudness (all lines have the same perceived loudness) and limits the peaks
#   6. very short fade in and out (no click)
#
# The arcade announcer echo and reverb do NOT go into the file: the game adds them on the fly
# (src/engine/announcer.ts). That way the effect can be tuned without re-recording anything.
#
# Requires ffmpeg.
set -euo pipefail
export LC_ALL=C

if [ $# -ne 2 ] && [ $# -ne 4 ]; then
  echo "usage: $0 input output.mp3 [start end]" >&2
  exit 1
fi
in=$1
out=$2
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

TARGET_LUFS=-16 # perceived loudness of all lines
VOICED_DB=-32   # above this (RMS in 10 ms windows) is speech
JOIN_GAP=0.25   # pauses shorter than this are within the same line ("Round... dois")
PAD=0.05        # slack before the first syllable (s)
TAIL=0.10       # slack after the last one (s)

# 1. cleanup
ffmpeg -loglevel error -y -i "$in" -ac 1 -ar 48000 -af "\
highpass=f=90:poles=2,\
afftdn=nr=24:nf=-42:tn=1,\
agate=threshold=0.014:ratio=3:range=0.2:attack=3:release=160:detection=rms\
" -c:a pcm_f32le "$tmp/clean.wav"

# 2. where the speech is: joins the windows with sound, bridging short pauses, and keeps the stretch
# with the most energy (stray clicks before or after are left out)
if [ $# -eq 4 ]; then
  start=$3
  end=$4
else
  read -r start end < <(
    ffmpeg -hide_banner -nostats -i "$tmp/clean.wav" \
      -af "asetnsamples=n=480:p=0,astats=metadata=1:reset=1:measure_overall=RMS_level:measure_perchannel=none,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-" \
      -f null - 2>/dev/null |
    awk -v thr="$VOICED_DB" -v gap="$JOIN_GAP" -v pad="$PAD" -v tail="$TAIL" '
      /pts_time:/ { split($0, a, "pts_time:"); t = a[2] + 0; next }
      /RMS_level=/ {
        split($0, a, "="); db = a[2] + 0
        if (db <= thr) next
        e = 10 ^ (db / 10)
        if (n == 0 || t - ce[n] > gap) { n++; cs[n] = t; en[n] = 0 }
        ce[n] = t + 0.01; en[n] += e
      }
      END {
        if (n == 0) { print 0, 0; exit }
        best = 1
        for (i = 2; i <= n; i++) if (en[i] > en[best]) best = i
        s = cs[best] - pad; if (s < 0) s = 0
        printf "%.3f %.3f\n", s, ce[best] + tail
      }'
  )
fi
if [ "$end" = 0 ]; then
  echo "$in: no speech found (silent recording?)" >&2
  exit 1
fi

# 3-4. trim, equalization and compressor
ffmpeg -loglevel error -y -i "$tmp/clean.wav" -af "\
atrim=start=$start:end=$end,asetpts=PTS-STARTPTS,\
equalizer=f=280:t=q:w=1.2:g=-2.5,\
equalizer=f=3200:t=q:w=1.0:g=2.5,\
acompressor=threshold=-22dB:ratio=3:attack=4:release=90:makeup=1\
" -c:a pcm_f32le "$tmp/cut.wav"

# 5. measures perceived loudness and computes the gain to TARGET_LUFS
lufs=$(ffmpeg -hide_banner -nostats -i "$tmp/cut.wav" -af ebur128=framelog=quiet -f null - 2>&1 \
  | awk '/Integrated loudness/ {f=1} f && /I:/ {print $2; exit}')
gain=$(awk -v t="$TARGET_LUFS" -v l="$lufs" 'BEGIN { printf "%.2f", t - l }')
dur=$(awk -v s="$start" -v e="$end" 'BEGIN { printf "%.3f", e - s }')
fade_out=$(awk -v d="$dur" 'BEGIN { printf "%.3f", d - 0.08 }')

# 5-6. gain, peak limiter and fades; mono mp3 (the game makes the stereo with the echo)
ffmpeg -loglevel error -y -i "$tmp/cut.wav" -af "\
volume=${gain}dB,\
alimiter=limit=0.84:attack=2:release=40:level=disabled,\
afade=t=in:d=0.015,\
afade=t=out:st=$fade_out:d=0.08\
" -c:a libmp3lame -b:a 160k "$out"

echo "$out: speech from ${start}s to ${end}s (${dur}s), volume adjusted by ${gain} dB (was ${lufs} LUFS)"
