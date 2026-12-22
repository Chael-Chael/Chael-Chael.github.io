// Generates flat 16:9 blog covers: a white page, the title in a grotesk at the top left, a small
// mono label at the top right, and one line-art figure in black with a single orange accent.
//
//   content/blog/<slug>.toml   [cover] motif = "grid", title, subtitle, label, labels
//   -> public/images/blog/<slug>/cover.svg
//
// Motifs: bars | surface | scatter | tree | blocks | grid. Output is deterministic. Runs before dev/build.
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseToml } from 'smol-toml';

const ROOT = process.cwd();
const W = 1600, H = 900;
const INK = '#141414', MUTED = '#8a8a86', LINE = '#d9d8d2', PAGE = '#ffffff', ACCENT = '#ff5a1f';

// Space Grotesk is embedded: an SVG loaded through <img> cannot fetch web fonts.
const SG = fs.readFileSync(path.join(ROOT, 'public', 'fonts', 'space-grotesk', 'SpaceGrotesk-Latin.woff2')).toString('base64');
const SANS = "SG, 'Helvetica Neue', Arial, sans-serif";
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

// ---------- helpers ----------
const hash = (s) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed) => { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const f = (n) => (Math.round(n * 10) / 10).toString();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const clean = (s) => String(s ?? '').replace(/[{}]/g, '').trim();
const pts = (a) => a.map(([x, y]) => `${f(x)},${f(y)}`).join(' ');
const mix = (a, b, t) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const A = p(a), B = p(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; };

// ---------- motifs: each draws into the figure area (x, y, w, h) ----------
const MOTIFS = {
  // isometric tiles, some raised into translucent orange columns
  bars(r, { x, y, w, h }) {
    const cols = 9, rows = 3, s = Math.min(w / (cols + rows) / 0.87, h / ((cols + rows) * 0.5 + 2.4));
    const ox = x + w / 2 - ((cols - rows) / 2) * 0.87 * s, oy = y + h - (cols + rows) * 0.5 * s;
    const iso = (i, j, z) => [ox + (i - j) * 0.87 * s, oy + (i + j) * 0.5 * s - z * s];
    const cells = [];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) cells.push([i, j, r() < 0.42 + i / cols * 0.3 ? 0.5 + r() * 1.7 : 0]);
    cells.sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    const g = 0.12, out = [];
    for (const [i, j, z] of cells) {
      const a = iso(i + g, j + g, 0), b = iso(i + 1 - g, j + g, 0), c = iso(i + 1 - g, j + 1 - g, 0), d = iso(i + g, j + 1 - g, 0);
      if (!z) { out.push(`<polygon points="${pts([a, b, c, d])}" fill="#fff" stroke="${INK}" stroke-width="2"/>`); continue; }
      const up = (p) => [p[0], p[1] - z * s];
      out.push(`<polygon points="${pts([d, c, up(c), up(d)])}" fill="${ACCENT}" fill-opacity=".9" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`);
      out.push(`<polygon points="${pts([c, b, up(b), up(c)])}" fill="${ACCENT}" fill-opacity=".75" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`);
      out.push(`<polygon points="${pts([up(a), up(b), up(c), up(d)])}" fill="#ff8a5c" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`);
    }
    return out.join('');
  },

  // a wireframe valley: blue-to-orange contour lines, a descent path, an orange optimum
  surface(r, { x, y, w, h }) {
    const out = [], n = 34, tilt = 0.25 + r() * 0.2;
    const P = (u, v) => { // u along the valley, v across it
      const z = (v - 0.5) ** 2 * 2.4 + (1 - u) * 0.35;
      return [x + w * (0.12 + u * 0.78 + v * 0.1), y + h * (0.2 + u * tilt + v * 0.35 - z * 0.55 + 0.35)];
    };
    for (let k = 0; k <= n; k++) {
      const u = k / n, line = [];
      for (let t = 0; t <= 40; t++) line.push(P(u, t / 40));
      out.push(`<polyline points="${pts(line)}" fill="none" stroke="${mix('#3b82f6', '#f59e0b', u)}" stroke-width="1.6" stroke-opacity=".8"/>`);
    }
    const path = [];
    for (let k = 0; k <= 14; k++) { const u = 0.05 + k / 14 * 0.88; path.push(P(u, 0.5 + (r() - 0.5) * 0.12 * (1 - u))); }
    out.push(`<polyline points="${pts(path)}" fill="none" stroke="${INK}" stroke-width="2.5"/>`);
    path.slice(0, -1).forEach(([px, py]) => out.push(`<circle cx="${f(px)}" cy="${f(py)}" r="7" fill="#fff" stroke="${INK}" stroke-width="2"/>`));
    const [ex, ey] = path.at(-1);
    out.push(`<circle cx="${f(ex)}" cy="${f(ey)}" r="11" fill="${ACCENT}"/>`);
    return out.join('');
  },

  // a log-log scaling plot: hollow points, a fitted power law, one orange frontier point
  scatter(r, { x, y, w, h }) {
    const out = [], x0 = x + 40, y0 = y + h - 20, x1 = x + w - 20, y1 = y + 10;
    out.push(`<path d="M${x0},${y1} V${y0} H${x1}" fill="none" stroke="${INK}" stroke-width="2"/>`);
    for (let i = 1; i < 6; i++) { const gx = x0 + (x1 - x0) * i / 6; out.push(`<line x1="${f(gx)}" y1="${y1}" x2="${f(gx)}" y2="${y0}" stroke="${LINE}" stroke-dasharray="4 6"/>`); }
    const curve = (t) => [x0 + (x1 - x0) * t, y1 + (y0 - y1) * (0.08 + 0.85 * Math.pow(1 - t, 1.8))];
    const c = []; for (let t = 0.02; t <= 1; t += 0.02) c.push(curve(t));
    out.push(`<polyline points="${pts(c)}" fill="none" stroke="${INK}" stroke-width="2.5"/>`);
    for (let i = 0; i < 26; i++) { const t = 0.05 + r() * 0.85, [px, py] = curve(t); out.push(`<circle cx="${f(px)}" cy="${f(py + (r() * 0.9 + 0.1) * 70 * (1 - t) + 6)}" r="8" fill="#fff" stroke="${INK}" stroke-width="2"/>`); }
    const [fx, fy] = curve(0.95);
    out.push(`<circle cx="${f(fx)}" cy="${f(fy)}" r="13" fill="${ACCENT}"/>`);
    return out.join('');
  },

  // trajectories branching from one root; one path traced in orange
  tree(r, { x, y, w, h }) {
    const out = [], depth = 3, root = [x + 30, y + h / 2], chosen = [];
    let pick = 0;
    const walk = (p, d, lo, hi, onPath) => {
      if (d === depth) return;
      const k = 2 + (r() < 0.5 ? 1 : 0), nx = x + 30 + (w - 60) * (d + 1) / depth;
      const sel = onPath ? Math.floor(r() * k) : -1;
      for (let i = 0; i < k; i++) {
        const a = lo + (hi - lo) * i / k, b = lo + (hi - lo) * (i + 1) / k, ny = y + h * (a + b) / 2, q = [nx, ny], mx = (p[0] + nx) / 2;
        const on = i === sel;
        out.push(`<path d="M${f(p[0])},${f(p[1])} C${f(mx)},${f(p[1])} ${f(mx)},${f(ny)} ${f(nx)},${f(ny)}" fill="none" stroke="${on ? ACCENT : INK}" stroke-width="${on ? 4 : 1.8}" ${on ? '' : 'stroke-opacity=".75"'}/>`);
        if (on) chosen.push(q);
        walk(q, d + 1, a, b, on);
        out.push(`<circle data-d="${d}" cx="${f(nx)}" cy="${f(ny)}" r="${on ? 10 : 6}" fill="${on ? ACCENT : '#fff'}" stroke="${on ? ACCENT : INK}" stroke-width="2"/>`);
      }
      pick++;
    };
    walk(root, 0, 0.02, 0.98, true);
    out.push(`<circle cx="${f(root[0])}" cy="${f(root[1])}" r="11" fill="${INK}"/>`);
    return out.join('');
  },

  // a pipeline of modules: outlined boxes joined by arrows, one filled orange, children fanned below
  blocks(r, { x, y, w, h }, c) {
    const out = [], labels = (c.labels?.length ? c.labels : ['input', 'parse', 'plan', 'act']).slice(0, 4);
    const n = labels.length, gap = 60, bw = (w - gap * (n - 1)) / n, bh = Math.min(120, h * 0.32), by = y + h * 0.18, hot = hash(c.id) % n;
    out.push(`<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="${INK}"/></marker></defs>`);
    labels.forEach((label, i) => {
      const bx = x + i * (bw + gap), on = i === hot;
      out.push(`<rect x="${f(bx)}" y="${f(by)}" width="${f(bw)}" height="${f(bh)}" rx="14" fill="${on ? ACCENT : '#fff'}" stroke="${INK}" stroke-width="2.5"/>`);
      out.push(`<text x="${f(bx + 24)}" y="${f(by + 38)}" font-family="${MONO}" font-size="20" letter-spacing="2" fill="${on ? '#fff' : MUTED}">${String(i + 1).padStart(2, '0')}</text>`);
      out.push(`<text x="${f(bx + 24)}" y="${f(by + bh - 28)}" font-family="${SANS}" font-weight="600" font-size="34" fill="${on ? '#fff' : INK}">${esc(label)}</text>`);
      if (i < n - 1) out.push(`<line x1="${f(bx + bw + 8)}" y1="${f(by + bh / 2)}" x2="${f(bx + bw + gap - 8)}" y2="${f(by + bh / 2)}" stroke="${INK}" stroke-width="2.5" marker-end="url(#ar)"/>`);
      const kids = 2 + Math.floor(r() * 3), ky = by + bh + 70;
      for (let k = 0; k < kids; k++) {
        const kx = bx + 12 + k * ((bw - 24) / kids), kw = (bw - 24) / kids - 12, kh = 18 + r() * 60;
        out.push(`<path d="M${f(bx + bw / 2)},${f(by + bh)} V${f(by + bh + 34)} H${f(kx + kw / 2)} V${f(ky)}" fill="none" stroke="${LINE}" stroke-width="2"/>`);
        out.push(`<rect x="${f(kx)}" y="${f(ky)}" width="${f(kw)}" height="${f(kh)}" rx="5" fill="${on ? ACCENT : 'none'}" fill-opacity="${on ? 0.35 : 0}" stroke="${on ? ACCENT : INK}" stroke-width="2"/>`);
      }
    });
    return out.join('');
  },

  // a token-by-step matrix: cells read back along a staircase, the newest in orange
  grid(r, { x, y, w, h }) {
    const out = [], cols = 22, rows = 7, s = Math.min(w / cols, h / rows), gx = x + (w - s * cols) / 2, gy = y + (h - s * rows) / 2;
    for (let j = 0; j < rows; j++) {
      const reach = Math.floor((j + 1) / rows * cols);
      for (let i = 0; i < cols; i++) {
        const filled = i < reach && r() < 0.55, hot = i === reach - 1;
        const fill = hot ? ACCENT : filled ? INK : '#fff', op = hot ? 1 : filled ? (0.15 + r() * 0.75).toFixed(2) : 1;
        out.push(`<rect x="${f(gx + i * s + 4)}" y="${f(gy + j * s + 4)}" width="${f(s - 8)}" height="${f(s - 8)}" rx="4" fill="${fill}" fill-opacity="${op}" stroke="${hot ? ACCENT : INK}" stroke-width="${filled || hot ? 0 : 1.5}"/>`);
      }
    }
    return out.join('');
  },
};

// ---------- the page ----------
function cover(id, c) {
  const motif = MOTIFS[c.motif] ? c.motif : Object.keys(MOTIFS)[hash(id) % 6];
  const r = rng(hash(`${id}#${c.seed ?? 0}`)), pad = 110;
  const head = [
    `<text x="${pad}" y="${pad + 64}" font-family="${SANS}" font-weight="600" font-size="88" letter-spacing="-2" fill="${INK}">${esc(c.title)}</text>`,
    c.subtitle ? `<text x="${pad}" y="${pad + 134}" font-family="${SANS}" font-weight="400" font-size="44" letter-spacing="-0.5" fill="${MUTED}">${esc(c.subtitle)}</text>` : '',
    c.label ? `<text x="${W - pad}" y="${pad + 20}" text-anchor="end" font-family="${MONO}" font-size="24" letter-spacing="4" fill="${MUTED}">${esc(c.label.toUpperCase())}</text>` : '',
  ].join('');
  const art = MOTIFS[motif](r, { x: pad, y: 340, w: W - pad * 2, h: H - 340 - 90 }, { ...c, id });
  return { motif, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs><style>@font-face{font-family:'SG';font-weight:300 700;src:url(data:font/woff2;base64,${SG}) format('woff2');}</style></defs><rect width="${W}" height="${H}" fill="${PAGE}"/>${head}${art}</svg>` };
}

function write(dir, id, cfg, tag) {
  fs.mkdirSync(dir, { recursive: true });
  const { motif, svg } = cover(id, cfg);
  fs.writeFileSync(path.join(dir, 'cover.svg'), svg);
  console.log(`[covers] ${tag} ${id} -> ${motif}`);
}

// blog posts and experiments (content/ and content_*/)
const done = new Set();
for (const top of fs.readdirSync(ROOT).filter((d) => d === 'content' || d.startsWith('content_'))) {
  for (const sub of ['blog', 'experiments']) {
    const dir = path.join(ROOT, top, sub);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter((n) => /^[^.]+\.toml$/.test(n))) {
      const slug = file.slice(0, -5);
      if (done.has(slug)) continue;
      const meta = parseToml(fs.readFileSync(path.join(dir, file), 'utf-8'));
      if (!meta.cover || typeof meta.cover !== 'object') continue;
      done.add(slug);
      const c = meta.cover;
      write(path.join(ROOT, 'public', 'images', 'blog', slug), slug, { motif: c.motif, title: c.title || slug, subtitle: c.subtitle, label: c.label ?? String(meta.date ?? '').slice(0, 7).replace('-', '.'), labels: c.labels, seed: c.seed }, 'blog');
    }
  }
}
