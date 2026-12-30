#!/usr/bin/env python3
"""Packs the bonus stage's car (one 2048x2048 PNG per damage stage, Frame_<n>_*.png) into public/bonus/car.webp.

Usage:
  python3 tools/car_sheet.py FOLDER [public/bonus/car.webp]

The drawings are 256x256 pixel art blown up 8 times: each is read back at 256x256, cropped to CROP and
written UP times bigger, so the lossless WebP stays small and the pixels stay sharp. src/engine/car.ts
knows the grid (COLS, the cell size) and where the wheels touch the floor. Only needs Pillow.
"""
import sys
from pathlib import Path

from PIL import Image

STAGES = 10
COLS = 4
ART = 256
UP = 4
# rows of the 256x256 drawing that are kept (some room over the roof, down to the lowest debris)
CROP = (40, 226)
# almost-invisible specks left around the drawings
ALPHA_MIN = 24
# Frame_3 was drawn without the hood's dent of Frame_2, as if the car mended itself: what changed from Frame_1 to
# Frame_2 inside this box (left, top, right, bottom) is copied onto it. None: Frame_3 goes in as it is
DENT = (118, 126, 154, 141)
DENT_MIN = 12

src = Path(sys.argv[1])
dst = Path(sys.argv[2] if len(sys.argv) > 2 else 'public/bonus/car.webp')

def drawing(n):
    (path,) = src.glob(f'Frame_{n}_*.png')
    return Image.open(path).convert('RGBA').resize((ART, ART), Image.Resampling.NEAREST)


def copy_dent(art):
    smooth, dented = drawing(1), drawing(2)
    left, top, right, bottom = DENT
    for at in ((x, y) for y in range(top, bottom) for x in range(left, right)):
        new = dented.getpixel(at)
        if max(abs(a - b) for a, b in zip(smooth.getpixel(at), new)) > DENT_MIN:
            art.putpixel(at, new)


w, h = ART * UP, (CROP[1] - CROP[0]) * UP
rows = -(-STAGES // COLS)
sheet = Image.new('RGBA', (w * COLS, h * rows))
for n in range(1, STAGES + 1):
    art = drawing(n)
    if n == 3 and DENT:
        copy_dent(art)
    art.putalpha(art.getchannel('A').point(lambda a: a if a >= ALPHA_MIN else 0))
    cell = art.crop((0, CROP[0], ART, CROP[1])).resize((w, h), Image.Resampling.NEAREST)
    sheet.paste(cell, ((n - 1) % COLS * w, (n - 1) // COLS * h))
dst.parent.mkdir(parents=True, exist_ok=True)
sheet.save(dst, lossless=True, method=6)
print(f'{dst}: {sheet.width}x{sheet.height}, {dst.stat().st_size / 1e3:.0f} KB')
