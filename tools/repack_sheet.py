#!/usr/bin/env python3
"""Cleans up a hand-drawn (or AI-drawn) sprite sheet for the game to use.

Usage:  python3 tools/repack_sheet.py INPUT.png public/fighters/<id>/sheet.webp [--cols 4] [--rows 5] [--jump 7] [--each]

The game needs an exact grid (width and height divided by the columns and
rows give whole numbers) and each frame's feet at the cell's base. Generated
sheets almost never come out like that: the cells have uneven sizes and effects
(like the special's blast) spill into the neighboring cell.

The script finds each figure by its non-transparent pixels (connected blobs), puts
each one in the cell where its center is (small loose bits, like sparks, go
to the nearest figure), aligns the feet of each row at the cell's base and
keeps the original horizontal position relative to the cell's center. The jump
frame (--jump) keeps the height it had, above the floor.

After running, adjust "spriteHeight" in fighter.json (the cell height in
game pixels) so the fighter is the right size. Only needs Pillow.
"""
import argparse
from collections import deque
from PIL import Image

import webp

ap = argparse.ArgumentParser()
ap.add_argument('src')
ap.add_argument('dst')
ap.add_argument('--cols', type=int, default=4)
ap.add_argument('--rows', type=int, default=5)
ap.add_argument('--jump', type=int, default=7, help='index of the jump frame (-1 if there is none)')
ap.add_argument('--each', action='store_true',
                help='each frame with its lowest pixel at the cell base, even air frames (the game raises the fighter)')
args = ap.parse_args()
COLS, ROWS, JUMP = args.cols, args.rows, args.jump

im = Image.open(args.src).convert('RGBA')
W, H = im.size
cw, ch = W / COLS, H / ROWS
A = im.getchannel('A').load()

# mask at half size: fast enough in pure Python
D = 2
mw, mh = W // D, H // D
mask = [[any(A[x * D + i, y * D + j] > 8 for i in range(D) for j in range(D)) for x in range(mw)] for y in range(mh)]

comps = []
seen = [[False] * mw for _ in range(mh)]
for y in range(mh):
    for x in range(mw):
        if not mask[y][x] or seen[y][x]:
            continue
        q, pix = deque([(x, y)]), []
        seen[y][x] = True
        while q:
            px, py = q.popleft()
            pix.append((px, py))
            for nx in range(px - 1, px + 2):
                for ny in range(py - 1, py + 2):
                    if 0 <= nx < mw and 0 <= ny < mh and mask[ny][nx] and not seen[ny][nx]:
                        seen[ny][nx] = True
                        q.append((nx, ny))
        comps.append(pix)


def bbox(pix):
    xs = [p[0] for p in pix]
    ys = [p[1] for p in pix]
    return min(xs), min(ys), max(xs), max(ys)


def gap(a, b):
    dx = max(b[0] - a[2], a[0] - b[2], 0)
    dy = max(b[1] - a[3], a[1] - b[3], 0)
    return dx * dx + dy * dy


members = {}
big = []
for pix in comps:
    if len(pix) >= 400:
        n = len(pix)
        cx = sum(p[0] for p in pix) / n * D
        cy = sum(p[1] for p in pix) / n * D
        cell = min(int(cy // ch), ROWS - 1) * COLS + min(int(cx // cw), COLS - 1)
        big.append((bbox(pix), cell))
        members.setdefault(cell, []).append(pix)
if not big:
    raise SystemExit('no figures found (does the image have a transparent background?)')
for pix in comps:
    if len(pix) < 400:
        b = bbox(pix)
        members.setdefault(min(big, key=lambda g: gap(b, g[0]))[1], []).append(pix)

frames = {}
for cell, cs in members.items():
    x0, y0, x1, y1 = zip(*(bbox(c) for c in cs))
    frames[cell] = (min(x0) * D, min(y0) * D, (max(x1) + 1) * D, (max(y1) + 1) * D)

# floor line of each sheet row: the lowest foot (not counting the jump)
base = {}
for r in range(ROWS):
    feet = [frames[c][3] for c in frames if c // COLS == r and c != JUMP]
    base[r] = max(feet) if feet else (r + 1) * ch
# with --each, each frame has its own floor: its own lowest pixel
floor_of = (lambda c: frames[c][3]) if args.each else (lambda c: base[c // COLS])

center = lambda c: (c % COLS + 0.5) * cw
half_w = max(max(abs(b[0] - center(c)), abs(b[2] - center(c))) for c, b in frames.items())
up = max(floor_of(c) - b[1] for c, b in frames.items())
cellW = int(-(-2 * half_w // 8) * 8) + 8
cellH = int(-(-up // 8) * 8) + 8

out = Image.new('RGBA', (cellW * COLS, cellH * ROWS))
for cell, cs in members.items():
    x0, y0, x1, y1 = frames[cell]
    keep = Image.new('L', (x1 - x0, y1 - y0), 0)
    kp = keep.load()
    for c in cs:
        for (x, y) in c:
            for i in range(D):
                for j in range(D):
                    kp[x * D + i - x0, y * D + j - y0] = 255
    crop = im.crop((x0, y0, x1, y1))
    crop.putalpha(Image.composite(crop.getchannel('A'), Image.new('L', crop.size, 0), keep))
    col, row = cell % COLS, cell // COLS
    ox = col * cellW + cellW / 2 + (x0 - center(cell))
    oy = row * cellH + cellH - (floor_of(cell) - y0)
    out.alpha_composite(crop, (round(ox), round(oy)))
webp.save(out, args.dst)

idle = frames.get(0)
print(f'{len(frames)} frames, {cellW}x{cellH} cells, sheet {out.width}x{out.height}')
if idle:
    print(f'the idle pose fills {idle[3] - idle[1]} of {cellH} px of cell height')
