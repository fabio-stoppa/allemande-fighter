#!/usr/bin/env python3
"""Cuts the arcade impact sheet into the atlas the fight effects draw from.

Usage:  python3 tools/cut_impacts.py "Sprite Sheet de Impactos Arcade Retro.png" src/assets/impacts.png

The source is an AI-made 1536x1024 sheet: five rows of six frames each (hit spark, heavy hit,
guard, ground burst, dash dust) on a semi-transparent glow haze. The script:

- drops the haze and the soft glow (alpha under ALPHA_CUT): the game draws its own glow, so the
  light can follow the effect's color and fade on its own;
- lines up each animation's frames on one anchor point: the hot center for the hits (where the
  light is brightest) and the floor contact for the two dust rows;
- packs each animation into one strip of equal cells, at SCALE, one strip under the other.

It prints the table for IMPACTS in src/engine/fx.ts: paste it there after re-running.
The frame boxes below were measured on the current sheet (rows split where no pixel is solid);
a new sheet needs new boxes. Only needs Pillow.
"""
import sys

from PIL import Image

ALPHA_CUT = 200
SCALE = 1
PAD = 2

# name: (top, bottom, [(left, right) per frame], anchored on the floor)
ROWS = {
    'hit': (26, 226, [(180, 237), (319, 458), (504, 715), (741, 1073), (1087, 1247), (1270, 1435)], False),
    'heavy': (240, 436, [(126, 221), (273, 414), (462, 679), (709, 1038), (1072, 1264), (1296, 1455)], False),
    'guard': (459, 643, [(209, 279), (371, 509), (577, 747), (824, 1014), (1091, 1219), (1288, 1399)], False),
    'ground': (643, 850, [(37, 217), (257, 466), (509, 766), (789, 1056), (1081, 1292), (1327, 1478)], True),
    'dash': (880, 1000, [(57, 294), (351, 562), (609, 783), (841, 998), (1054, 1194), (1248, 1470)], True),
}


def clean(img):
    """Solid pixels only: the haze and glow become fully transparent, the rest fully opaque."""
    a = img.getchannel('A').point(lambda v: 255 if v >= ALPHA_CUT else 0)
    out = img.copy()
    out.putalpha(a)
    return out


def bbox_and_anchor(frame, floor):
    """Tight box of the solid pixels and the anchor inside the frame (source pixels)."""
    w, h = frame.size
    px = frame.load()
    box = frame.getchannel('A').getbbox()
    if box is None:
        raise SystemExit('empty frame')
    if floor:
        # floor contact: the middle of the lowest band of solid pixels, at the bottom
        bottom = box[3]
        xs = [x for y in range(max(0, bottom - 12), bottom) for x in range(w) if px[x, y][3]]
        return box, (sum(xs) / len(xs), bottom)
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


def main(src, dst):
    sheet = clean(Image.open(src).convert('RGBA'))
    strips = []
    for name, (top, bottom, cols, floor) in ROWS.items():
        frames = []
        for left, right in cols:
            f = sheet.crop((left - 4, top, right + 5, bottom + 1))
            box, (ax, ay) = bbox_and_anchor(f, floor)
            frames.append((f.crop(box), ax - box[0], ay - box[1]))
        # one cell size for the whole animation: the widest reach around the anchor on each side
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
        strips.append((name, strip, PAD + left * SCALE, PAD + up * SCALE))

    atlas = Image.new('RGBA', (max(s.width for _, s, _, _ in strips), sum(s.height for _, s, _, _ in strips)))
    y = 0
    print('const IMPACTS = {')
    for name, strip, ax, ay in strips:
        atlas.paste(strip, (0, y))
        cw = strip.width // len(ROWS[name][2])
        print(f'  {name}: {{ y: {y}, w: {cw}, h: {strip.height}, ax: {round(ax)}, ay: {round(ay)}, n: {len(ROWS[name][2])} }},')
        y += strip.height
    print('} as const;')
    atlas.save(dst, optimize=True)
    print(f'{dst}: {atlas.width}x{atlas.height}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
