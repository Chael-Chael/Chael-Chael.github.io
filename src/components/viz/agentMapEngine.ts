/**
 * The drawing and the physics behind AgentMap.tsx: every circle is one conversation, hung from the agent it was
 * held with. Coordinates are in a 1000-unit-wide space; the canvas scales them to the column.
 * At rest nothing runs. While a circle is dragged only the moving part is redrawn, over cached layers of the rest.
 */
export interface AgentMapData {
  /** x, y (from the centre), radius, topic, agent, date ("Nov 17"), prompts, replies */
  n: [number, number, number, number, number, string, number, number][];
  /** conversations that touched the same files: a, b, weight 0..1 */
  e: [number, number, number][];
  /** circle index -> name; "|" is a line break inside the circle, "-|" one inside a repository name */
  l: Record<string, string>;
  R: number;
  /** agent name, prompts */
  agents: [string, number][];
}

/** The last topic: runs started by a program. They have no thread. */
export const AUTOMATED = 5;
export const TOPIC_VARS = ['--viz-c1', '--viz-c2', '--viz-c5', '--viz-c3', '--viz-bad', '--viz-ref'];
const ON_VARS = ['--viz-on-c1', '--viz-on-c2', '--viz-on-c5', '--viz-on-c3', '--viz-on-bad', '--viz-ink'];
const W = 1000, CX = 500, TOP = 34, BAR = 14, AGENT_X = [95, 350, 640, 840, 945];
const centreY = (R: number) => TOP + BAR + 78 + R;
export const mapHeight = (R: number) => centreY(R) + R + 8;
export const plainName = (s: string) => s.replace(/-\|/g, '-').replace(/\|/g, ' ');

interface Node { i: number; x: number; y: number; r: number; topic: number; agent: number; date: string; prompts: number; replies: number; name?: string; hx: number; hy: number; ox: number; oy: number; awake: boolean; links: Link[]; from?: number }
interface Link { a: Node; b: Node; q: number; bend: number }
interface Thread { n: Node; x: number; w: number }
interface Bar { x: number; half: number; name: string; count: number }
interface TextOp { n: Node; s: string; x: number; y: number; font: string; ink: string; halo?: boolean }
export interface MapHit { name?: string; topic: number; agent: string; date: string; prompts: number; replies: number; shares: number; x: number; y: number; r: number }
type Ctx = CanvasRenderingContext2D;
type Keep = (n: Node) => boolean;

const DT = 1 / 120, CELL = 24;
const all = () => true;

export function mountAgentMap(fig: HTMLElement, base: HTMLCanvasElement, over: HTMLCanvasElement, data: AgentMapData, onHover: (hit: MapHit | null) => void) {
  const CY = centreY(data.R), H = mapHeight(data.R);
  const nodes: Node[] = data.n.map(([dx, dy, r, topic, agent, date, prompts, replies], i) => {
    const x = CX + dx, y = CY + dy;
    return { i, x, y, r, topic, agent, date, prompts, replies, name: data.l[i], hx: x, hy: y, ox: x, oy: y, awake: false, links: [] };
  });
  const big = [...nodes].sort((a, b) => b.r - a.r);

  // threads leave each bar in the left-to-right order of their targets, so they rarely cross
  const most = Math.max(...data.agents.map((a) => a[1])), maxPrompts = Math.max(...nodes.filter((n) => n.topic < AUTOMATED).map((n) => n.prompts));
  const threads: Thread[] = [];
  const bars: Bar[] = data.agents.map(([name, count], g) => {
    const half = 5 + 66 * (count / most) ** 0.8, own = nodes.filter((n) => n.agent === g && n.topic < AUTOMATED).sort((a, b) => a.x - b.x);
    own.forEach((n, k) => {
      n.from = AGENT_X[g] - half + (2 * half * (k + 0.5)) / own.length;
      threads.push({ n, x: n.from, w: 0.45 + 2 * (n.prompts / maxPrompts) ** 0.6 });
    });
    return { x: AGENT_X[g], half, name, count };
  });
  const links: Link[] = data.e
    .map(([a, b, q], i) => ({ a: nodes[a], b: nodes[b], q, bend: (i % 2 ? 1 : -1) * (0.06 + ((i * 37) % 100) / 750) }))
    .sort((a, b) => a.q - b.q);
  for (const e of links) { e.a.links.push(e); e.b.links.push(e); }

  /* ---------- drawing ---------- */
  let S = 1, size = 13, focus = -1, family = 'sans-serif', ops: TextOp[] = [];
  let colors: Record<string, string> = {};
  const color = (name: string) => (colors[name] ??= getComputedStyle(fig).getPropertyValue(name).trim());
  const font = (px: number, weight: number) => `${weight} ${px / S}px ${family}`;
  const shown = (topic: number) => focus < 0 || focus === topic;
  const ctx = (c: HTMLCanvasElement) => c.getContext('2d') as Ctx;
  const ratio = () => window.devicePixelRatio || 1;

  function clear(c: Ctx) {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    c.setTransform(ratio() * S, 0, 0, ratio() * S, 0, 0);
  }
  function drawThread(c: Ctx, x: number, n: Node) {
    const y0 = TOP + BAR, dy = n.y - y0;
    c.beginPath(); c.moveTo(x, y0);
    c.bezierCurveTo(x, y0 + dy * 0.42, x * 0.45 + n.x * 0.55, y0 + dy * 0.62, n.x, n.y);
    c.stroke();
  }
  function drawLink(c: Ctx, { a, b, bend }: Link) {
    c.beginPath(); c.moveTo(a.x, a.y);
    c.quadraticCurveTo((a.x + b.x) / 2 + (b.y - a.y) * bend, (a.y + b.y) / 2 - (b.x - a.x) * bend, b.x, b.y);
    c.stroke();
  }
  function drawDot(c: Ctx, n: Node, ring = true) {
    c.beginPath(); c.arc(n.x, n.y, n.r, 0, 7);
    c.fillStyle = color(TOPIC_VARS[n.topic]); c.fill();
    if (ring) { c.lineWidth = n.r > 8 ? 1.1 : 0.4; c.strokeStyle = color('--page'); c.stroke(); }
  }
  function drawThreads(c: Ctx, keep: Keep) {
    c.lineCap = 'round';
    for (const t of threads) {
      if (!keep(t.n)) continue;
      const { topic } = t.n;
      c.globalAlpha = shown(topic) ? (topic === 2 || topic === 4 ? 0.2 : 0.3) : 0.03;
      c.strokeStyle = color(TOPIC_VARS[topic]); c.lineWidth = t.w;
      drawThread(c, t.x, t.n);
    }
    c.globalAlpha = 1;
  }
  function drawLinks(c: Ctx, keep: (a: Node, b: Node) => boolean) {
    c.lineCap = 'round'; c.strokeStyle = color('--fg-muted');
    for (const e of links) {
      if (!keep(e.a, e.b)) continue;
      c.globalAlpha = (shown(e.a.topic) && shown(e.b.topic) ? 1 : 0.1) * (0.12 + 0.68 * e.q ** 0.9);
      c.lineWidth = 0.35 + 8 * e.q ** 1.3;
      drawLink(c, e);
    }
    c.globalAlpha = 1;
  }
  function drawDots(c: Ctx, keep: Keep) {
    for (const n of big) if (keep(n)) { c.globalAlpha = shown(n.topic) ? 1 : 0.12; drawDot(c, n, shown(n.topic)); }
    c.globalAlpha = 1;
  }
  function drawTexts(c: Ctx, keep: Keep) {
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    for (const o of ops) {
      if (!keep(o.n)) continue;
      const x = o.x + o.n.x - o.n.hx, y = o.y + o.n.y - o.n.hy;
      c.font = o.font;
      if (o.halo) { c.lineWidth = 4 / S; c.strokeStyle = color('--page'); c.strokeText(o.s, x, y); }
      c.fillStyle = color(o.ink); c.fillText(o.s, x, y);
    }
  }
  function drawBars(c: Ctx, only?: Bar) {
    c.textBaseline = 'middle'; c.textAlign = 'left';
    const y = Math.max(7.5 / S, TOP - 13 / S);
    bars.forEach((b, i) => {
      if (only && b !== only) return;
      c.fillStyle = color('--viz-ink'); c.fillRect(b.x - b.half, TOP, 2 * b.half, BAR);
      const count = b.count.toLocaleString('en-US');
      c.font = font(size, 600); const nameW = c.measureText(b.name).width;
      c.font = font(size, 400); const width = nameW + 6 / S + c.measureText(count).width;
      let x = Math.min(W - width, Math.max(0, b.x - width / 2));
      // narrow screens: spread the last three names so they do not touch
      if (S < 0.7 && i === 4) x = W - width;
      if (S < 0.62 && i === 3) x -= 22 / S;
      if (S < 0.52 && i === 2) x -= 18 / S;
      c.font = font(size, 600); c.fillText(b.name, x, y);
      c.fillStyle = color('--fg-muted'); c.font = font(size, 400); c.fillText(count, x + nameW + 6 / S, y);
    });
  }

  /** Names: inside their circle when they fit, otherwise the least covered spot around it; skipped when all are taken. */
  function placeNames(c: Ctx) {
    ops = [];
    const taken: [number, number, number, number][] = [];
    const hit = (x: number, y: number, w: number, h: number) => taken.some((d) => Math.abs(d[0] - x) < (d[2] + w) / 2 && Math.abs(d[1] - y) < (d[3] + h) / 2);
    const isRepo = (n: Node) => /-\||dsh-/.test(n.name ?? '');
    const px = Math.min(size, 12.5), lh = (px * 1.12) / S;
    const around = [[1, 0], [-1, 0], [0, -1], [0, 1], [0.75, -0.75], [-0.75, -0.75], [0.75, 0.75], [-0.75, 0.75]];
    // a phone has room for the largest circles' names only
    const named = big.filter((n) => n.name && shown(n.topic)).slice(0, S < 0.55 ? 28 : undefined);
    for (const n of [...named.filter(isRepo), ...named.filter((m) => !isRepo(m))]) {
      const lines = (n.name as string).split('|');
      c.font = font(px, 650);
      const widths = lines.map((s) => c.measureText(s).width), widest = Math.max(...widths), mid = (lines.length - 1) / 2;
      const inside = (k: number) => {
        lines.forEach((s, j) => ops.push({ n, s, x: n.x, y: n.y + (j - mid) * lh * k + 0.5, font: font(px * k, 650), ink: ON_VARS[n.topic] }));
        taken.push([n.x, n.y, widest * k, lh * k * lines.length]);
      };
      // repository names go inside whenever they stay readable: scale the lines to the chord at their height
      if (n.name?.includes('-|')) {
        const k = Math.min(1.1, (n.r * 0.95) / Math.max(...widths.map((w, j) => Math.hypot(w / 2, (Math.abs(j - mid) + 0.36) * lh))));
        if (k > 0.66) { inside(k); continue; }
      }
      if (Math.hypot(widest / 2, (lh * lines.length) / 2 - 0.2 * lh) < n.r * 1.12) {
        inside(Math.min(1.25, (n.r * 0.9) / Math.hypot(widest / 2, (lh * lines.length) / 2)));
        continue;
      }
      const s = plainName(n.name as string), w = c.measureText(s).width + 4 / S, h = lh * 1.15;
      let best: [number, number, number] | null = null;
      for (const gap of [4, 11, 20, 32, 46, 62]) for (const [ux, uy] of around) {
        const x = n.x + ux * (n.r + gap + w / 2), y = n.y + uy * (n.r + gap + h / 2);
        if (x - w / 2 < 0 || x + w / 2 > W || y + h / 2 > H || hit(x, y, w, h)) continue;
        let cost = gap * (isRepo(n) ? 90 : 6);
        for (const v of nodes) {
          const k = v.r - Math.hypot(Math.max(0, Math.abs(v.x - x) - w / 2), Math.max(0, Math.abs(v.y - y) - h / 2));
          if (k > 0) cost += k * v.r * (v.r > 9 ? 2.2 : 1);
        }
        if (!best || cost < best[0]) best = [cost, x, y];
      }
      if (!best) continue;
      taken.push([best[1], best[2], w, h]);
      ops.push({ n, s, x: best[1], y: best[2], font: font(px, 650), ink: '--viz-ink', halo: true });
    }
  }
  function paintAll(c: Ctx) { clear(c); drawThreads(c, all); drawLinks(c, all); drawDots(c, all); drawBars(c); drawTexts(c, all); }

  let renderedScale = 0;
  function syncScale() {
    if (renderedScale !== ratio()) draw();
  }

  function draw() {
    press = last = null; settle(); hover(null); colors = {};
    const w = fig.clientWidth;
    if (!w) return;
    renderedScale = ratio();
    S = w / W; family = getComputedStyle(fig).fontFamily; size = Math.max(S < 0.45 ? 9.5 : 10.5, Math.min(13, 13 * S + 1));
    for (const c of [base, over]) { c.width = w * ratio(); c.height = H * S * ratio(); }
    const c = ctx(base);
    clear(c); placeNames(c); paintAll(c);
  }

  /* ---------- hover: the circle, its thread, its agent and the circles it shares files with stay lit ---------- */
  function hover(n: Node | null, dragging = false) {
    const c = ctx(over);
    base.style.cursor = n ? (dragging ? 'grabbing' : 'grab') : '';
    over.style.opacity = n ? '1' : '0';
    if (!n || dragging) onHover(null);
    if (!n) return;
    clear(c);
    if (!dragging) { c.globalAlpha = 0.45; c.fillStyle = color('--page'); c.fillRect(0, 0, W, H); c.globalAlpha = 1; drawBars(c, bars[n.agent]); }
    c.lineCap = 'round'; c.strokeStyle = color('--viz-ink'); c.globalAlpha = 0.6;
    for (const e of n.links) { c.lineWidth = 0.8 + 6 * e.q; drawLink(c, e); }
    c.globalAlpha = 1;
    if (n.from !== undefined) { c.lineWidth = 1.8; c.strokeStyle = color(TOPIC_VARS[n.topic]); drawThread(c, n.from, n); }
    const near = new Set(n.links.map((e) => (e.a === n ? e.b : e.a)));
    for (const m of near) drawDot(c, m);
    drawDot(c, n);
    c.lineWidth = 1.8; c.strokeStyle = color('--viz-ink'); c.beginPath(); c.arc(n.x, n.y, n.r + 2.6, 0, 7); c.stroke();
    drawTexts(c, (m) => m === n || near.has(m));
    if (!dragging) onHover({ name: n.name && plainName(n.name), topic: n.topic, agent: data.agents[n.agent][0], date: n.date, prompts: n.prompts, replies: n.replies, shares: n.links.length, x: n.x * S, y: n.y * S, r: n.r * S });
  }

  /* ---------- physics: each circle hangs on a spring at its own place ---------- */
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cols = Math.ceil(W / CELL) + 2, rows = Math.ceil(H / CELL) + 2;
  const grid: Node[][] = Array.from({ length: cols * rows }, () => []);
  const seen = new Int32Array(nodes.length);
  const [still, front, words] = [0, 1, 2].map(() => document.createElement('canvas'));
  let held: Node | null = null, aim = { x: 0, y: 0 }, frame = 0, clock = 0, owed = 0, free = 0, mark = 0, live = new Set<Node>();

  function eachCell(n: Node, f: (cell: Node[]) => void) {
    const x0 = Math.max(0, Math.floor((n.x - n.r) / CELL)), x1 = Math.min(cols - 1, Math.floor((n.x + n.r) / CELL));
    const y0 = Math.max(0, Math.floor((n.y - n.r) / CELL)), y1 = Math.min(rows - 1, Math.floor((n.y + n.r) / CELL));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) f(grid[y * cols + x]);
  }
  function step() {
    const w = calm.matches ? 14 : 9.5, damp = Math.exp(-2 * (calm.matches ? 1 : 0.2) * w * DT);
    // after release, collisions fade out so that nothing stays wedged away from home
    const firm = held ? 1 : Math.max(0, Math.min(1, (2.6 - free) / 1.4));
    if (!held) free += DT;
    for (const n of nodes) {
      if (!n.awake) continue;
      if (n === held) {
        const dx = (aim.x - n.x) * 0.3, dy = (aim.y - n.y) * 0.3, k = Math.min(1, 18 / (Math.hypot(dx, dy) || 1));
        n.ox = n.x; n.oy = n.y; n.x += dx * k; n.y += dy * k;
        continue;
      }
      let ax = (n.hx - n.x) * w * w, ay = (n.hy - n.y) * w * w;
      for (const e of n.links) {
        const m = e.a === n ? e.b : e.a, k = 55 * e.q * Math.min(1, m.r / n.r);
        ax += k * (m.x - m.hx - n.x + n.hx); ay += k * (m.y - m.hy - n.y + n.hy);
      }
      let vx = (n.x - n.ox) * damp, vy = (n.y - n.oy) * damp;
      const v = Math.hypot(vx, vy);
      if (v > 14) { vx *= 14 / v; vy *= 14 / v; }
      n.ox = n.x; n.oy = n.y; n.x += vx + ax * DT * DT; n.y += vy + ay * DT * DT;
    }
    for (const n of nodes) if (n.awake) for (const e of n.links) {
      const m = e.a === n ? e.b : e.a;
      if (!m.awake && e.q * Math.hypot(n.x - n.hx, n.y - n.hy) > 1.5) m.awake = true;
    }
    for (let pass = 0; firm > 0 && pass < 2; pass++) {
      for (const cell of grid) cell.length = 0;
      for (const n of nodes) eachCell(n, (cell) => cell.push(n));
      for (const n of nodes) {
        if (!n.awake) continue;
        mark++;
        eachCell(n, (cell) => {
          for (const m of cell) {
            if (m === n || seen[m.i] === mark) continue;
            seen[m.i] = mark;
            if (m.awake && m.i < n.i) continue;
            let dx = m.x - n.x, d = Math.hypot(dx, m.y - n.y);
            const dy = m.y - n.y, gap = Math.min(n.r + m.r + 0.6, Math.hypot(m.hx - n.hx, m.hy - n.hy));
            if (d >= gap - 0.01) continue;
            if (d < 0.01) { dx = 0.01; d = 0.01; }
            // the lighter one gives way; a held circle does not
            const a = n === held ? 0 : 1 / (n.r * n.r), b = m === held ? 0 : 1 / (m.r * m.r), k = ((gap - d) / d / (a + b)) * 0.8 * firm;
            m.awake = true;
            n.x -= dx * k * a; n.y -= dy * k * a; m.x += dx * k * b; m.y += dy * k * b;
          }
        });
      }
    }
    for (const n of nodes) {
      if (n.awake && n !== held && Math.abs(n.x - n.hx) + Math.abs(n.y - n.hy) < 0.06 && Math.abs(n.x - n.ox) + Math.abs(n.y - n.oy) < 0.01) goHome(n);
    }
  }
  function goHome(n: Node) { n.awake = false; n.x = n.ox = n.hx; n.y = n.oy = n.hy; }
  function settle() { cancelAnimationFrame(frame); frame = 0; held = null; live = new Set(); nodes.forEach(goHome); }

  /** Paints what is not moving into three layers: lines, circles, names. */
  function cache() {
    const awake = nodes.filter((n) => n.awake);
    live = new Set(awake);
    for (const n of nodes) if (!live.has(n) && awake.some((m) => Math.hypot(m.x - n.x, m.y - n.y) < m.r + n.r + (m === held ? 70 : 34))) live.add(n);
    const off = (n: Node) => !live.has(n);
    for (const c of [still, front, words]) { c.width = base.width; c.height = base.height; clear(ctx(c)); }
    drawThreads(ctx(still), off); drawLinks(ctx(still), (a, b) => off(a) && off(b)); drawBars(ctx(still));
    drawDots(ctx(front), off); drawTexts(ctx(words), off);
  }
  function paintMoving() {
    if (nodes.some((n) => n.awake && !live.has(n))) cache();
    const c = ctx(base), moving = (n: Node) => live.has(n);
    const layer = (l: HTMLCanvasElement) => { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(l, 0, 0); c.restore(); };
    clear(c); layer(still);
    drawThreads(c, moving); drawLinks(c, (a, b) => moving(a) || moving(b));
    layer(front); drawDots(c, moving); layer(words); drawTexts(c, moving);
  }
  function tick(now: number) {
    frame = 0;
    owed = Math.min(owed + Math.min(0.05, (now - clock) / 1000), 0.05); clock = now;
    while (owed >= DT) { step(); owed -= DT; }
    if (!nodes.some((n) => n.awake)) { live = new Set(); last = null; paintAll(ctx(base)); return; }
    paintMoving();
    if (held) hover(held, true);
    frame = requestAnimationFrame(tick);
  }

  /* ---------- pointer ---------- */
  let last: Node | null = null, press: { n: Node; gx: number; gy: number; px: number; py: number } | null = null;
  const at = (e: { clientX: number; clientY: number }) => { const b = base.getBoundingClientRect(); return { x: (e.clientX - b.left) / S, y: (e.clientY - b.top) / S }; };
  const find = (p: { x: number; y: number }, slack: number) => {
    let best: Node | null = null, near = slack;
    for (const n of nodes) { if (!shown(n.topic)) continue; const d = Math.hypot(n.x - p.x, n.y - p.y) - n.r; if (d < near) { near = d; best = n; } }
    return best;
  };
  const pick = (e: PointerEvent) => { if (held) return; const n = find(at(e), 7 / S); if (n !== last) { last = n; hover(n); } };
  const leave = () => { if (!held) { last = null; hover(null); } };
  const down = (e: PointerEvent) => {
    if (!e.isPrimary || e.button) return;
    pick(e);
    const p = at(e), n = find(p, (e.pointerType === 'touch' ? 9 : 5) / S);
    if (!n) return;
    press = { n, gx: p.x - n.x, gy: p.y - n.y, px: e.clientX, py: e.clientY };
    base.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    if (!held && press && Math.hypot(e.clientX - press.px, e.clientY - press.py) > 3) {
      held = press.n; held.awake = true; held.ox = held.x; held.oy = held.y;
      if (!frame) { clock = performance.now(); owed = 0; frame = requestAnimationFrame(tick); }
    }
    if (!held || !press) { pick(e); return; }
    const p = at(e), { r } = held;
    aim = { x: Math.max(r, Math.min(W - r, p.x - press.gx)), y: Math.max(TOP + BAR + r + 4, Math.min(H - r, p.y - press.gy)) };
  };
  const up = () => { press = null; if (!held) return; held = null; free = 0; last = null; clear(ctx(over)); hover(null); };
  const abort = new AbortController(), { signal } = abort;
  base.addEventListener('pointerdown', down, { signal });
  base.addEventListener('pointermove', move, { signal });
  base.addEventListener('pointerleave', leave, { signal });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) base.addEventListener(type, up, { signal });
  // The previous resolution no longer matches after a zoom or display change.
  function watchScale() {
    const query = window.matchMedia(`(resolution: ${ratio()}dppx)`);
    query.addEventListener('change', () => {
      watchScale();
      syncScale();
    }, { once: true, signal });
  }
  watchScale();

  // Some display changes update devicePixelRatio without a media query event.
  base.addEventListener('pointerenter', syncScale, { signal });
  window.addEventListener('focus', syncScale, { signal });
  window.addEventListener('resize', syncScale, { signal });
  const visibility = new IntersectionObserver(entries => {
    if (entries[entries.length - 1].isIntersecting) syncScale();
    else if (frame || press || last) draw();
  });
  visibility.observe(fig);

  let width = 0;
  const resize = new ResizeObserver(() => { if (fig.clientWidth !== width) { width = fig.clientWidth; draw(); } });
  const scheme = new MutationObserver(draw);
  // names are measured, so wait for the page's own font, but never for long: a slow font host must not leave the figure empty
  const typeface = document.fonts.load(`650 13px ${getComputedStyle(fig).fontFamily}`).catch(() => []);
  void Promise.race([typeface, new Promise((done) => { window.setTimeout(done, 1200); })]).then(() => {
    if (signal.aborted) return;
    resize.observe(fig);
    scheme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme', 'class'] });
  });

  return {
    setFocus(topic: number) { if (topic !== focus) { focus = topic; last = null; draw(); } },
    destroy() { abort.abort(); visibility.disconnect(); resize.disconnect(); scheme.disconnect(); cancelAnimationFrame(frame); },
  };
}
