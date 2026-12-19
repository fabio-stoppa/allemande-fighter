#!/usr/bin/env python3
"""Arruma uma folha de sprites desenhada à mão (ou por IA) para o jogo usar.

Uso:  python3 tools/repack_sheet.py ENTRADA.png public/fighters/<id>/sheet.png [--cols 4] [--rows 5] [--jump 7] [--each]

O jogo precisa de uma grade exata (a largura e a altura divididas pelas colunas e
linhas dão número inteiro) e dos pés de cada quadro na base da célula. Folhas
geradas quase nunca saem assim: as células têm tamanhos quebrados e efeitos
(como a rajada do especial) invadem a célula vizinha.

O script acha cada figura pelos pixels não transparentes (manchas ligadas), põe
cada uma na célula onde está o seu centro (pedacinhos soltos, como faíscas, vão
para a figura mais próxima), alinha os pés de cada linha na base da célula e
mantém a posição horizontal original em relação ao centro da célula. O quadro do
pulo (--jump) fica com a altura que tinha, acima do chão.

Depois de rodar, ajuste "spriteHeight" no fighter.json (a altura da célula em
pixels de jogo) para o lutador ficar do tamanho certo. Precisa só do Pillow.
"""
import argparse
from collections import deque
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('src')
ap.add_argument('dst')
ap.add_argument('--cols', type=int, default=4)
ap.add_argument('--rows', type=int, default=5)
ap.add_argument('--jump', type=int, default=7, help='índice do quadro de pulo (-1 se não houver)')
ap.add_argument('--each', action='store_true',
                help='cada quadro com o pixel mais baixo na base da célula, até os do ar (o jogo sobe o lutador)')
args = ap.parse_args()
COLS, ROWS, JUMP = args.cols, args.rows, args.jump

im = Image.open(args.src).convert('RGBA')
W, H = im.size
cw, ch = W / COLS, H / ROWS
A = im.getchannel('A').load()

# máscara pela metade do tamanho: rápido o bastante em Python puro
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
    raise SystemExit('nenhuma figura encontrada (a imagem tem fundo transparente?)')
for pix in comps:
    if len(pix) < 400:
        b = bbox(pix)
        members.setdefault(min(big, key=lambda g: gap(b, g[0]))[1], []).append(pix)

frames = {}
for cell, cs in members.items():
    x0, y0, x1, y1 = zip(*(bbox(c) for c in cs))
    frames[cell] = (min(x0) * D, min(y0) * D, (max(x1) + 1) * D, (max(y1) + 1) * D)

# linha do chão de cada linha da folha: o pé mais baixo (sem contar o pulo)
base = {}
for r in range(ROWS):
    feet = [frames[c][3] for c in frames if c // COLS == r and c != JUMP]
    base[r] = max(feet) if feet else (r + 1) * ch
# com --each, cada quadro tem o seu chão: o próprio pixel mais baixo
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
out.save(args.dst, optimize=True)

idle = frames.get(0)
print(f'{len(frames)} quadros, células de {cellW}x{cellH}, folha {out.width}x{out.height}')
if idle:
    print(f'a pose parada ocupa {idle[3] - idle[1]} de {cellH} px de altura da célula')
