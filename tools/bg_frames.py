#!/usr/bin/env python3
"""Stage background helpers (see tools/background-prompt.md).

  frames  a folder of AI frames of the same scene -> background.mp4 (looping) + background.jpg
  expand  an image -> a bigger 16:9 canvas with gray borders, for the generator to fill
          (makes everything in the image smaller next to the fighters, without losing detail)
  merge   the generator's filled canvas + the original -> the original pasted back at full detail

  python3 tools/bg_frames.py frames ~/Downloads/<folder> public/stages/<id> [--fps 8] [--count 8]
  python3 tools/bg_frames.py expand ~/Downloads/<image>.jpeg [--scale 1.25] [--feet 0.80]
  python3 tools/bg_frames.py merge ~/Downloads/<filled>.jpeg ~/Downloads/<image>.jpeg out.jpg

Needs numpy and OpenCV (`pip install numpy opencv-python-headless`) and ffmpeg.
"""

import argparse
import itertools
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np

VIDEO_SIZE = (1920, 1080)  # the video is shown stretched anyway; 1080p keeps decoding light
CANVAS_GRAY = 128


def load_frames(folder: Path) -> tuple[list[Path], list[np.ndarray]]:
    files = sorted(
        [f for f in folder.iterdir() if f.suffix.lower() in ('.jpg', '.jpeg', '.png')],
        key=lambda f: [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', f.name)],
    )
    if len(files) < 2:
        sys.exit(f'{folder}: needs at least 2 images')
    frames = [cv2.imread(str(f)).astype(np.float32) for f in files]
    shapes = {f.shape for f in frames}
    if len(shapes) != 1:
        sys.exit(f'the frames have different sizes: {shapes}')
    return files, frames


def check_alignment(frames: list[np.ndarray]) -> None:
    """Warns when a frame is shifted or zoomed against the first: the room would jitter."""
    h, w = frames[0].shape[:2]
    small = (w // 2, h // 2)
    gray = [cv2.cvtColor(cv2.resize(f, small, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) / 255 for f in frames]
    crit = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 100, 1e-6)
    for i, g in enumerate(gray[1:], 2):
        warp = np.eye(2, 3, dtype=np.float32)
        try:
            _, warp = cv2.findTransformECC(gray[0], g, warp, cv2.MOTION_AFFINE, crit, None, 5)
        except cv2.error:
            print(f'  frame {i}: could not compare it with frame 1 (very different?)')
            continue
        shift = max(abs(warp[0, 2]), abs(warp[1, 2])) * 2
        zoom = abs(np.hypot(warp[0, 0], warp[1, 0]) - 1)
        if shift > 2 or zoom > 0.003:
            print(f'  frame {i}: moved {shift:.1f} px / zoomed {zoom * 100:.2f}% against frame 1: the room will jitter')


def moving_mask(frames: list[np.ndarray]) -> np.ndarray:
    """What changes between the frames (people, flickering lights), grown and feathered."""
    h, w = frames[0].shape[:2]
    small = np.stack([cv2.resize(f, (w // 2, h // 2), interpolation=cv2.INTER_AREA) for f in frames])
    spread = small.std(0).mean(2)
    m = (spread > 8).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    m = cv2.dilate(m, np.ones((15, 15), np.uint8))
    m = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 4)
    return cv2.resize(m, (w, h))[..., None]


def loop_order(parts: list[np.ndarray], count: int) -> tuple[list[int], float]:
    """The `count` frames and order with the smallest steps between neighbors (and no big jump)."""
    small = [cv2.resize(p, (340, 192)).ravel() for p in parts]
    n = len(small)
    dist = np.array([[np.abs(a - b).mean() for b in small] for a in small])

    def score(order):
        steps = [dist[order[i], order[(i + 1) % len(order)]] for i in range(len(order))]
        return sum(steps) + 2 * max(steps)

    def best_cycle(subset):
        first, rest = subset[0], subset[1:]
        return min(((first, *p) for p in itertools.permutations(rest)), key=score)

    if n <= count:
        order = best_cycle(tuple(range(n))) if n <= 9 else tuple(range(n))
    else:  # choose the subset by local search
        rng = np.random.default_rng(1)
        cur = list(rng.choice(n, count, replace=False))
        cur_order = best_cycle(tuple(cur))
        for _ in range(300):
            nxt = cur.copy()
            nxt[rng.integers(count)] = rng.choice([k for k in range(n) if k not in cur])
            o = best_cycle(tuple(nxt))
            if score(o) < score(cur_order):
                cur, cur_order = nxt, o
        order = cur_order
    mean_all = dist[np.triu_indices(n, 1)].mean()
    steps = [dist[order[i], order[(i + 1) % len(order)]] for i in range(len(order))]
    return list(order), float(np.mean(steps) / mean_all)


def cmd_frames(args) -> None:
    files, frames = load_frames(Path(args.folder).expanduser())
    out = Path(args.stage)
    print(f'{len(frames)} frames, {frames[0].shape[1]} x {frames[0].shape[0]}')
    check_alignment(frames)
    mask = moving_mask(frames)
    median = np.median(np.stack([cv2.resize(f, (480, 270)) for f in frames]), 0)
    base_i = int(np.argmin([np.abs(cv2.resize(f, (480, 270)) - median).mean() for f in frames]))
    base = frames[base_i]
    composed = [base * (1 - mask) + f * mask for f in frames]
    order, rel = loop_order([c * mask for c in composed], args.count)
    print(f'room from {files[base_i].name}; loop: {", ".join(files[i].name for i in order)}')
    print(f'steps between neighbors: {rel * 100:.0f}% of a random pair')
    with tempfile.TemporaryDirectory() as tmp:
        for k, i in enumerate(order):
            cv2.imwrite(f'{tmp}/f{k:03d}.png', np.clip(composed[i], 0, 255).astype(np.uint8))
        w, h = VIDEO_SIZE
        subprocess.run(
            ['ffmpeg', '-v', 'error', '-y', '-framerate', str(args.fps), '-i', f'{tmp}/f%03d.png',
             '-vf', f'scale={w}:{h}:flags=lanczos,fps=24,format=yuv420p', '-an', '-c:v', 'libx264',
             '-crf', '18', '-movflags', '+faststart', str(out / 'background.mp4')],
            check=True,
        )  # fmt: skip
    cv2.imwrite(str(out / 'background.jpg'), np.clip(base, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 95])
    png = out / 'background.png'
    if png.exists():
        print(f'note: {png} exists and wins over background.jpg: delete it')
    top = np.median(base[:24].reshape(-1, 3), 0).astype(int)
    print(f'wrote {out}/background.mp4 ({w} x {h}, {len(order)} frames at {args.fps} fps) and background.jpg')
    print(f'"colors.top" for stage.json: #{top[2]:02x}{top[1]:02x}{top[0]:02x}')


def cmd_expand(args) -> None:
    src = cv2.imread(str(Path(args.image).expanduser()))
    h, w = src.shape[:2]
    big_w = round(w * args.scale / 2) * 2
    big_h = round(big_w * 9 / 16 / 2) * 2
    if big_h < h:
        sys.exit('the image is wider than 16:9: crop its sides first')
    # people's feet (at `feet` of the old height) move to where the guide puts them at their new size
    x0 = (big_w - w) // 2
    y0 = int(np.clip(round(big_h * args.target - h * args.feet), 0, big_h - h))
    canvas = np.full((big_h, big_w, 3), CANVAS_GRAY, np.uint8)
    canvas[y0 : y0 + h, x0 : x0 + w] = src
    out = Path(args.out or Path(args.image).expanduser().with_name(Path(args.image).stem + '-expand.png'))
    cv2.imwrite(str(out), canvas)
    out.with_suffix('.json').write_text(json.dumps({'x0': x0, 'y0': y0, 'w': big_w, 'h': big_h}))
    print(f'wrote {out} ({big_w} x {big_h}); the image sits at {x0},{y0}. Everything gets {100 / args.scale:.0f}% as big.')


def cmd_merge(args) -> None:
    filled = cv2.imread(str(Path(args.filled).expanduser()))
    src = cv2.imread(str(Path(args.original).expanduser()))
    layout = json.loads(Path(args.layout).expanduser().read_text()) if args.layout else None
    if layout is None:
        sys.exit('pass --layout with the .json that expand wrote next to the canvas')
    big = cv2.resize(filled, (layout['w'], layout['h']), interpolation=cv2.INTER_LANCZOS4)
    x0, y0 = layout['x0'], layout['y0']
    h, w = src.shape[:2]
    # the generator may have nudged the picture: align the filled middle to the original
    region = cv2.cvtColor(big[y0 : y0 + h, x0 : x0 + w], cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
    ref = cv2.cvtColor(src, cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
    warp = np.eye(2, 3, dtype=np.float32)
    try:
        crit = (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 100, 1e-6)
        _, warp = cv2.findTransformECC(cv2.resize(ref, (w // 2, h // 2)), cv2.resize(region, (w // 2, h // 2)),
                                       np.eye(2, 3, dtype=np.float32), cv2.MOTION_TRANSLATION, crit, None, 5)  # fmt: skip
        dx, dy = warp[0, 2] * 2, warp[1, 2] * 2
    except cv2.error:
        dx = dy = 0.0
    shift = np.float32([[1, 0, -dx], [0, 1, -dy]])
    big = cv2.warpAffine(big, shift, (layout['w'], layout['h']), borderMode=cv2.BORDER_REPLICATE)
    # paste the original back with a feathered edge
    m = np.zeros(big.shape[:2], np.float32)
    m[y0 : y0 + h, x0 : x0 + w] = 1
    m = cv2.GaussianBlur(cv2.erode(m, np.ones((31, 31), np.uint8)), (0, 0), 8)[..., None]
    out = big.astype(np.float32) * (1 - m)
    out[y0 : y0 + h, x0 : x0 + w] += src.astype(np.float32) * m[y0 : y0 + h, x0 : x0 + w]
    cv2.imwrite(args.out, np.clip(out, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 95])
    print(f'wrote {args.out} (moved the filled image {dx:+.1f},{dy:+.1f} px to line it up)')


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest='cmd', required=True)
    f = sub.add_parser('frames', help='frames folder -> background.mp4 + background.jpg')
    f.add_argument('folder')
    f.add_argument('stage', help='the stage folder, e.g. public/stages/sala-de-ensaio')
    f.add_argument('--fps', type=float, default=8)
    f.add_argument('--count', type=int, default=8, help='how many frames go in the loop (default 8)')
    f.set_defaults(run=cmd_frames)
    e = sub.add_parser('expand', help='image -> bigger canvas with gray borders to fill')
    e.add_argument('image')
    e.add_argument('--scale', type=float, default=1.25, help='canvas size / image size (1.25 = everything 80%% as big)')
    e.add_argument('--feet', type=float, default=0.80, help="where the background people's feet are now (0-1)")
    e.add_argument('--target', type=float, default=0.80, help='where their feet should end up on the canvas (0-1)')
    e.add_argument('--out')
    e.set_defaults(run=cmd_expand)
    m = sub.add_parser('merge', help='filled canvas + original -> original pasted back at full detail')
    m.add_argument('filled')
    m.add_argument('original')
    m.add_argument('out')
    m.add_argument('--layout', help='the .json expand wrote next to the canvas')
    m.set_defaults(run=cmd_merge)
    args = p.parse_args()
    args.run(args)


if __name__ == '__main__':
    main()
