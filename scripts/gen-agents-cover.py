"""Animated cover for the my-2026-with-agents post: five agents' transcripts are typed out line by line,
then every block of text turns into the conversation it stands for and flies to its place in the map.

Each block is a real circle of public/data/blog/my-2026-with-agents/map.json, in the column of its own agent.

    python scripts/gen-agents-cover.py                    ->  public/images/blog/my-2026-with-agents/animated.svg
    python scripts/gen-agents-cover.py --still 8 out.svg      (one frozen frame)

Needs fonttools, brotli, numpy and scipy.
"""
import base64
import collections
import io
import json
import random
import sys
from pathlib import Path

import numpy as np
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from scipy.optimize import linear_sum_assignment

ROOT = Path(__file__).resolve().parent.parent
SLUG = 'my-2026-with-agents'
W, H, T = 1600, 900, 13
INK, MUTED, REST = '#141413', '#8f8e88', '#d3d2cc'
TOPIC = ['#1d5fe0', '#ff581c', '#000', '#6a9cff', '#9a9a9a', '#cfcfcf']
# seconds: typing, gathering, threads, the end of the still picture, gone
TYPE, GATHER, THREADS, HOLD, GONE = .25, 3.3, 5.5, 12, 12.6
ROWS, TOP, PITCH, BLOCK = 19, 118, 39, 15
COLS = [(70, 230), (350, 330), (730, 330), (1110, 230), (1390, 150)]      # x and width of each agent's transcript
LINES = [9, 19, 19, 12, 5]                                                # longer for the agents I used more
SCALE, OX, OY = .83, 800, 26                                              # the map on the cover
AGENT_X, R = [95, 350, 640, 840, 945], 452
CY = 34 + 14 + 78 + R


def pc(t):
    return f'{t / T * 100:.2f}%'


def n1(v):
    return f'{v:.1f}'.rstrip('0').rstrip('.')


def build(at=None):
    rnd = random.Random(26)
    data = json.loads((ROOT / f'public/data/blog/{SLUG}/map.json').read_text(encoding='utf-8'))
    place = lambda x, y: (OX + (x - 500) * SCALE, OY + y * SCALE)
    nodes = [dict(i=i, x=place(500 + n[0], 0)[0], y=place(0, CY + n[1])[1], r=n[2] * SCALE, t=n[3], g=n[4], p=n[6]) for i, n in enumerate(data['n'])]
    css, body, texts = [], [], []

    # ---- transcripts: a prompt line (a conversation's name), then a few ragged lines of reply
    names = collections.defaultdict(list)
    for i, name in data['l'].items():
        s = name.replace('-|', '-').replace('|', ' ')
        if len(s) <= 20:
            names[nodes[int(i)]['g']].append((nodes[int(i)], s))
    slots, prompts = collections.defaultdict(list), []
    for g, (x0, width) in enumerate(COLS):
        names[g].sort(key=lambda q: -q[0]['r'])      # the longest conversations first
        row = 0
        while row < LINES[g]:
            fits = [k for k, (_, s) in enumerate(names[g]) if len(s) * 11.5 + 26 <= width]
            y = TOP + row * PITCH
            if fits:
                node, s = names[g].pop(fits[0])
                prompts.append((x0, y, row, s, node))
            else:
                slots[g].append((x0, y, min(width, 70), row))
            row += 1
            for k in range(rnd.choice([2, 3, 3, 4])):
                if row >= LINES[g]:
                    break
                x, end = x0, x0 + width * (rnd.uniform(.35, .7) if k and rnd.random() < .45 else rnd.uniform(.86, 1))
                while x < end - 14:
                    w = min(rnd.choice([18, 26, 34, 44, 56, 70]), end - x)
                    slots[g].append((x, TOP + row * PITCH, w, row))
                    x += w + 9
                row += 1

    # ---- every block becomes one of the agent's largest circles, matched so that the paths stay short
    used, blocks = set(), []
    for g, spots in slots.items():
        own = sorted((n for n in nodes if n['g'] == g), key=lambda n: -n['r'])[:len(spots)]
        cost = np.array([[(s[0] + s[2] / 2 - n['x']) ** 2 + (s[1] - n['y']) ** 2 for n in own] for s in spots])
        for a, b in zip(*linear_sum_assignment(cost)):
            blocks.append((spots[a], own[b])); used.add(own[b]['i'])

    # ---- threads, in layers so that the overlaps build up as they do in the map
    layers = collections.defaultdict(list)
    most, top_p = max(a[1] for a in data['agents']), max(n['p'] for n in nodes if n['t'] < 5)
    half = [5 + 66 * (a[1] / most) ** .8 for a in data['agents']]
    y0 = place(0, 48)[1]
    for g in range(5):
        own = sorted((n for n in nodes if n['g'] == g and n['t'] < 5), key=lambda n: n['x'])
        for k, n in enumerate(own):
            if n['r'] < 5.2 and rnd.random() > .3:
                continue
            x, dy = place(AGENT_X[g] - half[g] + 2 * half[g] * (k + .5) / len(own), 0)[0], n['y'] - y0
            d = f"M{n1(x)} {n1(y0)}C{n1(x)} {n1(y0 + dy * .42)} {n1(x * .45 + n['x'] * .55)} {n1(y0 + dy * .62)} {n1(n['x'])} {n1(n['y'])}"
            layers[n['t'], rnd.randrange(12), n['p'] > 25].append(d)
    k = f"@keyframes th{{0%,{pc(THREADS)}{{transform:scaleY(0)}}{pc(THREADS + 1.3)},to{{transform:none}}}}"
    css.append(k)
    body.append(f'<clipPath id="c"><rect class="a" style="animation-name:th;transform-origin:0 {n1(y0)}px;animation-timing-function:cubic-bezier(.5,0,.3,1)" y="{n1(y0)}" width="{W}" height="{H}"/></clipPath><g clip-path="url(#c)" fill="none">')
    for (t, _, wide), ds in sorted(layers.items()):
        body.append(f'<path d="{"".join(ds)}" stroke="{TOPIC[t]}" stroke-width="{1.5 if wide else .8}" opacity="{.24 if t in (2, 4) else .36}"/>')
    body.append('</g>')

    # ---- the remaining small circles appear once the large ones have landed
    small = collections.defaultdict(list)
    for n in nodes:
        if n['i'] not in used and not any(n is p[4] for p in prompts):
            small[n['t'], round(n['r'] * 2)].append(n)
    css.append(f'@keyframes sm{{0%,{pc(GATHER + 1.7)}{{opacity:0}}{pc(GATHER + 2.7)},to{{opacity:1}}}}')
    body.append('<g class="a" style="animation-name:sm" fill="none" stroke-linecap="round">' + ''.join(
        f'<path stroke="{TOPIC[t]}" stroke-width="{max(1, d)}" d="{"".join(f"M{n1(n["x"])} {n1(n["y"])}h0" for n in ns)}"/>' for (t, d), ns in small.items()) + '</g>')

    # ---- typing and flying: one keyframe set per wave, the way there is in each block's own variables
    waves = {}

    def wave(kind, typed, leave):
        key = (kind, round(typed, 2), round(leave, 2))
        if key not in waves:
            waves[key] = f'{kind}{len(waves)}'
            a, b = pc(typed), pc(typed + .16)
            if kind == 'b':      # block: grows from its left end, then rounds up and flies
                css.append(f'@keyframes {waves[key]}{{0%,{a}{{x:var(--x);y:var(--y);width:0;height:{BLOCK}px;rx:4px;fill:{REST};opacity:0}}{pc(typed + .02)}{{opacity:1}}'
                           f'{b},{pc(leave)}{{x:var(--x);y:var(--y);width:var(--w);height:{BLOCK}px;rx:4px;fill:{REST};opacity:1;animation-timing-function:cubic-bezier(.55,0,.15,1)}}'
                           f'{pc(leave + 1.5)},to{{x:var(--a);y:var(--b);width:var(--d);height:var(--d);rx:40px;fill:var(--f);opacity:1}}}}')
            else:                # name: rises a little and leaves; its circle grows from the prompt mark
                css.append(f'@keyframes {waves[key]}{{0%,{a}{{opacity:0}}{b},{pc(leave)}{{opacity:1}}{pc(leave + .3)},to{{opacity:0}}}}')
        return waves[key]

    typed = lambda row, frac: TYPE + row * .125 + frac * .11
    leave = lambda row, g: GATHER + (ROWS - 1 - row) * .035 + abs(g - 2) * .05 + rnd.randrange(4) * .05
    items = [(s, n, n['g']) for s, n in blocks] + [((x, y, BLOCK, row), node, node['g']) for x, y, row, _, node in prompts]
    for (x, y, w, row), n, g in sorted(items, key=lambda q: -q[1]['r']):
        frac = round((x - COLS[g][0]) / COLS[g][1] * 3) / 3
        d = n['r'] * 2
        body.append(f'<rect class="a b t{n["t"]}" style="--x:{n1(x)}px;--y:{n1(y - BLOCK / 2)}px;--w:{n1(w)}px;--a:{n1(n["x"] - n["r"])}px;--b:{n1(n["y"] - n["r"])}px;--d:{n1(d)}px;animation-name:{wave("b", typed(row, frac), leave(row, g))}" '
                    f'/>')
    for x, y, row, s, node in prompts:
        texts.append(s)
        safe = s.replace('&', '&amp;')
        body.append(f'<text class="a" x="{x + 26}" y="{y + 7}" font-size="21" fill="{INK}" style="opacity:0;animation-name:{wave("t", typed(row, 0), GATHER - .1)}">{safe}</text>')

    # ---- the agents: a heading over each transcript that becomes the bar the threads hang from
    for g, (name, count) in enumerate(data['agents']):
        bx, by = place(AGENT_X[g], 34)
        hw, x0 = half[g] * SCALE, COLS[g][0]
        left = bx - len(name) * 5.6                    # the name ends up centred over its bar
        start = f'translate({n1(x0 - left)}px,{TOP - 46 - (by - 12):.0f}px)'
        css.append(f'@keyframes h{g}{{0%,1%{{opacity:0;transform:{start}}}3%,{pc(GATHER)}{{opacity:1;transform:{start};fill:{MUTED};animation-timing-function:cubic-bezier(.55,0,.15,1)}}{pc(GATHER + 1.5)},to{{opacity:1;transform:none;fill:{INK}}}}}')
        texts.append(name)
        body.append(f'<g transform="translate({n1(left)} {n1(by - 12)})"><text class="a" style="animation-name:h{g}" font-size="21" fill="{INK}">{name}</text></g>'
                    f'<g transform="translate({n1(bx)} {n1(by)})"><rect class="a" style="animation-name:bar" x="{n1(-hw)}" width="{n1(2 * hw)}" height="{n1(14 * SCALE)}" fill="{INK}"/></g>')
    css.append(f'@keyframes bar{{0%,{pc(GATHER + .9)}{{transform:scaleX(0);animation-timing-function:cubic-bezier(.3,0,.2,1)}}{pc(GATHER + 1.9)},to{{transform:none}}}}')
    css.append('.b{x:var(--a);y:var(--b);width:var(--d);height:var(--d);rx:40px;fill:var(--f)}' + ''.join(f'.t{t}{{--f:{c}}}' for t, c in enumerate(TOPIC)))
    css.append(f'@keyframes all{{0%{{opacity:1}}{pc(HOLD)}{{opacity:1}}{pc(GONE)},99.9%{{opacity:0}}to{{opacity:1}}}}')

    font = TTFont(ROOT / 'public/fonts/hanken/HankenGrotesk-Latin.woff2')
    cut = subset.Subsetter(); cut.populate(text=''.join(texts)); cut.subset(font)
    font = instancer.instantiateVariableFont(font, {'wght': 600}); font.flavor = 'woff2'; raw = io.BytesIO(); font.save(raw)
    freeze = '' if at is None else f'animation-delay:-{at}s;animation-play-state:paused;'
    print(f'{len(blocks) + len(prompts)} blocks, {len(waves)} waves')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}"><style>@font-face{{font-family:H;src:url(data:font/woff2;base64,{base64.b64encode(raw.getvalue()).decode()})}}'
            f'text{{font-family:H,sans-serif;font-weight:600}}.a{{animation:{T}s linear infinite;{freeze}}}' + ''.join(css)
            + f'@media(prefers-reduced-motion:reduce){{.a{{animation:none!important}}}}</style><rect width="{W}" height="{H}" fill="#fff"/><g class="a" style="animation-name:all">' + ''.join(body) + '</g></svg>')


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == '--still':
        Path(sys.argv[3]).write_text(build(float(sys.argv[2])), encoding='utf-8', newline='\n')
    else:
        out = ROOT / f'public/images/blog/{SLUG}/animated.svg'
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(build(), encoding='utf-8', newline='\n')
        print(f'[covers] {out.relative_to(ROOT)} {out.stat().st_size // 1024} KB')
