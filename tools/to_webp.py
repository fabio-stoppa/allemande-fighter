#!/usr/bin/env python3
"""Exports a lossless master (PNG) to the WebP the game loads, and optionally its half-size -sd copy.

Usage:
  python3 tools/to_webp.py MASTER.png public/fighters/<id>/sheet.webp [--sd]
  python3 tools/to_webp.py MASTER.png public/fighters/<id>/art.webp --sd

--sd also writes the exact-half copy next to it (sheet-sd.webp / art-sd.webp), made from the master,
not from the lossy WebP. Keep the masters outside the repo (../allemande-fighter-media/masters/<id>/):
editing a WebP and saving it again loses a little more each time. Only needs Pillow.
"""
import argparse
from pathlib import Path

from PIL import Image

import webp

ap = argparse.ArgumentParser()
ap.add_argument('src', help='the lossless master (PNG)')
ap.add_argument('dst', help='where to save the .webp')
ap.add_argument('--sd', action='store_true', help='also write the half-size -sd.webp copy')
args = ap.parse_args()

dst = Path(args.dst)
if dst.suffix.lower() != '.webp':
    ap.error('the destination must end in .webp')
img = Image.open(args.src).convert('RGBA')
webp.save(img, str(dst))
print(f'{dst}: {img.width}x{img.height}, {dst.stat().st_size / 1e6:.1f} MB')
if args.sd:
    sd = dst.with_name(dst.stem + '-sd.webp')
    small = webp.half(img)
    webp.save(small, str(sd))
    print(f'{sd}: {small.width}x{small.height}, {sd.stat().st_size / 1e6:.1f} MB')
