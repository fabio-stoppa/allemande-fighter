#!/usr/bin/env bash
# Draws the app icons in public/icons/ from public/favicon.svg (needs rsvg-convert and ImageMagick).
# Run again after changing the favicon.
set -euo pipefail
cd "$(dirname "$0")/.."
svg=public/favicon.svg
out=public/icons
mkdir -p "$out"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# plain icons: the round emblem on a transparent background
rsvg-convert -w 192 -h 192 "$svg" -o "$out/icon-192.png"
rsvg-convert -w 512 -h 512 "$svg" -o "$out/icon-512.png"

# maskable (Android crops it to any shape): the emblem inside the central 80 % safe zone, on black
rsvg-convert -w 400 -h 400 "$svg" -o "$tmp/m.png"
magick -size 512x512 xc:black "$tmp/m.png" -gravity center -composite -depth 8 -strip "$out/icon-maskable-512.png"

# iOS home screen: opaque (iOS paints transparency black anyway, and rounds the corners itself)
rsvg-convert -w 160 -h 160 "$svg" -o "$tmp/a.png"
magick -size 180x180 xc:black "$tmp/a.png" -gravity center -composite -depth 8 -strip "$out/apple-touch-icon.png"
