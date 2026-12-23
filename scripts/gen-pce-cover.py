"""Animated cover for the proactive-context-engineering post: message passing vs context propagation.

Every agent is a small cloud of tokens; a link means one agent read the other. The same correction
crosses the same swarm twice. Left, agents write to each other one by one and hear back. Right, one
diff travels hop by hop to everyone downstream. The agent that never read the source stays grey.
Illustrative: the post measures model calls and cost, not delivery time.

    python scripts/gen-pce-cover.py              ->  public/images/blog/proactive-context-engineering/propagation.svg
    python scripts/gen-pce-cover.py --still 5.2 out.svg   (one frozen frame; the share png is this frame)

Not named cover.svg: scripts/gen-covers.mjs rewrites that file on every dev/build. Needs fonttools and brotli.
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
OUT_FILE = ROOT / 'public/images/blog/proactive-context-engineering/propagation.svg'
raw = (ROOT / 'public/fonts/hanken/HankenGrotesk-Latin.woff2').read_bytes()

f=TTFont(io.BytesIO(raw)); s=subset.Subsetter(); s.populate(text='message passingcontext propagation'); s.subset(f)
f=instancer.instantiateVariableFont(f,{'wght':500}); f.flavor='woff2'; _b=io.BytesIO(); f.save(_b); FONT=base64.b64encode(_b.getvalue()).decode()
T=10.6; W,H=1600,900; REST,LINK,TALK,ORANGE='#c9c8c2','#e4e3de','#30302e','#ff5a1f'
R=random.Random(5); GA=math.pi*(3-5**.5); DOT=8.5
SRC=(-262,-50); A,B,C,D,E,F,G,K=(-125,-215),(-62,38),(-200,205),(88,-142),(118,118),(262,-250),(285,-30),(268,232)
EDGES=[(SRC,A,0),(SRC,B,0),(SRC,C,0),(A,D,1),(B,E,1),(D,F,2),(D,G,2),(E,K,2)]   # who read whom, and how many hops from the source
READ=[e[1] for e in EDGES]; IDLE=(22,262)
NS=46; cloud=lambda n:[(7.6*math.sqrt(k+.5)*math.cos(k*GA),7.6*math.sqrt(k+.5)*math.sin(k*GA)) for k in range(n)]
SIZE={SRC:40,IDLE:28,**{p:R.choice([28,32,36]) for p in READ}}
rad=lambda p:7.6*math.sqrt(SIZE[p])+16
OUT=9.5; pc=lambda t:f'{t/T*100:.2f}%'
css=[]
body=[]; HOT=9
def light(c,p,t,name):     # the correction settles into the middle of the cloud
    for k,(x,y) in enumerate(cloud(HOT)):
        a=t+k*.03; n=f'{name}{k}'
        css.append(f'@keyframes {n}{{0%,{pc(a)}{{opacity:0;transform:scale(0);animation-timing-function:cubic-bezier(.3,1.6,.5,1)}}{pc(a+.4)},{pc(OUT)}{{opacity:1;transform:none}}{pc(OUT+.6)},to{{opacity:0;transform:none}}}}')
        body.append(f'<g transform="translate({c[0]+p[0]+x:.1f} {c[1]+p[1]+y:.1f})"><circle class="a" r="5.4" fill="{ORANGE}" style="animation-name:{n}"/></g>')
def flow(c,a,b,t,d,name,n,gap,r,col,spread):
    dx,dy=b[0]-a[0],b[1]-a[1]; L=math.hypot(dx,dy); ux,uy=dx/L,dy/L; s0,s1=rad(a)-8,L-rad(b)+8
    # one shared move per stream; each dot only starts later
    css.append(f'@keyframes {name}{{0%{{transform:none;opacity:0;animation-timing-function:cubic-bezier(.45,.05,.4,1)}}.01%{{opacity:1}}{pc(d)}{{transform:translate({ux*(s1-s0):.0f}px,{uy*(s1-s0):.0f}px);opacity:1}}{pc(d+.12)},to{{transform:translate({ux*(s1-s0):.0f}px,{uy*(s1-s0):.0f}px);opacity:0}}}}')
    for k in range(n):
        o=R.uniform(-spread,spread); x=c[0]+a[0]+ux*s0-uy*o; y=c[1]+a[1]+uy*s0+ux*o
        body.append(f'<g transform="translate({x:.1f} {y:.1f})"><circle class="a" r="{r}" fill="{col}" style="animation-name:{name};opacity:0" data-t="{t+k*gap:.3f}"/></g>')
for side,c in (('m',(412,410)),('c',(1188,410))):
    for i,(q,p,h) in enumerate(EDGES):
        L=math.dist(p,q); ux,uy=(p[0]-q[0])/L,(p[1]-q[1])/L
        a=(c[0]+q[0]+ux*rad(q),c[1]+q[1]+uy*rad(q)); b=(c[0]+p[0]-ux*rad(p),c[1]+p[1]-uy*rad(p)); l=math.dist(a,b)
        d=f'M{a[0]:.0f} {a[1]:.0f}L{b[0]:.0f} {b[1]:.0f}'
        body.append(f'<path d="{d}" stroke="{LINK}" stroke-width="2"/>')
        if side=='c':
            t=1.5+h*.85
            css.append(f'@keyframes r{i}{{0%,{pc(t)}{{stroke-dashoffset:{l:.0f};opacity:0}}{pc(t+.01)}{{stroke-dashoffset:{l:.0f};opacity:1;animation-timing-function:cubic-bezier(.45,.05,.4,1)}}{pc(t+.6)},{pc(OUT)}{{stroke-dashoffset:0;opacity:1}}{pc(OUT+.6)},to{{stroke-dashoffset:0;opacity:0}}}}')
            body.append(f'<path class="a" style="animation-name:r{i}" stroke-dasharray="{l:.0f} {l:.0f}" d="{d}" stroke="{ORANGE}" stroke-width="2.5"/>')
    d=''.join(f'M{c[0]+p[0]+x:.1f} {c[1]+p[1]+y:.1f}h0' for p in [SRC,IDLE]+READ for x,y in cloud(SIZE[p]))
    body.append(f'<path d="{d}" stroke="{REST}" stroke-width="{DOT}" stroke-linecap="round"/>')
    light(c,SRC,.6,side+'s')
    for i,(q,p,h) in enumerate(EDGES):
        if side=='c':
            t=1.5+h*.85; flow(c,q,p,t,.6,f'c{i}',1,0,7.5,ORANGE,0); light(c,p,t+.55,f'cl{i}_')
        else:
            t=1.5+i*.92; flow(c,q,p,t,.42,f'mo{i}',12,.03,4,TALK,9); flow(c,p,q,t+.52,.42,f'mb{i}',7,.035,4,TALK,9); light(c,p,t+.46,f'ml{i}_')
    body.append(f'<text x="{c[0]}" y="822" text-anchor="middle"'+('>message passing' if side=='m' else f' style="fill:{TALK}">context propagation')+'</text>')
def svg(at=None):
    b=''.join(body); o=at or 0
    # looping dots start mid-cycle, so the shared move begins exactly at their own time
    b=re.sub(r'" data-t="([\d.]+)"/>',lambda m:f';animation-delay:{(float(m[1])-T-o):.2f}s"/>',b)
    z=f'-{at}s' if at is not None else '0s'; ps='animation-play-state:paused;' if at is not None else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}"><style>@font-face{{font-family:H;src:url(data:font/woff2;base64,{FONT})}}text{{font:500 28px H,sans-serif;fill:#8f8e88}}.a{{animation:{T:g}s linear {z} infinite;{ps}}}'
     +''.join(css)+f'@media(prefers-reduced-motion:reduce){{.a{{animation:none!important}}}}</style><rect width="{W}" height="{H}" fill="#fff"/><g fill="none">'+b+'</g></svg>')


if __name__ == '__main__':
    if len(sys.argv) == 4 and sys.argv[1] == '--still':
        Path(sys.argv[3]).write_text(svg(float(sys.argv[2])), encoding='utf-8', newline='\n')
    else:
        OUT_FILE.write_text(svg(), encoding='utf-8', newline='\n')
        print(f'[covers] {OUT_FILE.relative_to(ROOT)} {OUT_FILE.stat().st_size // 1024} KB')
