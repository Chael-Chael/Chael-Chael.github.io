'use client';

/*
 * Interactive figures for blog posts. A post places one with a raw HTML block in its Markdown:
 *
 *   <viz-figure data-src="/data/blog/<slug>/<figure>.json">
 *   </viz-figure>
 *
 * (open and close tag on separate lines, blank line before and after, so Markdown keeps it a block).
 * The JSON spec picks a chart type (bars | line | sharpen | bins) and holds every label as {en, zh}.
 * Play once on first view. Pause offscreen and restart only on explicit replay.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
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

/** Our method is labelled PCE in the charts and set off wherever a chart prints it. */
const ours = (label: string) => (label === 'PCE' ? s.bestTxt : '');
/** Orange belongs to PCE: in stacked bars its row takes the orange steps where the others take the blue ones. */
const OURS_TONE: Record<string, string> = { c1: 'c2', c3: 'c4' };
const rowTone = (label: string, color: string) => (label === 'PCE' ? OURS_TONE[color] ?? color : color);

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

interface LegendItem { label: L10n; color: string; /** second colour of a split swatch */ alt?: string; line?: boolean; dash?: boolean; dot?: 'filled' | 'hollow' | 'progress' }

interface BaseSpec {
  num?: number | string;
  title: L10n;
  dek?: L10n;
  caption?: L10n;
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
  rows: { label: L10n; sub?: L10n; v: number; color?: string; note?: L10n; best?: boolean }[];
}

interface Axis { label: L10n; min: number; max: number; ticks: number[]; log?: boolean }
interface LineSpec extends BaseSpec {
  type: 'line';
  x: Axis;
  y: Axis;
  digits?: number;
  series: { label: L10n; color: string; dash?: boolean; best?: boolean; pts: [number, number][] }[];
  /** At the right end, mark how much lower the best series is than each other one. */
  endDrop?: boolean;
}

interface SharpenSpec extends BaseSpec {
  type: 'sharpen';
  candidates: L10n[];
  panels: { label: L10n; correct: number; before: number[]; after: number[] }[];
}

interface BinsSpec extends BaseSpec {
  type: 'bins';
  n: number;
  rows: { label: L10n; sub?: L10n; k: number; color?: string; def: L10n; group?: L10n }[];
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

/** Horizontal stacked bars; rows may open a titled group. Segment counts print inside wide-enough segments. */
interface StackSpec extends BaseSpec {
  type: 'stack';
  metric: L10n;
  rowHeader?: L10n;
  max: number;
  ticks: number[];
  digits?: number;
  segs: { label: L10n; color: string }[];
  rows: { label: L10n; sub?: L10n; group?: L10n; v: number[]; note?: L10n; best?: boolean }[];
  /** For a 100% stack, segment labels retain the observed counts. */
  normalize?: boolean;
  /** Show the final rows of this breakdown in the overview with their own scale. */
  summary?: { title: L10n; metric: L10n; lastRows: number };
  /** Compact rows for long stacks. */
  dense?: boolean;
}

/** Cell matrix: rows x grouped columns, one hue, opacity by value; 0 is an empty cell. */
interface HeatSpec extends BaseSpec {
  type: 'heat';
  max: number;
  unit?: string;
  value: L10n;
  rows: { label: L10n; sub?: L10n; tag?: L10n }[];
  groups: { label: L10n; cols: L10n[] }[];
  values: number[][];
}

/** Cost against quality, one panel per group; the points no other point beats on both are joined as a staircase. */
interface ParetoSpec extends BaseSpec {
  type: 'pareto';
  spatialCaption?: L10n;
  rateAxis?: 'y' | 'ring';
  adoptionTitle?: L10n;
  x: { label: L10n; unit?: string; digits?: number };
  y: { label: L10n; min: number; max: number; ticks: number[]; unit?: string };
  panels: {
    label: L10n; min: number; max: number; ticks: number[];
    y?: { min: number; max: number; ticks: number[] };
    /** Draws the curve of equal missAdjusted, x · (1 − y/100) = iso. */
    iso?: number;
    pts: { name: L10n; x: number; y: number; adoption?: { adopted: number; flagged: number; total: number }; pass?: number; compare?: 'from' | 'to'; place?: 'above' | 'below' | 'left' | 'right' | 'belowRight' }[];
  }[];
  /** Points whose pass rate is below gate.min are greyed out and left out of the frontier. */
  gate?: { min: number; label: L10n };
}

/** Scatter; a series may draw an arrow between two of its points (before -> after). */
interface ScatterSpec extends BaseSpec {
  type: 'scatter';
  x: Axis;
  y: Axis;
  xUnit?: string;
  yUnit?: string;
  series: { label: L10n; color: string; arrow?: [number, number]; pts: { name: L10n; x: number; y: number; hl?: boolean }[] }[];
  /** Free annotations in data coordinates. */
  notes?: { x: number; y: number; text: L10n; anchor?: 'start' | 'middle' | 'end' }[];
}

/** Swimlane sequence: actors as lanes, steps top to bottom; `push` is the highlighted delivery, `miss` the path that did not happen. */
interface SeqSpec extends BaseSpec {
  type: 'seq';
  lanes: L10n[];
  steps: { from: number; to?: number; label: L10n; sub?: L10n; kind?: 'msg' | 'push' | 'note' | 'miss' | 'done' | 'reply' | 'self' }[];
  /** Number the steps (sequence-diagram autonumber). */
  numbered?: boolean;
  /** Row height; default 58. */
  stepH?: number;
}

/** Hand-placed diagram: groups, nodes and routed edges, in a w x h coordinate box. Labels split on \n. */
type Side = 'top' | 'bottom' | 'left' | 'right';
interface GBox { x: number; y: number; w: number; h: number }
interface GGroup extends GBox { id?: string; label: L10n; sub?: L10n; tone?: string }
interface GNode extends GBox {
  id: string;
  label: L10n;
  sub?: L10n;
  /** window: a context window, label above; fill = how full, seed = starts from a summary. */
  shape?: 'box' | 'store' | 'diamond' | 'state' | 'start' | 'window';
  fill?: number;
  seed?: boolean;
  tone?: string;
  tip?: L10n;
  step?: number;
  dashed?: boolean;
  /** A glyph drawn above the label. */
  icon?: IconName;
}
interface GEdge {
  from: string;
  to: string;
  label?: L10n;
  style?: 'solid' | 'dashed' | 'flow' | 'thick' | 'bad';
  tone?: string;
  arrow?: boolean;
  via?: [number, number][];
  fromSide?: Side;
  toSide?: Side;
  /** Exact attachment points, for wide boxes fed by several edges. */
  fromPt?: [number, number];
  toPt?: [number, number];
  at?: [number, number];
  step?: number;
}
interface GraphSpec extends BaseSpec {
  type: 'graph';
  w: number;
  h: number;
  groups?: GGroup[];
  nodes: GNode[];
  edges: GEdge[];
  /** Node / group ids to keep at full strength; everything else fades (one part of a larger architecture). */
  focus?: string[];
  /** Free text: axis titles and small annotations. */
  notes?: { x: number; y: number; text: L10n; anchor?: 'start' | 'middle' | 'end'; rotate?: boolean; strong?: boolean }[];
}

/** Context strips: each row is one context window drawn left to right as segments (Manus-style layered context). */
interface StripSeg { label: L10n; w: number; tone?: string; kind?: 'base' | 'pointer' | 'event' | 'void'; tip?: L10n }
interface StripsSpec extends BaseSpec {
  type: 'strips';
  rows: { label: L10n; sub?: L10n; segs: StripSeg[]; brackets?: { from: number; to: number; label: L10n; tone?: string }[] }[];
  /** A store under one row, reached by a dashed arrow from one of its segments (the pointer to the original). */
  link?: { row: number; seg: number; label: L10n; target: L10n; targetSub?: L10n };
  /** Common width scale; default the longest row. */
  scale?: number;
}

/** Chat windows side by side; bubbles pop in one at a time, time running downward across all windows. */
interface ChatBubble { win: number; kind?: 'user' | 'agent' | 'read' | 'stale' | 'push' | 'done'; text: L10n; tag?: L10n }
interface ChatSpec extends BaseSpec {
  type: 'chat';
  windows: { name: L10n; role?: L10n; tone?: string }[];
  /** A bubble, or a divider across every window (win -1). */
  steps: ChatBubble[];
}

/** Vertical milestones: date, title, note. */
interface TimelineSpec extends BaseSpec {
  type: 'timeline';
  items: { date: L10n; title: L10n; note?: L10n; tone?: string }[];
}

/** Before -> after per row on one axis (a hollow dot, an arrow, a filled dot); an optional side panel draws one signed bar per row. */
interface DumbbellSpec extends BaseSpec {
  type: 'dumbbell';
  axis: Axis;
  unit?: string;
  digits?: number;
  /** Legend names and colours of the two ends; default gray -> orange. */
  ends: [{ label: L10n; color?: string }, { label: L10n; color?: string }];
  rows: { label: L10n; sub?: L10n; group?: L10n; a: number; b: number; best?: boolean }[];
  side?: { label: L10n; unit?: string; digits?: number; min: number; max: number; ticks: number[]; v: (number | null)[]; best?: number };
}

/** Predicted ranges as bands, measured values as dots: rows x columns of 0-100 scales. */
interface RangesSpec extends BaseSpec {
  type: 'ranges';
  cols: L10n[];
  rows: { label: L10n; sub?: L10n }[];
  bands: ([number, number] | null)[][];
  dots?: (number | null)[][];
  unit?: string;
  /** Names for the band and the dot in the legend. */
  names: [L10n, L10n?];
}

/** Real material, line by line: side-by-side panels whose lines appear at numbered steps. */
interface CardLine { text: L10n; kind?: 'add' | 'push' | 'good' | 'hl' | 'del' | 'muted' | 'bad'; at?: number; /** struck through from this step on */ until?: number }
interface CardSpec extends BaseSpec {
  type: 'card';
  panels: { title: L10n; sub?: L10n; tone?: string; lines: CardLine[] }[];
  /** What happens at step 1, 2, ...; lines with the same `at` appear together and carry that number. */
  steps?: L10n[];
  /** Step through by hand: a slider and clickable steps replace the one-shot entrance. */
  scrub?: boolean;
  /** States shown as a row of chips; `state[i]` is the chip lit at step i (0 = before step 1). */
  states?: { label: L10n; tone: string }[];
  state?: number[];
  /** A fill gauge, `v[i]` percent at step i, turning orange at `warn`. */
  meter?: { label: L10n; warn: number; v: number[] };
}

type Spec = CardSpec | DumbbellSpec | RangesSpec | BarsSpec | LineSpec | SharpenSpec | BinsSpec | PlannedSpec | StackSpec | HeatSpec | ScatterSpec | ParetoSpec | SeqSpec | GraphSpec | TimelineSpec | StripsSpec | ChatSpec;

/* ------------------------------------------------------------ tooltip */

interface TipRow { color?: string; label: string; v?: string }
interface TipData { title: string; rows: TipRow[] }
/** Show a tooltip at a pointer position, or next to an element (keyboard focus); null hides it. */
type ShowTip = (d: TipData | null, at?: { x: number; y: number } | Element) => void;

interface ChartProps<S> { spec: S; t: T; tip: ShowTip; play: boolean; replaying: boolean }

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
            <text x={padL - 12} y={r.sub ? y + rowH / 2 - 3 : y + rowH / 2 + 4} textAnchor="end" className={`${s.lbl} ${r.best ? s.bestTxt : ours(label)}`}>{label}</text>
            {r.sub && <text x={padL - 12} y={y + rowH / 2 + 13} textAnchor="end" className={s.sub}>{t(r.sub)}</text>}
            <rect x={padL} y={by} width={w} height={bh} rx={3} fill={c} className={`${s.bar} ${s.animBar}`} style={delay(i * 70)} />
            <text x={padL + w + 8} y={y + rowH / 2 + 4} className={`${s.vl} ${r.best ? s.bestTxt : ''} ${s.animFade}`} style={delay(i * 70 + 420)}>{fmtBar(spec, r.v)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ line */

function Line({ spec, t, tip }: ChartProps<LineSpec>) {
  const W = 720, H = 340, mL = 54, mR = spec.endDrop ? 120 : 24, mT = 14, mB = 50, pw = W - mL - mR, ph = H - mT - mB;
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
      {spec.endDrop && (() => {
        const best = spec.series.find((sr) => sr.best)?.pts.at(-1);
        if (!best) return null;
        const others = spec.series.filter((sr) => !sr.best).map((sr) => sr.pts.at(-1)).filter((p): p is [number, number] => !!p && p[0] === best[0] && p[1] > best[1]);
        if (!others.length) return null;
        const x = X(best[0]), yb = Y(best[1]);
        const sorted = [...others].sort((p, q) => p[1] - q[1]);
        const ax = (k: number) => x + 18 + k * 48;
        const head = (cx: number, cy: number, up: boolean) => `M${cx - 4},${cy + (up ? 7 : -7)} L${cx},${cy} L${cx + 4},${cy + (up ? 7 : -7)}`;
        return (
          <g className={s.animFade} style={delay(1300)}>
            <line x1={x} x2={ax(sorted.length - 1) + 4} y1={yb} y2={yb} className={s.cross} />
            {sorted.map((p, k) => {
              const yo = Y(p[1]), cx = ax(k);
              return (
                <g key={k}>
                  <line x1={x} x2={cx + 4} y1={yo} y2={yo} className={s.cross} />
                  <line x1={cx} x2={cx} y1={yo + 1} y2={yb - 1} className={s.dropArrow} />
                  <path d={head(cx, yo + 1, true)} className={s.dropArrow} />
                  <path d={head(cx, yb - 1, false)} className={s.dropArrow} />
                  <text x={cx + 7} y={(yo + yb) / 2 + 4.5} className={`${s.vl} ${s.bestTxt}`}>−{Math.round((1 - best[1] / p[1]) * 100)}%</text>
                </g>
              );
            })}
          </g>
        );
      })()}
      {spec.series.map((sr, i) => {
        const d = sr.pts.map((p, j) => `${j ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ');
        const last = sr.pts[sr.pts.length - 1];
        return (
          <g key={i}>
            <path
              d={d}
              fill="none"
              stroke={col(sr.color)}
              strokeWidth={sr.best ? 3.6 : 2.2}
              strokeLinejoin="round"
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray={sr.dash ? '0.012 0.01' : undefined}
              className={sr.dash ? s.animFade : s.animLine}
              style={delay(i * 150)}
            />
            {last && <circle cx={X(last[0])} cy={Y(last[1])} r={sr.best ? 5.5 : 4} fill={col(sr.color)} className={s.animPop} style={delay(i * 150 + 1000)} />}
            {last && sr.best && <text x={X(last[0]) - 9} y={Y(last[1]) + 18} textAnchor="end" className={`${s.ptLbl} ${s.bestTxt} ${s.animFade}`} style={delay(i * 150 + 1100)}>{fmt(last[1])}</text>}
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

function Sharpen({ spec, t, tip, play, replaying }: ChartProps<SharpenSpec>) {
  const [after, setAfter] = useState(!replaying);
  useEffect(() => {
    if (!play || after) return;
    if (reducedMotion()) { setAfter(true); return; }
    const id = window.setTimeout(() => setAfter(true), 650);
    return () => window.clearTimeout(id);
  }, [play, after]);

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
  const W = 720, rowH = 40, groupH = 32, step = 22, dotX = 214, kX = dotX + spec.n * step + 8, defX = kX + 46;
  let y = 4;
  const laid = spec.rows.map((r, i) => {
    const g = r.group && (i === 0 || t(spec.rows[i - 1].group) !== t(r.group)) ? r.group : undefined;
    if (g) y += groupH;
    const at = y;
    y += rowH;
    return { r, at, g };
  });
  return (
    <svg viewBox={`0 0 ${W} ${y + 6}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      {laid.map(({ r, at, g }, ri) => {
        const cy = at + rowH / 2;
        const data: TipData = { title: [t(r.label), t(r.sub)].filter(Boolean).join(' · '), rows: [{ label: t(r.def) }, { color: 'var(--viz-c1)', label: t({ en: 'passed runs', zh: '通过次数' }), v: `${r.k}/${spec.n}` }] };
        return (
          <g key={ri}>
            {g && <text x={0} y={at - 10} className={s.grp}>{t(g)}</text>}
            <g className={s.row} {...hover(tip, data)}>
              <rect x={0} y={at} width={W} height={rowH} fill="transparent" />
              <line x1={0} x2={W} y1={at + rowH} y2={at + rowH} className={s.grid} />
              <text x={0} y={r.sub ? cy - 2 : cy + 5} className={`${s.lbl} ${ours(t(r.label))}`}>{t(r.label)}</text>
              {r.sub && <text x={0} y={cy + 13} className={`${s.sub} ${ours(t(r.sub))}`}>{t(r.sub)}</text>}
              {Array.from({ length: spec.n }, (_, i) => (
                <circle key={i} cx={dotX + 8 + i * step} cy={cy} r={7} className={`${s.animPop} ${i < r.k ? s.dotOk : s.dotNo}`} style={delay(ri * 120 + i * 30)} />
              ))}
              <text x={kX} y={cy + 5} className={s.vl}>{r.k}/{spec.n}</text>
              <text x={defX} y={cy + 5} className={s.tk}>{t(r.def)}</text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ hover helper */

function hover(tip: ShowTip, data: TipData) {
  return {
    tabIndex: 0,
    onPointerMove: (e: PointerEvent<SVGGElement>) => tip(data, { x: e.clientX, y: e.clientY }),
    onPointerLeave: () => tip(null),
    onFocus: (e: { currentTarget: Element }) => tip(data, e.currentTarget),
    onBlur: () => tip(null),
  };
}

/* ------------------------------------------------------------ stacked bars */

function Stack({ spec, t, tip }: ChartProps<StackSpec>) {
  const W = 720, padL = 250, padR = 140, rowH = spec.dense ? 28 : 40, groupH = 30, padT = 6, padB = 44, bh = spec.dense ? 16 : 20;
  const pw = W - padL - padR;
  const x = (v: number) => padL + (v / spec.max) * pw;
  let y = padT;
  const laid = spec.rows.map((r, i) => {
    const g = r.group && (i === 0 || t(spec.rows[i - 1].group) !== t(r.group)) ? r.group : undefined;
    if (g) y += groupH;
    const at = y;
    y += rowH;
    return { r, at, g };
  });
  const H = y + padB;
  const fmt = (v: number) => v.toFixed(spec.digits ?? 0);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      {spec.ticks.map((tk) => (
        <g key={tk}>
          <line x1={x(tk)} x2={x(tk)} y1={padT} y2={H - padB} className={s.grid} />
          <text x={x(tk)} y={H - padB + 16} textAnchor="middle" className={s.tk}>{tk}</text>
        </g>
      ))}
      <line x1={padL} x2={padL} y1={padT} y2={H - padB} className={s.axis} />
      <text x={padL + pw / 2} y={H - 6} textAnchor="middle" className={s.ax}>{t(spec.metric)}</text>
      {laid.map(({ r, at, g }, i) => {
        let acc = 0;
        const by = at + (rowH - bh) / 2, total = r.v.reduce((a, b) => a + b, 0);
        const data: TipData = {
          title: [t(r.group), t(r.label), t(r.sub)].filter(Boolean).join(' · '),
          rows: [...spec.segs.map((sg, j) => ({ color: col(rowTone(t(r.label), sg.color)), label: t(sg.label), v: fmt(r.v[j] ?? 0) })), ...(r.note ? [{ label: t(r.note) }] : [])],
        };
        return (
          <g key={i}>
            {g && <text x={8} y={at - 9} className={s.grp}>{t(g)}</text>}
            <g className={s.row} {...hover(tip, data)}>
              <rect x={0} y={at} width={W} height={rowH} fill="transparent" />
              <text x={padL - 12} y={r.sub ? at + rowH / 2 - 2 : at + rowH / 2 + 4} textAnchor="end" className={`${s.lbl} ${r.best ? s.bestTxt : ours(t(r.label))}`}>{t(r.label)}</text>
              {r.sub && <text x={padL - 12} y={at + rowH / 2 + 13} textAnchor="end" className={s.sub}>{t(r.sub)}</text>}
              {r.v.map((v, j) => {
                if (!v) return null;
                const scale = spec.normalize && total ? 100 / total : 1;
                const x0 = x(acc * scale), x1 = x((acc + v) * scale);
                acc += v;
                const w = Math.max(2, x1 - x0 - 2), tone = rowTone(t(r.label), spec.segs[j].color);
                return (
                  <g key={j}>
                    <rect x={x0} y={by} width={w} height={bh} rx={3} fill={col(tone)} className={`${s.bar} ${s.animBar}`} style={delay(i * 90 + j * 260)} />
                    {w > Math.max(22, fmt(v).length * 7) && <text x={x0 + w / 2} y={by + bh / 2 + 4} textAnchor="middle" className={`${s.inSeg} ${s.animFade}`} style={{ ...delay(i * 90 + j * 260 + 380), fill: onVar(tone) }}>{fmt(v)}</text>}
                  </g>
                );
              })}
              <text x={x(spec.normalize ? 100 : total) + 10} y={at + rowH / 2 + 4} className={`${s.vl} ${r.best ? s.bestTxt : ''} ${s.animFade}`} style={delay(i * 90 + 600)}>{r.note ? t(r.note) : fmt(total)}</text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ heat matrix */

function Heat({ spec, t, tip }: ChartProps<HeatSpec>) {
  // Ablation names like "PCE (w/o push, verify)" are wider than a group, so their qualifier gets a second line and more room.
  const split = (label: string) => label.match(/^(.*?)\s*(\(.*\))$/)?.slice(1) ?? [label];
  const twoLine = spec.groups.some(g => split(t(g.label)).length > 1);
  const padL = 220, padT = twoLine ? 66 : 54, cell = 21, gap = 12, groupGap = twoLine ? 32 : 14, rowH = 25;
  const cols = spec.groups.flatMap((g, gi) => g.cols.map((c, ci) => ({ g, gi, c, ci })));
  const colX: number[] = [];
  let cx = padL;
  cols.forEach((c, k) => { if (k && c.ci === 0) cx += groupGap; colX.push(cx); cx += cell + gap; });
  const W = cx + 8, H = padT + spec.rows.length * rowH + 10;
  let k0 = 0;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      {spec.groups.map((g, gi) => {
        const first = k0, last = k0 + g.cols.length - 1;
        k0 += g.cols.length;
        const mid = (colX[first] + colX[last] + cell) / 2;
        return (
          <g key={gi}>
            {(([name, qual]) => (
              <text x={mid} y={16} textAnchor="middle" className={`${s.pnSm} ${ours(t(g.label))}`}>
                {name}
                {qual && <tspan x={mid} dy={14} className={s.tkSm}>{qual}</tspan>}
              </text>
            ))(split(t(g.label)))}
            <line x1={colX[first]} x2={colX[last] + cell} y1={twoLine ? 35 : 23} y2={twoLine ? 35 : 23} className={s.axis} />
            {g.cols.map((c, ci) => (
              <text key={ci} x={colX[first + ci] + cell / 2} y={padT - 10} textAnchor="middle" className={s.tkSm}>{t(c)}</text>
            ))}
          </g>
        );
      })}
      {spec.rows.map((r, ri) => {
        const y = padT + ri * rowH;
        const prevTag = ri ? t(spec.rows[ri - 1].tag) : undefined;
        return (
          <g key={ri}>
            {ri > 0 && t(r.tag) !== prevTag && <line x1={8} x2={W - 8} y1={y - 2} y2={y - 2} className={s.sep} />}
            <text x={padL - 12} y={y + cell / 2 + 4} textAnchor="end" className={`${s.lblSm} ${ours(t(r.label))}`}>{t(r.label)}</text>
            {r.tag && t(r.tag) !== prevTag && <text x={8} y={y + cell / 2 + 4} className={s.tagTxt}>{t(r.tag)}</text>}
            {cols.map((c, k) => {
              const v = spec.values[ri]?.[k] ?? 0;
              const data: TipData = {
                title: `${t(r.label)}${r.sub ? ` · ${t(r.sub)}` : ''}`,
                rows: [{ label: `${t(c.g.label)} · ${t(c.c)}` }, { color: 'var(--viz-c1)', label: t(spec.value), v: `${v}${spec.unit ?? ''}` }],
              };
              return (
                <g key={k} className={s.row} {...hover(tip, data)}>
                  <rect
                    x={colX[k]} y={y} width={cell} height={cell} rx={4}
                    className={`${v ? s.cellOn : s.cellOff} ${s.animPop}`}
                    style={{ ...delay(k * 22 + ri * 30), ...(v ? { fillOpacity: 0.18 + (0.82 * v) / spec.max } : {}) } as CSSProperties}
                  />
                  {v < spec.max && v > 0 && <text x={colX[k] + cell / 2} y={y + cell / 2 + 4} textAnchor="middle" className={`${s.cellTxt} ${s.animFade}`} style={delay(k * 22 + ri * 30 + 300)}>{v}</text>}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ scatter with before -> after arrows */

function Scatter({ spec, t, tip }: ChartProps<ScatterSpec>) {
  const W = 720, H = 380, mL = 58, mR = 28, mT = 16, mB = 52, pw = W - mL - mR, ph = H - mT - mB;
  const sx = (v: number) => (spec.x.log ? Math.log(v) : v);
  const X = (v: number) => mL + ((sx(v) - sx(spec.x.min)) / (sx(spec.x.max) - sx(spec.x.min))) * pw;
  const Y = (v: number) => mT + ((spec.y.max - v) / (spec.y.max - spec.y.min)) * ph;
  const id = useId().replace(/:/g, '');

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      <defs>
        {spec.series.map((sr, i) => (
          <marker key={i} id={`${id}a${i}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill={col(sr.color)} />
          </marker>
        ))}
      </defs>
      {spec.y.ticks.map((v) => (
        <g key={`y${v}`}>
          <line x1={mL} x2={W - mR} y1={Y(v)} y2={Y(v)} className={s.grid} />
          <text x={mL - 8} y={Y(v) + 4} textAnchor="end" className={s.tk}>{v}{spec.yUnit ?? ''}</text>
        </g>
      ))}
      {spec.x.ticks.map((v) => (
        <g key={`x${v}`}>
          <line x1={X(v)} x2={X(v)} y1={mT} y2={mT + ph} className={s.grid} />
          <text x={X(v)} y={mT + ph + 18} textAnchor="middle" className={s.tk}>{v}{spec.xUnit ?? ''}</text>
        </g>
      ))}
      <line x1={mL} x2={W - mR} y1={mT + ph} y2={mT + ph} className={s.axis} />
      <text x={mL + pw / 2} y={H - 8} textAnchor="middle" className={s.ax}>{t(spec.x.label)}</text>
      <text transform={`translate(14 ${mT + ph / 2}) rotate(-90)`} textAnchor="middle" className={s.ax}>{t(spec.y.label)}</text>
      {spec.series.map((sr, i) => {
        if (!sr.arrow) return null;
        const a = sr.pts[sr.arrow[0]], b = sr.pts[sr.arrow[1]];
        const x1 = X(a.x), y1 = Y(a.y), x2 = X(b.x), y2 = Y(b.y);
        const bend = 0.18, mx = (x1 + x2) / 2 - (y2 - y1) * bend, my = (y1 + y2) / 2 + (x2 - x1) * bend;
        // start and stop clear of the two dots, so the arrowhead is never hidden under the target
        const cut = (px: number, py: number, d: number) => { const dx = mx - px, dy = my - py, l = Math.hypot(dx, dy) || 1; return [px + (dx / l) * d, py + (dy / l) * d]; };
        const [sx1, sy1] = cut(x1, y1, 10), [sx2, sy2] = cut(x2, y2, 11);
        return (
          <path key={`ar${i}`} d={`M${sx1},${sy1} Q${mx},${my} ${sx2},${sy2}`} fill="none" stroke={col(sr.color)} strokeWidth={2} pathLength={1}
            markerEnd={`url(#${id}a${i})`} className={`${s.animLine} ${s.arrow}`} style={delay(700 + i * 260)} />
        );
      })}
      {spec.notes?.map((n, i) => (
        <text key={`n${i}`} x={X(n.x)} y={Y(n.y)} textAnchor={n.anchor ?? 'start'} className={`${s.ptLbl} ${s.animFade}`} style={delay(1300)}>{t(n.text)}</text>
      ))}
      {spec.series.map((sr, i) => sr.pts.map((p, j) => {
        const data: TipData = {
          title: `${t(sr.label)} · ${t(p.name)}`,
          rows: [{ label: t(spec.x.label), v: `${p.x}${spec.xUnit ?? ''}` }, { color: col(sr.color), label: t(spec.y.label), v: `${p.y}${spec.yUnit ?? ''}` }],
        };
        const px = X(p.x), py = Y(p.y);
        return (
          <g key={`${i}-${j}`} className={s.row} {...hover(tip, data)}>
            <circle cx={px} cy={py} r={14} fill="transparent" />
            <circle cx={px} cy={py} r={p.hl ? 7 : 4.5} fill={p.hl ? col(sr.color) : 'var(--flow-bg, #fff)'} stroke={col(sr.color)} strokeWidth={p.hl ? 2 : 1.6}
              className={`${s.animPop} ${s.ringed}`} style={delay(i * 120 + j * 40)} />
          </g>
        );
      }))}
    </svg>
  );
}

/* ------------------------------------------------------------ pareto */

type ParetoPoint = ParetoSpec['panels'][number]['pts'][number];

const rateLabels = {
  pass: { zh: '更新检查通过率', en: 'Update check pass rate' },
  adoption: { zh: '新值采纳率', en: 'Adoption rate' },
};
type Rate = keyof typeof rateLabels;
const rateOptions: Rate[] = ['pass', 'adoption'];
const pct = (value: number) => `${Number(value.toFixed(1))}%`;

function rateValue(p: ParetoPoint, metric: Rate) {
  const counts = p.adoption;
  if (!counts || !counts.total) return undefined;
  const n = counts.adopted + (metric === 'pass' ? counts.flagged : 0);
  return 100 * n / counts.total;
}

function addScores(data: TipData, p: ParetoPoint, spec: ParetoSpec, t: T) {
  if (p.adoption) {
    const { adopted, flagged, total } = p.adoption;
    for (const metric of rateOptions) {
      const n = metric === 'pass' ? adopted + flagged : adopted;
      data.rows.push({ label: t(rateLabels[metric]), v: `${pct(100 * n / total)} (${n}/${total})` });
    }
  } else if (spec.gate && p.pass !== undefined) data.rows.push({ label: t(spec.gate.label), v: `${p.pass}%` });
}

// The check threshold stays fixed while the selected rate changes.
function rateSpec(spec: ParetoSpec, metric: Rate): ParetoSpec {
  if (!spec.rateAxis || metric === 'pass') return spec;
  const label = rateLabels[metric];
  const title = spec.adoptionTitle ?? spec.title;
  if (spec.rateAxis === 'ring') {
    return { ...spec, title, legend: spec.legend?.map(l => l.dot === 'progress' ? { ...l, label } : l) };
  }
  return {
    ...spec, title, y: { ...spec.y, label },
    panels: spec.panels.map(panel => ({
      ...panel, pts: panel.pts.map(p => ({ ...p, y: rateValue(p, metric) ?? p.y })),
    })),
  };
}

type RateChartProps = ChartProps<ParetoSpec> & { metric: Rate };

// Orthographic projection keeps the selected rate vertical.
function RateSpace({ spec, tip, t, metric }: RateChartProps) {
  const [index, setIndex] = useState(0);
  const [angle, setAngle] = useState(38);
  const drag = useRef<{ x: number; angle: number } | null>(null);
  const panel = spec.panels[index];
  const eligible = panel.pts.filter(p => !spec.gate || (p.pass ?? 100) >= spec.gate.min);
  const frontier = eligible.filter(p => !eligible.some(q => {
    const a = rateValue(p, metric)!, b = rateValue(q, metric)!;
    return q.x <= p.x && q.y >= p.y && b >= a && (q.x < p.x || q.y > p.y || b > a);
  }));
  const radians = angle * Math.PI / 180;
  const cos = Math.cos(radians), sin = Math.sin(radians);
  const lo = Math.min(...spec.panels.map(p => p.min)), hi = Math.max(...spec.panels.map(p => p.max));
  const maxHit = Math.max(...spec.panels.map(p => (p.y ?? spec.y).max));
  const project = (x: number, y: number, z: number) => ({
    x: 108 + 344 * (x * cos + y * sin),
    y: 310 + 127 * (x * sin - y * cos) - 155 * z,
  });
  const line = (from: ReturnType<typeof project>, to: ReturnType<typeof project>, style = s.grid) =>
    <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} className={style} />;
  const floorGap = panel.pts.some(p => p.y < maxHit * 0.1 && !rateValue(p, metric)) ? 28 : 0;
  const origin = project(0, 0, 0);
  const inputMid = project(0.5, 0, 0), hitMid = project(1, 0.5, 0);
  const title = t(rateLabels[metric]);
  const rotate = t({ zh: '旋转视角', en: 'Rotate view' });
  return (
    <>
      <svg className={`${s.svg} ${s.spacePlot}`} viewBox="0 0 690 484" role="group" aria-label={`${t(panel.label)} · ${t(spec.title)}`}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, angle };
        }}
        onPointerMove={e => {
          const start = drag.current;
          if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const dx = (e.clientX - start.x) / e.currentTarget.getBoundingClientRect().width;
          tip(null);
          setAngle(Math.min(72, Math.max(18, Math.round(start.angle + dx * 100))));
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onLostPointerCapture={() => { drag.current = null; }}>
        {[0, .25, .5, .75, 1].map(v => {
          const x = project(v, 0, 0), y = project(1, v, 0), z = project(0, 0, v);
          return (
            <g key={v}>
              {line(x, project(v, 1, 0), v === 1 ? s.axis : s.grid)}
              {line(project(0, v, 0), y, v === 0 ? s.axis : s.grid)}
              {v > 0 && line(z, project(0, 1, v))}
              {v > 0 && line(project(0, 1, v), project(1, 1, v))}
              <text x={x.x - 6} y={x.y + 19 + floorGap} textAnchor="middle" className={s.tk}>{lo + v * (hi - lo)}k</text>
              <text x={y.x + 12} y={y.y + 5} className={s.tk}>{pct(v * maxHit)}</text>
              <text x={z.x - 12} y={z.y + 5} textAnchor="end" className={s.tk}>{pct(v * 100)}</text>
            </g>
          );
        })}
        {line(origin, project(0, 0, 1), s.axis)}
        {line(project(0, 1, 0), project(0, 1, 1))}
        {line(project(1, 1, 0), project(1, 1, 1))}
        <text className={s.ax} transform="translate(38 233) rotate(-90)" textAnchor="middle">{title}</text>
        <text className={s.ax} transform={`translate(${inputMid.x - 19} ${inputMid.y + 54 + floorGap}) rotate(${Math.atan2(127 * sin, 344 * cos) * 180 / Math.PI})`} textAnchor="middle">{t({zh:'输入长度（千 token）',en:'Input length (k tokens)'})}</text>
        <text className={s.ax} transform={`translate(${hitMid.x + 55} ${hitMid.y + 36}) rotate(${-Math.atan2(127 * cos, 344 * sin) * 180 / Math.PI})`} textAnchor="middle">{t({zh:'缓存命中率',en:'Cache hit rate'})}</text>
        {panel.pts.map((p, i) => {
          const rate = rateValue(p, metric);
          if (rate === undefined) return null;
          const name = t(p.name), x = (p.x - lo) / (hi - lo), y = p.y / maxHit;
          const at = project(x, y, rate / 100), foot = project(x, y, 0);
          const onFront = frontier.includes(p);
          const ink = !onFront ? 'var(--viz-bad)' : ours(name) ? 'var(--viz-c2)' : 'var(--viz-c1)';
          const data: TipData = { title: name, rows: [
            {label:t(spec.x.label), v:`${p.x.toFixed(2)}k`}, {label:t(spec.y.label), v:`${p.y.toFixed(1)}%`},
          ] };
          addScores(data, p, spec, t);
          const labelY = at.y + (ours(name) ? 4 : i === 0 ? (floorGap ? 13 : 26) : -16);
          return (
            <g key={i} className={s.row} aria-label={`${name}, ${p.x.toFixed(2)}k, ${p.y}%, ${pct(rate)}`} {...hover(tip, data)}>
              {rate > 0 && <><line x1={at.x} y1={at.y} x2={foot.x} y2={foot.y} stroke={ink} strokeWidth="1.6" strokeDasharray="4 3" />
                <ellipse cx={foot.x} cy={foot.y} rx="6" ry="2.5" fill={ink} opacity=".45" /></>}
              <circle cx={at.x} cy={at.y} r="14" fill="transparent" />
              <circle cx={at.x} cy={at.y} r="6" fill={onFront ? ink : 'var(--flow-bg, #fff)'} stroke={ink} strokeWidth="2.5" />
              <text className={`${s.ptLbl} ${ours(name)}`} x={at.x - (ours(name) ? 14 : 0)} y={labelY} textAnchor={ours(name) ? 'end' : 'middle'}>{name} · {pct(rate)}</text>
            </g>
          );
        })}
      </svg>
      <p className={s.frontReadout} aria-live="polite">
        {t({zh: '三维前沿', en: '3D frontier'})}
        {spec.gate && ` (${t(spec.gate.label)} ≥ ${spec.gate.min}%)`}
        <strong>{frontier.map(p => t(p.name)).join(' · ') || '—'}</strong>
      </p>
      <div className={s.modelChoice} role="group" aria-label={t({ zh: '模型', en: 'Model' })}>
        {spec.panels.map((p, i) =>
          <button type="button" key={i} aria-pressed={index === i} onClick={() => { tip(null); setIndex(i); }}>{t(p.label)}</button>
        )}
      </div>
      <label className={s.rotate}>{rotate}
        <input type="range" min="18" max="72" value={angle} style={{ '--p': `${((angle - 18) / 54) * 100}%` } as CSSProperties}
          onChange={e => { tip(null); setAngle(Number(e.target.value)); }} />
        <output>{angle}°</output>
      </label>
    </>
  );
}

function Pareto({ spec, t, tip, metric }: RateChartProps) {
  const W = 720, mL = 64, mR = 40, pw = W - mL - mR, top = 26, ph = 190, panelH = top + ph + 40;
  const signed = (v: number) => (v < 0 ? '−' : '+') + Math.abs(v).toFixed(1);
  const misses = (p: { x: number; y: number }) => p.x * (1 - p.y / 100);
  const H = spec.panels.length * panelH + 24;
  const xu = spec.x.unit ?? '', yu = spec.y.unit ?? '';
  const fx = (v: number) => v.toFixed(spec.x.digits ?? 1);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      {spec.panels.map((pn, pi) => {
        const oy = pi * panelH;
        const X = (v: number) => mL + ((v - pn.min) / (pn.max - pn.min)) * pw;
        const ya = pn.y ?? spec.y;
        const Y = (v: number) => oy + top + ((ya.max - v) / (ya.max - ya.min)) * ph;
        const from = pn.pts.find(p => p.compare === 'from');
        const to = pn.pts.find(p => p.compare === 'to');
        const comparison = from && to && pn.iso !== undefined ? (() => {
          const dx = X(to.x) - X(from.x), dy = Y(to.y) - Y(from.y);
          const end = Math.hypot(dx, dy) - 8;
          const input = signed(100 * (to.x / from.x - 1));
          const hit = signed(to.y - from.y);
          const miss = signed(100 * (misses(to) / misses(from) - 1));
          const summary = t({
            zh: `输入 ${input}%　 命中率 ${hit} 个百分点　 未命中输入 ${miss}%`,
            en: `Input ${input}%   ·   Hit rate ${hit} pp   ·   Uncached input ${miss}%`,
          });
          return { summary, end, angle: Math.atan2(dy, dx) * 180 / Math.PI };
        })() : null;
        // equal-cost curve: y = 100 · (1 − c / x), kept inside the panel
        const isoPts = pn.iso === undefined ? [] : Array.from({ length: 61 }, (_, k) => pn.min + ((pn.max - pn.min) * k) / 60)
          .map((x) => [x, 100 * (1 - pn.iso! / x)] as const).filter(([, y]) => y >= ya.min && y <= ya.max);
        const isoD = isoPts.map(([x, y], k) => `${k ? 'L' : 'M'}${X(x)},${Y(y)}`).join(' ');
        // cheapest first; a point is on the frontier when it beats every cheaper one
        const front: typeof pn.pts = [];
        const ok = (p: (typeof pn.pts)[number]) => !spec.gate || (p.pass ?? 100) >= spec.gate.min;
        for (const p of pn.pts.filter(ok).sort((a, b) => a.x - b.x || b.y - a.y)) if (!front.length || p.y > front[front.length - 1].y) front.push(p);
        const stair = front.map((p, k) => (k ? `L${X(p.x)},${Y(front[k - 1].y)} L${X(p.x)},${Y(p.y)}` : `M${X(p.x)},${Y(p.y)}`)).join(' ');
        return (
          <g key={pi}>
            <text x={mL} y={oy + 14} className={s.pnSm}>{t(pn.label)}</text>
            {comparison && <text x={W - mR} y={oy + 14} textAnchor="end" className={s.vl}>{comparison.summary}</text>}
            {ya.ticks.map((v) => (
              <g key={`y${v}`}>
                <line x1={mL} x2={W - mR} y1={Y(v)} y2={Y(v)} className={s.grid} />
                <text x={mL - 8} y={Y(v) + 4} textAnchor="end" className={s.tk}>{v}{yu}</text>
              </g>
            ))}
            {pn.ticks.map((v) => <text key={`x${v}`} x={X(v)} y={oy + top + ph + 18} textAnchor="middle" className={s.tk}>{fx(v)}{xu}</text>)}
            <line x1={mL} x2={W - mR} y1={oy + top + ph} y2={oy + top + ph} className={s.axis} />
            {isoD && <path d={isoD} fill="none" stroke="var(--viz-c5)" strokeWidth={1.4} strokeDasharray="1.5 4" strokeLinecap="round" className={s.animFade} style={delay(300 + pi * 150)} />}
            <path d={stair} fill="none" stroke="var(--viz-c1)" strokeWidth={2} strokeDasharray="5 4" className={s.animFade} style={delay(400 + pi * 150)} />
            {comparison && from && comparison.end > 14 && (
              <g transform={`translate(${X(from.x)} ${Y(from.y)}) rotate(${comparison.angle})`} pointerEvents="none" className={s.animFade} style={delay(550 + pi * 150)}>
                <line x1={6} x2={comparison.end - 5} stroke="var(--viz-c2)" strokeWidth={2.4} />
                <path d={`M${comparison.end},0 l-8,-4.5 v9 Z`} fill="var(--viz-c2)" />
              </g>
            )}
            {pn.pts.map((p, j) => {
              const px = X(p.x), py = Y(p.y), name = t(p.name), on = front.includes(p), out = !ok(p), mine = ours(name), place = p.place ?? 'above';
              const rate = rateValue(p, metric);
              const ring = spec.rateAxis === 'ring' ? rate : undefined;
              const space = ring === undefined ? 0 : 10;
              const lab = place === 'below' ? { x: px, y: py + 19 + space, a: 'middle' } : place === 'belowRight' ? { x: px + 6, y: py + 17, a: 'start' } : place === 'left' ? { x: px - 10 - space, y: py + 4, a: 'end' }
                : place === 'right' ? { x: px + 10 + space, y: py + 4, a: 'start' } : { x: px, y: py - 10 - space - (ring === 0 ? 9 : 0), a: 'middle' };
              const data: TipData = { title: name, rows: [
                { label: t(spec.x.label), v: `${comparison ? p.x.toFixed(2) : fx(p.x)}${xu}` },
                ...(spec.rateAxis === 'y' ? [] : [{ label: t(spec.y.label), v: `${comparison ? p.y.toFixed(1) : p.y}${yu}` }]),
              ] };
              addScores(data, p, spec, t);
              if (comparison) data.rows.push({
                label: t({ zh: '未命中输入（调整后）', en: 'Adjusted uncached input' }),
                v: `${misses(p).toFixed(3)}${xu}`,
              });
              return (
                <g key={j} className={s.row} {...hover(tip, data)}>
                  <circle cx={px} cy={py} r={ring === undefined ? 12 : 16} fill="transparent" />
                  {ring !== undefined && (
                    <g className={s.animPop} style={delay(pi * 150 + j * 40)}>
                      <circle cx={px} cy={py} r="11" fill="var(--flow-bg, #fff)" stroke="var(--viz-soft)" strokeWidth="3.5" />
                      <circle cx={px} cy={py} r="11" fill="none" pathLength="100" strokeDasharray={`${ring} 100`}
                        transform={`rotate(-90 ${px} ${py})`} stroke={mine ? 'var(--viz-c2)' : 'var(--viz-c1)'} strokeWidth="3.5" />
                    </g>
                  )}
                  <circle cx={px} cy={py} r={ring === undefined ? 5 : 4} fill={on ? 'var(--viz-c1)' : 'var(--flow-bg, #fff)'} stroke={mine ? 'var(--viz-c2)' : on ? 'var(--viz-c1)' : out ? 'var(--viz-soft-ink)' : 'var(--viz-c5)'}
                    strokeWidth={mine ? 2.6 : 1.6} className={s.animPop} style={delay(pi * 150 + j * 40)} />
                  <text x={lab.x} y={lab.y} textAnchor={lab.a} className={`${comparison || rate !== undefined ? s.ptLbl : s.lblSm} ${mine} ${s.animFade}`} opacity={out && ring === undefined ? 0.5 : undefined} style={delay(500 + pi * 150)}>
                    {name}{rate !== undefined && ` · ${pct(rate)}`}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
      <text x={mL + pw / 2} y={H - 6} textAnchor="middle" className={s.ax}>{t(spec.x.label)}</text>
      <text transform={`translate(14 ${(H - 24) / 2}) rotate(-90)`} textAnchor="middle" className={s.ax}>{t(spec.y.label)}</text>
    </svg>
  );
}

/* ------------------------------------------------------------ swimlane sequence */

function Seq({ spec, t, tip }: ChartProps<SeqSpec>) {
  const W = 720, padT = 58, stepH = spec.stepH ?? 58, n = spec.lanes.length, laneW = (W - 40) / n;
  const LX = (i: number) => 20 + laneW * (i + 0.5);
  const H = padT + spec.steps.length * stepH + 10;
  const id = useId().replace(/:/g, '');
  const kinds = ['msg', 'push', 'miss', 'done'] as const;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      <defs>
        {kinds.map((k) => (
          <marker key={k} id={`${id}${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" className={k === 'push' ? s.headPush : k === 'miss' ? s.headMiss : k === 'done' ? s.headDone : s.headMsg} />
          </marker>
        ))}
        <filter id={`${id}glow`} x="-20%" y="-60%" width="140%" height="220%">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
      </defs>
      {spec.lanes.map((l, i) => (
        <g key={i}>
          <rect x={LX(i) - 62} y={8} width={124} height={28} rx={14} className={s.laneHead} />
          <text x={LX(i)} y={27} textAnchor="middle" className={s.laneTxt}>{t(l)}</text>
          <line x1={LX(i)} x2={LX(i)} y1={40} y2={H - 6} className={s.lane} />
        </g>
      ))}
      {spec.steps.map((st, i) => {
        const y = padT + i * stepH + 14, kind = st.kind ?? 'msg';
        // Boxes (a note on a lane) are not actions, so they take no number.
        const isBox = (s2: typeof st) => (s2.to == null || s2.to === s2.from) && (s2.kind ?? 'msg') !== 'self';
        const n = spec.steps.slice(0, i + 1).filter((s2) => !isBox(s2)).length;
        const data: TipData = { title: t(st.label), rows: st.sub ? [{ label: t(st.sub) }] : [] };
        const d = (ms: number) => delay(i * 420 + ms);
        const num = spec.numbered && !isBox(st) ? (
          <g className={s.animPop} style={d(0)}>
            <circle cx={0} cy={0} r={8.5} className={s.numDot} transform={`translate(${LX(st.from) + (kind === 'self' ? 0 : (st.to ?? st.from) >= st.from ? -14 : 14)} ${y})`} />
            <text x={LX(st.from) + (kind === 'self' ? 0 : (st.to ?? st.from) >= st.from ? -14 : 14)} y={y + 3.5} textAnchor="middle" className={s.numTxt}>{n}</text>
          </g>
        ) : null;
        if (kind === 'self') {
          const x = LX(st.from), left = st.from >= n / 2, sx = left ? -1 : 1;
          return (
            <g key={i} className={s.row} {...hover(tip, data)}>
              <rect x={left ? x - 300 : x} y={y - 18} width={300} height={40} fill="transparent" />
              <path d={`M${x + sx * 5},${y - 7} h${sx * 30} v16 h${sx * -26}`} fill="none" pathLength={1} className={`${s.msg} ${s.animLine}`} style={d(0)} markerEnd={`url(#${id}msg)`} />
              {num}
              <text x={x + sx * 44} y={y + 1} textAnchor={left ? 'end' : 'start'} className={`${s.stepTxt} ${s.animFade}`} style={d(200)}>{t(st.label)}</text>
              {st.sub && <text x={x + sx * 44} y={y + 16} textAnchor={left ? 'end' : 'start'} className={`${s.stepSub} ${s.animFade}`} style={d(240)}>{t(st.sub)}</text>}
            </g>
          );
        }
        if (st.to == null || st.to === st.from) {
          const w = Math.min(laneW * 1.7, 300), bx = Math.max(4, Math.min(W - 4 - w, LX(st.from) - w / 2)), cx = bx + w / 2;
          return (
            <g key={i} className={s.row} {...hover(tip, data)}>
              <rect x={bx} y={y - 13} width={w} height={st.sub ? 40 : 26} rx={7}
                className={`${kind === 'miss' ? s.boxMiss : kind === 'done' ? s.boxDone : s.box} ${s.animPop}`} style={d(0)} />
              <text x={cx} y={y + 4} textAnchor="middle" className={`${s.stepTxt} ${s.animFade}`} style={d(120)}>{t(st.label)}</text>
              {st.sub && <text x={cx} y={y + 20} textAnchor="middle" className={`${s.stepSub} ${s.animFade}`} style={d(160)}>{t(st.sub)}</text>}
            </g>
          );
        }
        const x1 = LX(st.from), x2 = LX(st.to), dir = x2 > x1 ? 1 : -1;
        const a = x1 + dir * 6, b = x2 - dir * 8, mid = (x1 + x2) / 2;
        const cls = kind === 'push' ? s.msgPush : kind === 'miss' ? s.msgMiss : kind === 'done' ? s.msgDone : kind === 'reply' ? s.msgReply : s.msg;
        return (
          <g key={i} className={s.row} {...hover(tip, data)}>
            <rect x={Math.min(x1, x2)} y={y - 24} width={Math.abs(x2 - x1)} height={44} fill="transparent" />
            {kind === 'push' && <line x1={a} x2={b} y1={y} y2={y} className={`${s.pushGlow} ${s.animFade}`} style={d(300)} filter={`url(#${id}glow)`} />}
            <line x1={a} x2={b} y1={y} y2={y} pathLength={kind === 'miss' || kind === 'reply' ? undefined : 1} className={`${cls} ${kind === 'miss' || kind === 'reply' ? s.animFade : s.animLine}`} style={d(0)} markerEnd={`url(#${id}${kind === 'note' || kind === 'reply' ? 'msg' : kind})`} />
            {num ?? <circle cx={x1} cy={y} r={3.5} className={`${kind === 'push' ? s.dotPush : s.dotMsg} ${s.animPop}`} style={d(0)} />}
            <text x={mid} y={y - 8} textAnchor="middle" className={`${kind === 'push' ? s.stepTxtPush : kind === 'miss' ? s.stepTxtMiss : s.stepTxt} ${s.animFade}`} style={d(250)}>{t(st.label)}</text>
            {st.sub && <text x={mid} y={y + 16} textAnchor="middle" className={`${s.stepSub} ${s.animFade}`} style={d(300)}>{t(st.sub)}</text>}
            {kind === 'push' && <circle r={4.5} className={s.packet} style={{ offsetPath: `path("M${a},${y} L${b},${y}")`, animationDelay: `${i * 420 + 700}ms` } as CSSProperties} />}
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ diagram (graph) */

const lines = (v: string) => v.split('\n');

function sidePoint(b: GBox, side: Side): [number, number] {
  return side === 'top' ? [b.x + b.w / 2, b.y] : side === 'bottom' ? [b.x + b.w / 2, b.y + b.h] : side === 'left' ? [b.x, b.y + b.h / 2] : [b.x + b.w, b.y + b.h / 2];
}

function autoSide(b: GBox, to: [number, number]): Side {
  const dx = to[0] - (b.x + b.w / 2), dy = to[1] - (b.y + b.h / 2);
  if (Math.abs(dx) * b.h > Math.abs(dy) * b.w) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'bottom' : 'top';
}

const horiz = (sd: Side) => sd === 'left' || sd === 'right';

/** Polyline with rounded corners. */
function roundPath(pts: [number, number][], r = 9): string {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(cx - px, cy - py), l2 = Math.hypot(nx - cx, ny - cy), k = Math.min(r, l1 / 2, l2 / 2);
    if (!k) { d += ` L${cx},${cy}`; continue; }
    d += ` L${cx - ((cx - px) / l1) * k},${cy - ((cy - py) / l1) * k} Q${cx},${cy} ${cx + ((nx - cx) / l2) * k},${cy + ((ny - cy) / l2) * k}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${last[0]},${last[1]}`;
}

function routeEdge(e: GEdge, a: GBox, b: GBox): [number, number][] {
  if (e.from === e.to) {
    const x1 = a.x + a.w * 0.3, x2 = a.x + a.w * 0.7;
    return [[x1, a.y], [x1, a.y - 30], [x2, a.y - 30], [x2, a.y]];
  }
  const ca: [number, number] = [a.x + a.w / 2, a.y + a.h / 2], cb: [number, number] = [b.x + b.w / 2, b.y + b.h / 2];
  const via = e.via ?? [];
  const fs = e.fromSide ?? autoSide(a, via[0] ?? cb), ts = e.toSide ?? autoSide(b, via[via.length - 1] ?? ca);
  const p = e.fromPt ?? sidePoint(a, fs), q = e.toPt ?? sidePoint(b, ts);
  if (via.length) return [p, ...via, q];
  if (horiz(fs) && horiz(ts)) { if (p[1] === q[1]) return [p, q]; const mx = (p[0] + q[0]) / 2; return [p, [mx, p[1]], [mx, q[1]], q]; }
  if (!horiz(fs) && !horiz(ts)) { if (p[0] === q[0]) return [p, q]; const my = (p[1] + q[1]) / 2; return [p, [p[0], my], [q[0], my], q]; }
  return horiz(fs) ? [p, [q[0], p[1]], q] : [p, [p[0], q[1]], q];
}

function labelSpot(pts: [number, number][]): [number, number] {
  let best = 0, len = -1;
  for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); if (l > len) { len = l; best = i; } }
  return [(pts[best][0] + pts[best + 1][0]) / 2, (pts[best][1] + pts[best + 1][1]) / 2];
}

const TONES = ['ink', 'c1', 'c2', 'c3', 'c4', 'c5', 'bad'] as const;
type IconName = 'user' | 'agent' | 'doc' | 'log' | 'bell' | 'link' | 'lock' | 'eye' | 'disk' | 'squeeze' | 'plug' | 'ask' | 'ghost' | 'cpu';
/** 24 x 24 stroke glyphs. */
const ICONS: Record<IconName, string> = {
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5',
  agent: 'M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z M12 8V4 M9.5 13.5v1 M14.5 13.5v1',
  doc: 'M7 3h7l4 4v14H7z M14 3v4h4 M9.5 12h6 M9.5 15.5h6',
  log: 'M5 5h14 M5 9.5h14 M5 14h14 M5 18.5h9',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z M10 20.5a2 2 0 0 0 4 0',
  link: 'M10 14l4-4 M8.5 11.5l-2 2a3 3 0 0 0 4 4l2-2 M15.5 12.5l2-2a3 3 0 0 0-4-4l-2 2',
  lock: 'M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  disk: 'M5 4h11l3 3v13H5z M8 4v5h7V4 M8 20v-6h8v6',
  squeeze: 'M12 3v6 M9 6.5L12 9l3-2.5 M12 21v-6 M9 17.5L12 15l3 2.5 M4 12h16',
  plug: 'M9 3v5 M15 3v5 M6.5 8h11v4a5.5 5.5 0 0 1-11 0z M12 17.5V21',
  ask: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7 M12 17v.2',
  ghost: 'M6 20V10a6 6 0 0 1 12 0v10l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5z M10 10.5v.5 M14 10.5v.5',
  cpu: 'M7 7h10v10H7z M10 10h4v4h-4z M9.5 3v4 M14.5 3v4 M9.5 17v4 M14.5 17v4 M3 9.5h4 M3 14.5h4 M17 9.5h4 M17 14.5h4',
};
function Icon({ name, x, y, size = 22 }: { name: IconName; x: number; y: number; size?: number }) {
  return <path d={ICONS[name]} transform={`translate(${x - size / 2} ${y - size / 2}) scale(${size / 24})`} className={s.gIcon} />;
}

const toneVar = (tone?: string) => (tone && tone !== 'ink' ? col(tone) : 'var(--viz-muted)');
/** Text colour on a solid fill of this tone (light tones take dark text). */
const onVar = (tone?: string) => (tone && /^(c[1-5]|bad)$/.test(tone) ? `var(--viz-on-${tone})` : '#fff');

function Graph({ spec, t, tip }: ChartProps<GraphSpec>) {
  const id = useId().replace(/:/g, '');
  const boxes = new Map<string, GBox>();
  spec.groups?.forEach((g) => g.id && boxes.set(g.id, g));
  spec.nodes.forEach((n) => boxes.set(n.id, n));
  const stepOf = new Map(spec.nodes.map((n, i) => [n.id, n.step ?? i]));
  const STEP = 170;
  const focus = spec.focus ? new Set(spec.focus) : null;
  const inside = (g: GBox, n: GBox) => n.x >= g.x && n.y >= g.y && n.x + n.w <= g.x + g.w && n.y + n.h <= g.y + g.h;
  const lit = (key?: string, box?: GBox) => !focus || (key != null && focus.has(key)) || (!!box && spec.nodes.some((n) => focus.has(n.id) && inside(box, n)));
  const dim = (on: boolean) => (on ? undefined : 0.16);

  const nodeShape = (n: GNode, cls: string) => {
    const { x, y, w, h } = n;
    if (n.shape === 'diamond') return <polygon points={`${x + w / 2},${y} ${x + w},${y + h / 2} ${x + w / 2},${y + h} ${x},${y + h / 2}`} className={cls} />;
    if (n.shape === 'store') {
      const e = 7;
      return (
        <g className={cls}>
          <path d={`M${x},${y + e} A${w / 2},${e} 0 0 1 ${x + w},${y + e} V${y + h - e} A${w / 2},${e} 0 0 1 ${x},${y + h - e} Z`} />
          <path d={`M${x},${y + e} A${w / 2},${e} 0 0 0 ${x + w},${y + e}`} fill="none" />
        </g>
      );
    }
    if (n.shape === 'window') {
      const ix = x + 4, iw = (w - 8) * (n.fill ?? 0), sd = n.seed ? 5 : 0;
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} rx={3} className={`${s.gWin} ${n.dashed ? s.gDashed : s.gWinLive}`} />
          {iw > sd && <rect x={ix + sd + (sd ? 2 : 0)} y={y + 4} width={iw - sd - (sd ? 2 : 0)} height={h - 8} rx={1.5} className={n.dashed ? s.gWinOld : s.gWinFill} />}
          {sd > 0 && <rect x={ix} y={y + 4} width={sd} height={h - 8} rx={1} className={s.gWinSeed} />}
        </g>
      );
    }
    if (n.shape === 'start') return <circle cx={x + w / 2} cy={y + h / 2} r={Math.min(w, h) / 2} className={s.gStart} />;
    return <rect x={x} y={y} width={w} height={h} rx={n.shape === 'state' ? h / 2 : 9} className={cls} />;
  };

  return (
    <svg viewBox={`0 0 ${spec.w} ${spec.h}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      <defs>
        {TONES.map((tn) => (
          <marker key={tn} id={`${id}${tn}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" style={{ fill: toneVar(tn) }} />
          </marker>
        ))}
        <filter id={`${id}glow`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      {spec.groups?.map((g, i) => (
        // Fade on an outer group: the entry animation owns the inner group's opacity.
        <g key={`g${i}`} opacity={dim(lit(g.id, g))}>
          <g className={s.animFade} style={{ ...delay(i * 80), '--t': toneVar(g.tone) } as CSSProperties}>
            <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={13} className={s.gGroup} />
            {lines(t(g.label)).map((ln, k) => <text key={k} x={g.x + 14} y={g.y + (g.sub ? 22 : 19) + k * 15} className={g.sub ? s.gNodeTxt : s.gGroupTxt}>{ln}</text>)}
            {g.sub && lines(t(g.sub)).map((ln, k) => (
              <text key={k} x={g.x + 14} y={g.y + 39 + (lines(t(g.label)).length - 1 + k) * 15} className={s.gNodeSub}>{ln}</text>
            ))}
          </g>
        </g>
      ))}
      {spec.edges.map((e, i) => {
        const a = boxes.get(e.from), b = boxes.get(e.to);
        if (!a || !b) return null;
        const pts = routeEdge(e, a, b), d = roundPath(pts);
        const style = e.style ?? 'solid', tone = e.tone ?? (style === 'bad' ? 'bad' : style === 'flow' || style === 'thick' ? 'c1' : 'ink');
        const start = (e.step ?? Math.max(stepOf.get(e.from) ?? 0, stepOf.get(e.to) ?? 0)) * STEP + 260;
        const arrow = e.arrow ?? true;
        const [lx, ly] = e.at ?? labelSpot(pts);
        const label = e.label ? lines(t(e.label)) : [];
        const dashed = style === 'dashed' || style === 'bad';
        const data: TipData | null = e.label ? { title: label.join(' '), rows: [] } : null;
        return (
          <g key={`e${i}`} opacity={dim(lit(e.from, a) && lit(e.to, b))} className={s.row} style={{ '--t': toneVar(tone) } as CSSProperties} {...(data ? hover(tip, data) : {})}>
            <path d={d} fill="none" stroke="transparent" strokeWidth={14} />
            {style === 'thick' && <path d={d} fill="none" className={`${s.gGlow} ${s.animFade}`} style={delay(start + 300)} filter={`url(#${id}glow)`} />}
            <path d={d} fill="none" pathLength={dashed ? undefined : 1}
              className={`${dashed ? s.gEdgeDash : style === 'thick' ? s.gEdgeThick : style === 'flow' ? s.gEdgeFlowBase : s.gEdge} ${dashed ? s.animFade : s.animLine}`}
              style={delay(start)} markerEnd={arrow ? `url(#${id}${tone})` : undefined} />
            {style === 'flow' && <path d={d} fill="none" className={`${s.gEdgeFlow} ${s.animFade}`} style={delay(start + 500)} />}
            {label.map((ln, k) => (
              <text key={k} x={lx} y={ly - (label.length - 1) * 7 + k * 14 + 4} textAnchor="middle" className={`${s.gEdgeTxt} ${style === 'bad' ? s.gEdgeTxtBad : ''} ${s.animFade}`} style={delay(start + 250)}>{ln}</text>
            ))}
          </g>
        );
      })}
      {spec.nodes.map((n, i) => {
        const tone = n.tone, st = (n.step ?? i) * STEP;
        const head = lines(t(n.label)), sub = n.sub ? lines(t(n.sub)).filter(Boolean) : [];
        // tall nodes put the icon above the label, short ones to its left
        const left = !!n.icon && n.h < 62, ic = n.icon && !left ? 30 : 0, cx = n.x + n.w / 2 + (left ? 13 : 0);
        const total = ic + head.length * 15 + sub.length * 13.5, top = n.y + n.h / 2 - total / 2 + 11 + ic;
        const data: TipData = { title: head.join(' '), rows: [...sub.map((x) => ({ label: x })), ...(n.tip ? [{ label: t(n.tip) }] : [])] };
        const cls = `${tone ? s.gNodeTone : s.gNode} ${n.dashed ? s.gDashed : ''}`;
        return (
          <g key={n.id} opacity={dim(lit(n.id))}>
            <g className={`${s.row} ${s.gHover} ${s.animPop} ${tone ? s.onTone : ''}`} style={{ ...delay(st), '--t': toneVar(tone), '--on': onVar(tone) } as CSSProperties} {...hover(tip, data)}>
              {nodeShape(n, cls)}
              {n.icon && (left ? <Icon name={n.icon} x={n.x + 20} y={n.y + n.h / 2} size={20} /> : <Icon name={n.icon} x={cx} y={top - 11 - ic / 2 + 3} />)}
              {n.shape === 'window' && head[0] && <text x={n.x} y={n.y - 7} className={s.gNodeSub}>{head[0]}</text>}
              {n.shape !== 'start' && n.shape !== 'window' && head.map((ln, k) => <text key={`h${k}`} x={cx} y={top + k * 15} textAnchor="middle" className={s.gNodeTxt}>{ln}</text>)}
              {n.shape !== 'start' && n.shape !== 'window' && sub.map((ln, k) => <text key={`s${k}`} x={cx} y={top + head.length * 15 + k * 13.5} textAnchor="middle" className={s.gNodeSub}>{ln}</text>)}
            </g>
          </g>
        );
      })}
      {spec.notes?.map((nt, i) => (
        <text key={`n${i}`} x={nt.x} y={nt.y} textAnchor={nt.anchor ?? 'middle'} transform={nt.rotate ? `rotate(-90 ${nt.x} ${nt.y})` : undefined}
          className={`${nt.strong ? s.gNodeTxt : s.gNodeSub} ${s.animFade}`}>{t(nt.text)}</text>
      ))}
    </svg>
  );
}

/* ------------------------------------------------------------ timeline */

/** Rough rendered width of a label at 12.5px: CJK glyphs are about twice a Latin one. */
const textW = (v: string, px = 12.5) => [...v].reduce((a, ch) => a + (/[\u2e80-\uffff]/.test(ch) ? px : px * 0.56), 0);

function Strips({ spec, t, tip }: ChartProps<StripsSpec>) {
  const id = useId().replace(/:/g, '');
  const W = 720, x0 = 190, span = W - x0 - 6, barH = 34, gap = 3;
  const scale = spec.scale ?? Math.max(...spec.rows.map((r) => r.segs.reduce((a, g) => a + g.w, 0)));
  const ys: number[] = [];
  let acc = 4;
  for (const r of spec.rows) { acc += r.brackets?.length ? 24 : 6; ys.push(acc); acc += barH + 14; }
  const link = spec.link;
  const H = acc + (link ? 92 : 0);
  const segX = (row: number, i: number) => spec.rows[row].segs.slice(0, i).reduce((a, g) => a + (g.w / scale) * span, x0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      {spec.rows.map((r, ri) => {
        const y = ys[ri];
        return (
          <g key={ri}>
            <text x={x0 - 14} y={y + (r.sub ? 14 : 21)} textAnchor="end" className={`${s.tlDate} ${ours(t(r.label))} ${s.animFade}`} style={delay(ri * 260)}>{t(r.label)}</text>
            {r.sub && <text x={x0 - 14} y={y + 29} textAnchor="end" className={`${s.tlNote} ${s.animFade}`} style={delay(ri * 260)}>{t(r.sub)}</text>}
            {r.brackets?.map((b, k) => {
              const bx = segX(ri, b.from), bw = segX(ri, b.to + 1) - bx - gap;
              return (
                <g key={`b${k}`} className={s.animFade} style={{ ...delay(ri * 260 + 500), '--t': toneVar(b.tone ?? 'c3') } as CSSProperties}>
                  <path d={`M${bx + 1},${y - 4} V${y - 10} H${bx + bw - 1} V${y - 4}`} className={s.stBracket} />
                  <text x={bx + bw / 2} y={y - 14} textAnchor="middle" className={s.stBracketTxt}>{t(b.label)}</text>
                </g>
              );
            })}
            {r.segs.map((g, i) => {
              const x = segX(ri, i), w = Math.max(2, (g.w / scale) * span - gap), label = t(g.label);
              const fits = textW(label) + 10 <= w;
              const kind = g.kind ?? 'base';
              const data: TipData = { title: label, rows: g.tip ? [{ label: t(g.tip) }] : [] };
              return (
                <g key={i} className={`${s.row} ${s.gHover} ${kind === 'base' || kind === 'event' ? s.onTone : ''}`} style={{ '--t': toneVar(g.tone), '--on': onVar(g.tone) } as CSSProperties} {...hover(tip, data)}>
                  <rect x={x} y={y} width={w} height={barH} rx={6} className={`${kind === 'event' ? s.stEvent : kind === 'pointer' ? s.stPointer : kind === 'void' ? s.stVoid : s.stSeg} ${s.animBar}`} style={delay(ri * 260 + i * 70)} />
                  {kind === 'void' && <line x1={x + 6} x2={x + w - 6} y1={y + barH / 2} y2={y + barH / 2} className={`${s.stStrike} ${s.animFade}`} style={delay(ri * 260 + i * 70 + 300)} />}
                  {fits && <text x={x + w / 2} y={y + barH / 2 + 4.5} textAnchor="middle" className={`${s.stTxt} ${s.animFade}`} style={delay(ri * 260 + i * 70 + 250)}>{label}</text>}
                </g>
              );
            })}
          </g>
        );
      })}
      {link && (() => {
        const sx = segX(link.row, link.seg) + ((spec.rows[link.row].segs[link.seg].w / scale) * span - gap) / 2;
        const sy = ys[link.row] + barH, ty = acc + 18, bw = 230, bx = Math.min(W - bw - 6, Math.max(x0, sx - bw / 2));
        return (
          <g className={s.animFade} style={delay(spec.rows.length * 260 + 400)}>
            <defs>
              <marker id={`${id}ptr`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" style={{ fill: 'var(--viz-muted)' }} />
              </marker>
            </defs>
            <path d={`M${sx},${sy + 2} C${sx},${sy + 40} ${bx + bw / 2},${ty - 40} ${bx + bw / 2},${ty - 2}`} className={s.stLink} markerEnd={`url(#${id}ptr)`} />
            <text x={sx + 10} y={sy + 30} className={s.gEdgeTxt}>{t(link.label)}</text>
            <rect x={bx} y={ty} width={bw} height={50} rx={9} className={s.gNode} />
            <text x={bx + bw / 2} y={ty + (link.targetSub ? 21 : 29)} textAnchor="middle" className={s.gNodeTxt}>{t(link.target)}</text>
            {link.targetSub && <text x={bx + bw / 2} y={ty + 38} textAnchor="middle" className={s.gNodeSub}>{t(link.targetSub)}</text>}
          </g>
        );
      })()}
    </svg>
  );
}

const BUBBLE: Record<NonNullable<ChatBubble['kind']>, { tone?: string; cls: 'node' | 'tone' | 'event'; dashed?: boolean; right?: boolean }> = {
  user: { tone: 'c1', cls: 'tone', right: true },
  agent: { cls: 'node' },
  read: { cls: 'node', dashed: true },
  stale: { tone: 'bad', cls: 'tone' },
  push: { tone: 'c2', cls: 'event' },
  done: { tone: 'c3', cls: 'tone' },
};

function Chat({ spec, t }: ChartProps<ChatSpec>) {
  const W = 720, n = spec.windows.length, gapW = 14, winW = (W - 8 - gapW * (n - 1)) / n, headH = 46, pad = 10, lineH = 17;
  const winX = (i: number) => 4 + i * (winW + gapW);
  const cursor = spec.windows.map(() => headH + 18);
  let prev = 0;
  const laid = spec.steps.map((st) => {
    if (st.win < 0) {
      const y = Math.max(...cursor, prev) + 8;
      cursor.fill(y + 28); prev = y + 12;
      return { st, y, w: 0, h: 0, x: 0, ls: [] as string[] };
    }
    const ls = lines(t(st.text)), tagH = st.tag ? 15 : 0;
    const w = Math.min(winW - 2 * pad, Math.max(...ls.map((l) => textW(l, 13))) + 22), h = ls.length * lineH + 14;
    const y = Math.max(cursor[st.win], prev + 16);
    cursor[st.win] = y + tagH + h + 10; prev = y;
    const right = BUBBLE[st.kind ?? 'agent'].right;
    const x = right ? winX(st.win) + winW - pad - w : winX(st.win) + pad;
    return { st, y: y + tagH, w, h, x, ls };
  });
  const H = Math.max(...cursor) + 10;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      {spec.windows.map((w, i) => (
        <g key={i} className={s.animFade} style={{ ...delay(i * 90), '--t': toneVar(w.tone), '--on': onVar(w.tone) } as CSSProperties}>
          <rect x={winX(i)} y={2} width={winW} height={H - 4} rx={14} className={s.chatWin} />
          <line x1={winX(i)} x2={winX(i) + winW} y1={headH} y2={headH} className={s.chatRule} />
          <circle cx={winX(i) + 24} cy={headH / 2 + 1} r={14} className={s.chatAvatar} />
          <text x={winX(i) + 24} y={headH / 2 + 6} textAnchor="middle" className={s.chatAvatarTxt}>{[...t(w.name)][0]}</text>
          <text x={winX(i) + 46} y={w.role ? 21 : 28} className={s.gNodeTxt}>{t(w.name)}</text>
          {w.role && <text x={winX(i) + 46} y={36} className={s.gNodeSub}>{t(w.role)}</text>}
        </g>
      ))}
      {laid.map(({ st, y, w, h, x, ls }, i) => {
        const d = delay(500 + i * 420);
        if (st.win < 0) return (
          <g key={i} className={s.animFade} style={d}>
            <line x1={4} x2={W - 4} y1={y + 6} y2={y + 6} className={`${s.chatRule} ${s.gDashed}`} />
            <rect x={W / 2 - textW(t(st.text), 13) / 2 - 12} y={y - 6} width={textW(t(st.text), 13) + 24} height={24} rx={12} className={s.chatDivider} />
            <text x={W / 2} y={y + 10.5} textAnchor="middle" className={s.gNodeTxt}>{t(st.text)}</text>
          </g>
        );
        const k = BUBBLE[st.kind ?? 'agent'];
        const cls = `${k.cls === 'event' ? s.stEvent : k.cls === 'tone' ? s.gNodeTone : s.gNode} ${k.dashed ? s.gDashed : ''}`;
        return (
          <g key={i} className={`${s.animPop} ${k.cls !== 'node' ? s.onTone : ''}`} style={{ ...d, '--t': toneVar(k.tone), '--on': onVar(k.tone) } as CSSProperties}>
            {st.tag && <text x={k.right ? x + w : x + 2} y={y - 5} textAnchor={k.right ? 'end' : 'start'} className={s.chatTag}>{t(st.tag)}</text>}
            <rect x={x} y={y} width={w} height={h} rx={11} className={cls} />
            {ls.map((l, j) => <text key={j} x={x + 11} y={y + 19 + j * lineH} className={s.chatTxt}>{l}</text>)}
          </g>
        );
      })}
    </svg>
  );
}

function Timeline({ spec, t, tip }: ChartProps<TimelineSpec>) {
  const W = 720, spineX = 150, padT = 8, gap = 16;
  const tops: number[] = [];
  let acc = padT;
  for (const it of spec.items) { tops.push(acc); acc += (it.note ? 50 : 34) + gap; }
  const H = acc - gap + 8;
  const mid = (i: number) => tops[i] + (spec.items[i].note ? 25 : 17);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      <line x1={spineX} x2={spineX} y1={mid(0)} y2={mid(spec.items.length - 1)} pathLength={1} className={`${s.tlSpine} ${s.animLine}`} style={delay(0)} />
      {spec.items.map((it, i) => {
        const top = tops[i], h = it.note ? 50 : 34, y = mid(i), c = col(it.tone ?? 'c1');
        const data: TipData = { title: `${t(it.date)} · ${t(it.title)}`, rows: it.note ? [{ label: t(it.note) }] : [] };
        return (
          <g key={i} className={`${s.row} ${s.gHover}`} {...hover(tip, data)}>
            <rect x={0} y={top - gap / 2} width={W} height={h + gap} fill="transparent" />
            <text x={spineX - 18} y={y + 4} textAnchor="end" className={`${s.tlDate} ${s.animFade}`} style={delay(i * 230 + 150)}>{t(it.date)}</text>
            <circle cx={spineX} cy={y} r={7} fill={c} className={`${s.tlDot} ${s.animPop}`} style={delay(i * 230)} />
            <rect x={spineX + 22} y={top} width={W - spineX - 26} height={h} rx={9} className={`${s.tlCard} ${s.animFade}`} style={{ ...delay(i * 230 + 80), '--t': c } as CSSProperties} />
            <text x={spineX + 38} y={it.note ? top + 20 : top + 22} className={`${s.tlTitle} ${s.animFade}`} style={delay(i * 230 + 120)}>{t(it.title)}</text>
            {it.note && <text x={spineX + 38} y={top + 38} className={`${s.tlNote} ${s.animFade}`} style={delay(i * 230 + 160)}>{t(it.note)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ planned placeholder */

/* ------------------------------------------------------------ material card */

const CARD_KIND = { add: s.kAdd, push: s.kPush, good: s.kGood, hl: s.kHl, del: s.kDel, muted: s.kMuted, bad: s.kBad } as const;

function Card({ spec, t, play }: ChartProps<CardSpec>) {
  const STEP_MS = 1100;
  const n = spec.steps?.length ?? 0;
  const [cur, setCur] = useState(0);
  const [auto, setAuto] = useState(true);
  useEffect(() => {
    if (!spec.scrub || reducedMotion() || !play || !auto || cur >= n) return;
    const id = setTimeout(() => setCur((c) => c + 1), cur === 0 ? 700 : 1800);
    return () => clearTimeout(id);
  }, [spec.scrub, play, auto, cur, n]);
  const go = (i: number) => { setAuto(false); setCur(i); };
  const sc = !!spec.scrub;
  const lit = spec.state?.[cur];
  const mv = spec.meter?.v[Math.min(cur, spec.meter.v.length - 1)] ?? 0;
  return (
    <div className={`${s.card} ${sc ? s.cardScrub : ''}`}>
      {spec.states && (
        <ol className={s.chips}>
          {spec.states.map((st, i) => (
            <li key={i} className={i === lit ? s.chipOn : ''} style={{ '--t': toneVar(st.tone), '--on': onVar(st.tone) } as CSSProperties}>{i > 0 && <i aria-hidden>→</i>}<span>{t(st.label)}</span></li>
          ))}
        </ol>
      )}
      {spec.meter && (
        <div className={s.meter}>
          <span>{t(spec.meter.label)}</span>
          <div className={s.meterTrack}>
            <div className={`${s.meterFill} ${mv >= spec.meter.warn ? s.meterHot : ''}`} style={{ width: `${mv}%` }} />
            <i className={s.meterWarn} style={{ left: `${spec.meter.warn}%` }} />
          </div>
          <b>{mv}%</b>
        </div>
      )}
      <div className={s.cardPanels}>
        {spec.panels.map((p, pi) => (
          <section key={pi} className={s.cardPanel} style={{ '--t': toneVar(p.tone) } as CSSProperties}>
            <header className={s.cardHead}>
              <i className={s.cardDot} />
              <span>{t(p.title)}</span>
              {p.sub && <span className={s.cardSub}>{t(p.sub)}</span>}
            </header>
            <ol className={s.cardLines}>
              {p.lines.map((ln, li) => {
                const at = ln.at ?? 0;
                const first = at > 0 && !spec.panels.slice(0, pi).some((q) => q.lines.some((m) => m.at === at)) && p.lines.findIndex((m) => m.at === at) === li;
                const struck = sc && ln.until != null && cur >= ln.until;
                const cls = `${s.cardLine} ${struck ? s.kDel : ln.kind ? CARD_KIND[ln.kind] : ''} ${sc ? (at <= cur ? s.cardShow : s.cardHide) : s.animFade}`;
                return (
                  <li key={li} className={cls} style={sc ? undefined : delay(at * STEP_MS + li * 60)}>
                    <span className={s.cardBadge}>{first ? at : ''}</span>
                    <span className={s.cardTxt}>{t(ln.text)}</span>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
      {sc && n > 0 && (
        <div className={s.scrubBar}>
          <input type="range" min={0} max={n} value={cur} onChange={(e) => go(+e.target.value)} aria-label={t({ en: 'Step', zh: '步骤' })} />
          <span>{cur}/{n}</span>
        </div>
      )}
      {spec.steps && (
        <ol className={s.cardSteps}>
          {spec.steps.map((st, i) => sc ? (
            <li key={i} className={i + 1 === cur ? s.stepNow : i + 1 > cur ? s.stepLater : ''}>
              <button type="button" aria-current={cur === i + 1 ? "step" : undefined} onClick={() => go(i + 1)}><b>{i + 1}</b><span>{t(st)}</span></button>
            </li>
          ) : (
            <li key={i} className={s.animFade} style={delay((i + 1) * STEP_MS)}><b>{i + 1}</b>{t(st)}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ dumbbell */

function Dumbbell({ spec, t, tip }: ChartProps<DumbbellSpec>) {
  const side = spec.side;
  const W = 720, padL = 190, sideW = side ? 170 : 0, gap = side ? 64 : 0, padR = 40, rowH = 40, groupH = 30, padT = 8, padB = 44;
  const pw = W - padL - padR - sideW - gap;
  const X = (v: number) => padL + ((v - spec.axis.min) / (spec.axis.max - spec.axis.min)) * pw;
  const s0 = padL + pw + gap + 20, sw = sideW - 20;
  const SX = (v: number) => (side ? s0 + ((v - side.min) / (side.max - side.min)) * sw : 0);
  const id = useId().replace(/:/g, '');
  const ca = col(spec.ends[0].color ?? 'bad'), cb = col(spec.ends[1].color ?? 'c2');
  const fmt = (v: number) => `${v.toFixed(spec.digits ?? 0)}${spec.unit ?? ''}`;
  const fmtS = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(side?.digits ?? 1)}${side?.unit ?? ''}`;
  let y = padT;
  const laid = spec.rows.map((r, i) => {
    const g = r.group && (i === 0 || t(spec.rows[i - 1].group) !== t(r.group)) ? r.group : undefined;
    if (g) y += groupH;
    const at = y;
    y += rowH;
    return { r, at, g, i };
  });
  const H = y + padB;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      <defs>
        <marker id={`${id}h`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--viz-axis)" />
        </marker>
      </defs>
      {spec.axis.ticks.map((tk) => (
        <g key={tk}>
          <line x1={X(tk)} x2={X(tk)} y1={padT} y2={H - padB} className={s.grid} />
          <text x={X(tk)} y={H - padB + 16} textAnchor="middle" className={s.tk}>{tk}</text>
        </g>
      ))}
      <text x={padL + pw / 2} y={H - 6} textAnchor="middle" className={s.ax}>{t(spec.axis.label)}</text>
      {side && (
        <g>
          {side.ticks.map((tk) => (
            <g key={`s${tk}`}>
              <line x1={SX(tk)} x2={SX(tk)} y1={padT} y2={H - padB} className={tk === 0 ? s.axis : s.grid} />
              <text x={SX(tk)} y={H - padB + 16} textAnchor="middle" className={s.tk}>{tk}</text>
            </g>
          ))}
          <text x={s0 + sw / 2} y={H - 6} textAnchor="middle" className={s.ax}>{t(side.label)}</text>
        </g>
      )}
      {laid.map(({ r, at, g, i }) => {
        const cy = at + rowH / 2, xa = X(r.a), xb = X(r.b), dir = xb >= xa ? 1 : -1, same = Math.abs(xb - xa) < 12;
        const sv = side?.v[i];
        const data: TipData = {
          title: `${t(r.label)}${r.sub ? ` · ${t(r.sub)}` : ''}`,
          rows: [
            { color: ca, label: t(spec.ends[0].label), v: fmt(r.a) },
            { color: cb, label: t(spec.ends[1].label), v: fmt(r.b) },
            ...(side && sv != null ? [{ label: t(side.label), v: fmtS(sv) }] : []),
          ],
        };
        return (
          <g key={i}>
            {g && <text x={8} y={at - 9} className={s.grp}>{t(g)}</text>}
            <g className={s.row} {...hover(tip, data)}>
              <rect x={0} y={at} width={W} height={rowH} fill="transparent" />
              <text x={padL - 14} y={r.sub ? cy - 2 : cy + 4} textAnchor="end" className={`${s.lbl} ${r.best ? s.bestTxt : ours(t(r.label))}`}>{t(r.label)}</text>
              {r.sub && <text x={padL - 14} y={cy + 13} textAnchor="end" className={s.sub}>{t(r.sub)}</text>}
              {!same && <line x1={xa + dir * 7} x2={xb - dir * 9} y1={cy} y2={cy} stroke="var(--viz-axis)" strokeWidth={2} markerEnd={`url(#${id}h)`} pathLength={1} className={s.animLine} style={delay(i * 90 + 200)} />}
              <circle cx={xa} cy={cy} r={5.5} fill="var(--flow-bg, #fff)" stroke={ca} strokeWidth={2} className={s.animPop} style={delay(i * 90)} />
              <circle cx={xb} cy={cy} r={same ? 6.5 : 6} fill={cb} className={`${s.animPop} ${s.ringed}`} style={delay(i * 90 + 520)} />
              {!same && Math.min(xa, xb) - padL > 22 && <text x={xa - dir * 11} y={cy + 4} textAnchor={dir > 0 ? 'end' : 'start'} className={`${s.sub} ${s.animFade}`} style={delay(i * 90 + 300)}>{fmt(r.a)}</text>}
              <text x={xb + dir * 12} y={cy + 4} textAnchor={dir > 0 ? 'start' : 'end'} className={`${s.vl} ${r.best ? s.bestTxt : ''} ${s.animFade}`} style={delay(i * 90 + 620)}>{fmt(r.b)}</text>
              {side && sv != null && (
                <g>
                  <rect x={Math.min(SX(0), SX(sv))} y={cy - 7} width={Math.max(2, Math.abs(SX(sv) - SX(0)))} height={14} rx={3} fill={side.best === i ? cb : 'var(--viz-c5)'} opacity={side.best === i ? 1 : 0.75} className={`${s.bar} ${s.animFade}`} style={delay(i * 90 + 500)} />
                  <text x={sv >= 0 ? SX(sv) + 6 : SX(sv) - 6} y={cy + 4} textAnchor={sv >= 0 ? 'start' : 'end'} className={`${s.lblSm} ${side.best === i ? s.bestTxt : ''} ${s.animFade}`} style={delay(i * 90 + 650)}>{fmtS(sv)}</text>
                </g>
              )}
            </g>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------------------------------------ predicted ranges */

function Ranges({ spec, t, tip }: ChartProps<RangesSpec>) {
  const W = 720, padL = 150, gap = 22, rowH = 42, padT = 30, padB = 30, n = spec.cols.length;
  const cw = (W - padL - 12 - gap * (n - 1)) / n;
  const H = padT + spec.rows.length * rowH + padB;
  const X = (c: number, v: number) => padL + c * (cw + gap) + (v / 100) * cw;
  const unit = spec.unit ?? '%';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={s.svg} role="img" aria-label={t(spec.title)}>
      {spec.cols.map((c, ci) => (
        <g key={ci}>
          <text x={X(ci, 50)} y={14} textAnchor="middle" className={s.ax}>{t(c)}</text>
          {[0, 50, 100].map((tk) => (
            <g key={tk}>
              <line x1={X(ci, tk)} x2={X(ci, tk)} y1={padT - 6} y2={H - padB} className={tk === 0 ? s.axis : s.grid} />
              <text x={X(ci, tk)} y={H - padB + 16} textAnchor="middle" className={s.tk}>{tk}{tk === 100 ? unit : ''}</text>
            </g>
          ))}
        </g>
      ))}
      {spec.rows.map((r, ri) => {
        const cy = padT + ri * rowH + rowH / 2;
        return (
          <g key={ri}>
            <text x={padL - 14} y={r.sub ? cy - 2 : cy + 4} textAnchor="end" className={`${s.lbl} ${ours(t(r.label))}`}>{t(r.label)}</text>
            {r.sub && <text x={padL - 14} y={cy + 13} textAnchor="end" className={s.sub}>{t(r.sub)}</text>}
            {spec.cols.map((c, ci) => {
              const band = spec.bands[ri]?.[ci], dot = spec.dots?.[ri]?.[ci];
              if (!band && dot == null) return null;
              const data: TipData = {
                title: `${t(r.label)} · ${t(c)}`,
                rows: [
                  ...(band ? [{ color: 'var(--viz-c1)', label: t(spec.names[0]), v: band[0] === band[1] ? `${band[0]}${unit}` : `${band[0]}–${band[1]}${unit}` }] : []),
                  ...(dot != null && spec.names[1] ? [{ color: 'var(--viz-c2)', label: t(spec.names[1]), v: `${Math.round(dot)}${unit}` }] : []),
                ],
              };
              return (
                <g key={ci} className={s.row} {...hover(tip, data)}>
                  <rect x={X(ci, 0)} y={cy - rowH / 2} width={cw} height={rowH} fill="transparent" />
                  {band && <rect x={X(ci, band[0]) - (band[0] === band[1] ? 3 : 0)} y={cy - 8} width={Math.max(6, X(ci, band[1]) - X(ci, band[0]))} height={16} rx={8} className={`${s.band} ${s.animFade}`} style={delay(ri * 80 + ci * 60)} />}
                  {dot != null && <circle cx={X(ci, dot)} cy={cy} r={6} fill="var(--viz-c2)" className={`${s.animPop} ${s.ringed}`} style={delay(700 + ri * 80 + ci * 60)} />}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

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

/* ------------------------------------------------------------ figure chrome */

type FigureData = Spec & {
  switcher?: {
    label: L10n;
    initial: L10n;
    options: { label: L10n; chart: StackSpec | LineSpec }[];
  };
};

export function VizFigure({ src }: { src?: string }) {
  const t = useT();
  const [sourceSpec, setSpec] = useState<FigureData | null>(null);
  const [metric, setMetric] = useState<Rate>('pass');
  const [failed, setFailed] = useState(false);
  // Zero is the static view after changing a chart option.
  const [run, setRun] = useState(1);
  const [spatial, setSpatial] = useState(false);
  const [view, setView] = useState(0);
  const [inView, setInView] = useState(false);
  const [tipState, setTipState] = useState<(TipData & { x: number; y: number }) | null>(null);
  const figRef = useRef<HTMLElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!src) return;
    let live = true;
    fetch(src)
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((j: FigureData) => { if (live) { setView(0); setSpec(j); } })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [src]);

  useEffect(() => {
    const el = figRef.current;
    if (!el || !run || !sourceSpec) return;
    let visible = false;
    let started = false;
    const sync = () => setInView(visible && !document.hidden);
    const threshold = Math.min(0.35, window.innerHeight * 0.25 / Math.max(1, el.offsetHeight));
    const io = new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      // Wait for a meaningful portion of the chart, even for very tall figures.
      started ||= entry.intersectionRatio >= threshold;
      visible = started && entry.isIntersecting;
      sync();
    }, { threshold: [0, threshold] });
    io.observe(el);
    document.addEventListener('visibilitychange', sync);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [run, sourceSpec]);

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
  };

  if (failed) return <figure className={s.viz}><p className={s.err}>Figure data failed to load: {src}</p></figure>;
  const switcher = sourceSpec?.switcher;
  const chartSpec = switcher?.options[view - 1]?.chart ?? sourceSpec;
  const spec = chartSpec?.type === 'pareto' ? rateSpec(chartSpec, metric) : chartSpec;
  if (!spec) return <figure ref={figRef} className={s.viz} aria-busy="true"><div className={s.skeleton} /></figure>;

  const canRotate = spec.type === 'pareto' && spec.rateAxis === 'ring';
  const props = { t, tip, play: !!run && inView, replaying: !!run };
  const chart = spec.type === 'bars' ? <Bars spec={spec} {...props} />
    : spec.type === 'line' ? <Line spec={spec} {...props} />
    : spec.type === 'sharpen' ? <Sharpen spec={spec} {...props} />
    : spec.type === 'planned' ? <Planned spec={spec} {...props} />
    : spec.type === 'stack' ? <Stack spec={spec} {...props} />
    : spec.type === 'heat' ? <Heat spec={spec} {...props} />
    : spec.type === 'scatter' ? <Scatter spec={spec} {...props} />
    : spec.type === 'pareto' ? (canRotate && spatial ? <RateSpace metric={metric} spec={spec} {...props} /> : <Pareto metric={metric} spec={spec} {...props} />)
    : spec.type === 'seq' ? <Seq spec={spec} {...props} />
    : spec.type === 'graph' ? <Graph spec={spec} {...props} />
    : spec.type === 'timeline' ? <Timeline spec={spec} {...props} />
    : spec.type === 'strips' ? <Strips spec={spec} {...props} />
    : spec.type === 'chat' ? <Chat spec={spec} {...props} />
    : spec.type === 'dumbbell' ? <Dumbbell spec={spec} {...props} />
    : spec.type === 'card' ? <Card spec={spec} {...props} />
    : spec.type === 'ranges' ? <Ranges spec={spec} {...props} />
    : <Bins spec={spec} {...props} />;
  const planned = spec.type === 'planned';
  const legend: LegendItem[] = spec.legend ?? (spec.type === 'line' && spec.series.length > 1
    ? spec.series.map((sr) => ({ label: sr.label, color: sr.color, line: true, dash: sr.dash }))
    : spec.type === 'planned'
      ? spec.series.map((sr) => ({ label: sr.label, color: sr.color, line: spec.kind === 'line' }))
      : spec.type === 'stack'
        ? spec.segs.map((sg, j) => {
          // only the colours the bars use: both when PCE and another row have this segment
          const used = [...new Set(spec.rows.filter((r) => r.v[j]).map((r) => rowTone(t(r.label), sg.color)))].sort();
          return { label: sg.label, color: used[0] ?? sg.color, alt: used[1] };
        })
        : spec.type === 'dumbbell'
          ? spec.ends.map((e, i) => ({ label: e.label, color: e.color ?? (i ? 'c2' : 'bad') }))
        : spec.type === 'ranges'
          ? [{ label: spec.names[0], color: 'c3' }, ...(spec.names[1] ? [{ label: spec.names[1], color: 'c2' }] : [])]
        : spec.type === 'scatter' && spec.series.length > 1
          ? spec.series.map((sr) => ({ label: sr.label, color: sr.color }))
          : []);
  const label = spec.num != null ? t({ en: `Figure ${spec.num}.`, zh: `图 ${spec.num}.` }) : '';

  return (
    <figure ref={figRef} aria-label={t(spec.title)}
      className={`${s.viz} ${run ? s.in : ''} ${run && !inView ? s.paused : ''}`}>
      {legend.length > 0 && !(canRotate && spatial) && (
        <div className={s.legend} role="list">
          {legend.map((L, i) => (
            <span key={i} className={s.li} role="listitem">
              <span className={L.dot === 'progress' ? s.keyProgress : L.dot ? (L.dot === 'filled' ? s.keyDot : s.keyRing) : L.line ? (L.dash ? s.keyDash : s.keyLine) : s.keyBox} style={{ '--c': col(L.color), '--c-alt': col(L.alt ?? L.color) } as CSSProperties} />
              {t(L.label) === 'PCE' ? <b className={s.oursKey}>PCE</b> : t(L.label)}
            </span>
          ))}
        </div>
      )}
      <div key={run} className={canRotate ? `${s.body} ${s.adoptionChart}` : s.body}>
        {chart}
        {view === 0 && switcher?.options.map(({ chart: detail }, i) => {
          if (detail.type !== 'stack' || !detail.summary) return null;
          const { title, metric, lastRows } = detail.summary;
          const rows = detail.rows.slice(-lastRows).map(row => ({ ...row, group: title }));
          return <Stack key={i} {...props} spec={{ ...detail, title, metric, rows }} />;
        })}
      </div>
      {switcher && (
        <div className={s.modelChoice} role="group" aria-label={t(switcher.label)}>
          {[switcher.initial, ...switcher.options.map(o => o.label)].map((name, i) => (
            <button key={i} type="button" aria-pressed={view === i}
              onClick={() => { setRun(0); setTipState(null); setView(i); }}>{t(name)}</button>
          ))}
        </div>
      )}
      {canRotate && (
        <div className={s.viewChoice} role="group" aria-label={t({ zh: '图表视角', en: 'Chart view' })}>
          {['2D', '3D'].map((mode, i) => <button type="button" key={mode} aria-pressed={spatial === Boolean(i)}
            onClick={() => { setRun(0); setTipState(null); setSpatial(Boolean(i)); }}>{mode}</button>)}
        </div>
      )}
      {spec.type === 'pareto' && spec.rateAxis && (
        <div className={s.modelChoice} role="group" aria-label={t({ zh: '评价指标', en: 'Outcome metric' })}>
          {rateOptions.map(m => <button key={m} type="button" aria-pressed={metric === m}
            onClick={() => { setRun(0); setTipState(null); setMetric(m); }}>{t(rateLabels[m])}</button>)}
        </div>
      )}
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
      <figcaption className={s.cap}>
        <p>
          {label && <b className={s.num}>{label.replace(/\.$/, '')}</b>}
          <b>{t(spec.title)}</b>
          {/[.。!?！？:：]$/.test(t(spec.title)) ? '' : t({ en: '.', zh: '。' })}
          {spec.type === 'pareto' && spatial && spec.spatialCaption
            ? <> {t(spec.spatialCaption)}</>
            : <>{spec.dek && <> {t(spec.dek)}</>}{spec.caption && <> {t(spec.caption)}</>}</>}
        </p>
        <div className={s.btns}>
          {planned && <span className={s.status}>{t({ en: 'Planned', zh: '计划中' })}</span>}
          {!planned && !(canRotate && spatial) && (
            <button type="button" className={s.btn} onClick={replay} aria-label={t({ en: 'Replay animation', zh: '重播动画' })} title={t({ en: 'Replay', zh: '重播' })}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M13.2 8.4A5.2 5.2 0 1 1 11.6 4.3" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                <path d="M12.4 1.6v3.3H9.1" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
      </figcaption>
    </figure>
  );
}
