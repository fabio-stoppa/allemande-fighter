#!/usr/bin/env python3
"""Builds sheet.webp from several AI-generated strips (a few poses per image).

Usage:
  python3 tools/build_sheet.py public/fighters/<id>/sheet.webp strip01.png strip02.png ... [--height 400]

Generating the whole sheet (64 frames) in a single image leaves each figure small and without detail.
That's why the prompt in tools/sprite-prompt.md generates strips: in each one, the idle pose
first, as a reference, and then a few new poses, from left to right.

What the script does:
  1. Finds the figures in each strip by their non-transparent pixels, from left to right
     (loose pieces, like a lock of hair, go to the nearest figure).
  2. Uses the idle pose (the first figure) to make all strips the same size:
     the person ends up --height pixels tall when idle. The first strip's idle pose
     becomes frame 0; the others' are discarded. (With --no-ref, no strip has a reference
     idle pose and the size isn't adjusted.)
  3. Builds the grid (--cols columns), each frame with its lowest pixel at the cell's base
     (air frames too: the game raises the fighter) and the body's center in the middle of the cell.

Strips go in the order of the numbers in their names (strip1, strip2 ... strip10). Only needs Pillow.

With --fill OLD_SHEET.png, the frames the strips don't cover yet come from the old sheet
(same 64-frame order), at the same size: lets you replace the sheet gradually.

With --pick PICKS.txt, the strip order doesn't matter: the file says, frame by frame, which
strip and figure it comes from (3.2 = strip 3, second figure) or old:N (frame N of the
--fill sheet). Useful when the AI swapped the pose order or forgot the idle pose in a strip.
The first strip must start with the idle pose: it sets the scale for all of them. A line
"scale 11 1.25" enlarges only strip 11 (when the AI drew that strip smaller). A line
"ref 2-17 20" scales those strips by their own idle pose (their first figure) instead of the first
strip's: for strips that each came with the idle drawn next to the pose, at whatever size the AI chose.
"""
import argparse
from collections import deque
from PIL import Image

import webp

ap = argparse.ArgumentParser()
ap.add_argument('dst', help='where to save the sheet (.webp for the game, .png for a lossless master)')
ap.add_argument('strips', nargs='+', help='the strips, in order')
ap.add_argument('--cols', type=int, default=8)
ap.add_argument('--height', type=int, default=400, help='height of the idle pose on the sheet, in pixels')
ap.add_argument('--no-ref', action='store_true', help="the strips don't start with the idle pose")
ap.add_argument('--expect', type=int, default=64, help='how many frames the sheet should have at the end (0 = do not check)')
ap.add_argument('--poses', type=int, default=4, help='poses in each strip, not counting the idle pose')
ap.add_argument('--fill', help="old sheet (8×8 grid in the same order): frames the strips don't have yet come from it")
ap.add_argument('--fill-cols', type=int, default=8)
ap.add_argument('--fill-rows', type=int, default=8)
ap.add_argument('--pick', help='file with the source of each frame, in order: STRIP.FIGURE (counting from 1, '
                'the idle pose counts too) or old:N (frame N of the --fill sheet); # comments')
args = ap.parse_args()
# natural order: strip2 before strip10 (the shell sorts strip10 before strip2)
import re
args.strips.sort(key=lambda p: [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', p)])


def figures(path, expected):
    """The strip's figures, left to right: (RGBA crop, body center x within the crop).
    expected: how many figures the strip should have; if two are stuck together, splits at the thinnest point."""
    im = Image.open(path).convert('RGBA')
    W, H = im.size
    D = max(1, round(max(W, H) / 1200))  # downscaled mask: fast enough in pure Python
    A = im.getchannel('A').load()
    mw, mh = W // D, H // D
    mask = [[any(A[x * D + i, y * D + j] > 8 for i in range(D) for j in range(D)) for x in range(mw)] for y in range(mh)]
    seen = [[False] * mw for _ in range(mh)]
    comps = []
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
    if not comps:
        raise SystemExit(f'{path}: no figures (does the image have a transparent background?)')

    def pieces(pix):
        """The connected parts of a set of mask pixels."""
        rest = set(pix)
        out = []
        while rest:
            start = rest.pop()
            q, part = deque([start]), [start]
            while q:
                px, py = q.popleft()
                for nx in range(px - 1, px + 2):
                    for ny in range(py - 1, py + 2):
                        if (nx, ny) in rest:
                            rest.remove((nx, ny))
                            part.append((nx, ny))
                            q.append((nx, ny))
            out.append(part)
        return out

    def bbox(pix):
        xs = [p[0] for p in pix]
        ys = [p[1] for p in pix]
        return [min(xs), min(ys), max(xs), max(ys)]

    # each figure is a large connected blob; small pieces (a lock of hair, the tip of the
    # instrument) go to the nearest figure. Figures can overlap horizontally
    # (the coat's tip under the neighbor's outstretched hand), so they can't be split by columns.
    largest = max(len(c) for c in comps)
    is_big = lambda c: len(c) >= largest * 0.15
    groups = [{'pix': list(c), 'box': bbox(c)} for c in comps if is_big(c)]
    # stuck-together figures (one's foot touching the other): cuts the widest blob
    # at the column with the fewest pixels, away from the ends
    while len(groups) < expected:
        g = max(groups, key=lambda g: g['box'][2] - g['box'][0])
        x0, x1 = g['box'][0], g['box'][2]
        count = [0] * (x1 - x0 + 1)
        for (px, _) in g['pix']:
            count[px - x0] += 1
        lo, hi = x0 + (x1 - x0) // 5, x1 - (x1 - x0) // 5
        if hi <= lo:
            break
        cut = min(range(lo, hi + 1), key=lambda x: count[x - x0])
        left = [p for p in g['pix'] if p[0] < cut]
        right = [p for p in g['pix'] if p[0] >= cut]
        # the cut can leave a hand's tip on the wrong side: small pieces touching
        # the cut go back to the other figure
        for side, other, edge in ((left, right, cut - 1), (right, left, cut)):
            for piece in pieces(side):
                if len(piece) < len(side) * 0.1 and any(p[0] == edge for p in piece):
                    gone = set(piece)
                    side[:] = [p for p in side if p not in gone]
                    other += piece
        groups.remove(g)
        groups += [{'pix': left, 'box': bbox(left)}, {'pix': right, 'box': bbox(right)}]
        print(f'  {path}: two figures stuck together, split at column {cut * D}')
    groups.sort(key=lambda g: sum(p[0] for p in g['pix']) / len(g['pix']))
    for c in comps:
        if is_big(c):
            continue
        b = bbox(c)
        gap = lambda g: max(g['box'][0] - b[2], b[0] - g['box'][2], 0) ** 2 + max(g['box'][1] - b[3], b[1] - g['box'][3], 0) ** 2
        min(groups, key=gap)['pix'] += c

    out = []
    for g in groups:
        x0, y0, x1, y1 = g['box']
        x0, y0, x1, y1 = x0 * D, y0 * D, (x1 + 1) * D, (y1 + 1) * D
        for (px, py) in g['pix']:
            x0, y0, x1, y1 = min(x0, px * D), min(y0, py * D), max(x1, (px + 1) * D), max(y1, (py + 1) * D)
        keep = Image.new('L', (x1 - x0, y1 - y0), 0)
        kp = keep.load()
        for (px, py) in g['pix']:
            for i in range(D):
                for j in range(D):
                    kp[px * D + i - x0, py * D + j - y0] = 255
        crop = im.crop((x0, y0, x1, y1))
        crop.putalpha(Image.composite(crop.getchannel('A'), Image.new('L', crop.size, 0), keep))
        # the body's center: the average of the pixels (an outstretched arm or leg pulls only a little)
        cx = sum(p[0] for p in g['pix']) / len(g['pix']) * D + D / 2 - x0
        out.append((crop, cx))
    return out


def solid_height(img):
    box = img.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    return box[3] - box[1] if box else 0


def old_frames():
    """The old sheet's frames (--fill), at the strips' size (by the idle pose, frame 0)."""
    old = Image.open(args.fill).convert('RGBA')
    ocw, och = old.width // args.fill_cols, old.height // args.fill_rows
    cellAt = lambda i: old.crop(((i % args.fill_cols) * ocw, (i // args.fill_cols) * och,
                                 (i % args.fill_cols + 1) * ocw, (i // args.fill_cols + 1) * och))
    k = args.height / solid_height(cellAt(0))

    def get(i):
        c = cellAt(i)
        box = c.getbbox()
        if not box:
            return None
        fig = c.crop(box)
        fig = fig.resize((max(1, round(fig.width * k)), max(1, round(fig.height * k))), Image.LANCZOS)
        # the old sheet has the body in the middle of the cell
        return (fig, (ocw / 2 - box[0]) * k)
    return get, k


frames = []  # (image already at final size, body center x)

if args.pick:
    # free picking: the AI doesn't always follow the requested order, nor draw the idle pose in
    # every strip. All strips use the first one's scale (the AI draws the figures the
    # same size in all of them), and the list says where each frame comes from
    with open(args.pick) as fh:
        text = re.sub(r'#.*', '', fh.read())
    # "scale STRIP FACTOR": the strip came with the figure smaller (or larger) than the others
    extra = {int(s): float(f) for s, f in re.findall(r'^\s*scale\s+(\d+)\s+([\d.]+)', text, re.M)}
    # "shift STRIP PX": moves the strip's figures sideways in their cells (sheet pixels, right is positive), when
    # something held out to one side pulled the body off center
    shift = {int(s): int(d) for s, d in re.findall(r'^\s*shift\s+(\d+)\s+(-?\d+)', text, re.M)}
    # "ref 2-17 20": these strips start with their own idle pose, which sets their scale
    own = set()
    for spec in re.findall(r'^\s*ref\s+(.*)$', text, re.M):
        for part in spec.replace(',', ' ').split():
            a, _, b = part.partition('-')
            own.update(range(int(a), int(b or a) + 1))
    tokens = re.sub(r'^\s*(scale|ref|shift)\s.*$', '', text, flags=re.M).replace(',', ' ').split()
    pool, k = {}, None
    for n, path in enumerate(args.strips, 1):
        figs = figures(path, (2 if n in own else 1) if args.poses == 0 else args.poses + 1)
        if k is None:
            k = args.height / solid_height(figs[0][0])
        ks = (args.height / solid_height(figs[0][0]) if n in own else k) * extra.get(n, 1.0)
        pool[n] = [(img.resize((max(1, round(img.width * ks)), max(1, round(img.height * ks))), Image.LANCZOS),
                    cx * ks - shift.get(n, 0)) for img, cx in figs]
        print(f'{path}: strip {n}, {len(figs)} figures, scale {ks:.3f}')
    old = old_frames()[0] if args.fill else None
    for i, t in enumerate(tokens):
        if t.startswith('old:'):
            if not old:
                raise SystemExit(f'frame {i}: "{t}" needs --fill')
            f = old(int(t[4:]))
        else:
            s, _, j = t.partition('.')
            try:
                f = pool[int(s)][int(j) - 1]
            except (KeyError, IndexError, ValueError):
                raise SystemExit(f'frame {i}: "{t}" does not exist (use STRIP.FIGURE, counting from 1, or old:N)')
        if f is None:
            raise SystemExit(f'frame {i}: "{t}" is empty on the old sheet')
        frames.append(f)
    args.strips = []  # already used

for n, path in enumerate(args.strips):
    # how many figures the strip should have: the idle pose + up to --poses poses (the last strip may have fewer)
    missing = (args.expect or 10 ** 6) - len(frames) - (0 if n == 0 else 1)
    poses = max(1, min(args.poses, missing - (0 if n > 0 or args.no_ref else 1)))
    figs = figures(path, poses + (0 if args.no_ref else 1))
    k = 1.0
    if not args.no_ref:
        ref = figs[0][0]
        k = args.height / solid_height(ref)
        if n > 0:
            figs = figs[1:]  # the other strips' idle pose only serves as a measure
    print(f'{path}: {len(figs) + (0 if args.no_ref or n == 0 else 1)} figures, scale {k:.2f}')
    for img, cx in figs:
        if k != 1.0:
            img = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)
        frames.append((img, cx * k))

if args.fill and not args.pick and len(frames) < args.expect:
    # missing frames: from the old sheet, at the same size (by the idle pose, frame 0)
    get, k = old_frames()
    start = len(frames)
    for i in range(start, args.expect):
        f = get(i)
        if f:
            frames.append(f)
    print(f'frames {start} to {len(frames) - 1} came from {args.fill} (scale {k:.2f})')

if args.expect and len(frames) != args.expect:
    print(f'warning: {len(frames)} frames, but the sheet should have {args.expect}. Check that each strip has the right number '
          f'of poses (figures stuck together count as one; a figure split in half counts as two)')

boxes = [f[0].getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox() or (0, 0, 1, 1) for f in frames]
half = max(max(cx - b[0], b[2] - cx) for (img, cx), b in zip(frames, boxes))
tall = max(b[3] - b[1] for b in boxes)
cellW = int(-(-(2 * half) // 8) * 8) + 8
cellH = int(-(-tall // 8) * 8) + 8
rows = -(-len(frames) // args.cols)
sheet = Image.new('RGBA', (cellW * args.cols, cellH * rows))
for i, ((img, cx), b) in enumerate(zip(frames, boxes)):
    col, row = i % args.cols, i // args.cols
    x = col * cellW + cellW / 2 - cx
    y = row * cellH + cellH - b[3]  # the lowest pixel at the cell's base
    sheet.paste(img, (round(x), round(y)), img)
webp.save(sheet, args.dst)
mp = sheet.width * sheet.height / 1e6
print(f'{len(frames)} frames, {cellW}x{cellH} cells, sheet {sheet.width}x{sheet.height} ({mp:.1f} megapixels), "rows": {rows}')
if mp > 16:
    print('warning: sheet too large for phones; use a smaller --height')
