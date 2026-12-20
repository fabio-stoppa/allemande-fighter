#!/usr/bin/env bash
# Limpa uma gravação de voz (locutor, nome do professor) para usar no jogo.
#
#   tools/clean-voice.sh entrada.mp4 public/announcer/lutem.mp3
#   tools/clean-voice.sh entrada.mp4 saida.mp3 0.40 1.75   # corte manual (início e fim em segundos)
#
# O que faz, em ordem:
#   1. tira o ronco grave (filtro passa-alta) e o chiado de fundo (redução de ruído + um portão
#      suave que abaixa o chiado entre as sílabas)
#   2. acha onde está a fala e corta o resto (inclusive estalos de apertar/soltar o botão de gravar)
#   3. tira um pouco do "embolado" dos médios graves e dá brilho na voz
#   4. compressor leve, para as sílabas ficarem parelhas
#   5. iguala o volume (todas as falas ficam com o mesmo volume percebido) e limita os picos
#   6. fade curtinho na entrada e na saída (sem estalo)
#
# O eco e a reverberação de locutor de fliperama NÃO entram no arquivo: o jogo coloca na hora
# (src/engine/announcer.ts). Assim dá para ajustar o efeito sem regravar nada.
#
# Precisa do ffmpeg instalado.
set -euo pipefail
export LC_ALL=C

if [ $# -ne 2 ] && [ $# -ne 4 ]; then
  echo "uso: $0 entrada saida.mp3 [inicio fim]" >&2
  exit 1
fi
in=$1
out=$2
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

TARGET_LUFS=-16 # volume percebido de todas as falas
VOICED_DB=-32   # acima disso (RMS em janelas de 10 ms) é fala
JOIN_GAP=0.25   # pausas menores que isso são dentro da mesma fala ("Round... dois")
PAD=0.05        # folga antes da primeira sílaba (s)
TAIL=0.10       # folga depois da última (s)

# 1. limpeza
ffmpeg -loglevel error -y -i "$in" -ac 1 -ar 48000 -af "\
highpass=f=90:poles=2,\
afftdn=nr=24:nf=-42:tn=1,\
agate=threshold=0.014:ratio=3:range=0.2:attack=3:release=160:detection=rms\
" -c:a pcm_f32le "$tmp/clean.wav"

# 2. onde está a fala: junta as janelas com som, emendando pausas curtas, e fica com o trecho
# de mais energia (os estalos soltos antes ou depois ficam de fora)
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
  echo "$in: não achei fala nenhuma (gravação muda?)" >&2
  exit 1
fi

# 3-4. corte, equalização e compressor
ffmpeg -loglevel error -y -i "$tmp/clean.wav" -af "\
atrim=start=$start:end=$end,asetpts=PTS-STARTPTS,\
equalizer=f=280:t=q:w=1.2:g=-2.5,\
equalizer=f=3200:t=q:w=1.0:g=2.5,\
acompressor=threshold=-22dB:ratio=3:attack=4:release=90:makeup=1\
" -c:a pcm_f32le "$tmp/cut.wav"

# 5. mede o volume percebido e calcula o ganho até TARGET_LUFS
lufs=$(ffmpeg -hide_banner -nostats -i "$tmp/cut.wav" -af ebur128=framelog=quiet -f null - 2>&1 \
  | awk '/Integrated loudness/ {f=1} f && /I:/ {print $2; exit}')
gain=$(awk -v t="$TARGET_LUFS" -v l="$lufs" 'BEGIN { printf "%.2f", t - l }')
dur=$(awk -v s="$start" -v e="$end" 'BEGIN { printf "%.3f", e - s }')
fade_out=$(awk -v d="$dur" 'BEGIN { printf "%.3f", d - 0.08 }')

# 5-6. ganho, limitador de pico e fades; mp3 mono (o jogo faz o estéreo com o eco)
ffmpeg -loglevel error -y -i "$tmp/cut.wav" -af "\
volume=${gain}dB,\
alimiter=limit=0.84:attack=2:release=40:level=disabled,\
afade=t=in:d=0.015,\
afade=t=out:st=$fade_out:d=0.08\
" -c:a libmp3lame -b:a 160k "$out"

echo "$out: fala de ${start}s a ${end}s (${dur}s), volume ajustado em ${gain} dB (era ${lufs} LUFS)"
