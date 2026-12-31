'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { TimelineEvent } from '@/types/timeline';
import { BAR_HEIGHT, barHeight, drawPlot, inkAt, nearness, project, scaleAt, unproject, type Lens, type PlotData, type PlotInk } from './timelineLens';
import { useDragScroll } from './useDragScroll';
import styles from './ContributionTimeline.module.css';

const DAY = 864e5;
/** Days in view. Older ones are reached by scrolling the chart sideways. */
const VIEW = 365;
/** Days the trend line averages over. */
const TREND = 28;
/** Days of room before the first label. */
const LEAD = 7;
/** Days ahead of the view at which an older year is fetched, once the reader has started scrolling. */
const AHEAD = 120;
/** How much the lens spreads the days under it, at rest and under the pointer. */
const REST_POWER = 0.75;
const HOVER_POWER = 1.4;
const READOUT = 28;
const LANE = 24;
const LANES = 3;
const RULER = 34;
/** Room a year's name takes on the ruler. */
const YEAR_WIDTH = 32;
const NARROW = 520;

/** Contributions by ISO date. */
type YearCounts = Map<string, number>;
interface Mark { event: TimelineEvent; day: number; text: string; length: number }
/** Where a label is right now; levels and heights ease towards their targets frame by frame. */
interface Spot { level: number; flip: boolean; y: number; ink: number }

const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const yearOf = (time: number) => new Date(time).getUTCFullYear();
const timeOf = (event: TimelineEvent) => Date.parse(event.date.length === 7 ? `${event.date}-15` : event.date);
const format = (time: number, options: Intl.DateTimeFormatOptions) =>
  new Date(time).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });
const stillMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where the lens rests: on today, moving to the middle of the view as the chart is scrolled back. */
function restCenter(scroll: number, max: number, width: number) {
  const away = Math.min(1, (max - scroll) / (width / 2));
  const start = Math.max(0, 1 - scroll / (width / 2));
  return width * (1 - 0.5 * away - 0.3 * start * away);
}

/**
 * Lanes and sides for the labels of one half of the chart, given where their days are seen: the lane nearest
 * the bars where a label meets no other and no stem crosses text. When `lanes` are not enough, the labels
 * farthest from the lens give way (-1) until it comes closer.
 */
function placeLabels(marks: Mark[], xs: number[], spots: Spot[], center: number, width: number, lanes: number) {
  let shown = marks.map((_, i) => i).filter((i) => xs[i] > -4 && xs[i] < width + 4);
  for (const i of shown) {
    if (xs[i] + marks[i].length > width) spots[i].flip = true;
    else if (xs[i] - marks[i].length < 0) spots[i].flip = false;
  }
  for (;;) {
    const levels = marks.map(() => -1);
    const placed: { x: number; from: number; to: number; level: number }[] = [];
    const order = [
      ...shown.filter((i) => !spots[i].flip).sort((a, b) => xs[b] - xs[a]),
      ...shown.filter((i) => spots[i].flip).sort((a, b) => xs[a] - xs[b]),
    ];
    for (const i of order) {
      const x = xs[i];
      const from = spots[i].flip ? x - marks[i].length : x;
      const to = spots[i].flip ? x : x + marks[i].length;
      const clashes = (level: number) => placed.some((other) => {
        if (other.level === level) return from < other.to + 10 && other.from < to + 10;
        return other.level > level ? other.x > from - 3 && other.x < to + 3 : x > other.from - 3 && x < other.to + 3;
      });
      let level = 0;
      while (level < marks.length && clashes(level)) level += 1;
      placed.push({ x, from, to, level });
      levels[i] = level;
    }
    if (levels.every((level) => level < lanes)) return levels;
    const farthest = shown.reduce((far, i) => (Math.abs(xs[i] - center) > Math.abs(xs[far] - center) ? i : far));
    shown = shown.filter((i) => i !== farthest);
  }
}

/**
 * Papers, projects and posts over daily GitHub contributions, seen through a lens: the days under it spread
 * out, the others recede. It follows the pointer and rests on today; older years lie to the left, reached by
 * scrolling. A native scroller supplies the motion, and everything is redrawn on a stage that stays in view.
 */
export default function ContributionTimeline({ username, events }: { username: string; events: TimelineEvent[] }) {
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const cursor = useRef<HTMLSpanElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  const labels = useRef<HTMLUListElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ width: number; font: string } | null>(null);
  const [today, setToday] = useState(0);
  const [years, setYears] = useState<Record<number, YearCounts>>({});
  const requested = useRef(new Set<number>());
  const [active, setActive] = useState<{ day: number; month?: boolean } | null>(null);
  /** First day in view; null while the chart rests at today. */
  const [scrolled, setScrolled] = useState<number | null>(null);
  /** Lanes the labels need at rest. */
  const [depth, setDepth] = useState({ up: 2, down: 2 });

  useEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    const now = new Date();
    setToday(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const measure = () => {
      const { fontFamily, fontSize } = getComputedStyle(element);
      setLayout({ width: element.clientWidth, font: `500 ${fontSize} ${fontFamily}` });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // label widths change once the web font arrives
    void document.fonts.ready.then(measure);
    return () => observer.disconnect();
  }, []);

  const origin = useMemo(
    () => Math.min(today - (VIEW - 1) * DAY, ...events.map((event) => timeOf(event) - LEAD * DAY)),
    [today, events],
  );
  const days = today ? Math.round((today - origin) / DAY) + 1 : 0;
  const width = layout?.width ?? 0;
  const narrow = width < NARROW;
  const step = width / VIEW;
  const track = days * step;
  const ready = Boolean(today && width);
  const scrollable = ready && days > VIEW;
  const left = scrolled ?? days - VIEW;

  useDragScroll(scroller, scrollable);

  const oldest = Math.max(-TREND, left - TREND - (scrolled === null ? 0 : AHEAD));
  const oldestYear = today ? yearOf(origin + oldest * DAY) : 0;
  useEffect(() => {
    if (!oldestYear) return;
    const missing: number[] = [];
    for (let year = yearOf(today); year >= oldestYear; year -= 1) if (!requested.current.has(year)) missing.push(year);
    if (!missing.length) return;
    missing.forEach((year) => requested.current.add(year));
    fetch(`https://github-contributions-api.jogruber.de/v4/${username}?${missing.map((year) => `y=${year}`).join('&')}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((result: { contributions: { date: string; count: number }[] }) => {
        const loaded: Record<number, YearCounts> = Object.fromEntries(missing.map((year) => [year, new Map()]));
        result.contributions.forEach(({ date, count }) => loaded[Number(date.slice(0, 4))]?.set(date, count));
        setYears((known) => ({ ...known, ...loaded }));
      })
      // offline or rate limited: the labels still show, and the next older year tries again
      .catch(() => missing.forEach((year) => requested.current.delete(year)));
  }, [oldestYear, today, username]);

  const data = useMemo<PlotData>(() => {
    const at = (day: number) => {
      const time = origin + day * DAY;
      const counts = years[yearOf(time)];
      return counts ? counts.get(iso(time)) ?? 0 : null;
    };
    const counts: (number | null)[] = [];
    const trend: (number | null)[] = [];
    const recent: number[] = [];
    let sum = 0;
    for (let day = -TREND; day < days; day += 1) {
      const count = at(day);
      recent.push(count ?? 0);
      sum += count ?? 0;
      if (recent.length > TREND) sum -= recent.shift() ?? 0;
      if (day < 0) continue;
      counts.push(count);
      trend.push(count === null ? null : barHeight(sum / TREND));
    }
    return { counts, trend };
  }, [years, origin, days]);

  const marks = useMemo(() => {
    const context = layout ? document.createElement('canvas').getContext('2d') : null;
    if (context && layout) context.font = layout.font;
    const of = (side: TimelineEvent['side']) => events.filter((event) => event.side === side).flatMap((event): Mark[] => {
      const day = Math.round((timeOf(event) - origin) / DAY);
      const text = (narrow && event.shortLabel) || event.label;
      return day < days ? [{ event, day, text, length: (context?.measureText(text).width ?? text.length * 7) + 6 }] : [];
    });
    return { up: of('up'), down: of('down') };
  }, [layout, events, origin, days, narrow]);
  const all = useMemo(() => [...marks.up, ...marks.down], [marks]);

  const { months, spans } = useMemo(() => {
    const monthList: { day: number; january: boolean; label: string }[] = [];
    const yearList: { year: number; from: number }[] = [];
    for (let day = 0; day < days; day += 1) {
      const date = new Date(origin + day * DAY);
      const first = date.getUTCDate() === 1;
      const january = first && !date.getUTCMonth();
      if (!day || january) yearList.push({ year: date.getUTCFullYear(), from: day });
      if (first) monthList.push({ day, january, label: january ? '' : format(date.getTime(), { month: narrow ? 'narrow' : 'short' }) });
    }
    return { months: monthList, spans: yearList };
  }, [origin, days, narrow]);

  const base = READOUT + depth.up * LANE + 4 + BAR_HEIGHT;
  const height = base + 14 + depth.down * LANE + RULER;

  /* ---------------------------------------------------------------- the stage, frame by frame */

  const lens = useRef({ center: -1, power: REST_POWER });
  const spots = useRef(new Map<TimelineEvent, Spot>());
  const pointer = useRef<number | null>(null);
  /** A label the pointer or keyboard is on: the lens holds still so it cannot slip away. */
  const held = useRef(false);
  const frame = useRef(0);
  const ink = useRef<PlotInk | null>(null);
  const placeReading = useRef(() => {});
  const shown = useRef(active);
  shown.current = active;

  const render = useCallback((settle: boolean): boolean => {
    const element = scroller.current;
    const context = canvas.current?.getContext('2d');
    if (!element || !canvas.current || !context || !ready || !labels.current || !ruler.current) return true;
    const scroll = scrollable ? element.scrollLeft : 0;
    const ratio = window.devicePixelRatio || 1;
    const size = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.current.width !== size[0] || canvas.current.height !== size[1]) [canvas.current.width, canvas.current.height] = size;
    if (!ink.current) {
      const read = getComputedStyle(element);
      ink.current = { ink: read.getPropertyValue('--ink').trim(), accent: read.getPropertyValue('--dither-color-orange').trim(), line: read.getPropertyValue('--dash').trim() };
    }

    let calm = true;
    const ease = (from: number, to: number, pace: number, near: number) => {
      if (settle || Math.abs(to - from) < near) return to;
      calm = false;
      return from + (to - from) * pace;
    };
    const dragging = element.dataset.dragging !== undefined;
    const rest = restCenter(scroll, track - width, width);
    if (lens.current.center < 0) lens.current.center = rest;
    if (!held.current) {
      const aim = pointer.current ?? rest;
      // dragging keeps the day under the hand, so the lens may not lag behind it
      lens.current.center = dragging ? aim : ease(lens.current.center, aim, 0.2, 0.3);
      lens.current.power = ease(lens.current.power, pointer.current === null ? REST_POWER : HOVER_POWER, 0.12, 0.01);
    }
    const view: Lens = { ...lens.current, width };
    const seenAt = (day: number) => project(view, day * step - scroll);
    drawPlot(context, { lens: view, data, ink: ink.current, scroll, step, base, height, ratio });

    // labels
    const items = labels.current.children;
    let index = 0;
    (['up', 'down'] as const).forEach((side) => {
      const list = marks[side];
      const up = side === 'up';
      const xs = list.map((mark) => seenAt(mark.day + 0.5));
      const now = list.map((mark, i) => {
        const known = spots.current.get(mark.event);
        if (known) return known;
        const spot: Spot = { level: -1, flip: xs[i] > width * 0.6, y: NaN, ink: 0 };
        spots.current.set(mark.event, spot);
        return spot;
      });
      const levels = placeLabels(list, xs, now, view.center, width, depth[side]);
      list.forEach((mark, i) => {
        const [stem, text] = items[index].children as unknown as [HTMLElement, HTMLElement];
        index += 1;
        const spot = now[i];
        const level = levels[i];
        const near = nearness(view, xs[i]);
        if (level >= 0) {
          const y = up ? base - BAR_HEIGHT - 4 - (level + 1) * LANE : base + 14 + level * LANE;
          spot.y = Number.isNaN(spot.y) || spot.level < 0 ? y : ease(spot.y, y, 0.22, 0.4);
        }
        spot.level = level;
        spot.ink = ease(spot.ink, level < 0 ? 0 : inkAt(near), 0.25, 0.02);
        const grow = 0.92 + 0.08 * near;
        text.style.transform = `translate(${(spot.flip ? xs[i] - 6 : xs[i] + 6).toFixed(1)}px, ${(spot.y || 0).toFixed(1)}px) ${spot.flip ? 'translateX(-100%) ' : ''}scale(${grow.toFixed(3)})`;
        text.style.transformOrigin = spot.flip ? 'right center' : 'left center';
        text.style.opacity = stem.style.opacity = spot.ink.toFixed(2);
        text.style.pointerEvents = level < 0 ? 'none' : '';
        // a stem stops at the top of its day's bar
        const bar = up ? barHeight(data.counts[mark.day] ?? 0) * scaleAt(near) : 0;
        const [from, to] = up ? [(spot.y || 0) + 2, base - bar - 2] : [base + 1, (spot.y || 0) + 18];
        stem.style.transform = `translate(${xs[i].toFixed(1)}px, ${from.toFixed(1)}px)`;
        stem.style.height = `${Math.max(0, to - from).toFixed(1)}px`;
      });
    });

    // ruler: months, then the years, whose name keeps to the left edge while the year is in view
    const marksOnRuler = ruler.current.children;
    const names = spans.map(({ from }, i) => {
      const next = spans[i + 1] ? seenAt(spans[i + 1].from) : width + YEAR_WIDTH;
      return { x: Math.min(Math.max(0, seenAt(from)), next - YEAR_WIDTH - 4), room: next - Math.max(0, seenAt(from)) > YEAR_WIDTH && seenAt(from) < width - YEAR_WIDTH };
    });
    months.forEach(({ day }, i) => {
      const element_ = marksOnRuler[i] as HTMLElement;
      const x = seenAt(day);
      const visible = x >= 0 && x <= width;
      element_.style.visibility = visible ? '' : 'hidden';
      if (!visible) return;
      const near = nearness(view, x);
      const tick = element_.firstElementChild as HTMLElement;
      const label = element_.lastElementChild as HTMLElement;
      element_.style.transform = `translateX(${x.toFixed(1)}px)`;
      element_.style.opacity = inkAt(near).toFixed(2);
      tick.style.transform = `scaleY(${(0.4 + 0.6 * near).toFixed(2)})`;
      const room = seenAt(day + 30) - x > (narrow ? 13 : 28) && x < width - (narrow ? 8 : 22);
      const covered = names.some((name) => name.room && x < name.x + YEAR_WIDTH && x > name.x - (narrow ? 12 : 26));
      label.style.opacity = room && !covered ? '1' : '0';
    });
    names.forEach((name, i) => {
      const element_ = marksOnRuler[months.length + i] as HTMLElement;
      element_.style.transform = `translateX(${name.x.toFixed(1)}px)`;
      element_.style.visibility = name.room ? '' : 'hidden';
    });

    // the reading under the pointer
    if (pointer.current !== null && !held.current && !dragging) {
      const day = Math.max(0, Math.min(days - 1, Math.floor((unproject(view, pointer.current) + scroll) / step)));
      if (shown.current?.day !== day || shown.current.month) setActive({ day });
    }
    placeReading.current = () => {
      if (!cursor.current || !readout.current) return;
      if (!shown.current) { readout.current.style.transform = ''; return; }
      const x = seenAt(shown.current.day + 0.5);
      cursor.current.style.transform = `translateX(${x.toFixed(1)}px)`;
      readout.current.style.transform = x > width / 2 ? `translateX(${(x - 6).toFixed(1)}px) translateX(-100%)` : `translateX(${(x + 6).toFixed(1)}px)`;
    };
    placeReading.current();
    return calm;
  }, [ready, scrollable, width, height, track, step, base, data, marks, depth, spans, months, days, narrow]);

  const latest = useRef(render);
  latest.current = render;
  const inView = useRef(false);
  const wake = useCallback(() => {
    if (!inView.current || frame.current) return;
    const tick = () => { frame.current = latest.current(stillMotion()) ? 0 : requestAnimationFrame(tick); };
    frame.current = requestAnimationFrame(tick);
  }, []);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const stop = () => {
      inView.current = false;
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return stop();
      inView.current = true;
      wake();
    });
    observer.observe(element);
    return () => { observer.disconnect(); stop(); };
  }, [wake]);

  // rests at today; a resize keeps the same days in view and lays the labels out afresh
  useLayoutEffect(() => {
    if (!scroller.current || !ready) return;
    scroller.current.scrollLeft = scrolled === null ? track : scrolled * step;
    spots.current.clear();
    const view: Lens = { center: restCenter(track - width, track - width, width), power: REST_POWER, width };
    const need = (list: Mark[]) => {
      const xs = list.map((mark) => project(view, (mark.day + 0.5) * step - track + width));
      const levels = placeLabels(list, xs, xs.map((x) => ({ level: -1, flip: x > width * 0.6, y: 0, ink: 0 })), view.center, width, LANES);
      return Math.max(1, ...levels.map((level) => level + 1));
    };
    setDepth({ up: need(marks.up), down: need(marks.down) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, track, step, marks]);
  // new data or a new layout: draw before the browser paints
  useLayoutEffect(() => { if (inView.current && !render(stillMotion())) wake(); }, [render, wake]);
  useLayoutEffect(() => placeReading.current(), [active]);

  // the canvas reads its colours once per scheme
  useEffect(() => {
    const observer = new MutationObserver(() => { ink.current = null; wake(); });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
    return () => observer.disconnect();
  }, [wake]);

  /* ---------------------------------------------------------------- input */

  const onScroll = () => {
    const element = scroller.current;
    if (!element || !scrollable) return;
    const day = Math.max(0, Math.round(element.scrollLeft / step));
    setScrolled(element.scrollLeft >= track - width - 1 || day >= days - VIEW ? null : day);
    wake();
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest('button')) return;
    held.current = Boolean((event.target as Element).closest('a')) && event.currentTarget.dataset.dragging === undefined;
    if (stillMotion() && !held.current) lens.current.power = REST_POWER;
    pointer.current = Math.max(0, Math.min(width, event.clientX - event.currentTarget.getBoundingClientRect().left));
    wake();
  };
  const onPointerLeave = () => {
    pointer.current = null;
    held.current = false;
    setActive(null);
    wake();
  };
  const scrollTo = (target: number) => scroller.current?.scrollTo({ left: target, behavior: stillMotion() ? 'auto' : 'smooth' });
  /** To the start of a year, or on to the one before when it is already there. */
  const goTo = (index: number) => {
    const there = (scroller.current?.scrollLeft ?? 0) <= spans[index].from * step + 2;
    scrollTo(spans[there ? Math.max(0, index - 1) : index].from * step);
  };

  // only once every year in view has arrived; a half total would be wrong
  const total = useMemo(() => {
    const view = data.counts.slice(left, left + VIEW);
    return view.length && !view.includes(null) ? view.reduce<number>((sum, count) => sum + (count ?? 0), 0) : null;
  }, [data, left]);
  const activeCount = active ? data.counts[active.day] ?? null : null;
  const monthYear = (day: number) => format(origin + day * DAY, { month: 'short', year: 'numeric' });

  return (
    <div
      className={styles.timeline}
      style={ready ? { height } : undefined}
      role="group"
      aria-label="Papers, projects and posts over daily GitHub contributions"
    >
      <div
        ref={scroller}
        className={styles.scroller}
        data-scrollable={scrollable ? '' : undefined}
        onScroll={onScroll}
        onPointerMove={onPointerMove}
        onPointerDown={onPointerMove}
        onPointerLeave={onPointerLeave}
        onPointerCancel={onPointerLeave}
      >
        {ready && <div className={styles.track} style={{ width: track }}>
          <div className={styles.stage} style={{ width }}>
            <canvas ref={canvas} className={styles.plot} aria-hidden="true" />
            <div ref={ruler} className={styles.ruler}>
              {months.map(({ day, january, label }) => (
                <span className={styles.month} data-january={january ? '' : undefined} aria-hidden="true" key={day}><i /><span>{label}</span></span>
              ))}
              {spans.map(({ year }, index) => (scrollable
                ? <button type="button" className={styles.year} onClick={() => goTo(index)} key={year}>{year}</button>
                : <span className={styles.year} key={year}>{year}</span>))}
            </div>
            <span ref={cursor} className={styles.cursor} style={{ height: base, opacity: active ? 1 : 0 }} />
            <ul ref={labels} className={styles.labels}>
              {all.map(({ event, day, text }) => {
                const props = {
                  className: styles.label,
                  onPointerEnter: () => setActive({ day, month: event.date.length === 7 }),
                  onFocus: () => {
                    setActive({ day, month: event.date.length === 7 });
                    // reached with Tab, perhaps out of view: bring its day to the middle
                    if (pointer.current === null) scrollTo((day + 0.5) * step - width / 2);
                  },
                  onBlur: () => setActive(null),
                  children: text,
                };
                return (
                  <li key={`${event.date}-${event.label}`}>
                    <span className={styles.stem} />
                    {event.href.startsWith('http')
                      ? <a href={event.href} target="_blank" rel="noreferrer" {...props} />
                      : <Link href={event.href} {...props} />}
                  </li>
                );
              })}
            </ul>
            <span ref={readout} className={styles.readout}>
              {active?.month ? monthYear(active.day)
                : active ? <>{activeCount !== null && <><b>{activeCount}</b> on </>}{format(origin + active.day * DAY, { month: 'short', day: 'numeric', year: scrollable ? 'numeric' : undefined })}</>
                  : <>
                    {total !== null && <><b>{total.toLocaleString('en-US')}</b> GitHub contributions{scrolled === null ? ' in the last year' : ', '}</>}
                    {scrolled !== null && `${monthYear(left)} – ${monthYear(left + VIEW - 1)}`}
                  </>}
            </span>
          </div>
        </div>}
      </div>
    </div>
  );
}
