"""Animated cover for the proactive-context-engineering post.

A source agent changes; the change is *pushed* (proactive) hop by hop (propagation)
through a drifting swarm of agents (agent swarm). Same flat language as gen-covers.mjs:
white page, Hanken Grotesk, black line art, one orange accent.

    python scripts/gen-pce-cover.py  ->  public/images/blog/proactive-context-engineering/cover.gif

Needs Pillow and fontTools. Deterministic.
"""
import io
import math
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/images/blog/proactive-context-engineering/cover.gif'

W, H = 1600, 900          # design units, same as the svg covers
OUT_W = 960               # gif width
SS = 2                    # supersampling for anti-aliasing
FRAMES, MS = 96, 40       # 3.84 s loop at 25 fps
K = OUT_W / W * SS        # design unit -> draw pixel

INK, MUTED, PAGE, ACCENT = (20, 20, 20), (138, 138, 134), (255, 255, 255), (255, 90, 31)
EDGE_REST = (200, 199, 193)


def font(weight, size):
    tt = TTFont(ROOT / 'public/fonts/hanken/HankenGrotesk-Latin.woff2')
    tt.flavor = None
    buf = io.BytesIO()
    tt.save(buf)
    buf.seek(0)
    f = ImageFont.truetype(buf, round(size * K))
    f.set_variation_by_axes([weight])
    return f


TITLE_A, TITLE_B, SUB = font(650, 88), font(600, 88), font(400, 44)

# ---------- easing ----------
clamp = lambda v, a=0.0, b=1.0: max(a, min(b, v))
lerp = lambda a, b, t: a + (b - a) * t
mixc = lambda a, b, t: tuple(round(lerp(x, y, t)) for x, y in zip(a, b))
in_out = lambda t: 4 * t ** 3 if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2
out_back = lambda t, s=2.2: 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2


def wobble(t, k=5.0, w=14.0):
    """Damped sine, 0 -> swell -> settles at 0: the 'elastic' arrival."""
    return 0.0 if t <= 0 or t >= 1 else math.exp(-k * t) * math.sin(w * t)


# ---------- the swarm: source + three hops ----------
SRC = (330, 600)
HOPS = [
    [(610, 470), (600, 640), (640, 780)],
    [(880, 390), (900, 530), (860, 650), (930, 760), (840, 810)],
    [(1150, 380), (1190, 480), (1140, 580), (1210, 670), (1160, 760), (1260, 820), (1290, 420)],
]
# parent index in previous hop (-1 = source) for each node
PARENT = [[-1, -1, -1], [0, 0, 1, 2, 2], [0, 1, 1, 2, 3, 3, 0]]
EXTRA = [((1, 0), (1, 1)), ((2, 2), (2, 3)), ((1, 3), (1, 4))]   # sibling links: it is a swarm, not a tree
IDLE = [(1340, 560), (1400, 700), (1080, 840), (760, 360)]          # agents the change never reaches

HOP_START, HOP_LEN = 0.10, 0.15      # hop h travels during [start + h*len, start + (h+1)*len]
FADE_START, FADE_END = 0.80, 0.98


def drift(p, i):
    """Slow wander, integer frequencies so the loop is seamless."""
    return lambda t: (p[0] + 9 * math.sin(2 * math.pi * t + i * 1.7), p[1] + 7 * math.sin(4 * math.pi * t + i * 2.3) * 0.6 + 5 * math.cos(2 * math.pi * t + i))


def frame(n):
    t = n / FRAMES
    fade = in_out(clamp((t - FADE_START) / (FADE_END - FADE_START)))   # 0 -> 1: everything settles back
    img = Image.new('RGB', (round(W * K), round(H * K)), PAGE)
    d = ImageDraw.Draw(img)
    P = lambda x, y: (x * K, y * K)

    # title: "Proactive" in the accent, the rest in ink
    pad = 110
    d.text(P(pad, pad + 64), 'Proactive', font=TITLE_A, fill=ACCENT, anchor='ls')
    wa = d.textlength('Proactive ', font=TITLE_A) / K
    d.text(P(pad + wa, pad + 64), 'Context', font=TITLE_B, fill=INK, anchor='ls')
    d.text(P(pad, pad + 134), 'propagation across an agent swarm', font=SUB, fill=MUTED, anchor='ls')

    # positions this frame
    src = drift(SRC, 0)(t)
    pos = [[drift(p, 10 * h + i + 1)(t) for i, p in enumerate(hop)] for h, hop in enumerate(HOPS)]
    idle = [drift(p, 40 + i)(t) for i, p in enumerate(IDLE)]

    def arrive(h):  # 0..1 progress of the packet into hop h
        return clamp((t - HOP_START - h * HOP_LEN) / HOP_LEN)

    lw = lambda u: max(1, round(u * K))

    # resting edges
    for h, hop in enumerate(pos):
        for i, q in enumerate(hop):
            a = src if h == 0 else pos[h - 1][PARENT[h][i]]
            d.line([P(*a), P(*q)], fill=EDGE_REST, width=lw(2.5))
    for (ha, ia), (hb, ib) in EXTRA:
        d.line([P(*pos[ha][ia]), P(*pos[hb][ib])], fill=EDGE_REST, width=lw(2))
    for i, q in enumerate(idle):
        near = min((p for hop in pos for p in hop), key=lambda p: (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2)
        d.line([P(*near), P(*q)], fill=EDGE_REST, width=lw(2))

    # source pulse: rings pushed outward, not pulled
    pulse = clamp(t / 0.22)
    for k in range(2):
        r = clamp((t - k * 0.07) / 0.3)
        if 0 < r < 1:
            rr = lerp(30, 170, in_out(r))
            col = mixc(ACCENT, PAGE, r ** 0.6)
            d.ellipse([P(src[0] - rr, src[1] - rr), P(src[0] + rr, src[1] + rr)], outline=col, width=lw(3))

    # lit edges with travelling packets
    for h, hop in enumerate(pos):
        e = in_out(arrive(h))
        if e <= 0:
            continue
        for i, q in enumerate(hop):
            a = src if h == 0 else pos[h - 1][PARENT[h][i]]
            tip = (lerp(a[0], q[0], e), lerp(a[1], q[1], e))
            col = mixc(ACCENT, EDGE_REST, fade)
            d.line([P(*a), P(*tip)], fill=col, width=lw(lerp(4.5, 2.5, fade)))
            if e < 1:
                pr = 9
                d.ellipse([P(tip[0] - pr, tip[1] - pr), P(tip[0] + pr, tip[1] + pr)], fill=ACCENT)

    # agents
    def agent(q, r, lit, pop):
        s = r * (1 + 0.6 * pop)
        fill = mixc(PAGE, ACCENT, lit)
        d.ellipse([P(q[0] - s, q[1] - s), P(q[0] + s, q[1] + s)], fill=fill, outline=mixc(INK, ACCENT, lit), width=lw(2.5))

    for q in idle:
        agent(q, 13, 0, 0)
    for h, hop in enumerate(pos):
        hit = clamp((t - HOP_START - (h + 1) * HOP_LEN) / 0.35)      # time since the packet landed
        landed = t >= HOP_START + (h + 1) * HOP_LEN
        pop = wobble(hit) if landed else 0
        lit = (1 if landed else 0) * (1 - fade)
        for q in hop:
            agent(q, 17, lit, pop)

    # the source: a black square that kicks when it changes
    kick = out_back(pulse) if t < 0.22 else 1
    s = 30 * (0.8 + 0.2 * kick) if t < 0.22 else 30
    s *= 1 + 0.08 * math.sin(math.pi * clamp(t / 0.22))
    d.rounded_rectangle([P(src[0] - s, src[1] - s), P(src[0] + s, src[1] + s)], radius=9 * K, fill=INK)
    d.rounded_rectangle([P(src[0] - 9, src[1] - 9), P(src[0] + 9, src[1] + 9)], radius=3 * K, fill=mixc(ACCENT, PAGE, fade if t > 0.5 else 0))

    return img.resize((OUT_W, round(OUT_W * H / W)), Image.LANCZOS)


def main():
    frames = [frame(n) for n in range(FRAMES)]
    # one shared palette from a strip of frames, no dithering: flat colours stay flat
    strip = Image.new('RGB', (frames[0].width, frames[0].height * 6))
    for k, n in enumerate(range(0, FRAMES, FRAMES // 6)):
        strip.paste(frames[n], (0, k * frames[0].height))
    pal = strip.quantize(colors=96, method=Image.Quantize.MEDIANCUT)
    out = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    out[0].save(OUT, save_all=True, append_images=out[1:], duration=MS, loop=0, optimize=True, disposal=1)
    print(f'[covers] {OUT.relative_to(ROOT)} {OUT.stat().st_size // 1024} KB')


if __name__ == '__main__':
    main()
