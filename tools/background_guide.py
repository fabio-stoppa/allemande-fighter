#!/usr/bin/env python3
"""Draws tools/background-guide.png: a perspective layout sheet for a 16:9 stage background.

A white one-point-perspective room (floor grid, back wall, ceiling) with people drawn at the
right size for their depth, and the game's zones on top. Attach it to an image prompt as a layout
reference.

The numbers come from the game: stage width 640 (the image is drawn 640 x 360 game px), screen
480 x 270 (src/core/config.ts W, H), jump camera up to 32 px (CAM_Y_MAX in src/scenes/fight.ts),
floor at 240, a 1.75 m fighter about 133 px tall (PX_PER_CM x FIGHTER_SCALE). The camera is a
pinhole at eye height, so the fighters' feet land on the floor line at their real size.

    python3 tools/background_guide.py   (needs Pillow)
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1600, 900
K = W / 640  # image px per game px

FONT_DIR = Path('/usr/share/fonts/noto')
BOLD = str(FONT_DIR / 'NotoSans-Bold.ttf')
REG = str(FONT_DIR / 'NotoSans-Regular.ttf')

# --- the game's zones (image px) ---
HIDDEN = 360 - 270  # game rows above the screen
SCREEN_TOP = round(HIDDEN * K)
JUMP_TOP = round((HIDDEN - 32) * K)
HUD_BOTTOM = round((HIDDEN + 49) * K)
FLOOR = round((HIDDEN + 240) * K)
FIGHTER_H = round(133 * K)
SIDE = round((640 - 480) / 2 * K)

# --- the camera ---
EYE = 1.6  # camera height, meters
PERSON = 1.75  # a standing person, meters
CEILING = 3.6  # room height, meters
FOCAL = 1600.0  # px
VX = W / 2  # vanishing point x
# the fighters stand on the floor line at their game size: px per meter there = FIGHTER_H / PERSON
PPM_FIGHTER = FIGHTER_H / PERSON
HORIZON = FLOOR - EYE * PPM_FIGHTER
Z_FIGHTER = FOCAL / PPM_FIGHTER
Z_WALL = Z_FIGHTER * 1.85  # back wall depth


def floor_y(z: float) -> float:
    return HORIZON + FOCAL * EYE / z


def ceil_y(z: float) -> float:
    return HORIZON - FOCAL * (CEILING - EYE) / z


def sx(x_m: float, z: float) -> float:
    return VX + FOCAL * x_m / z


def person_h(z: float) -> float:
    return FOCAL * PERSON / z


WALL = floor_y(Z_WALL)
WALL_TOP = ceil_y(Z_WALL)

img = Image.new('RGB', (W, H), '#ffffff')
d = ImageDraw.Draw(img, 'RGBA')


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(BOLD if bold else REG, size)


def dashed(x0: float, y0: float, x1: float, y1: float, fill, width: int = 2, dash: int = 14) -> None:
    n = max(1, int(((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5 / dash))
    for i in range(0, n, 2):
        a, b = i / n, min(1, (i + 1) / n)
        d.line([x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b], fill=fill, width=width)


# --- the room ---
GRID = '#9a9a9a'
GRID_LIGHT = '#cfcfcf'
z_front = FOCAL * EYE / (H - HORIZON)  # depth at the bottom edge
z_top = FOCAL * (CEILING - EYE) / HORIZON  # depth at the top edge
# floor: depth lines every meter, side lines every meter, converging to the vanishing point
z = int(z_front) + 1
while z < Z_WALL:
    d.line([0, floor_y(z), W, floor_y(z)], fill=GRID, width=2)
    z += 1
for x_m in range(-30, 31):
    d.line([sx(x_m, z_front), H, sx(x_m, Z_WALL), WALL], fill=GRID, width=2)
# ceiling: same, lighter
z = int(z_top) + 1
while z < Z_WALL:
    d.line([0, ceil_y(z), W, ceil_y(z)], fill=GRID_LIGHT, width=2)
    z += 1
for x_m in range(-30, 31):
    d.line([sx(x_m, z_top), 0, sx(x_m, Z_WALL), WALL_TOP], fill=GRID_LIGHT, width=2)
# back wall: a meter grid, lighter, and its edges
for x_m in range(-30, 31):
    d.line([sx(x_m, Z_WALL), WALL_TOP, sx(x_m, Z_WALL), WALL], fill=GRID_LIGHT, width=1)
h = 1
while EYE * 0 + h < CEILING:
    y = WALL - FOCAL * h / Z_WALL
    d.line([0, y, W, y], fill=GRID_LIGHT, width=1)
    h += 1
d.line([0, WALL, W, WALL], fill='#555555', width=4)
d.line([0, WALL_TOP, W, WALL_TOP], fill='#888888', width=3)

# --- zones ---
d.rectangle([0, 0, W, JUMP_TOP], fill=(20, 20, 40, 40))
d.rectangle([0, JUMP_TOP, W, SCREEN_TOP], fill=(255, 170, 0, 30))
d.rectangle([0, SCREEN_TOP, W, HUD_BOTTOM], fill=(110, 80, 200, 26))
for x0, x1 in ((0, SIDE), (W - SIDE, W)):
    d.rectangle([x0, SCREEN_TOP, x1, H], fill=(0, 0, 0, 22))
dashed(SIDE, SCREEN_TOP, W - SIDE, SCREEN_TOP, '#111111', 3)
dashed(SIDE, SCREEN_TOP, SIDE, H, '#111111', 3)
dashed(W - SIDE, SCREEN_TOP, W - SIDE, H, '#111111', 3)
dashed(0, HORIZON, W, HORIZON, '#2a6cff', 3)
d.line([0, FLOOR, W, FLOOR], fill='#e8202a', width=5)


# --- people ---
def person(cx: float, feet: float, h: float, color: str, outline: str) -> None:
    """A simple standing figure: head, torso, arms, legs."""
    head = h * 0.14
    top = feet - h
    sh = h * 0.13
    hip = feet - h * 0.47
    leg = h * 0.07
    parts = [('e', [cx - head / 2, top, cx + head / 2, top + head], 0)]
    parts.append(('r', [cx - sh, top + head + h * 0.02, cx + sh, hip], h * 0.05))
    for side in (-1, 1):
        lx = cx + side * sh * 0.55
        parts.append(('r', [lx - leg, hip - h * 0.03, lx + leg, feet], leg * 0.8))
        ax = cx + side * (sh + h * 0.045)
        parts.append(('r', [ax - h * 0.045, top + head + h * 0.04, ax + h * 0.045, hip - h * 0.02], h * 0.04))
    for kind, box, r in parts:
        if kind == 'e':
            d.ellipse(box, fill=color, outline=outline, width=2)
        else:
            d.rounded_rectangle(box, radius=r, fill=color, outline=outline, width=2)


def label(x: float, y: float, text: str, size: int = 22, bold: bool = False, fill: str = '#111111', anchor: str = 'la'):
    f = font(size, bold)
    box = d.textbbox((x, y), text, font=f, anchor=anchor)
    d.rectangle([box[0] - 6, box[1] - 4, box[2] + 6, box[3] + 4], fill=(255, 255, 255, 225))
    d.text((x, y), text, font=f, fill=fill, anchor=anchor)


def pct(v: float) -> str:
    return f'{round(100 * v / H)}%'


# background people at three depths, on the left and right
Z_MID = Z_WALL - 3
for z_m, x_m, name in ((Z_WALL - 0.4, -4.6, 'at the back wall'), (Z_MID, 3.7, 'mid-room (closest)')):
    feet = floor_y(z_m)
    hh = person_h(z_m)
    cx = sx(x_m, z_m)
    person(cx, feet, hh, '#b9b2d6', '#5b5288')
    label(cx, feet - hh - 64, name, 19, True, fill='#3d3466', anchor='ma')
    label(cx, feet - hh - 38, f'{pct(hh)} of the height', 19, fill='#3d3466', anchor='ma')

# the fighters
for cx in (W / 2 - 170, W / 2 + 170):
    person(cx, FLOOR, FIGHTER_H, '#f1f1f1', '#111111')
label(W / 2, FLOOR - FIGHTER_H - 34, f'FIGHTERS  {pct(FIGHTER_H)} of the height', 22, True, anchor='ma')

# --- labels ---
label(20, 18, 'STAGE BACKGROUND LAYOUT  ·  16:9  ·  still at full resolution, video 1920 × 1080', 26, True)
label(20, 62, f'0–{pct(JUMP_TOP)}  never on screen: plain ceiling, dark toward the top', 20)
label(20, JUMP_TOP + 12, f'{pct(JUMP_TOP)}–{pct(SCREEN_TOP)}  only seen during jumps: ceiling, no bright lights', 20, fill='#8a5a00')
label(20, SCREEN_TOP + 12, f'{pct(SCREEN_TOP)}–{pct(HUD_BOTTOM)}  life bars: dark and quiet', 20, fill='#4b3a99')
label(W - SIDE - 12, SCREEN_TOP + 12, 'screen at round start', 19, True, anchor='ra')
label(W - SIDE / 2, HORIZON - 36, f'HORIZON {pct(HORIZON)}', 19, True, fill='#2a6cff', anchor='ma')
label(W - SIDE / 2, HORIZON + 12, 'eye level: standing', 17, fill='#2a6cff', anchor='ma')
label(W - SIDE / 2, HORIZON + 36, 'heads line up here', 17, fill='#2a6cff', anchor='ma')
label(W - 20, WALL + 10, f'back wall meets floor {pct(WALL)}', 20, fill='#333333', anchor='ra')
label(W / 2, FLOOR + 18, f"FLOOR LINE {pct(FLOOR)}: fighters' feet · floor empty in front of the back wall", 22, True, fill='#e8202a', anchor='ma')
for x in (SIDE / 2, W - SIDE / 2):
    label(x, H - 72, 'side: seen', 17, True, anchor='ma')
    label(x, H - 46, 'at stage end', 17, anchor='ma')

out = Path(__file__).with_name('background-guide.png')
img.save(out)
print(out, f'horizon {pct(HORIZON)}, wall {pct(WALL)}, wall top {pct(WALL_TOP)}')
