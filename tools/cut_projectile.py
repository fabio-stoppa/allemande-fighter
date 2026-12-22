#!/usr/bin/env python3
"""Cuts AI projectile sheets into a teacher's animated shot: projectile-anim.png (the normal shot and
its impact) and projectile-max.png (the MAX shot).

Usage:  python3 tools/cut_projectile.py public/fighters/<id> NORMAL_DIR [MAX_DIR]

- NORMAL_DIR: one or more sheets (variations of the same animation), each 6 columns x 2 rows of
  square cells: on top the ball forming and flying to the right, under it the impact.
- MAX_DIR: one image per frame of the MAX shot flying to the right (it loops).

The script drops the background haze (alpha under ALPHA_CUT), splits frames that touch (each solid
blob goes whole to the cell holding most of it; in the flight row, to the rightmost cell it reaches
well into, since a flying ball's tail reaches back into the cell before it), and repacks them into the layout the game expects (see PROJECTILE_ANIM in
src/core/config.ts):

- projectile-anim.png: cells twice as wide as they are tall, ANIM_COLS per row;
- projectile-anim.png: two rows per variation, the flight row then the impact row. A flight frame
  has its white-hot core at (3/4, 1/2) of the cell; an impact frame keeps its place in the source
  cell, the source cell's middle at (1/2, 1/2);
- projectile-max.png: one frame per row, in cells three times as wide as tall (MAX_WIDE), its core at
  (0.88, 1/2) (its tail is longer).

Only needs Pillow.
"""
import glob
import os
import sys

from PIL import Image, ImageFilter

ALPHA_CUT = 48
ANIM_COLS = 6
# output cell height in pixels (the width is twice this)
NORMAL_CELL_H = 180
MAX_CELL_H = 400
# MAX cells are this many times as wide as tall (a long shot: its height still fills the cell)
MAX_WIDE = 3
# a blob with at least this share of its pixels in a cell counts as reaching into it
SHARE = 0.15
# a cell's brightest column at least this share of the blob's brightest: that cell holds a frame's head
HEAD_SHARE = 0.5


def clean(img):
    """The haze becomes fully transparent; everything else keeps its alpha."""
    a = img.getchannel('A').point(lambda v: v if v >= ALPHA_CUT else 0)
    out = img.copy()
    out.putalpha(a)
    return out


def chain_cuts(blob, px, cw):
    """For a blob holding several flight frames drawn touching each other: where to cut it.

    A frame's head is a dense band of near-white columns (the colored rings and arcs barely count). Each cell the blob reaches holds a head when
    its brightest column is at least HEAD_SHARE of the blob's brightest. The frames are centered in
    their cells, so the cut before each head after the first goes at the thinnest column within a
    quarter cell of its cell's left line. Returns
    [(cut x, column of the cell on its right, x of the first head)], or [] for a blob with one head.
    """
    mass = {}
    count = {}
    for x, y in blob:
        r, g, b, a = px[x, y]
        mass[x] = mass.get(x, 0) + ((r + g + b) / 765) ** 12 * a
        count[x] = count.get(x, 0) + 1
    top = max(mass.values())
    heads = {}
    for x, m in mass.items():
        c = int(x // cw)
        if m >= top * HEAD_SHARE and m > heads.get(c, (0, 0))[0]:
            heads[c] = (m, x)
    if len(heads) < 2:
        return []
    order = sorted(heads.items())
    cuts = []
    for cb, (_, xb) in order[1:]:
        # the frames are drawn centered in their cells: the cut is near the cell line
        line = cb * cw
        near = [x for x in range(round(line - cw / 4), round(line + cw / 4)) if x in count and x < xb]
        cut = min(near, key=lambda x: count[x]) if near else round(line)
        cuts.append((cut, cb, order[0][1][1]))
    return cuts


def split_cells(img, cols, rows, prefer_right=False):
    """The image cut into cols x rows cells, each blob going to the cell holding its middle."""
    w, h = img.size
    cw, ch = w / cols, h / rows
    px = img.load()
    seen = bytearray(w * h)
    out = [[Image.new('RGBA', (w, h)) for _ in range(cols)] for _ in range(rows)]
    outpx = [[c.load() for c in row] for row in out]

    def cell_of(x, y):
        return min(rows - 1, int(y // ch)), min(cols - 1, int(x // cw))

    for y0 in range(h):
        for x0 in range(w):
            if seen[y0 * w + x0] or not px[x0, y0][3]:
                continue
            blob, todo = [], [(x0, y0)]
            seen[y0 * w + x0] = 1
            while todo:
                x, y = todo.pop()
                blob.append((x, y))
                for nx in (x - 1, x, x + 1):
                    for ny in (y - 1, y, y + 1):
                        if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx] and px[nx, ny][3]:
                            seen[ny * w + nx] = 1
                            todo.append((nx, ny))
            counts = {}
            for x, y in blob:
                c = cell_of(x, y)
                counts[c] = counts.get(c, 0) + 1
            main = max(counts, key=counts.get)
            if prefer_right:
                cuts = chain_cuts(blob, px, cw)
                if cuts:
                    # several frames drawn touching: each piece goes to the cell holding its head
                    for x, y in blob:
                        k = sum(x >= c for c, _, _ in cuts)
                        col = cuts[k - 1][1] if k else min(cols - 1, int(cuts[0][2] // cw))
                        outpx[main[0]][col][x, y] = px[x, y]
                    continue
                # a flight frame's tail reaches back into the cell before it: a blob in two cells
                # belongs to the frame on the right
                wide = [c for c, n in counts.items() if n >= len(blob) * SHARE and c[0] == main[0]]
                main = max(wide, key=lambda c: c[1])
            for x, y in blob:
                outpx[main[0]][main[1]][x, y] = px[x, y]
    # each cell cropped back to its own box, with its neighbors' spill (blobs given to it whole)
    cells = [
        [out[r][c].crop((round(c * cw - cw / 2), round(r * ch - ch / 2), round((c + 1.5) * cw), round((r + 1.5) * ch))) for c in range(cols)]
        for r in range(rows)
    ]
    # where the source cell's middle is in each cropped cell
    return cells, (cw, ch)


def core(frame, axis=None):
    """The white-hot core: the brightest spot near the drawing's middle line once the image is blurred
    (the dense head wins over the thin white arcs around it)."""
    small = frame.resize((frame.width // 4, frame.height // 4), Image.BOX)
    lum = Image.new('L', small.size)
    lum.putdata([(r + g + b) // 3 * a // 255 for r, g, b, a in small.get_flattened_data()])
    lum = lum.filter(ImageFilter.GaussianBlur(4))
    px = lum.load()
    # the core sits on the shot's axis: only look near the middle of the drawing (bright rings and
    # arcs above and below it don't count)
    box = lum.getbbox() or (0, 0, lum.width, lum.height)
    mid, reach = (box[1] + box[3]) / 2, (box[3] - box[1]) * 0.12
    if axis is not None:
        # the row's axis, measured on its other frames: a stray blob can't pull this one off it
        mid, reach = axis / 4, 6
    rows = range(max(0, round(mid - reach)), min(lum.height, round(mid + reach) + 1))
    best = max((px[x, y], x, y) for y in rows for x in range(lum.width))
    return best[1] * 4 + 2, best[2] * 4 + 2


def box_middle(frame):
    box = frame.getbbox()
    return (box[0] + box[2]) / 2, (box[1] + box[3]) / 2


def place(frame, anchor, cell_h, scale, at, wide=2):
    """The frame scaled and put in a 2:1 cell with its anchor at `at` (fractions of the cell)."""
    cell = Image.new('RGBA', (cell_h * wide, cell_h))
    small = frame.resize((max(1, round(frame.width * scale)), max(1, round(frame.height * scale))), Image.LANCZOS)
    paste_clipped(cell, small, round(at[0] * cell_h * wide - anchor[0] * scale), round(at[1] * cell_h - anchor[1] * scale))
    return cell


def paste_clipped(dst, src, x, y):
    """alpha_composite that accepts negative offsets (the part outside is cut off)."""
    sx, sy = max(0, -x), max(0, -y)
    part = src.crop((sx, sy, src.width, src.height))
    dst.alpha_composite(part, (x + sx, y + sy))


def sheet(cells_rows, cell_h, wide=2):
    out = Image.new('RGBA', (cell_h * wide * len(cells_rows[0]), cell_h * len(cells_rows)))
    for r, row in enumerate(cells_rows):
        for c, cell in enumerate(row):
            out.paste(cell, (c * cell_h * wide, r * cell_h))
    return out


def main(dst, normal_dir, max_dir=None):
    rows = []
    for path in sorted(glob.glob(os.path.join(normal_dir, '*.png'))):
        img = clean(Image.open(path).convert('RGBA'))
        flight = split_cells(img, ANIM_COLS, 2, prefer_right=True)[0][0]
        impact, (mx, my) = split_cells(img, ANIM_COLS, 2)
        impact = impact[1]
        src_cell = img.height / 2
        scale = NORMAL_CELL_H / src_cell
        # the first frame is loose wisps with no core yet: they swirl around where the ball forms
        axis = sorted(core(f)[1] for f in flight[1:])[len(flight) // 2 - 1]
        anchors = [box_middle(flight[0])] + [core(f, axis) for f in flight[1:]]
        rows.append([place(f, a, NORMAL_CELL_H, scale, (0.75, 0.5)) for f, a in zip(flight, anchors)])
        rows.append([place(f, (mx, my), NORMAL_CELL_H, scale, (0.5, 0.5)) for f in impact])
        print(f'{os.path.basename(path)}: anchors', [tuple(round(v) for v in a) for a in anchors])
    out = sheet(rows, NORMAL_CELL_H)
    out.save(os.path.join(dst, 'projectile-anim.png'), optimize=True)
    print(f'projectile-anim.png: {out.width}x{out.height}, {len(rows) // 2} variations')

    if max_dir:
        imgs = []
        for path in sorted(glob.glob(os.path.join(max_dir, '*.png'))):
            img = clean(Image.open(path).convert('RGBA'))
            img = img.crop(img.getbbox())
            imgs.append((img, core(img)))
        at = (0.88, 0.5)
        # one scale for every frame (so the shot doesn't pulse), small enough that none spills out
        scale = 0.98 * min(
            min(
                MAX_CELL_H / img.height,
                at[0] * MAX_WIDE * MAX_CELL_H / cx,
                (1 - at[0]) * MAX_WIDE * MAX_CELL_H / (img.width - cx),
            )
            for img, (cx, _) in imgs
        )
        frames = [[place(img, c, MAX_CELL_H, scale, at, MAX_WIDE)] for img, c in imgs]
        out = sheet(frames, MAX_CELL_H, MAX_WIDE)
        out.save(os.path.join(dst, 'projectile-max.png'), optimize=True)
        print(f'projectile-max.png: {out.width}x{out.height}, {len(frames)} frames')


if __name__ == '__main__':
    if len(sys.argv) not in (3, 4):
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
