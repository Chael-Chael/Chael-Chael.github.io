'use client';

/*
 * Interactive figures for blog posts. A post places one with a raw HTML block in its Markdown:
 *
 *   <viz-figure data-src="/data/blog/<slug>/<figure>.json">
 *   </viz-figure>
 *
 * (open and close tag on separate lines, blank line before and after, so Markdown keeps it a block).
 * The JSON spec picks a chart type (bars | line | sharpen | bins) and holds every label as {en, zh}.
 * Each figure gets: title + one-line finding, a Table/Chart toggle, Replay, hover/focus tooltips,
 * an entrance animation when it scrolls into view (skipped under reduced motion), a source row and
 * a numbered caption.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import s from './Viz.module.css';

/* ------------------------------------------------------------ language */

type L10n = string | { en: string; zh?: string };
type T = (v?: L10n) => string;

/** The post's current language; ResearchArticlePage provides it. */
export const VizLang = createContext<string>('en');

function useT(): T {
  const lang = useContext(VizLang);
  return useCallback(
    (v?: L10n) => (v == null ? '' : typeof v === 'string' ? v : lang === 'zh' && v.zh != null ? v.zh : v.en),
    [lang],
  );
}

/* ------------------------------------------------------------ specs */

const COLORS: Record<string, string> = {
  c1: 'var(--viz-c1)',
  c2: 'var(--viz-c2)',
  c3: 'var(--viz-c3)',
  c4: 'var(--viz-c4)',
  c5: 'var(--viz-c5)',
  ref: 'var(--viz-ref)',
  bad: 'var(--viz-bad)',
  ink: 'var(--viz-ink)',
  soft: 'var(--viz-soft)',
};
const col = (c?: string) => (c && COLORS[c]) || c || COLORS.c1;

interface LegendItem { label: L10n; color: string; line?: boolean; dash?: boolean }

interface BaseSpec {
  num?: number;
  title: L10n;
  dek?: L10n;
  caption?: L10n;
  source?: L10n;
  legend?: LegendItem[];
}

interface BarsSpec extends BaseSpec {
  type: 'bars';
  metric: L10n;
  rowHeader?: L10n;
  unit?: string;
  digits?: number;
  signed?: boolean;
  max: number;
  ticks: number[];
  rows: { label: L10n; sub?: L10n; v: number; color?: string; note?: L10n }[];
}

interface Axis { label: L10n; min: number; max: number; ticks: number[]; log?: boolean }
interface LineSpec extends BaseSpec {
  type: 'line';
  x: Axis;
  y: Axis;
  digits?: number;
  series: { label: L10n; color: string; dash?: boolean; pts: [number, number][] }[];
}

interface SharpenSpec extends BaseSpec {
  type: 'sharpen';
  candidates: L10n[];
  panels: { label: L10n; correct: number; before: number[]; after: number[] }[];
}

interface BinsSpec extends BaseSpec {
  type: 'bins';
  n: number;
  rows: { label: L10n; k: number; color: string; def: L10n }[];
}

/** A figure whose runs have not finished: axes, categories and legend only, no marks. */
interface PlannedSpec extends BaseSpec {
  type: 'planned';
  kind: 'bar' | 'stack' | 'line' | 'scatter';
  panels?: L10n[];
  cats?: L10n[];
  series: { label: L10n; color: string }[];
  x?: L10n;
  y: L10n;
  diverge?: boolean;
}

type Spec = BarsSpec | LineSpec | SharpenSpec | BinsSpec | PlannedSpec;

/* ------------------------------------------------------------ tooltip */

interface TipRow { color?: string; label: string; v?: string }
interface TipData { title: string; rows: TipRow[] }
/** Show a tooltip at a pointer position, or next to an element (keyboard focus); null hides it. */
type ShowTip = (d: TipData | null, at?: { x: number; y: number } | Element) => void;

interface ChartProps<S> { spec: S; t: T; tip: ShowTip; play: boolean }

const delay = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties;

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/* ------------------------------------------------------------ bars */

function fmtBar(spec: BarsSpec, v: number) {
  return `${spec.signed && v > 0 ? '+' : ''}${v.toFixed(spec.digits ?? 1)}${spec.unit ?? ''}`;
}

function Bars({ spec, t, tip }: ChartProps<BarsSpec>) {
  const W = 640, padL = 250, padR = 64, rowH = 46, padT = 8, padB = 44;
  const H = padT + spec.rows.length * rowH + padB, pw = W - padL - padR;
  const x = (v: number) => padL + (Math.max(0, v) / spec.max) * pw;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`${s.svg} ${s.bars}`} role="img" aria-label={t(spec.title)}>
      {spec.ticks.map((tk) => (
        <g key={tk}>
          <line x1={x(tk)} x2={x(tk)} y1={padT - 4} y2={H - padB} className={s.grid} />
          <text x={x(tk)} y={H - padB + 16} textAnchor="middle" className={s.tk}>{tk}</text>
        </g>
      ))}
      <line x1={padL} x2={padL} y1={padT - 4} y2={H - padB} className={s.axis} />
      <text x={padL + pw / 2} y={H - 6} textAnchor="middle" className={s.ax}>{t(spec.metric)}</text>
      {spec.rows.map((r, i) => {
        const y = padT + i * rowH, bh = 18, by = y + (rowH - bh) / 2, w = Math.max(3, x(r.v) - padL);
        const c = col(r.color), label = t(r.label);
        const data: TipData = {
          title: label,
          rows: [
            ...(r.sub ? [{ label: t(r.sub) }] : []),
            { color: c, label: t(spec.metric), v: fmtBar(spec, r.v) },
            ...(r.note ? [{ label: t(r.note) }] : []),
          ],
        };
        return (
          <g
            key={i}
            tabIndex={0}
            className={s.row}
            onPointerMove={(e) => tip(data, { x: e.clientX, y: e.clientY })}
            onPointerLeave={() => tip(null)}
            onFocus={(e) => tip(data, e.currentTarget)}
            onBlur={() => tip(null)}
          >
            <rect x={0} y={y} width={W} height={rowH} fill="transparent" />
            <text x={padL - 12} y={r.sub ? y + rowH / 2 - 3 : y + rowH / 2 + 4} textAnchor="end" className={s.lbl}>{label}</text>
            {r.sub && <text x={padL - 12} y={y + rowH / 2 + 13} textAnchor="end" className={s.sub}>{t(r.sub)}</text>}
            <rect x={padL} y={by} width={w} height={bh} rx={3} fill={c} className={`${s.bar} ${s.animBar}`} style={delay(i * 70)} />
            <text x={padL + w + 8} y={y + rowH / 2 + 4} className={`${s.vl} ${s.animFade}`} style={delay(i * 70 + 420)}>{fmtBar(spec, r.v)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ line */

function Line({ spec, t, tip }: ChartProps<LineSpec>) {
  const W = 720, H = 340, mL = 54, mR = 24, mT = 14, mB = 50, pw = W - mL - mR, ph = H - mT - mB;
  const sx = (v: number) => (spec.x.log ? Math.log(v) : v);
  const X = (v: number) => mL + ((sx(v) - sx(spec.x.min)) / (sx(spec.x.max) - sx(spec.x.min))) * pw;
  const Y = (v: number) => mT + ((spec.y.max - v) / (spec.y.max - spec.y.min)) * ph;
  const xs = Array.from(new Set(spec.series.flatMap((sr) => sr.pts.map((p) => p[0])))).sort((a, b) => a - b);
  const fmt = (v: number) => v.toFixed(spec.digits ?? 2);
  const [cur, setCur] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);

  const dataAt = (xv: number): TipData => ({
    title: `${t(spec.x.label)}: ${xv}`,
    rows: spec.series.flatMap((sr) => {
      const p = sr.pts.find((q) => q[0] === xv);
      return p ? [{ color: col(sr.color), label: t(sr.label), v: fmt(p[1]) }] : [];
    }),
  });

  const nearest = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    const vx = ((clientX - r.left) / r.width) * W;
    if (vx < mL - 12 || vx > W - mR + 12) return null;
    return xs.reduce((best, v) => (Math.abs(X(v) - vx) < Math.abs(X(best) - vx) ? v : best), xs[0]);
  };

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const xv = nearest(e.clientX);
    setCur(xv);
    tip(xv == null ? null : dataAt(xv), { x: e.clientX, y: e.clientY });
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const i = cur == null ? (e.key === 'ArrowRight' ? 0 : xs.length - 1) : Math.max(0, Math.min(xs.length - 1, xs.indexOf(cur) + (e.key === 'ArrowRight' ? 1 : -1)));
    const xv = xs[i], r = ref.current!.getBoundingClientRect();
    setCur(xv);
    tip(dataAt(xv), { x: r.left + (X(xv) / W) * r.width, y: r.top + ((mT + 20) / H) * r.height });
  };
  const leave = () => { setCur(null); tip(null); };

  return (
    <svg
      ref={ref}
      viewBox={`0 0 ${W} ${H}`}
      className={s.svg}
      role="img"
      aria-label={t(spec.title)}
      tabIndex={0}
      onPointerMove={onMove}
      onPointerLeave={leave}
      onBlur={leave}
      onKeyDown={onKey}
    >
      {spec.y.ticks.map((v) => (
        <g key={`y${v}`}>
          <line x1={mL} x2={W - mR} y1={Y(v)} y2={Y(v)} className={s.grid} />
          <text x={mL - 8} y={Y(v) + 4} textAnchor="end" className={s.tk}>{v}</text>
        </g>
      ))}
      {spec.x.ticks.map((v) => (
        <text key={`x${v}`} x={X(v)} y={mT + ph + 18} textAnchor="middle" className={s.tk}>{v}</text>
      ))}
      <line x1={mL} x2={W - mR} y1={mT + ph} y2={mT + ph} className={s.axis} />
      <text x={mL + pw / 2} y={H - 8} textAnchor="middle" className={s.ax}>{t(spec.x.label)}</text>
      <text transform={`translate(14 ${mT + ph / 2}) rotate(-90)`} textAnchor="middle" className={s.ax}>{t(spec.y.label)}</text>
      {spec.series.map((sr, i) => {
        const d = sr.pts.map((p, j) => `${j ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
        const last = sr.pts[sr.pts.length - 1];
        return (
          <g key={i}>
            <path
              d={d}
              fill="none"
              stroke={col(sr.color)}
              strokeWidth={2.2}
              strokeLinejoin="round"
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray={sr.dash ? '0.012 0.01' : undefined}
              className={sr.dash ? s.animFade : s.animLine}
              style={delay(i * 150)}
            />
            {last && <circle cx={X(last[0])} cy={Y(last[1])} r={4} fill={col(sr.color)} className={s.animPop} style={delay(i * 150 + 1000)} />}
          </g>
        );
      })}
      {cur != null && (
        <g pointerEvents="none">
          <line x1={X(cur)} x2={X(cur)} y1={mT} y2={mT + ph} className={s.cross} />
          {spec.series.map((sr, i) => {
            const p = sr.pts.find((q) => q[0] === cur);
            return p ? <circle key={i} cx={X(p[0])} cy={Y(p[1])} r={4.5} fill={col(sr.color)} className={s.hoverDot} /> : null;
          })}
        </g>
      )}
    </svg>
  );
}

/* ------------------------------------------------------------ sharpening schematic */

function Sharpen({ spec, t, tip, play }: ChartProps<SharpenSpec>) {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    if (!play) { setAfter(false); return; }
    if (reducedMotion()) { setAfter(true); return; }
    const id = window.setTimeout(() => setAfter(true), 650);
    return () => window.clearTimeout(id);
  }, [play]);

  const W = 700, H = 286, base = 214, K = 200, bw = 38, gap = 22, panelW = 330;
  const stage = after ? t({ en: 'After sharpening', zh: '锐化后' }) : t({ en: 'Before sharpening', zh: '锐化前' });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      {spec.panels.map((p, pi) => {
        const x0 = 10 + pi * (panelW + 30);
        const vals = after ? p.after : p.before;
        const acc = Math.round(vals[p.correct] * 100);
        const rightMode = p.correct === 0;
        return (
          <g key={pi}>
            <text x={x0} y={22} className={s.pn}>{t(p.label)}</text>
            <text x={x0 + panelW} y={22} textAnchor="end" className={s.stage}>{stage}</text>
            <line x1={x0} x2={x0 + panelW} y1={base} y2={base} className={s.axis} />
            {vals.map((v, i) => {
              const bx = x0 + 22 + i * (bw + gap), ok = i === p.correct;
              const data: TipData = {
                title: `${t(spec.candidates[i])}${ok ? t({ en: ' (correct)', zh: '（正确答案）' }) : ''}`,
                rows: [
                  { label: t({ en: 'Before', zh: '锐化前' }), v: `${Math.round(p.before[i] * 100)}%` },
                  { color: ok ? 'var(--viz-c1)' : 'var(--viz-soft-ink)', label: t({ en: 'After', zh: '锐化后' }), v: `${Math.round(p.after[i] * 100)}%` },
                ],
              };
              return (
                <g
                  key={i}
                  tabIndex={0}
                  className={s.row}
                  onPointerMove={(e) => tip(data, { x: e.clientX, y: e.clientY })}
                  onPointerLeave={() => tip(null)}
                  onFocus={(e) => tip(data, e.currentTarget)}
                  onBlur={() => tip(null)}
                >
                  <rect x={bx - gap / 2} y={34} width={bw + gap} height={base - 34} fill="transparent" />
                  <rect
                    x={bx}
                    y={base - K}
                    width={bw}
                    height={K}
                    rx={4}
                    className={`${s.morph} ${ok ? s.correct : s.wrong}`}
                    style={{ transform: `scaleY(${v})` }}
                  />
                  <text x={bx + bw / 2} y={base + 18} textAnchor="middle" className={ok ? s.lblOk : s.tk}>
                    {t(spec.candidates[i])}{ok ? ' ✓' : ''}
                  </text>
                </g>
              );
            })}
            <text x={x0 + panelW / 2} y={base + 50} textAnchor="middle" className={`${s.big} ${after ? (rightMode ? s.good : s.badText) : ''}`}>
              {t({ en: 'pass@1 ', zh: '单次准确率 ' })}{acc}%
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ four bins */

function Bins({ spec, t, tip }: ChartProps<BinsSpec>) {
  const rowH = 48, W = 700, H = spec.rows.length * rowH + 8, step = 24;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      {spec.rows.map((r, ri) => {
        const y = 4 + ri * rowH + rowH / 2;
        const data: TipData = {
          title: t(r.label),
          rows: [{ label: t(r.def) }, { color: 'var(--viz-c1)', label: t({ en: 'correct samples', zh: '答对的采样' }), v: `${r.k}/${spec.n}` }],
        };
        return (
          <g
            key={ri}
            tabIndex={0}
            className={s.row}
            onPointerMove={(e) => tip(data, { x: e.clientX, y: e.clientY })}
            onPointerLeave={() => tip(null)}
            onFocus={(e) => tip(data, e.currentTarget)}
            onBlur={() => tip(null)}
          >
            <rect x={0} y={y - rowH / 2} width={W} height={rowH} fill="transparent" />
            {Array.from({ length: spec.n }, (_, i) => (
              <circle
                key={i}
                cx={22 + i * step}
                cy={y}
                r={8}
                className={`${s.animPop} ${i < r.k ? s.dotOk : s.dotNo}`}
                style={delay(ri * 140 + i * 22)}
              />
            ))}
            <rect x={22 + spec.n * step + 14} y={y - 15} width={168} height={30} rx={15} fill={col(r.color)} className={s.pill} />
            <text x={22 + spec.n * step + 14 + 84} y={y + 5} textAnchor="middle" className={s.pillText}>{t(r.label)}</text>
            <text x={W - 6} y={y + 5} textAnchor="end" className={s.tk}>{r.k}/{spec.n}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ planned placeholder */

function Planned({ spec, t }: ChartProps<PlannedSpec>) {
  const panels = spec.panels?.length ? spec.panels : [null];
  const W = 720, H = 250, gap = 24, pw = (W - gap * (panels.length - 1)) / panels.length;
  const categorical = spec.kind === 'bar' || spec.kind === 'stack';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={`${t(spec.title)} (${t({ en: 'planned', zh: '计划中' })})`}>
      {panels.map((title, pi) => {
        const x0 = pi * (pw + gap), mT = title ? 26 : 10, mB = categorical ? 44 : 40, mL = 46;
        const X = x0 + mL, w = pw - mL - 6, ph = H - mT - mB;
        const base = spec.diverge ? mT + ph * 0.6 : mT + ph;
        const n = spec.cats?.length ?? 0;
        return (
          <g key={pi}>
            {title && <text x={X} y={15} className={s.pn}>{t(title)}</text>}
            {[0, 1, 2, 3, 4].map((i) => <line key={i} x1={X} x2={X + w} y1={mT + (ph * i) / 4} y2={mT + (ph * i) / 4} className={s.grid} />)}
            <line x1={X} x2={X} y1={mT} y2={mT + ph} className={s.axis} />
            <line x1={X} x2={X + w} y1={base} y2={base} className={s.axis} />
            {categorical && spec.cats?.map((c, i) => (
              <text key={i} x={X + (w / n) * (i + 0.5)} y={mT + ph + 16} textAnchor="middle" className={s.tk}>{t(c)}</text>
            ))}
            {!categorical && spec.x && <text x={X + w / 2} y={H - 10} textAnchor="middle" className={s.ax}>{t(spec.x)}</text>}
            {pi === 0 && <text transform={`translate(12 ${mT + ph / 2}) rotate(-90)`} textAnchor="middle" className={s.ax}>{t(spec.y)}</text>}
            <text x={X + w / 2} y={mT + ph / 2 + 6} textAnchor="middle" className={s.planned}>{t({ en: 'PLANNED', zh: '计划中' })}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ table view */

function tableOf(spec: Spec, t: T): { head: string[]; rows: string[][] } {
  switch (spec.type) {
    case 'planned':
      return { head: [], rows: [] };
    case 'bars':
      return {
        head: [t(spec.rowHeader ?? { en: 'Setting', zh: '设置' }), t(spec.metric)],
        rows: spec.rows.map((r) => [r.sub ? `${t(r.label)} · ${t(r.sub)}` : t(r.label), fmtBar(spec, r.v)]),
      };
    case 'line': {
      const xs = Array.from(new Set(spec.series.flatMap((sr) => sr.pts.map((p) => p[0])))).sort((a, b) => a - b);
      return {
        head: [t(spec.x.label), ...spec.series.map((sr) => t(sr.label))],
        rows: xs.map((xv) => [String(xv), ...spec.series.map((sr) => {
          const p = sr.pts.find((q) => q[0] === xv);
          return p ? p[1].toFixed(spec.digits ?? 2) : '–';
        })]),
      };
    }
    case 'sharpen':
      return {
        head: [t({ en: 'Case', zh: '情形' }), t({ en: 'Answer', zh: '候选答案' }), t({ en: 'Before', zh: '锐化前' }), t({ en: 'After', zh: '锐化后' })],
        rows: spec.panels.flatMap((p) => p.before.map((b, i) => [
          t(p.label),
          `${t(spec.candidates[i])}${i === p.correct ? ' ✓' : ''}`,
          `${Math.round(b * 100)}%`,
          `${Math.round(p.after[i] * 100)}%`,
        ])),
      };
    case 'bins':
      return {
        head: [t({ en: 'Bin', zh: '类别' }), t({ en: 'Definition', zh: '定义' }), t({ en: 'Correct (example)', zh: '答对次数（示例）' })],
        rows: spec.rows.map((r) => [t(r.label), t(r.def), `${r.k}/${spec.n}`]),
      };
  }
}

/* ------------------------------------------------------------ figure chrome */

export function VizFigure({ src }: { src?: string }) {
  const t = useT();
  const [spec, setSpec] = useState<Spec | null>(null);
  const [failed, setFailed] = useState(false);
  const [table, setTable] = useState(false);
  const [run, setRun] = useState(0);
  const [inView, setInView] = useState(false);
  const [tipState, setTipState] = useState<(TipData & { x: number; y: number }) | null>(null);
  const figRef = useRef<HTMLElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!src) return;
    let live = true;
    fetch(src)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((j: Spec) => { if (live) setSpec(j); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [src]);

  // play the entrance once, when a third of the figure is on screen
  useEffect(() => {
    const el = figRef.current;
    if (!el || !spec) return;
    if (!('IntersectionObserver' in window)) { setInView(true); return; }
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { setInView(true); io.disconnect(); }
    }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, [spec]);

  const tip: ShowTip = useCallback((d, at) => {
    const fig = figRef.current;
    if (!d || !fig || !at) { setTipState(null); return; }
    const r = fig.getBoundingClientRect();
    const p = at instanceof Element ? (() => { const b = at.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top }; })() : at;
    setTipState({ ...d, x: p.x - r.left, y: p.y - r.top });
  }, []);

  // keep the tooltip inside the figure: flip to the left / above when it would overflow
  useLayoutEffect(() => {
    const fig = figRef.current, el = tipRef.current;
    if (!fig || !el || !tipState) return;
    const fw = fig.clientWidth, fh = fig.clientHeight, w = el.offsetWidth, h = el.offsetHeight;
    let left = tipState.x + 14, top = tipState.y + 14;
    if (left + w > fw - 4) left = Math.max(4, tipState.x - w - 14);
    if (top + h > fh - 4) top = Math.max(4, tipState.y - h - 14);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  }, [tipState]);

  const replay = () => {
    setTipState(null);
    setInView(false);
    setRun((k) => k + 1);
    requestAnimationFrame(() => requestAnimationFrame(() => setInView(true)));
  };

  if (failed) return <figure className={s.viz}><p className={s.err}>Figure data failed to load: {src}</p></figure>;
  if (!spec) return <figure ref={figRef} className={s.viz} aria-busy="true"><div className={s.skeleton} /></figure>;

  const props = { t, tip, play: inView };
  const chart = spec.type === 'bars' ? <Bars spec={spec} {...props} />
    : spec.type === 'line' ? <Line spec={spec} {...props} />
    : spec.type === 'sharpen' ? <Sharpen spec={spec} {...props} />
    : spec.type === 'planned' ? <Planned spec={spec} {...props} />
    : <Bins spec={spec} {...props} />;
  const planned = spec.type === 'planned';
  const legend: LegendItem[] = spec.legend ?? (spec.type === 'line' && spec.series.length > 1
    ? spec.series.map((sr) => ({ label: sr.label, color: sr.color, line: true, dash: sr.dash }))
    : spec.type === 'planned'
      ? spec.series.map((sr) => ({ label: sr.label, color: sr.color, line: spec.kind === 'line' }))
      : []);
  const tbl = table ? tableOf(spec, t) : null;
  const label = spec.num != null ? t({ en: `Figure ${spec.num}.`, zh: `图 ${spec.num}.` }) : '';

  return (
    <figure ref={figRef} className={`${s.viz} ${inView ? s.in : ''}`}>
      <div className={s.vh}>
        <div>
          <h4 className={s.title}>{t(spec.title)}</h4>
          {spec.dek && <p className={s.dek}>{t(spec.dek)}</p>}
        </div>
        <div className={s.btns}>
          {planned && <span className={s.status}>{t({ en: 'Planned', zh: '计划中' })}</span>}
          {!planned && !table && (
            <button type="button" className={s.btn} onClick={replay} aria-label={t({ en: 'Replay animation', zh: '重播动画' })}>
              {t({ en: 'Replay', zh: '重播' })}
            </button>
          )}
          {!planned && <button type="button" className={s.btn} aria-pressed={table} onClick={() => { setTable((v) => !v); setTipState(null); }}>
            {table ? t({ en: 'Chart', zh: '图表' }) : t({ en: 'Table', zh: '表格' })}
          </button>}
        </div>
      </div>
      {!table && legend.length > 0 && (
        <div className={s.legend} role="list">
          {legend.map((L, i) => (
            <span key={i} className={s.li} role="listitem">
              <span className={L.line ? (L.dash ? s.keyDash : s.keyLine) : s.keyBox} style={{ '--c': col(L.color) } as CSSProperties} />
              {t(L.label)}
            </span>
          ))}
        </div>
      )}
      <div key={run} className={s.body}>
        {tbl ? (
          <table className={s.table}>
            <thead><tr>{tbl.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
            <tbody>{tbl.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
          </table>
        ) : chart}
      </div>
      {tipState && (
        <div ref={tipRef} className={s.tip} role="status">
          <div className={s.th}>{tipState.title}</div>
          {tipState.rows.map((r, i) => (
            <div key={i} className={s.tr}>
              {r.color && <i style={{ borderColor: r.color }} />}
              {r.v && <b>{r.v}</b>}
              <span>{r.label}</span>
            </div>
          ))}
        </div>
      )}
      <div className={s.src}>
        <b><img src="/avatar.png" alt="" />Chenyu Zhu</b>
        {spec.source && <span>{t(spec.source)}</span>}
      </div>
      {(label || spec.caption) && (
        <figcaption className={s.cap}>{label && <b>{label}</b>} {t(spec.caption)}</figcaption>
      )}
    </figure>
  );
}
