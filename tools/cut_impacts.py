#!/usr/bin/env python3
"""Cuts the two AI effect sheets into the atlas the fight effects draw from, plus each teacher's
special-move effect images.

Usage:  python3 tools/cut_impacts.py "Sprite Sheet de Impactos Arcade Retro.png" \
            "Sprites de Efeitos Elementais em Pixel Art.png" src/assets/impacts.png public/fighters

Both sources are AI-made 1536x1024 sheets on a semi-transparent glow haze:

- the impact sheet: five rows of six frames (hit spark, heavy hit, guard, ground burst, dash dust);
- the elemental sheet: on top, each teacher's uppercut column and rush ring (Chamy, then Tio Gui);
  under it, four rows of six frames (charge burst, MAX burst, MAX shot arcs, KO smoke). The first
  three are white and gray: the game tints them with each special's color.

The script:

- drops the haze and the soft glow (alpha under ALPHA_CUT): the game draws its own glow, so the
  light can follow the effect's color and fade on its own;
- lines up each animation's frames on one anchor point: the hot center for the hits (where the
  light is brightest), the floor contact for the dust and smoke rows, the middle of the box for the
  energy rings;
- packs each animation into one strip of equal cells, at SCALE, one strip under the other;
- saves the teachers' rising-fx.png and rush-fx.png, cropped tight.

It prints the table for IMPACTS in src/engine/fx.ts: paste it there after re-running.
The frame boxes below were measured on the current sheets (rows split where no pixel is solid);
new sheets need new boxes. Only needs Pillow.
"""
import os
import sys

from PIL import Image

ALPHA_CUT = 200
SCALE = 1
PAD = 2

# The impact sheet. name: (top, bottom, [(left, right) per frame], anchor)
ROWS = {
    'hit': (26, 226, [(180, 237), (319, 458), (504, 715), (741, 1073), (1087, 1247), (1270, 1435)], 'hot'),
    'heavy': (240, 436, [(126, 221), (273, 414), (462, 679), (709, 1038), (1072, 1264), (1296, 1455)], 'hot'),
    'guard': (459, 643, [(209, 279), (371, 509), (577, 747), (824, 1014), (1091, 1219), (1288, 1399)], 'hot'),
    'ground': (643, 850, [(37, 217), (257, 466), (509, 766), (789, 1056), (1081, 1292), (1327, 1478)], 'floor'),
    'dash': (880, 1000, [(57, 294), (351, 562), (609, 783), (841, 998), (1054, 1194), (1248, 1470)], 'floor'),
}

# The elemental sheet. Its frames touch or overlap, so a row is split into cells by x boundaries and
# each solid blob goes to the cell holding its middle. name: (top, bottom, [boundaries], anchor)
ELEMENTAL_ROWS = {
    'charge': (385, 521, [0, 305, 515, 735, 965, 1200, 1536], 'box'),
    'max': (535, 720, [0, 298, 500, 745, 995, 1236, 1536], 'box'),
    'arcs': (730, 862, [0, 295, 520, 740, 975, 1205, 1536], 'box'),
    'smoke': (871, 993, [0, 290, 510, 730, 990, 1230, 1536], 'floor'),
}

# The top of the elemental sheet: one image per teacher and special, saved in the teacher's folder.
TEACHER_TOP = (10, 371)
TEACHER_CELLS = [0, 285, 750, 1000, 1536]
TEACHER_FILES = ['chamy/rising-fx.png', 'chamy/rush-fx.png', 'tio-gui/rising-fx.png', 'tio-gui/rush-fx.png']


def clean(img):
    """Solid pixels only: the haze and glow become fully transparent, the rest fully opaque."""
    a = img.getchannel('A').point(lambda v: 255 if v >= ALPHA_CUT else 0)
    out = img.copy()
    out.putalpha(a)
    return out


def bbox_and_anchor(frame, anchor):
    """Tight box of the solid pixels and the anchor inside the frame (source pixels)."""
    w, h = frame.size
    px = frame.load()
    box = frame.getchannel('A').getbbox()
    if box is None:
        raise SystemExit('empty frame')
    if anchor == 'floor':
        # floor contact: the middle of the lowest band of solid pixels, at the bottom
        bottom = box[3]
        xs = [x for y in range(max(0, bottom - 12), bottom) for x in range(w) if px[x, y][3]]
        return box, (sum(xs) / len(xs), bottom)
    if anchor == 'box':
        return box, ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2)
    # hot center: centroid weighted by brightness, so the white core wins over the debris
    sx = sy = sw = 0.0
    for y in range(h):
        for x in range(w):
            r, g, b, al = px[x, y]
            if not al:
                continue
            k = ((r + g + b) / 765) ** 6
            sx += x * k
            sy += y * k
            sw += k
    return box, (sx / sw, sy / sw)


def split_by_blobs(band, bounds):
    """The band cut into cells at the x boundaries, each blob (8-connected solid pixels) going whole
    to the cell that holds its middle: so a ring touching its neighbor isn't cut through."""
    w, h = band.size
    px = band.load()
    seen = bytearray(w * h)
    cells = [Image.new('RGBA', (w, h)) for _ in bounds[1:]]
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
            mid = sum(x for x, _ in blob) / len(blob)
            cell = cells[next(i for i in range(len(bounds) - 1) if mid < bounds[i + 1])]
            cp = cell.load()
            for x, y in blob:
                cp[x, y] = px[x, y]
    return cells


def pack(name, frames):
    """One strip of equal cells: the widest reach around the anchor on each side, for every frame."""
    left = max(ax for _, ax, _ in frames)
    right = max(f.width - ax for f, ax, _ in frames)
    up = max(ay for _, _, ay in frames)
    down = max(f.height - ay for f, _, ay in frames)
    cw, ch = round((left + right) * SCALE) + PAD * 2, round((up + down) * SCALE) + PAD * 2
    strip = Image.new('RGBA', (cw * len(frames), ch))
    for i, (f, ax, ay) in enumerate(frames):
        small = f.resize((max(1, round(f.width * SCALE)), max(1, round(f.height * SCALE))), Image.BOX)
        x = i * cw + PAD + round((left - ax) * SCALE)
        y = PAD + round((up - ay) * SCALE)
        strip.alpha_composite(small, (x, y))
    return name, strip, len(frames), PAD + left * SCALE, PAD + up * SCALE


# Cells the game skips at the start of a strip: the ground burst opens with fire, and a body hitting
# the floor only raises the dust cloud.
PLAY_FROM = {'ground': 3}


def main(impacts_src, elemental_src, dst, fighters_dir):
    strips = []
    sheet = clean(Image.open(impacts_src).convert('RGBA'))
    for name, (top, bottom, cols, anchor) in ROWS.items():
        frames = []
        for left, right in cols:
            f = sheet.crop((left - 4, top, right + 5, bottom + 1))
            box, (ax, ay) = bbox_and_anchor(f, anchor)
            frames.append((f.crop(box), ax - box[0], ay - box[1]))
        strips.append(pack(name, frames))

    sheet = clean(Image.open(elemental_src).convert('RGBA'))
    for name, (top, bottom, bounds, anchor) in ELEMENTAL_ROWS.items():
        frames = []
        for f in split_by_blobs(sheet.crop((0, top, sheet.width, bottom)), bounds):
            box, (ax, ay) = bbox_and_anchor(f, anchor)
            frames.append((f.crop(box), ax - box[0], ay - box[1]))
        strips.append(pack(name, frames))

    top, bottom = TEACHER_TOP
    for f, path in zip(split_by_blobs(sheet.crop((0, top, sheet.width, bottom)), TEACHER_CELLS), TEACHER_FILES):
        out = os.path.join(fighters_dir, path)
        f.crop(f.getbbox()).save(out, optimize=True)
        print(f'{out}: {f.getbbox()[2] - f.getbbox()[0]}x{f.getbbox()[3] - f.getbbox()[1]}')

    atlas = Image.new('RGBA', (max(s.width for _, s, _, _, _ in strips), sum(s.height for _, s, _, _, _ in strips)))
    y = 0
    print('const IMPACTS = {')
    for name, strip, n, ax, ay in strips:
        atlas.paste(strip, (0, y))
        skip = PLAY_FROM.get(name, 0)
        print(
            f'  {name}: {{ y: {y}, w: {strip.width // n}, h: {strip.height}, ax: {round(ax)}, ay: {round(ay)}, '
            f'from: {skip}, n: {n - skip} }},'
        )
        y += strip.height
    print('} as const;')
    atlas.save(dst, optimize=True)
    print(f'{dst}: {atlas.width}x{atlas.height}')


if __name__ == '__main__':
    if len(sys.argv) != 5:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
