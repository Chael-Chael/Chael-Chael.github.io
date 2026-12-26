"""Animated covers for the loop-kv-memory and llama3-tech-report posts, drawn with matrices of square cells.

loop-kv-memory: what the first loop worked out (orange). Left, one state is handed from loop to loop and
each hand-over keeps less of it. Right, it stays as KV and every later loop looks it up directly.
llama3-tech-report: scattered tokens line up into one weight matrix, post-training updates it in rounds,
then image, video and speech encoders are attached.

    python scripts/gen-post-covers.py                               ->  public/images/blog/<slug>/animated.svg
    python scripts/gen-post-covers.py --still <slug> 5.2 out.svg    (one frozen frame)

Needs fonttools and brotli.
"""
import base64
import io
import math
import random
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
FONT_FILE = ROOT / 'public/fonts/hanken/HankenGrotesk-Latin.woff2'
W, H = 1600, 900
REST, LINK, INK, MUTED, ORANGE = '#c9c8c2', '#e4e3de', '#30302e', '#8f8e88', '#ff5a1f'
POP = 'animation-timing-function:cubic-bezier(.3,1.6,.5,1)'


def grid(cols, rows, pitch):
    """Cell centres of a cols x rows matrix around the origin, row by row."""
    return [((i - (cols - 1) / 2) * pitch, (j - (rows - 1) / 2) * pitch) for j in range(rows) for i in range(cols)]


def smooth(u):
    return u * u * (3 - 2 * u)


def even(pts, n=24):
    """The same path with points at equal arc length."""
    acc = [0]
    for a, b in zip(pts, pts[1:]):
        acc.append(acc[-1] + math.dist(a, b))
    out, i = [], 0
    for k in range(n + 1):
        t = acc[-1] * k / n
        while i < len(pts) - 2 and acc[i + 1] < t:
            i += 1
        v = (t - acc[i]) / (acc[i + 1] - acc[i])
        out.append((pts[i][0] + (pts[i + 1][0] - pts[i][0]) * v, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * v))
    return out


def cells(points, a, color):
    d = ''.join(f'M{x - a / 2 + 1:.1f} {y - a / 2 + 1:.1f}h{a - 2:g}v{a - 2:g}h{2 - a:g}z' for x, y in points)
    return f'<path d="{d}" fill="{color}" stroke="{color}" stroke-width="2" stroke-linejoin="round"/>'


def cell(a, color, style):
    return f'<rect class="a" x="{-a / 2:g}" y="{-a / 2:g}" width="{a:g}" height="{a:g}" rx="1.5" fill="{color}" style="{style}"/>'


class Page:
    """Collects marks and keyframes for one loop of T seconds; marks fade together at `out`."""

    def __init__(self, T, out):
        self.T, self.out, self.css, self.body, self.n = T, out, [], [], 0

    def pc(self, t):
        return f'{t / self.T * 100:.2f}%'

    def key(self, frames):
        self.n += 1
        self.css.append(f'@keyframes k{self.n}{{{frames}}}')
        return f'k{self.n}'

    def pop(self, x, y, size, color, t):
        p = self.pc
        k = self.key(f'0%,{p(t)}{{opacity:0;transform:scale(0);{POP}}}{p(t + .4)},{p(self.out)}{{opacity:1;transform:none}}{p(self.out + .6)},to{{opacity:0;transform:none}}')
        self.body.append(f'<g transform="translate({x:.1f} {y:.1f})">{cell(size, color, f"animation-name:{k}")}</g>')

    def draw(self, d, length, t, dur, color=ORANGE, width=2.5):
        p, L = self.pc, math.ceil(length) + 1
        k = self.key(f'0%,{p(t)}{{stroke-dashoffset:{L};opacity:0}}{p(t + .01)}{{stroke-dashoffset:{L};opacity:1}}' + ''.join(f'{p(t + dur * i / 14)}{{stroke-dashoffset:{L * (1 - smooth(i / 14)):.0f}}}' for i in range(1, 14)) + f'{p(t + dur)},{p(self.out)}{{stroke-dashoffset:0;opacity:1}}{p(self.out + .6)},to{{stroke-dashoffset:0;opacity:0}}')
        self.body.append(f'<path class="a" style="animation-name:{k}" stroke-dasharray="{L} {L}" d="{d}" stroke="{color}" stroke-width="{width}"/>')

    def fly(self, pts, t, dur, size, color, fade=.12, stay=None):
        """A cell that travels through pts, then disappears, or stays there at opacity `stay`."""
        p, (x0, y0) = self.pc, pts[0]
        # path positions are eased here, so the frames themselves run linearly
        def at(u):
            f = smooth(u) * (len(pts) - 1); i = min(int(f), len(pts) - 2); v = f - i
            return pts[i][0] + (pts[i + 1][0] - pts[i][0]) * v, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * v
        fr = f'0%,{p(t)}{{opacity:0;transform:none}}{p(t + .01)}{{opacity:1;transform:none}}'
        for i in range(1, 15):
            x, y = at(i / 14)
            fr += f'{p(t + dur * i / 14)}{{transform:translate({x - x0:.1f}px,{y - y0:.1f}px);opacity:{1 if stay is None else 1 - (1 - stay) * i / 14:.2f}}}'
        x, y = pts[-1]
        rest = f'transform:translate({x - x0:.1f}px,{y - y0:.1f}px)'
        fr += f'{p(t + dur + fade)},to{{{rest};opacity:0}}' if stay is None else f'{p(self.out)}{{{rest};opacity:{stay}}}{p(self.out + .6)},to{{{rest};opacity:0}}'
        self.body.append(f'<g transform="translate({x0:.1f} {y0:.1f})">{cell(size, color, f"animation-name:{self.key(fr)};opacity:0")}</g>')

    def label(self, x, text, strong=False, extra=''):
        self.body.append(f'<text x="{x}" y="822" text-anchor="middle" style="fill:{INK if strong else MUTED}{extra}"{" class=" + chr(34) + "a" + chr(34) if extra else ""}>{text}</text>')

    def svg(self, at=None):
        text = ''.join(re.findall(r'<text[^>]*>([^<]*)', ''.join(self.body)))
        f = TTFont(FONT_FILE); s = subset.Subsetter(); s.populate(text=text); s.subset(f)
        f = instancer.instantiateVariableFont(f, {'wght': 500}); f.flavor = 'woff2'; b = io.BytesIO(); f.save(b)
        z = '' if at is None else f'animation-delay:-{at}s;animation-play-state:paused;'
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}"><style>'
                f'@font-face{{font-family:H;src:url(data:font/woff2;base64,{base64.b64encode(b.getvalue()).decode()})}}text{{font:500 28px H,sans-serif}}'
                f'.a{{animation:{self.T:g}s linear infinite;{z}}}' + ''.join(self.css)
                + f'@media(prefers-reduced-motion:reduce){{.a{{animation:none!important}}}}</style><rect width="{W}" height="{H}" fill="#fff"/><g fill="none">'
                + ''.join(self.body) + '</g></svg>')


def loop_kv():
    pg, R = Page(10, 8.9), random.Random(3)
    Y, STEP, HOT, CELL = 455, 148, 12, 12
    KEEP = [12, 7, 4, 2, 1]                 # how much of loop 1 survives each hand-over (illustrative)
    M = grid(6, 6, 15)
    hot = R.sample(M, HOT)                  # the entries loop 1 wrote
    rad = 54
    T0, HOP = .7, 1.35
    for side, cx in (('state', 420), ('kv', 1180)):
        X = [cx + (i - 2) * STEP for i in range(5)]
        if side == 'state':
            for a, b in zip(X, X[1:]):
                pg.body.append(f'<path d="M{a + rad:.0f} {Y}H{b - rad:.0f}" stroke="{LINK}" stroke-width="2"/>')
        else:
            arcs = {}
            for i in range(5):
                for j in range(i + 1, 5):
                    w = X[j] - X[i]; x0, x1, y0 = X[i] + 7 * (j - i - 2.5), X[j] - 7 * (j - i - 2.5), Y - rad + 2
                    rx, ry = (x1 - x0) / 2, w * .54
                    arcs[i, j] = (f'M{x0:.2f} {y0:.2f}A{rx:.2f} {ry:.2f} 0 0 1 {x1:.2f} {y0:.2f}',
                                  [((x0 + x1) / 2 - rx * math.cos(math.pi * u / 24), y0 - ry * math.sin(math.pi * u / 24)) for u in range(25)])
                    arcs[i, j] = (arcs[i, j][0], even(arcs[i, j][1]))
                    pg.body.append(f'<path d="{arcs[i, j][0]}" stroke="{LINK}" stroke-width="2"/>')
        for x in X:
            pg.body.append(cells([(x + a, Y + b) for a, b in M], CELL, REST))
        for i, x in enumerate(X):
            t = T0 if i == 0 else 1.7 + (i - 1) * HOP + .62
            for k, (a, b) in enumerate(hot[:KEEP[i]] if side == 'state' else hot):
                pg.pop(x + a, Y + b, CELL, ORANGE, t + k * .025)
            if i == 0:
                continue
            s = t - .62
            if side == 'state':
                pg.draw(f'M{X[i - 1] + rad:.0f} {Y}H{x - rad:.0f}', STEP - 2 * rad, s, .5)
                pg.fly([(X[i - 1] + rad, Y), (x - rad, Y)], s, .5, 12, ORANGE)
                for k in range(KEEP[i - 1] - KEEP[i]):   # what did not fit falls and stays behind
                    a = X[i - 1] + rad + R.uniform(-4, STEP - 2 * rad + 4)
                    fx, fy = (X[i - 1] + x) / 2 + (k - (KEEP[i - 1] - KEEP[i] - 1) / 2) * 17 + R.uniform(-4, 4), 668 + R.uniform(-16, 16)
                    pg.fly([(a + (fx - a) * u, Y + 8 + (fy - Y - 8) * u ** 1.5) for u in (q / 10 for q in range(11))], s + .2 + k * .06, 1.1, 11, ORANGE, stay=.3)
            else:
                d, pts = arcs[0, i]
                L = sum(math.dist(p, q) for p, q in zip(pts, pts[1:]))
                pg.draw(d, L, s, .6)
                pg.fly(pts, s, .6, 12, ORANGE)
    pg.label(420, 'one state'); pg.label(1180, 'queryable KV', True)
    return pg


def llama3():
    pg, R = Page(12, 10.9), random.Random(8)
    CX, CY, COLS, ROWS, PITCH, CELL = 800, 400, 18, 12, 22, 17
    N = COLS * ROWS
    p = pg.pc
    # scattered web tokens; about a third are filtered out, the rest find a place in the model
    field = []
    for _ in range(20000):
        q = (R.uniform(50, W - 50), R.uniform(45, 745))
        if len(field) < 320 and all(math.dist(q, o) > 36 for o in field):
            field.append(q)
    seats = sorted(grid(COLS, ROWS, PITCH), key=lambda q: max(abs(q[0]) / COLS, abs(q[1]) / ROWS) / PITCH + R.uniform(0, .42))   # inside out, loosely
    R.shuffle(field)
    kept, dropped = field[:N], field[N:]
    # match by angle and distance so the paths sweep inwards without tangling
    kept.sort(key=lambda q: math.dist(q, (CX, CY)))
    waves = 10
    for w in range(waves):
        t = .8 + w * .17
        pg.css.append(f'@keyframes in{w}{{0%,{p(t)}{{transform:translate(var(--x),var(--y)) rotate(var(--r));opacity:1;animation-timing-function:cubic-bezier(.6,0,.2,1)}}{p(t + 1.6)},{p(10.9)}{{transform:translate(0px,0px) rotate(0deg);opacity:1}}{p(11.4)}{{transform:translate(0px,0px) rotate(0deg);opacity:0}}{p(11.41)}{{transform:translate(var(--x),var(--y)) rotate(var(--r));opacity:0}}to{{transform:translate(var(--x),var(--y)) rotate(var(--r));opacity:1}}}}')
    pg.css.append(f'@keyframes drop{{0%,{p(.8)}{{opacity:1}}{p(1.7)},{p(11.4)}{{opacity:0}}to{{opacity:1}}}}')
    pg.body.append(f'<g class="a" style="animation-name:drop;opacity:0">' + ''.join(f'<rect x="{x - CELL / 2:.0f}" y="{y - CELL / 2:.0f}" width="{CELL}" height="{CELL}" rx="1.5" fill="{REST}" transform="rotate({R.uniform(-45, 45):.0f} {x:.0f} {y:.0f})"/>' for x, y in dropped) + '</g>')
    free = list(range(N))
    for i, (x, y) in enumerate(kept):
        ang = math.atan2(y - CY, x - CX)
        band = free[:14]
        s = min(band, key=lambda k: abs(math.remainder(math.atan2(seats[k][1], seats[k][0]) - ang, 2 * math.pi)))
        free.remove(s)
        a, b = CX + seats[s][0], CY + seats[s][1]
        style = f'--x:{x - a:.0f}px;--y:{y - b:.0f}px;--r:{R.uniform(-45, 45):.0f}deg;animation-name:in{i * waves // N}'
        pg.body.append(f'<g transform="translate({a:.1f} {b:.1f})">{cell(CELL, REST, style)}</g>')
    # post-training: rounds of feedback, each one updating more of the matrix
    for lo, hi, t in ((0, 14, 4.5), (14, 42, 5.2), (42, 84, 5.9)):
        for k in range(lo, hi):
            pg.pop(CX + seats[k][0], CY + seats[k][1], CELL, ORANGE, t + (k - lo) * .4 / (hi - lo))
    # encoders: a picture, a strip of frames, a waveform
    g = 15
    image = grid(7, 7, g)
    video = [(x + f * 66 - 66, y) for f in range(3) for x, y in grid(4, 5, g)]
    wave = [2, 4, 7, 3, 1, 5, 9, 6, 2, 4, 1]
    speech = [(i * g - 5 * g, (j - (h - 1) / 2) * g) for i, h in enumerate(wave) for j in range(h)]
    for m, (pts, (x, y), pad) in enumerate(((image, (290, 400), 70), (video, (1330, 225), 116), (speech, (1330, 575), 106))):
        t = 7.1 + m * .35
        k = pg.key(f'0%,{p(t)}{{opacity:0}}{p(t + .5)},{p(10.9)}{{opacity:1}}{p(11.4)},to{{opacity:0}}')
        pg.body.append(f'<g class="a" style="animation-name:{k}">{cells([(x + a, y + b) for a, b in pts], 12, MUTED)}</g>')
        L = math.dist((x, y), (CX, CY)); ux, uy = (CX - x) / L, (CY - y) / L
        edge = min(COLS * PITCH / 2 / max(abs(ux), 1e-6), ROWS * PITCH / 2 / max(abs(uy), 1e-6)) + 18   # where the ray leaves the matrix
        a, b = (x + ux * pad, y + uy * pad), (CX - ux * edge, CY - uy * edge)
        pg.draw(f'M{a[0]:.0f} {a[1]:.0f}L{b[0]:.0f} {b[1]:.0f}', math.dist(a, b), t + .5, .8)
        for q in range(4):
            pg.fly([a, b], t + .5 + q * .28, .8, 12 if q == 0 else 9, ORANGE)
    # the label of the current stage turns dark
    for x, text, a, b in ((520, 'pre-training', .8, 4.3), (800, 'post-training', 4.3, 7), (1080, 'multimodal', 7, 10.9)):
        k = pg.key(f'0%,{p(a)}{{fill:{REST}}}{p(a + .3)},{p(b)}{{fill:{INK}}}{p(b + .3)},to{{fill:{REST}}}')
        pg.label(x, text, True, f';animation-name:{k}')
    return pg


COVERS = {'loop-kv-memory': loop_kv, 'llama3-tech-report': llama3}

if __name__ == '__main__':
    if len(sys.argv) == 5 and sys.argv[1] == '--still':
        Path(sys.argv[4]).write_text(COVERS[sys.argv[2]]().svg(float(sys.argv[3])), encoding='utf-8', newline='\n')
    else:
        for slug, make in COVERS.items():
            out = ROOT / 'public/images/blog' / slug / 'animated.svg'
            out.write_text(make().svg(), encoding='utf-8', newline='\n')
            print(f'[covers] {out.relative_to(ROOT)} {out.stat().st_size // 1024} KB')
