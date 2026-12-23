"""Animated cover for the proactive-context-engineering post.

Context flow in a leaderless swarm, told one gesture at a time. Eight agents, each a small
stack of lines (its context), no box, no centre. Hairline arcs say who read whom. One line of
one agent changes; a comet carries it along the arcs to the agents that read it, and on to
theirs. At each reader the line it once took from the source is struck through (kept, not
deleted) and the new line is written at the bottom of its stack. The page settles, and a
different agent changes. Orange marks only the change; everything else is ink and grey.

    python scripts/gen-pce-cover.py   ->  public/images/blog/proactive-context-engineering/cover.webp
    python scripts/gen-pce-cover.py --stills <dir> 10,40,90   (single frames as png)

Needs Pillow. Deterministic; every effect is periodic in t, so the loop is seamless.
"""
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/images/blog/proactive-context-engineering/cover.webp'

W, H = 1600, 900          # design units
OUT_W = 1200
SS = 2                    # supersampling
FRAMES, MS = 200, 40      # 8 s loop at 25 fps
K = OUT_W / W * SS

PAGE = (255, 255, 255)
INK = (24, 24, 24)
ACCENT = (255, 90, 31)
LINE = (140, 139, 134)    # a line of context
THREAD = (228, 227, 222)  # who read whom, at rest
THREAD_USED = (160, 159, 154)

clamp = lambda v, a=0.0, b=1.0: max(a, min(b, v))
lerp = lambda a, b, t: a + (b - a) * t
mixc = lambda a, b, t: tuple(round(lerp(x, y, clamp(t))) for x, y in zip(a, b))
ease = lambda t: (lambda u: u * u * (3 - 2 * u))(clamp(t))
in_out = lambda t: (lambda u: 4 * u ** 3 if u < 0.5 else 1 - (-2 * u + 2) ** 3 / 2)(clamp(t))
out_cubic = lambda t: 1 - (1 - clamp(t)) ** 3

# ---------- the swarm, composed by hand: balanced, no centre ----------
#            x     y   scale (depth)
AGENTS = [(250, 300, 1.00), (300, 700, 0.82), (590, 470, 1.12), (740, 190, 0.90),
          (900, 660, 1.00), (1080, 360, 1.16), (1290, 700, 0.84), (1380, 250, 0.94)]
N = len(AGENTS)
# (source, reader): the reader read the source
READS = [(0, 2), (0, 3), (2, 4), (4, 6), (1, 4), (7, 5), (5, 3), (5, 4), (6, 5)]
rng = random.Random(11)
LINES = [[rng.uniform(0.45, 1.0) for _ in range(5)] for _ in range(N)]
TAKEN = {(s, r): rng.randrange(5) for s, r in READS}            # the reader's line that came from the source
BEND = {e: (0.16 if i % 2 else -0.16) for i, e in enumerate(READS)}
GLYPH_W, LINE_H, BAR = 150, 17, 6


def readers(s):
    return [r for (a, r) in READS if a == s]


def reach(src, hops=3):
    seen, out, front = {src}, [], [src]
    for h in range(hops):
        nxt = []
        for a in front:
            for b in readers(a):
                if b not in seen:
                    seen.add(b); nxt.append(b); out.append((a, b, h))
        front = nxt
    return out


# Two changes per loop, at opposite sides of the swarm.
EVENTS = [(0.0, 0, 1, reach(0)), (0.5, 7, 3, reach(7))]   # (start, source, changed line, flow)
SLOT = 0.5
LIGHT, HOP, GAP = 0.05, 0.075, 0.012     # source lights up; one hop; pause before the next hop
WRITE, STRIKE = 0.06, 0.045
SETTLE, CLEAR = 0.38, 0.47               # within a slot: everything fades out between these


def drift(i, t):
    x, y, _ = AGENTS[i]
    return (x + 7 * math.sin(2 * math.pi * t + i * 1.9), y + 6 * math.cos(2 * math.pi * t + i * 2.6))


def glyph_box(i, p):
    sc = AGENTS[i][2]
    w, h = GLYPH_W * sc, 5 * LINE_H * sc
    return p[0] - w / 2, p[1] - h / 2, w, h


def arc(a, b, bend, n=64):
    mx, my = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    dx, dy = b[0] - a[0], b[1] - a[1]
    cx, cy = mx - dy * bend, my + dx * bend
    return [((1 - u) ** 2 * a[0] + 2 * (1 - u) * u * cx + u * u * b[0], (1 - u) ** 2 * a[1] + 2 * (1 - u) * u * cy + u * u * b[1]) for u in (k / n for k in range(n + 1))]


def outside(pt, i, p):
    x0, y0, w, h = glyph_box(i, p)
    return not (x0 - 22 < pt[0] < x0 + w + 22 and y0 - 18 < pt[1] < y0 + h + 34)


def trimmed(s, r, pos):
    pts = arc(pos[s], pos[r], BEND[(s, r)])
    return [q for q in pts if outside(q, s, pos[s]) and outside(q, r, pos[r])]


def at(pts, e):
    if len(pts) == 1:
        return pts[0]
    f = clamp(e) * (len(pts) - 1)
    k = min(int(f), len(pts) - 2)
    u = f - k
    return (lerp(pts[k][0], pts[k + 1][0], u), lerp(pts[k][1], pts[k + 1][1], u))


def frame(n):
    t = n / FRAMES
    size = (round(W * K), round(H * K))
    marks = Image.new('RGBA', size, (0, 0, 0, 0))
    glow = Image.new('RGBA', size, (0, 0, 0, 0))
    d, g = ImageDraw.Draw(marks), ImageDraw.Draw(glow)
    P = lambda x, y: (x * K, y * K)
    lw = lambda u: max(1, round(u * K))
    pos = [drift(i, t) for i in range(N)]

    lit = {}            # (agent, line) -> orange amount: the changed line at the source
    struck = {}         # (agent, line) -> (strike progress, fade)
    written = [[] for _ in range(N)]   # (write progress, strength, fade)
    used = {}           # (s, r) -> darkness of a thread a change has crossed
    comets = []         # (points, progress, strength)
    for t0, src, line, flow in EVENTS:
        a = (t - t0) % 1.0
        if a >= SLOT:
            continue
        fade = 1 - ease((a - SETTLE) / (CLEAR - SETTLE))
        lit[(src, line)] = ease(a / LIGHT) * fade
        for s, r, h in flow:
            start = LIGHT + h * (HOP + GAP + WRITE)
            p = (a - start) / HOP
            strength = 0.88 ** h
            if p > 0:
                used[(s, r)] = max(used.get((s, r), 0), ease(p) * fade)
            if 0 < p < 1.25:
                comets.append((trimmed(s, r, pos), p, strength))
            arrive = a - start - HOP
            if arrive > 0:
                struck[(r, TAKEN[(s, r)])] = (out_cubic(arrive / STRIKE), fade)
                written[r].append((out_cubic(arrive / WRITE), strength, fade))

    # threads: hairline arcs, a little darker where a change has passed
    for s, r in READS:
        pts = trimmed(s, r, pos)
        if len(pts) > 1:
            d.line([P(*q) for q in pts], fill=mixc(THREAD, THREAD_USED, used.get((s, r), 0) * 0.6), width=lw(1.5))

    # agents: a stack of lines; depth by scale and tone
    for i in range(N):
        sc = AGENTS[i][2]
        x0, y0, w, _ = glyph_box(i, pos[i])
        tone = mixc(LINE, PAGE, (1.16 - sc) * 1.3)
        bar = BAR * sc
        for k, share in enumerate(LINES[i]):
            ly = y0 + k * LINE_H * sc
            x1 = x0 + w * share
            col = tone
            sp, sf = struck.get((i, k), (0, 0))
            if sp:
                col = mixc(tone, PAGE, 0.65 * sp * sf)
            o = lit.get((i, k), 0)
            if o > 0:
                col = mixc(col, ACCENT, o)
                g.rounded_rectangle([P(x0 - 8, ly - 8), P(x1 + 8, ly + bar + 8)], radius=10 * K, fill=ACCENT + (round(170 * o),))
            d.rounded_rectangle([P(x0, ly), P(x1, ly + bar)], radius=bar / 2 * K, fill=col)
            if sp * sf > 0.02:
                sy = ly + bar / 2
                d.line([P(x0 - 5, sy), P(lerp(x0 - 5, x1 + 5, sp), sy)], fill=mixc(PAGE, INK, 0.75 * sf), width=lw(1.4 * sc))
        # what arrived is written at the bottom, left to right
        for k, (prog, strength, fade) in enumerate(sorted(written[i], key=lambda z: -z[0])):
            if prog < 0.01 or fade < 0.01:
                continue
            ly = y0 + (5 + k) * LINE_H * sc
            x1 = max(x0 + w * 0.7 * prog, x0 + bar)
            d.rounded_rectangle([P(x0, ly), P(x1, ly + bar)], radius=bar / 2 * K, fill=mixc(PAGE, ACCENT, strength * fade))
            if prog < 1:
                g.ellipse([P(x1 - 10, ly - 8), P(x1 + 10, ly + bar + 8)], fill=ACCENT + (round(180 * strength),))

    # comets: a bright head and a tapering tail along the arc
    for pts, p, strength in comets:
        if len(pts) < 2:
            continue
        head = in_out(min(p, 1))
        fade_out = 1 - clamp((p - 1) / 0.25)
        for j in range(28):
            e = head - 0.24 * j / 27
            if e < 0:
                continue
            q = at(pts, e)
            k = 1 - j / 27
            r = lerp(1.2, 6.0, k ** 1.8) * strength
            d.ellipse([P(q[0] - r, q[1] - r), P(q[0] + r, q[1] + r)], fill=mixc(PAGE, ACCENT, (0.2 + 0.8 * k) * strength * fade_out))
        if p <= 1:
            q = at(pts, head)
            g.ellipse([P(q[0] - 18, q[1] - 18), P(q[0] + 18, q[1] + 18)], fill=ACCENT + (round(200 * strength),))

    glow = glow.filter(ImageFilter.GaussianBlur(12 * K))
    glow.putalpha(glow.getchannel('A').point(lambda v: v * 0.5))
    out = Image.new('RGBA', size, PAGE + (255,))
    out.alpha_composite(glow)
    out.alpha_composite(marks)
    return out.convert('RGB').resize((OUT_W, round(OUT_W * H / W)), Image.LANCZOS)


def main():
    if len(sys.argv) > 2 and sys.argv[1] == '--stills':
        out = Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
        for n in (int(x) for x in sys.argv[3].split(',')):
            frame(n).save(out / f'cover-{n:03d}.png')
        return
    frames = [frame(n) for n in range(FRAMES)]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    frames[0].save(OUT, save_all=True, append_images=frames[1:], duration=MS, loop=0, quality=86, method=6)
    print(f'[covers] {OUT.relative_to(ROOT)} {OUT.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
