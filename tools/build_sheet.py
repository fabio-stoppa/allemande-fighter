#!/usr/bin/env python3
"""Monta a sheet.png a partir de várias faixas geradas por IA (algumas poses por imagem).

Uso:
  python3 tools/build_sheet.py public/fighters/<id>/sheet.png faixa01.png faixa02.png ... [--height 400]

Gerar a folha inteira (64 quadros) numa imagem só deixa cada figura pequena e sem detalhe.
Por isso o pedido em tools/sprite-prompt.md gera faixas: em cada uma, a pose parada (idle)
primeiro, como referência, e depois algumas poses novas, da esquerda para a direita.

O que o script faz:
  1. Acha as figuras de cada faixa pelos pixels não transparentes, da esquerda para a direita
     (pedaços soltos, como uma mecha de cabelo, vão para a figura mais próxima).
  2. Usa a pose parada (a primeira figura) para deixar todas as faixas do mesmo tamanho:
     a pessoa fica com --height pixels de altura parada. A pose parada da primeira faixa
     vira o quadro 0; a das outras é descartada. (Com --no-ref, nenhuma faixa tem pose
     parada de referência e o tamanho não é ajustado.)
  3. Monta a grade (--cols colunas), cada quadro com o pixel mais baixo na base da célula
     (os do ar também: o jogo sobe o lutador) e o centro do corpo no meio da célula.

As faixas vão na ordem dos números no nome (strip1, strip2 ... strip10). Precisa só do Pillow.

Com --fill FOLHA_ANTIGA.png, os quadros que as faixas ainda não cobrem vêm da folha antiga
(mesma ordem de 64 quadros), no mesmo tamanho: dá para trocar a folha aos poucos.

Com --pick ESCOLHA.txt, a ordem das faixas não importa: o arquivo diz, quadro a quadro, de
qual faixa e figura ele vem (3.2 = faixa 3, segunda figura) ou old:N (quadro N da folha do
--fill). Serve quando a IA trocou a ordem das poses ou esqueceu a pose parada numa faixa.
A primeira faixa precisa começar com a pose parada: ela dá a escala de todas. Uma linha
"scale 11 1.25" aumenta só a faixa 11 (quando a IA desenhou aquela faixa menor).
"""
import argparse
from collections import deque
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument('dst', help='onde salvar a sheet.png')
ap.add_argument('strips', nargs='+', help='as faixas, em ordem')
ap.add_argument('--cols', type=int, default=8)
ap.add_argument('--height', type=int, default=400, help='altura da pose parada na folha, em pixels')
ap.add_argument('--no-ref', action='store_true', help='as faixas não começam com a pose parada')
ap.add_argument('--expect', type=int, default=64, help='quantos quadros a folha deve ter no fim (0 = não conferir)')
ap.add_argument('--poses', type=int, default=4, help='poses em cada faixa, sem contar a pose parada')
ap.add_argument('--fill', help='folha antiga (grade 8×8 na mesma ordem): os quadros que as faixas ainda não têm vêm dela')
ap.add_argument('--fill-cols', type=int, default=8)
ap.add_argument('--fill-rows', type=int, default=8)
ap.add_argument('--pick', help='arquivo com a origem de cada quadro, em ordem: FAIXA.FIGURA (contando de 1, '
                'a pose parada também conta) ou old:N (quadro N da folha do --fill); # comenta')
args = ap.parse_args()
# ordem natural: strip2 antes de strip10 (o shell ordena strip10 antes de strip2)
import re
args.strips.sort(key=lambda p: [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', p)])


def figures(path, expected):
    """As figuras da faixa, da esquerda para a direita: (recorte RGBA, centro do corpo x no recorte).
    expected: quantas figuras a faixa deve ter; se duas estiverem grudadas, separa no ponto mais fino."""
    im = Image.open(path).convert('RGBA')
    W, H = im.size
    D = max(1, round(max(W, H) / 1200))  # máscara reduzida: rápido o bastante em Python puro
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
        raise SystemExit(f'{path}: nenhuma figura (a imagem tem fundo transparente?)')

    def pieces(pix):
        """As partes ligadas de um conjunto de pixels da máscara."""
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

    # cada figura é uma mancha grande e ligada; pedaços pequenos (mecha de cabelo, ponta do
    # instrumento) vão para a figura mais próxima. As figuras podem se sobrepor na horizontal
    # (a ponta do casaco embaixo da mão esticada da vizinha), então não dá para separar por colunas.
    largest = max(len(c) for c in comps)
    is_big = lambda c: len(c) >= largest * 0.15
    groups = [{'pix': list(c), 'box': bbox(c)} for c in comps if is_big(c)]
    # figuras grudadas (o pé de uma encostando na outra): corta a mancha mais larga
    # na coluna com menos pixels, longe das pontas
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
        # o corte pode deixar a ponta de uma mão do lado errado: pedaços pequenos encostados
        # no corte voltam para a outra figura
        for side, other, edge in ((left, right, cut - 1), (right, left, cut)):
            for piece in pieces(side):
                if len(piece) < len(side) * 0.1 and any(p[0] == edge for p in piece):
                    gone = set(piece)
                    side[:] = [p for p in side if p not in gone]
                    other += piece
        groups.remove(g)
        groups += [{'pix': left, 'box': bbox(left)}, {'pix': right, 'box': bbox(right)}]
        print(f'  {path}: duas figuras grudadas, separadas na coluna {cut * D}')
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
        # o centro do corpo: a média dos pixels (um braço ou perna esticada puxa pouco)
        cx = sum(p[0] for p in g['pix']) / len(g['pix']) * D + D / 2 - x0
        out.append((crop, cx))
    return out


def solid_height(img):
    box = img.getchannel('A').point(lambda a: 255 if a > 8 else 0).getbbox()
    return box[3] - box[1] if box else 0


def old_frames():
    """Os quadros da folha antiga (--fill), no tamanho das faixas (pela pose parada, o quadro 0)."""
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
        # a folha antiga tem o corpo no meio da célula
        return (fig, (ocw / 2 - box[0]) * k)
    return get, k


frames = []  # (imagem já no tamanho final, centro do corpo x)

if args.pick:
    # escolha livre: a IA nem sempre segue a ordem do pedido, nem desenha a pose parada em
    # toda faixa. Todas as faixas usam a escala da primeira (a IA desenha as figuras do
    # mesmo tamanho em todas), e a lista diz de onde vem cada quadro
    with open(args.pick) as fh:
        text = re.sub(r'#.*', '', fh.read())
    # "scale FAIXA FATOR": a faixa veio com a figura menor (ou maior) que as outras
    extra = {int(s): float(f) for s, f in re.findall(r'^\s*scale\s+(\d+)\s+([\d.]+)', text, re.M)}
    tokens = re.sub(r'^\s*scale\s.*$', '', text, flags=re.M).replace(',', ' ').split()
    pool, k = {}, None
    for n, path in enumerate(args.strips, 1):
        figs = figures(path, args.poses + 1)
        if k is None:
            k = args.height / solid_height(figs[0][0])
        ks = k * extra.get(n, 1.0)
        pool[n] = [(img.resize((max(1, round(img.width * ks)), max(1, round(img.height * ks))), Image.LANCZOS), cx * ks)
                   for img, cx in figs]
        print(f'{path}: faixa {n}, {len(figs)} figuras')
    old = old_frames()[0] if args.fill else None
    for i, t in enumerate(tokens):
        if t.startswith('old:'):
            if not old:
                raise SystemExit(f'quadro {i}: "{t}" precisa de --fill')
            f = old(int(t[4:]))
        else:
            s, _, j = t.partition('.')
            try:
                f = pool[int(s)][int(j) - 1]
            except (KeyError, IndexError, ValueError):
                raise SystemExit(f'quadro {i}: "{t}" não existe (use FAIXA.FIGURA, contando de 1, ou old:N)')
        if f is None:
            raise SystemExit(f'quadro {i}: "{t}" está vazio na folha antiga')
        frames.append(f)
    args.strips = []  # já usadas

for n, path in enumerate(args.strips):
    # quantas figuras a faixa deve ter: a pose parada + até --poses poses (a última faixa pode ter menos)
    missing = (args.expect or 10 ** 6) - len(frames) - (0 if n == 0 else 1)
    poses = max(1, min(args.poses, missing - (0 if n > 0 or args.no_ref else 1)))
    figs = figures(path, poses + (0 if args.no_ref else 1))
    k = 1.0
    if not args.no_ref:
        ref = figs[0][0]
        k = args.height / solid_height(ref)
        if n > 0:
            figs = figs[1:]  # a pose parada das outras faixas só serve de medida
    print(f'{path}: {len(figs) + (0 if args.no_ref or n == 0 else 1)} figuras, escala {k:.2f}')
    for img, cx in figs:
        if k != 1.0:
            img = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)
        frames.append((img, cx * k))

if args.fill and not args.pick and len(frames) < args.expect:
    # quadros que faltam: da folha antiga, no mesmo tamanho (pela pose parada, o quadro 0)
    get, k = old_frames()
    start = len(frames)
    for i in range(start, args.expect):
        f = get(i)
        if f:
            frames.append(f)
    print(f'quadros {start} a {len(frames) - 1} vieram de {args.fill} (escala {k:.2f})')

if args.expect and len(frames) != args.expect:
    print(f'atenção: {len(frames)} quadros, mas a folha deve ter {args.expect}. Confira se cada faixa tem o número certo '
          f'de poses (figuras grudadas contam como uma; uma figura partida ao meio conta como duas)')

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
    y = row * cellH + cellH - b[3]  # o pixel mais baixo na base da célula
    sheet.paste(img, (round(x), round(y)), img)
sheet.save(args.dst, optimize=True)
mp = sheet.width * sheet.height / 1e6
print(f'{len(frames)} quadros, células de {cellW}x{cellH}, folha {sheet.width}x{sheet.height} ({mp:.1f} megapixels), "rows": {rows}')
if mp > 16:
    print('atenção: folha muito grande para celulares; use um --height menor')
