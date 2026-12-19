#!/usr/bin/env python3
"""Gera a folha de sprites pixel art do Tio Gui (estilo Matrix / cyberpunk).

Uso:  python3 tools/gen_tio_gui.py
Saída: public/fighters/tio-gui/{sheet.png, portrait.png, projectile.png}

ATENÇÃO: este é o Tio Gui antigo, desenhado por código. A folha atual veio de uma
imagem pronta (arrumada com tools/repack_sheet.py). Rodar este script SOBRESCREVE
a sheet.png e a portrait.png atuais.

Cada pose é um "esqueleto" (quadril, peito, cotovelos, mãos, joelhos, tornozelos).
Cada parte do corpo é uma forma arredondada (cápsula, elipse ou polígono) com uma
"normal" por pixel: a luz vem de cima e da frente, e a cor sai de uma rampa de 5 tons.
A cabeça também é montada com formas (cabelo preso cacheado, barba, brinco, óculos vermelhos).
"""
import math
from pathlib import Path
from PIL import Image, ImageDraw

F = 128             # tamanho lógico do quadro
SCALE = 2           # cada pixel vira 2x2 (quadro final 256x256, como a folha do pedro)
COLS, ROWS = 4, 5
GROUND = F - 1
KX, KY = 1.45, 1.2  # as poses são escritas numa grade de 96; KX/KY convertem para a de 128 (mais largo = mais parrudo)

OUT = (14, 10, 18)
GREEN = (80, 255, 140)
GREEN_D = (24, 150, 80)
GLOW = (200, 255, 220)
_L = (0.5, -0.62, 0.6)
_n = math.sqrt(sum(v * v for v in _L))
LIGHT = tuple(v / _n for v in _L)

# material = (cor da linha, rampa de 5 tons do escuro ao claro)
COAT = ((12, 10, 20), [(28, 27, 40), (40, 40, 58), (56, 58, 80), (80, 84, 112), (122, 128, 166)])
COAT_B = ((10, 8, 16), [(22, 21, 32), (32, 32, 46), (44, 46, 64), (62, 66, 90), (94, 100, 132)])
PANTS = ((14, 14, 24), [(26, 30, 46), (38, 44, 66), (52, 60, 90), (72, 82, 120), (104, 116, 158)])
PANTS_B = ((10, 10, 18), [(22, 24, 38), (32, 36, 54), (42, 48, 72), (58, 66, 96), (82, 92, 128)])
BOOT = ((8, 6, 10), [(16, 14, 18), (26, 23, 29), (40, 36, 44), (62, 58, 70), (104, 100, 116)])
SHIRT = ((16, 16, 22), [(26, 28, 36), (36, 38, 48), (46, 50, 62), (60, 66, 80), (80, 88, 104)])
SKIN = ((104, 52, 40), [(150, 84, 64), (188, 118, 88), (220, 156, 118), (238, 186, 148), (250, 214, 182)])
SKIN_B = ((92, 46, 36), [(132, 74, 58), (166, 104, 80), (196, 138, 106), (216, 166, 132), (230, 190, 160)])
HAIR = ((44, 22, 12), [(66, 36, 20), (94, 56, 30), (124, 78, 42), (156, 104, 58), (190, 138, 80)])
HAIR_D = ((36, 18, 10), [(54, 30, 16), (78, 46, 24), (104, 64, 34), (132, 86, 48), (160, 114, 66)])
BEARD = ((40, 20, 10), [(58, 32, 16), (80, 48, 24), (106, 66, 34), (132, 88, 48), (156, 108, 62)])
RED = [(140, 12, 26), (206, 28, 42), (240, 52, 60), (255, 130, 120)]


def add(p, d):
    return (p[0] + d[0], p[1] + d[1])


def T(p):
    """Grade das poses (96) -> grade do quadro (128)."""
    return (F / 2 - 4 + (p[0] - 48) * KX, GROUND - (95 - p[1]) * KY)


# ---------------------------------------------------------------- formas com normal

def _nz(nx, ny):
    return math.sqrt(max(0.0, 1 - nx * nx - ny * ny))


def capsule(p1, p2, r1, r2=None):
    """{pixel: (nx, ny, nz, t)}: cápsula com raio indo de r1 a r2."""
    r2 = r1 if r2 is None else r2
    (x1, y1), (x2, y2) = p1, p2
    dx, dy = x2 - x1, y2 - y1
    ll = dx * dx + dy * dy or 1e-9
    rm = max(r1, r2)
    out = {}
    for y in range(int(min(y1, y2) - rm - 1), int(max(y1, y2) + rm + 2)):
        for x in range(int(min(x1, x2) - rm - 1), int(max(x1, x2) + rm + 2)):
            cx, cy = x + 0.5, y + 0.5
            t = max(0.0, min(1.0, ((cx - x1) * dx + (cy - y1) * dy) / ll))
            r = r1 + (r2 - r1) * t
            ex, ey = cx - (x1 + t * dx), cy - (y1 + t * dy)
            if ex * ex + ey * ey <= r * r:
                nx, ny = ex / r, ey / r
                out[(x, y)] = (nx, ny, _nz(nx, ny), t)
    return out


def ellipse(c, rx, ry):
    out = {}
    for y in range(int(c[1] - ry - 1), int(c[1] + ry + 2)):
        for x in range(int(c[0] - rx - 1), int(c[0] + rx + 2)):
            nx, ny = (x + 0.5 - c[0]) / rx, (y + 0.5 - c[1]) / ry
            if nx * nx + ny * ny <= 1:
                out[(x, y)] = (nx, ny, _nz(nx, ny), 0)
    return out


def polygon(points, R=5.0):
    """Polígono "estofado": a normal aponta para a borda mais próxima."""
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    x0, y0 = int(min(xs)) - 2, int(min(ys)) - 2
    w, h = int(max(xs)) - x0 + 3, int(max(ys)) - y0 + 3
    im = Image.new('L', (w, h), 0)
    ImageDraw.Draw(im).polygon([(x - x0, y - y0) for x, y in points], fill=1)
    mask = {(x + x0, y + y0) for y in range(h) for x in range(w) if im.getpixel((x, y))}
    out = {}
    rr = int(R) + 1
    for (x, y) in mask:
        best = None
        for j in range(-rr, rr + 1):
            for i in range(-rr, rr + 1):
                if (x + i, y + j) not in mask:
                    d = i * i + j * j
                    if best is None or d < best[0]:
                        best = (d, i, j)
        if best is None:
            nx = ny = 0.0
        else:
            d = math.sqrt(best[0])
            s = max(0.0, 1 - (d - 0.5) / R)
            nx, ny = best[1] / d * s, best[2] / d * s
        out[(x, y)] = (nx, ny, _nz(nx, ny), 0)
    return out


def merge(*parts):
    out = {}
    for p in parts:
        out.update(p)
    return out


def minus(a, b):
    return {p: n for p, n in a.items() if p not in b}


# ---------------------------------------------------------------- tela

class Canvas:
    def __init__(self):
        self.px = {}

    def paint(self, part, mat, line=True, tex=None, bias=0.0):
        lc, ramp = mat
        for (x, y), (nx, ny, nz, _) in part.items():
            if line and any(q not in part for q in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1))):
                self.px[(x, y)] = lc
                continue
            v = 0.12 + 0.88 * max(0.0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) + bias
            if tex:
                v += tex(x, y)
            self.px[(x, y)] = ramp[max(0, min(4, int(v * 5)))]

    def flat(self, pixels, color):
        for p in pixels:
            self.px[p] = color

    def image(self):
        im = Image.new('RGBA', (F, F), (0, 0, 0, 0))
        for (x, y), c in self.px.items():
            if 0 <= x < F and 0 <= y < F:
                # contorno escuro na silhueta, como nos sprites de luta
                edge = any(q not in self.px for q in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
                im.putpixel((x, y), (OUT if edge else c) + (255,))
        return im


def curls(x, y):
    return 0.2 * math.sin(x * 1.4 + y * 0.6) * math.sin(y * 1.2 - x * 0.7)


def grain(x, y):
    return (((x * 73 + y * 151) % 7) - 3) * 0.035


# ---------------------------------------------------------------- cabeça

def head(cv, o, expr):
    ox, oy = o

    def E(cx, cy, rx, ry):
        return ellipse((ox + cx, oy + cy), rx, ry)

    def C(a, b, r1, r2=None):
        return capsule((ox + a[0], oy + a[1]), (ox + b[0], oy + b[1]), r1, r2)

    # cachos de trás e coque
    cv.paint(merge(E(-6, -11, 4.6, 3.6), E(-10, -3, 4.4, 5.8), E(-11, 4, 3.8, 5.2),
                   E(-10, 10, 3.3, 4.4), E(-7.5, 13.5, 2.7, 3.2)), HAIR_D, tex=curls)
    # rosto
    cv.paint(E(0, 0, 10, 12), SKIN)
    # cabelo puxado para trás (deixa a testa à mostra)
    hair = {p: n for p, n in minus(E(-2, -4.5, 11.5, 9.2), E(5, 1, 9.0, 9.4)).items() if p[1] <= oy + 3}
    cv.paint(hair, HAIR, tex=curls)
    # orelha e brinco
    cv.paint(E(-6, 1, 2.3, 3.4), SKIN)
    cv.flat({(ox - 6, oy + 1), (ox - 6, oy + 2)}, SKIN[1][0])
    cv.flat({(ox - 7, oy + 5), (ox - 7, oy + 6), (ox - 6, oy + 7), (ox - 5, oy + 6)}, (220, 230, 240))
    # barba
    jaw = E(2, 7.5, 9.2, 8)
    beard = merge({p: n for p, n in jaw.items() if p[1] - oy >= 5.5 - 0.25 * (p[0] - ox)},
                  E(-3.2, 3, 1.5, 3.2), E(3.5, 10.5, 7, 5.2))
    cv.paint(beard, BEARD, tex=grain)
    # nariz
    cv.paint(E(10.2, 3.0, 2.2, 2.8), SKIN, line=False)
    cv.flat({(ox + 12, oy + y) for y in range(2, 5)} | {(ox + 10, oy + 5), (ox + 11, oy + 5)}, SKIN[0])
    cv.flat({(ox + 9, oy + 4)}, SKIN[1][0])
    # bigode e boca
    cv.paint(merge(C((3, 7), (10, 6.6), 1.6), C((3.5, 7.4), (2.5, 9.5), 1.0)), BEARD, bias=-0.2)
    if expr in ('shout', 'hurt'):
        cv.flat(E(6.6, 10.4, 2.8, 2.2), (60, 16, 20))
        cv.flat({(ox + x, oy + 9) for x in range(5, 9)}, (236, 232, 222))
    elif expr == 'grin':
        cv.flat({(ox + x, oy + 9) for x in range(4, 10)}, (236, 232, 222))
        cv.flat({(ox + x, oy + 10) for x in range(5, 9)}, (70, 22, 24))
    else:
        cv.flat({(ox + x, oy + 9) for x in range(5, 9)}, (70, 24, 26))
    # olhos
    if expr == 'hurt':
        cv.flat(C((-0.5, -0.5), (3, -1), 0.6), SKIN[0])
        cv.flat(C((6.8, -1), (9, -0.5), 0.6), SKIN[0])
    else:
        cv.flat({(ox + x, oy + y) for x in range(0, 4) for y in (-1, 0)}, (244, 242, 236))
        cv.flat({(ox + x, oy + y) for x in range(7, 10) for y in (-1, 0)}, (244, 242, 236))
        cv.flat({(ox + 2, oy - 1), (ox + 2, oy), (ox + 3, oy - 1), (ox + 3, oy)}, (60, 40, 28))
        cv.flat({(ox + 9, oy - 1), (ox + 9, oy)}, (60, 40, 28))
        cv.flat({(ox + x, oy - 2) for x in range(0, 4)} | {(ox + x, oy - 2) for x in range(7, 10)}, SKIN[0])
    # sobrancelhas (bravas, mais baixas perto do nariz)
    drop = 0.8 if expr in ('shout', 'hurt') else 0
    cv.flat(C((-2, -4.9), (3.8, -3.8 + drop), 0.9), HAIR[0])
    cv.flat(C((6.6, -4.0 + drop), (9.8, -4.9), 0.85), HAIR[0])
    # óculos vermelhos: aros redondos, lente transparente com reflexo
    for (cx, cy, rx, ry, ix, iy) in ((1.6, -0.6, 4.0, 3.4, 3.1, 2.5), (8.3, -0.6, 2.6, 3.3, 1.7, 2.4)):
        outer, inner = E(cx, cy, rx, ry), E(cx, cy, ix, iy)
        for (x, y), (nx, ny, _, _) in minus(outer, inner).items():
            k = nx * 0.7 - ny * 0.7
            cv.px[(x, y)] = RED[1] if k < -0.2 else RED[2] if k < 0.7 else RED[3]
        for (x, y) in inner:
            d = (x - ox - cx) + (y - oy - cy)
            if 0.8 <= d <= 1.8:
                cv.px[(x, y)] = (214, 232, 255)
    cv.flat(C((5.3, -1.6), (5.9, -1.4), 0.7), RED[1])
    cv.flat(C((-2.8, -1.3), (-5.4, -0.2), 0.6), RED[0])


# ---------------------------------------------------------------- corpo

def hand(cv, c, kind, skin, direction):
    dx, dy = direction
    n = math.hypot(dx, dy) or 1
    dx, dy = dx / n, dy / n
    if kind == 'open':
        palm = ellipse(c, 3.6, 3.8)
        fingers = {}
        for k in (-1.8, -0.6, 0.6, 1.8):
            b = (c[0] + dx * 1.5 - dy * k, c[1] + dy * 1.5 + dx * k)
            fingers.update(capsule(b, (b[0] + dx * 3.6, b[1] + dy * 3.6), 0.95))
        cv.paint(merge(palm, fingers), skin)
    else:
        cv.paint(ellipse(c, 4.0, 3.6), skin)
        x, y = round(c[0] + dx * 1.5), round(c[1] + dy * 1.5)
        cv.flat({(x - round(dy * k), y + round(dx * k)) for k in (-1, 1)}, skin[1][1])


def arm(cv, shoulder, elbow, hnd, back, kind='fist'):
    s, e, h = T(shoulder), T(elbow), T(hnd)
    sleeve = COAT_B if back else COAT
    upper = capsule(s, e, 5.6, 4.8)
    fore = capsule(e, h, 4.8, 3.9)
    cv.paint(upper, sleeve)
    cv.paint(fore, sleeve)
    cv.flat({p for p, n in fore.items() if 0.8 <= n[3] <= 0.88}, GREEN_D if back else GREEN)
    hand(cv, h, kind, SKIN_B if back else SKIN, (h[0] - e[0], h[1] - e[1]))
    return h


def leg(cv, hip, knee, ankle, back, boot=None):
    hp, kn, an = T(hip), T(knee), T(ankle)
    pants = PANTS_B if back else PANTS
    cv.paint(merge(capsule(hp, kn, 6.4, 5.2), capsule(kn, an, 5.2, 4.0)), pants)
    heel, toe = boot or (add(ankle, (-1, 2)), add(ankle, (4.5, 2)))
    heel, toe = T(heel), T(toe)
    shoe = merge(capsule(heel, toe, 3.2, 3.0), capsule(an, heel, 3.8, 3.4))
    cv.paint(shoe, BOOT)
    cv.flat({(x, y) for x, y in shoe if (x, y + 1) not in shoe and (x, y - 1) in shoe}, GREEN_D)


def coat_skirt(cv, hip, flare=0, lift=0, front=0):
    h = hip
    pts = [add(h, (-8, -4)), add(h, (7, -4)), add(h, (9 + front, 22 - lift)),
           add(h, (3, 25 - lift)), add(h, (-3 - flare / 2, 26 - lift)),
           add(h, (-5 - flare / 2, 24 - lift)), add(h, (-7 - flare / 2, 27 - lift)),
           add(h, (-12 - flare, 26 - lift - flare / 2))]
    part = polygon([T(p) for p in pts], R=6)
    cv.paint(part, COAT)
    # dobras do tecido
    for a, b in (((-2, 0), (-5 - flare / 2, 25 - lift)), ((2, 0), (3, 23 - lift)), ((-5, 2), (-10 - flare, 24 - lift))):
        cv.flat({p for p in capsule(T(add(h, a)), T(add(h, b)), 0.5) if p in part}, COAT[1][0])
    hem = {(x, y) for x, y in part if (x, y + 1) not in part}
    cv.flat(hem, GREEN)
    cv.flat({(x, y - 1) for x, y in hem if (x, y - 1) in part}, GREEN_D)


def torso(cv, c, h):
    cv.paint(polygon([T(p) for p in (add(c, (-10, -2)), add(c, (8, -2)), add(c, (10, 4)), add(h, (7, -3)),
                                     add(h, (-8, -3)), add(c, (-11, 4)))], R=7), COAT)
    shirt = polygon([T(p) for p in (add(c, (-1, -2)), add(c, (6, -2)), add(h, (4, -6)), add(h, (0, -6)))], R=3)
    cv.paint(shirt, SHIRT)
    # circuito neon na camiseta
    a, b = T(add(c, (2.5, 1))), T(add(h, (2.5, -8)))
    cv.flat({p for p in capsule(a, b, 0.5) if p in shirt}, GREEN_D)
    cv.flat({(round(a[0]) + 1, round(a[1]) + 4), (round(a[0]) + 2, round(a[1]) + 4)}, GREEN_D)
    # lapela
    cv.flat(set(capsule(T(add(c, (0, -2))), T(add(h, (0.5, -6))), 0.6)), COAT[1][4])
    # cinto e fivela
    cv.flat(set(capsule(T(add(h, (-7, -4))), T(add(h, (6, -4))), 1.1)), (14, 12, 18))
    bx, by = T(add(h, (3, -4)))
    cv.flat(ellipse((bx, by), 1.6, 1.3), GREEN)


def collar(cv, c):
    cv.paint(polygon([T(p) for p in (add(c, (-9, 0)), add(c, (-8, -6)), add(c, (-4, -5)),
                                     add(c, (0, -2)), add(c, (2, 0)))], R=3), COAT)


def glow(cv, center, r):
    c = T(center)
    cv.flat(ellipse(c, r * 1.25, r * 1.25), GREEN_D)
    cv.flat(ellipse(c, r, r), GREEN)
    cv.flat(ellipse(c, r * 0.55, r * 0.55), GLOW)
    for a in range(0, 360, 45):
        rad = math.radians(a + 20)
        cv.flat({(round(c[0] + math.cos(rad) * r * 1.8), round(c[1] + math.sin(rad) * r * 1.8))}, GREEN)


# ---------------------------------------------------------------- poses (grade de 96)

BASE = dict(
    hip=(46, 60), chest=(48, 36), head=(0, 0), expr=None,
    ba=((38, 47), (48, 42)), fa=((62, 47), (64, 38)),
    bl=((37, 76), (31, 91)), fl=((58, 75), (60, 91)),
    skirt={}, hands=('fist', 'fist'), fx=None,
)


def P(**kw):
    p = dict(BASE)
    p.update(kw)
    return p


POSES = {
    # parado (respira)
    0: P(),
    1: P(hip=(46, 61), chest=(48, 37), ba=((38, 48), (48, 43)), fa=((62, 48), (64, 39)),
         bl=((36, 77), (31, 91)), fl=((59, 76), (60, 91)), skirt=dict(flare=1)),
    # andando
    2: P(bl=((41, 76), (35, 91)), fl=((55, 75), (60, 91)), skirt=dict(flare=2)),
    3: P(hip=(46, 59), chest=(48, 35), ba=((38, 46), (48, 41)), fa=((62, 46), (64, 37)),
         bl=((51, 73), (45, 87)), fl=((48, 76), (49, 91)), skirt=dict(flare=3)),
    4: P(bl=((54, 75), (59, 91)), fl=((42, 76), (36, 91)), skirt=dict(flare=2)),
    5: P(hip=(46, 59), chest=(48, 35), ba=((38, 46), (48, 41)), fa=((62, 46), (64, 37)),
         bl=((45, 76), (45, 91)), fl=((54, 73), (49, 87)), skirt=dict(flare=3)),
    # defendendo: antebraços na frente do rosto
    6: P(hip=(44, 59), chest=(45, 36), head=(-1, 1),
         ba=((51, 45), (55, 32)), fa=((57, 46), (59, 31)),
         bl=((37, 76), (33, 91)), fl=((53, 75), (55, 91))),
    # pulo (encolhido, casaco voando)
    7: P(hip=(46, 50), chest=(48, 27), ba=((45, 38), (55, 30)), fa=((58, 37), (64, 29)),
         bl=((53, 60), (43, 69)), fl=((58, 56), (52, 70)), skirt=dict(flare=8, lift=6)),
    # soco: preparo e acerto
    8: P(chest=(46, 35), ba=((43, 46), (53, 38)), fa=((50, 46), (55, 40))),
    9: P(hip=(47, 58), chest=(52, 35), ba=((46, 45), (50, 47)), fa=((65, 36), (78, 35)),
         bl=((38, 75), (32, 91)), fl=((58, 74), (61, 91)), skirt=dict(flare=4)),
    # chute: perna dobrada e chute lateral
    10: P(hip=(45, 58), chest=(44, 35), ba=((41, 45), (50, 37)), fa=((53, 45), (59, 38)),
          bl=((44, 75), (42, 91)), fl=((57, 63), (51, 77)), fl_boot=((50, 79), (55, 80)),
          skirt=dict(flare=2)),
    11: P(hip=(45, 57), chest=(40, 36), head=(-1, 1), ba=((33, 44), (30, 51)), fa=((48, 45), (54, 38)),
          bl=((44, 75), (42, 91)), fl=((61, 53), (75, 48)), fl_boot=((76, 45), (78, 51)),
          skirt=dict(flare=5)),
    # especial: concentra e solta (palmas abertas, energia verde)
    12: P(hip=(45, 59), chest=(44, 36), expr='shout', ba=((38, 47), (40, 54)), fa=((45, 48), (43, 55)),
          hands=('open', 'open'), bl=((37, 76), (32, 91)), fl=((54, 75), (56, 91)), fx=[((41, 55), 4)]),
    13: P(hip=(47, 59), chest=(52, 36), expr='shout', ba=((61, 42), (72, 43)), fa=((64, 39), (75, 39)),
          hands=('open', 'open'), bl=((38, 76), (31, 91)), fl=((59, 75), (62, 91)),
          skirt=dict(flare=6), fx=[((80, 40), 5)]),
    # apanhando
    14: P(hip=(45, 58), chest=(40, 36), head=(-2, 1), expr='hurt',
          ba=((34, 42), (29, 35)), fa=((47, 46), (54, 50)),
          bl=((40, 76), (35, 91)), fl=((53, 75), (55, 91)), skirt=dict(flare=-3)),
    # nocaute (desenhado em pé e depois deitado)
    15: P(hip=(46, 58), chest=(46, 34), expr='hurt', ba=((40, 45), (37, 55)), fa=((53, 45), (57, 55)),
          bl=((44, 75), (43, 91)), fl=((50, 75), (51, 91)), skirt=dict(flare=-2), ko=True),
    # vitória: punho pra cima, depois ajeitando os óculos
    16: P(expr='shout', ba=((39, 46), (44, 54)), fa=((58, 25), (57, 14)),
          bl=((40, 75), (37, 91)), fl=((53, 75), (55, 91))),
    17: P(expr='grin', ba=((39, 46), (44, 54)), fa=((61, 41), (59, 30)),
          bl=((40, 75), (37, 91)), fl=((53, 75), (55, 91)), point=True),
}


def render(p):
    cv = Canvas()
    hip, chest = p['hip'], p['chest']
    neck_top = T(add(add(chest, (1, -4)), p['head']))
    origin = (round(neck_top[0] + 1), round(neck_top[1] - 14))
    sb, sf = add(chest, (-8, 1)), add(chest, (7, 1.5))
    hb, hf = add(hip, (-4, 0)), add(hip, (4, 0))
    wide = lambda q: None if q is None else tuple((hip[0] + (x - hip[0]) * 1.2, y) for x, y in q)

    arm(cv, sb, *p['ba'], back=True, kind=p['hands'][0])
    leg(cv, hb, *wide(p['bl']), back=True, boot=wide(p.get('bl_boot')))
    coat_skirt(cv, hip, **p['skirt'])
    leg(cv, hf, *wide(p['fl']), back=False, boot=wide(p.get('fl_boot')))
    torso(cv, chest, hip)
    collar(cv, chest)
    cv.paint(capsule(T(add(chest, (1, -1))), add(neck_top, (1, 0)), 4.2), SKIN)
    head(cv, origin, p['expr'])
    h = arm(cv, sf, *p['fa'], back=False, kind=p['hands'][1])
    if p.get('point'):  # dedo empurrando os óculos pela ponte
        cv.paint(capsule(add(h, (-1, -2)), (origin[0] + 5.6, origin[1] - 1), 1.0), SKIN)
    for c, r in p['fx'] or []:
        glow(cv, c, r)

    im = cv.image()
    if p.get('ko'):
        im = im.transpose(Image.Transpose.ROTATE_90)   # cabeça para trás, rosto para cima
    return settle(im)


def settle(im):
    """Encosta o desenho no chão e centraliza quando está deitado."""
    l, t, r, b = im.getbbox()
    out = Image.new('RGBA', (F, F), (0, 0, 0, 0))
    dx = (F - (r - l)) // 2 - l if (r - l) > F * 0.7 else 0
    out.paste(im, (dx, GROUND + 1 - b))
    return out


# ---------------------------------------------------------------- extras

def projectile():
    W, H = 40, 20
    cv = Canvas()
    for i in range(12):
        cv.flat(ellipse((3 + i * 1.7, 10), 0.6 + i * 0.3, 0.6 + i * 0.3), GREEN_D)
    cv.flat(capsule((18, 10), (29, 10), 6.5, 8), GREEN_D)
    cv.flat(capsule((20, 10), (29, 10), 5, 6.2), GREEN)
    cv.flat(capsule((24, 10), (30, 10), 2.4, 3.6), GLOW)
    for x, y in [(5, 4), (9, 15), (13, 3), (7, 12), (15, 16), (11, 7)]:
        cv.flat({(x, y), (x, y + 1)}, GREEN)
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    for (x, y), c in cv.px.items():
        if 0 <= x < W and 0 <= y < H:
            im.putpixel((x, y), c + (255,))
    return im


def portrait(idle):
    t = idle.getbbox()[1]
    cx = F // 2 + 4
    crop = idle.crop((cx - 19, t - 3, cx + 19, t + 35))
    bg = Image.new('RGBA', crop.size, (8, 20, 14, 255))
    for x in range(0, crop.size[0], 3):   # chuva de código no fundo
        for y in range((x * 7) % 5, crop.size[1], 4):
            bg.putpixel((x, y), (18, 60 + (x * y) % 70, 36, 255))
    bg.alpha_composite(crop)
    return bg.resize((bg.width * 6, bg.height * 6), Image.Resampling.NEAREST)


def main():
    out = Path(__file__).resolve().parent.parent / 'public/fighters/tio-gui'
    sheet = Image.new('RGBA', (F * COLS, F * ROWS), (0, 0, 0, 0))
    frames = {}
    for i, p in POSES.items():
        frames[i] = render(p)
        sheet.paste(frames[i], ((i % COLS) * F, (i // COLS) * F))
    sheet.resize((sheet.width * SCALE, sheet.height * SCALE), Image.Resampling.NEAREST).save(out / 'sheet.png')
    portrait(frames[0]).save(out / 'portrait.png')
    pr = projectile()
    pr.resize((pr.width * 4, pr.height * 4), Image.Resampling.NEAREST).save(out / 'projectile.png')
    print('ok:', out)


if __name__ == '__main__':
    main()
