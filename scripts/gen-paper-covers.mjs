// Generates book-style paper covers into public/images/papers/<id>/cover.svg.
// A publication opts in with BibTeX fields:
//
//   cover          = {specimen}        # specimen | silhouette | beams | blueprint
//   cover_title    = {Speculative}     # big title line (shown upper-case where the style wants)
//   cover_subtitle = {World Models}    # italic second line
//   cover_label    = {Image → Environment}  # optional, blueprint title box
//   cover_byline   = {...}             # optional, default: first two authors + highlighted author + venue + year
//
// Output is deterministic: same entry -> same image. Runs before dev/build.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const bibtexParse = require('bibtex-parse-js');

const ROOT = process.cwd();
const BIB = path.join(ROOT, 'content', 'publications.bib');
const OUT = path.join(ROOT, 'public', 'images', 'papers');
const W = 600, H = 920;

// ---------- fonts (OFL), embedded because <img>-loaded SVGs cannot fetch web fonts ----------
const b64 = (p) => fs.readFileSync(path.join(ROOT, 'public', 'fonts', p)).toString('base64');
const FONTFACE = `<style>@font-face{font-family:'IS';src:url(data:font/ttf;base64,${b64('InstrumentSerif-Regular.ttf')}) format('truetype');}@font-face{font-family:'SG';font-weight:300 700;src:url(data:font/woff2;base64,${b64('space-grotesk/SpaceGrotesk-Latin.woff2')}) format('woff2');}</style>`;
const SERIF = "IS, Georgia, serif", SANS = "SG, 'Helvetica Neue', Arial, sans-serif";

// ---------- deterministic helpers ----------
const hash = (s) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed) => { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const f = (n) => n.toFixed(1);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function noise2(r) {
  const P = Array.from({ length: 256 }, r);
  const at = (x, y) => P[((x * 73856093) ^ (y * 19349663)) & 255];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return at(xi, yi) * (1 - u) * (1 - v) + at(xi + 1, yi) * u * (1 - v) + at(xi, yi + 1) * (1 - u) * v + at(xi + 1, yi + 1) * u * v;
  };
}

// ---------- the book: paper, print texture and wear shared by every style ----------
function book(id, bg, inner, dark = false) {
  const r = rng(hash(`${id}#paper`));
  const seed = hash(id) % 97;
  // speckles: ink dots and paper flecks
  const specks = Array.from({ length: 260 }, () => {
    const light = r() < (dark ? 0.7 : 0.35);
    return `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(0.4 + r() * 1.3)}" fill="${light ? '#fffdf6' : '#1a1712'}" opacity="${(0.15 + r() * 0.35).toFixed(2)}"/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${FONTFACE}
<filter id="ink" x="-2%" y="-2%" width="104%" height="104%"><feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="${seed}"/><feDisplacementMap in="SourceGraphic" scale="2.6"/></filter>
<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="${seed}"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${dark ? 0.3 : 0.24} 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
<filter id="mottle" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="${seed + 1}"/><feColorMatrix values="0 0 0 0 0.12  0 0 0 0 0.09  0 0 0 0 0.05  0 0 0 0.22 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
<radialGradient id="wear" cx="50%" cy="48%" r="72%"><stop offset="62%" stop-color="#2a1d0c" stop-opacity="0"/><stop offset="100%" stop-color="#2a1d0c" stop-opacity="${dark ? 0.35 : 0.2}"/></radialGradient>
<linearGradient id="spine" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".22"/><stop offset=".035" stop-color="#fff" stop-opacity=".1"/><stop offset=".06" stop-color="#000" stop-opacity="0"/></linearGradient>
</defs>
<rect width="${W}" height="${H}" fill="${bg}"/>
<rect width="${W}" height="${H}" fill="${bg}" filter="url(#mottle)"/>
<g filter="url(#ink)">${inner}</g>
${specks}
<rect width="${W}" height="${H}" fill="${bg}" filter="url(#grain)"/>
<rect width="${W}" height="${H}" fill="url(#wear)"/>
<rect width="${W}" height="${H}" fill="url(#spine)"/>
</svg>`;
}

const byline = (text, colour) => `<text x="42" y="${H - 36}" font-family="${SANS}" font-weight="600" font-size="17" letter-spacing="2.4" fill="${colour}">${esc(text.toUpperCase())}</text>`;

// ---------- styles ----------
const STYLES = {
  // specimen card: caps title, framed solid motif sitting on the frame floor, ruled card below
  specimen(id, c) {
    const bg = '#c9d2d6', ink = '#b4432b', ink2 = '#1f2b2a', n = noise2(rng(hash(id)));
    const bx = 42, by = 236, bw = W - 84, bh = 420, out = [];
    out.push(`<text x="40" y="104" font-family="${SERIF}" font-size="78" letter-spacing="2" fill="${ink2}">${esc(c.title.toUpperCase())}</text>`);
    out.push(`<text x="42" y="166" font-family="${SERIF}" font-style="italic" font-size="60" fill="${ink2}">${esc(c.subtitle)}</text>`);
    const rows = 15;
    for (let i = 0; i < rows; i++) {
      const base = by + bh * 0.3 + (i / rows) * bh * 0.7, pts = [];
      for (let k = 0; k <= 100; k++) {
        const t = k / 100, peak = Math.exp(-(((t - 0.52) / 0.2) ** 2)) + 0.45 * Math.exp(-(((t - 0.2) / 0.1) ** 2));
        pts.push(`${f(bx + t * bw)},${f(base - peak * bh * (0.1 + 0.2 * n(t * 5, i * 0.3)) * (1 - (i / rows) * 0.4))}`);
      }
      out.push(`<polygon points="${pts.join(' ')} ${f(bx + bw)},${by + bh} ${bx},${by + bh}" fill="${ink}" stroke="${bg}" stroke-width="4"/>`);
    }
    out.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="none" stroke="${ink2}" stroke-width="2.5"/>`);
    const y0 = by + bh, line = (x1, y1, x2, y2) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${ink2}" stroke-width="2.5"/>`;
    [40, 80, 120].forEach((d) => out.push(line(bx, y0 + d, bx + bw, y0 + d)));
    out.push(line(bx, y0, bx, y0 + 120), line(bx + bw, y0, bx + bw, y0 + 120), line(W / 2, y0 + 40, W / 2, y0 + 120));
    out.push(byline(c.byline, ink2));
    return book(id, bg, out.join(''));
  },

  // silhouette: plain ground, one large branching figure, title at the foot
  silhouette(id, c) {
    const bg = '#d3b24a', ink = '#1c1a13', r = rng(hash(id) ^ 41), out = [];
    const grow = (x, y, a, len, w, d) => {
      if (d === 0 || len < 6) return;
      const x2 = x + Math.cos(a) * len, y2 = y + Math.sin(a) * len;
      out.push(`<line x1="${f(x)}" y1="${f(y)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${ink}" stroke-width="${f(w)}" stroke-linecap="round"/>`);
      const k = r() < 0.35 ? 3 : 2;
      for (let i = 0; i < k; i++) grow(x2, y2, a + (i - (k - 1) / 2) * (0.38 + r() * 0.3) + (r() - 0.5) * 0.25, len * (0.7 + r() * 0.12), w * 0.66, d - 1);
    };
    grow(W / 2, 600, -Math.PI / 2, 150, 15, 9);
    out.push(`<text x="40" y="${H - 170}" font-family="${SERIF}" font-size="70" letter-spacing="1" fill="${ink}">${esc(c.title.toUpperCase())}</text>`);
    out.push(`<text x="42" y="${H - 108}" font-family="${SERIF}" font-style="italic" font-size="52" fill="${ink}">${esc(c.subtitle)}</text>`);
    out.push(byline(c.byline, ink));
    return book(id, bg, out.join(''));
  },

  // beams: dark ground, fine trajectories radiating from one source and bundling into a few
  // bright modes, like light through a slit; title at the foot
  beams(id, c) {
    const bg = '#16141c', paper = '#f4efe4', r = rng(hash(id) ^ 23), out = [];
    const ox = W / 2, oy = 610, cols = ['#f3c543', '#f08a4b', '#9a7cf0', '#f4efe4', '#f3c543'];
    // mode directions (radians from straight up); each target sits inside the page margins
    const targets = [-1.02, -0.52, 0, 0.52, 1.02].map((m) => {
      const L = Math.min(460, (W / 2 - 64) / Math.abs(Math.sin(m) || 1e-6), (oy - 96) / Math.cos(m));
      return [ox + Math.sin(m) * L, oy - Math.cos(m) * L, m];
    });
    for (let i = 0; i < 560; i++) {
      const mi = Math.floor(r() * targets.length), [tx, ty, m] = targets[mi], g = () => (r() + r() + r() - 1.5) * 18;
      const ex = tx + g(), ey = ty + g(), sweep = (r() - 0.5) * 1.8;
      // control points: leave the source fanned wide, arrive at the mode bundled
      const c1 = [ox + Math.sin(m * 0.3 + sweep) * 200, oy - Math.cos(m * 0.3 + sweep) * 200];
      const c2 = [ex - Math.sin(m) * 90 + (r() - 0.5) * 40, ey + Math.cos(m) * 90 + (r() - 0.5) * 40];
      out.push(`<path d="M${ox},${oy} C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(ex)},${f(ey)}" fill="none" stroke="${cols[mi]}" stroke-opacity="${(0.1 + r() * 0.35).toFixed(2)}" stroke-width="${(0.5 + r() * 1.5).toFixed(2)}"/>`);
    }
    targets.forEach(([x, y], i) => out.push(`<circle cx="${f(x)}" cy="${f(y)}" r="22" fill="url(#src)"/><circle cx="${f(x)}" cy="${f(y)}" r="6" fill="${cols[i]}"/>`));
    out.push(`<circle cx="${ox}" cy="${oy}" r="90" fill="url(#src)"/><circle cx="${ox}" cy="${oy}" r="6" fill="${paper}"/>`);
    out.push(`<text x="40" y="${H - 132}" font-family="${SERIF}" font-size="96" letter-spacing="1" fill="${paper}">${esc(c.title.toUpperCase())}</text>`);
    out.push(`<text x="42" y="${H - 84}" font-family="${SERIF}" font-style="italic" font-size="40" fill="#cfc6e6">${esc(c.subtitle)}</text>`);
    out.push(byline(c.byline, '#bdb5d4'));
    const defs = `<radialGradient id="src"><stop offset="0" stop-color="#fff6d8" stop-opacity=".9"/><stop offset=".25" stop-color="#f3c543" stop-opacity=".35"/><stop offset="1" stop-color="#f3c543" stop-opacity="0"/></radialGradient>`;
    return book(id, bg, `<defs>${defs}</defs>${out.join('')}`, true);
  },

  // blueprint: one-colour line drawing on a grid, dimension marks, title box with corner points
  blueprint(id, c) {
    const bg = '#2b4597', line = '#c8d5ff', paper = '#f2f5ff', r = rng(hash(id) ^ 7), n = noise2(r), out = [];
    for (let x = 0; x <= W; x += 40) out.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="${line}" stroke-opacity=".09"/>`);
    for (let y = 0; y <= H; y += 40) out.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="${line}" stroke-opacity=".09"/>`);
    out.push(`<text x="40" y="104" font-family="${SERIF}" font-size="84" fill="${paper}">${esc(c.title)}</text>`);
    out.push(`<text x="42" y="152" font-family="${SERIF}" font-style="italic" font-size="38" fill="${line}">${esc(c.subtitle)}</text>`);
    const cx = W * 0.54, pw = 190, ph = 95;
    for (let l = 3; l >= 0; l--) {
      const cy = 300 + l * 112;
      out.push(`<polygon points="${f(cx)},${f(cy - ph)} ${f(cx + pw)},${f(cy)} ${f(cx)},${f(cy + ph)} ${f(cx - pw)},${f(cy)}" fill="${bg}" stroke="${line}" stroke-width="2.4"/>`);
      for (let i = 0; i < 800; i++) {
        const u = r() * 2 - 1, v = r() * 2 - 1;
        if (Math.abs(u) + Math.abs(v) > 0.88 || n(u * 2.2 + l * 5, v * 2.2) < 0.55) continue;
        out.push(`<circle cx="${f(cx + ((u - v) * pw) / 2)}" cy="${f(cy + ((u + v) * ph) / 2)}" r="1.8" fill="${line}"/>`);
      }
      out.push(`<line x1="${cx - pw - 34}" y1="${cy}" x2="${cx - pw - 8}" y2="${cy}" stroke="${line}" stroke-width="1.6"/><text x="${cx - pw - 40}" y="${cy + 6}" font-family="${SANS}" font-size="17" text-anchor="end" fill="${line}">L${l}</text>`);
    }
    const top = 300 - ph, bottom = 300 + 3 * 112 + ph, dx = cx + pw + 26;
    out.push(`<line x1="${dx}" y1="${top}" x2="${dx}" y2="${bottom}" stroke="${line}" stroke-width="1.6"/><path d="M${dx - 6},${top + 8} l6,-8 l6,8 M${dx - 6},${bottom - 8} l6,8 l6,-8" fill="none" stroke="${line}" stroke-width="1.6"/>`);
    out.push(`<circle cx="${cx}" cy="300" r="28" fill="none" stroke="${line}" stroke-width="1.6"/><line x1="${cx - 40}" y1="300" x2="${cx + 40}" y2="300" stroke="${line}"/><line x1="${cx}" y1="260" x2="${cx}" y2="340" stroke="${line}"/>`);
    if (c.label) {
      const bx = 40, by = 742, bht = 70, bwid = Math.min(W - 80, 46 + c.label.length * 19);
      out.push(`<rect x="${bx}" y="${by}" width="${bwid}" height="${bht}" fill="${bg}" stroke="${line}" stroke-width="2"/>`);
      [[bx, by], [bx + bwid, by], [bx, by + bht], [bx + bwid, by + bht]].forEach(([x, y]) => out.push(`<rect x="${x - 5}" y="${y - 5}" width="10" height="10" fill="${line}"/>`));
      out.push(`<text x="${bx + 22}" y="${by + 48}" font-family="${SERIF}" font-size="40" fill="${paper}">${esc(c.label)}</text>`);
    }
    out.push(byline(c.byline, line));
    return book(id, bg, out.join(''), true);
  },
};

// ---------- BibTeX -> cover config ----------
const clean = (s) => String(s ?? '').replace(/[{}]/g, '').trim();
function defaultByline(tags) {
  // "Li, Jiaming^{1,2*}" -> "J. Li"
  const authors = String(tags.author || '').split(/\s+and\s+/).map((a) => {
    const [last, first = ''] = a.replace(/\^(\{[^}]*\}|\S)/g, '').split(',').map(clean);
    return first ? `${first[0]}. ${last}` : last;
  });
  const me = authors.find((a) => a.endsWith(' Zhu'));
  const shown = [...new Set([...authors.slice(0, 2), ...(me ? [me] : [])])];
  const venue = clean(tags.booktitle).replace(/\s+main$/i, '') || 'arXiv';
  const year = clean(tags.year) || (venue.match(/\d{4}/) || [''])[0];
  return `${shown.join(' · ')}${authors.length > shown.length ? ' et al.' : ''} · ${venue.includes(year) ? venue : `${venue} ${year}`}`.trim();
}

const entries = bibtexParse.toJSON(fs.readFileSync(BIB, 'utf-8'));
for (const entry of entries) {
  const tags = Object.fromEntries(Object.entries(entry.entryTags).map(([k, v]) => [k.toLowerCase(), v]));
  const style = clean(tags.cover);
  if (!style) continue;
  if (!STYLES[style]) { console.warn(`[paper-covers] ${entry.citationKey}: unknown cover style "${style}"`); continue; }
  const cfg = {
    title: clean(tags.cover_title) || clean(tags.title).split(':')[0],
    subtitle: clean(tags.cover_subtitle),
    label: clean(tags.cover_label),
    byline: clean(tags.cover_byline) || defaultByline(tags),
  };
  const dir = path.join(OUT, entry.citationKey);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'cover.svg'), STYLES[style](entry.citationKey, cfg));
  console.log(`[paper-covers] ${entry.citationKey} -> ${style}`);
}
