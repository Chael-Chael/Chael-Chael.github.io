'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { isInked } from '@/lib/dither';
import type { TimelineEvent } from '@/types/timeline';
import styles from './ContributionTimeline.module.css';

const DAY = 864e5;
const DAYS = 365;
const TREND = 28;
/** Contributions at which a bar stops growing, so one busy day does not flatten the rest. */
const CAP = 30;
const BAR_HEIGHT = 112;
const READOUT = 28;
const LANE = 24;
const NARROW = 520;

interface Placed {
  event: TimelineEvent;
  day: number;
  x: number;
  text: string;
  flip: boolean;
  from: number;
  to: number;
  level: number;
}

const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
const format = (time: number, options: Intl.DateTimeFormatOptions) =>
  new Date(time).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });
const barHeight = (count: number) => (Math.min(count, CAP) / CAP) * BAR_HEIGHT;

/** A label takes the lane nearest the bars where it meets no other label and no stem crosses text. */
function placeLabels(items: Omit<Placed, 'level'>[]): Placed[] {
  const order = [
    ...items.filter((item) => !item.flip).sort((a, b) => b.x - a.x),
    ...items.filter((item) => item.flip).sort((a, b) => a.x - b.x),
  ];
  const placed: Placed[] = [];
  for (const item of order) {
    const clashes = (level: number) => placed.some((other) => {
      if (other.level === level) return item.from < other.to + 10 && other.from < item.to + 10;
      const [upper, lower] = other.level > level ? [other, item] : [item, other];
      return upper.x > lower.from - 3 && upper.x < lower.to + 3;
    });
    let level = 0;
    while (level < items.length && clashes(level)) level += 1;
    placed.push({ ...item, level });
  }
  return placed;
}

export default function ContributionTimeline({ username, events }: { username: string; events: TimelineEvent[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ width: number; font: string; cell: number } | null>(null);
  const [today, setToday] = useState(0);
  const [counts, setCounts] = useState<Map<string, number> | null>(null);
  const [active, setActive] = useState<{ day: number; month?: boolean } | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const now = new Date();
    setToday(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const measure = () => {
      const { fontFamily, fontSize } = getComputedStyle(element);
      // the area's dither cell: about 1px, and whole device pixels, or the dots come out uneven
      const cell = Math.max(1, Math.round(devicePixelRatio)) / devicePixelRatio;
      setLayout({ width: element.clientWidth, font: `500 ${fontSize} ${fontFamily}`, cell });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // label widths change once the web font arrives
    void document.fonts.ready.then(measure);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const year = new Date().getFullYear();
    fetch(`https://github-contributions-api.jogruber.de/v4/${username}?y=${year}&y=${year - 1}`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((data: { contributions: { date: string; count: number }[] }) => {
        setCounts(new Map(data.contributions.map(({ date, count }) => [date, count])));
      })
      .catch(() => { /* offline or rate limited: the labels still show */ });
    return () => controller.abort();
  }, [username]);

  const start = today - (DAYS - 1) * DAY;
  const width = layout?.width ?? 0;
  const cell = layout?.cell ?? 1;
  const narrow = width < NARROW;
  const step = width / DAYS;

  const lanes = useMemo(() => {
    if (!layout || !today) return null;
    const context = document.createElement('canvas').getContext('2d');
    if (context) context.font = layout.font;
    const place = (side: TimelineEvent['side']) => placeLabels(events.filter((event) => event.side === side).flatMap((event) => {
      const time = Date.parse(event.date.length === 7 ? `${event.date}-15` : event.date);
      const day = Math.round((time - start) / DAY);
      if (day < 0 || day >= DAYS) return [];
      const x = (day + 0.5) * step;
      const text = (narrow && event.shortLabel) || event.label;
      const length = (context?.measureText(text).width ?? text.length * 7) + 6;
      const flip = x + length > width || (x > width * 0.6 && x - length >= 0);
      return [{ event, day, x, text, flip, from: flip ? x - length : x, to: flip ? x : x + length }];
    }));
    return { up: place('up'), down: place('down') };
  }, [layout, today, events, start, step, narrow, width]);

  const { bars, trend, area, total } = useMemo(() => {
    if (!counts || !today || !width) return { bars: '', trend: '', area: '', total: 0 };
    const at = (day: number) => counts.get(iso(start + day * DAY)) ?? 0;
    const size = narrow ? 7 : 1;
    const barWidth = narrow ? step * size - 2 : Math.max(1.1, step * 0.6);
    let barPath = '';
    let trendPath = '';
    const heights: number[] = [];
    let sum = 0;
    let all = 0;
    for (let day = 0; day < DAYS; day += size) {
      const length = Math.min(size, DAYS - day);
      let value = 0;
      for (let i = 0; i < length; i += 1) value += at(day + i);
      if (value) {
        const height = Math.max(1.5, barHeight(value / length));
        barPath += `M${(day * step).toFixed(2)} 0v${-height.toFixed(1)}h${barWidth.toFixed(2)}V0z`;
      }
    }
    for (let day = -TREND; day < 0; day += 1) sum += at(day);
    for (let day = 0; day < DAYS; day += 1) {
      const count = at(day);
      sum += count - at(day - TREND);
      all += count;
      trendPath += `${day ? 'L' : 'M'}${((day + 0.5) * step).toFixed(1)} ${(-barHeight(sum / TREND)).toFixed(1)}`;
      heights.push(barHeight(sum / TREND));
    }
    // the area under the trend: nearly solid at the line, thinning out down to the baseline
    let areaPath = '';
    const columns = Math.floor(width / cell);
    const rowsAt = Array.from({ length: columns }, (_, column) => Math.floor(heights[Math.min(DAYS - 1, Math.floor((column * cell) / step))] / cell));
    for (let row = 0; row < Math.max(...rowsAt, 0); row += 1) {
      let from = -1;
      for (let column = 0; column <= columns; column += 1) {
        const rows = rowsAt[column] ?? 0;
        const inked = row < rows && isInked('bayer4', column, row, 0.1 + 0.85 * ((row + 1) / rows));
        if (inked && from < 0) from = column;
        if (!inked && from >= 0) {
          const run = ((column - from) * cell).toFixed(3);
          areaPath += `M${(from * cell).toFixed(3)} ${(-row * cell).toFixed(3)}h${run}v${(-cell).toFixed(3)}h-${run}z`;
          from = -1;
        }
      }
    }
    return { bars: barPath, trend: trendPath, area: areaPath, total: all };
  }, [counts, today, start, step, narrow, width, cell]);

  const depth = (placed?: Placed[]) => Math.max(0, ...(placed ?? []).map((item) => item.level + 1));
  const base = READOUT + depth(lanes?.up) * LANE + 4 + BAR_HEIGHT;
  const height = base + 14 + depth(lanes?.down) * LANE + 22;

  const months = [];
  if (today && width) {
    for (let day = 0; day < DAYS; day += 1) {
      const time = start + day * DAY;
      if (new Date(time).getUTCDate() === 1 && (day + 14) * step < width) months.push({ day, time });
    }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as Element).closest('a')) return;
    const { left } = event.currentTarget.getBoundingClientRect();
    setActive({ day: Math.max(0, Math.min(DAYS - 1, Math.floor((event.clientX - left) / step))) });
  };

  const activeCount = active && counts ? counts.get(iso(start + active.day * DAY)) ?? 0 : null;
  const activeX = active ? (active.day + 0.5) * step : 0;

  const renderLabel = (item: Placed) => {
    const { event, day, x, text, flip, level } = item;
    const up = event.side === 'up';
    const top = up ? base - BAR_HEIGHT - 4 - (level + 1) * LANE : base + 14 + level * LANE;
    // a stem stops at the top of its day's bar; on narrow screens bars are weekly, so it runs to the baseline
    const barTop = up && !narrow && counts ? barHeight(counts.get(iso(start + day * DAY)) ?? 0) : 0;
    const show = () => setActive({ day, month: event.date.length === 7 });
    const props = {
      className: styles.label,
      style: { top, left: flip ? undefined : x + 6, right: flip ? width - x + 6 : undefined },
      onPointerEnter: show,
      onFocus: show,
      onBlur: () => setActive(null),
      children: text,
    };
    return (
      <li key={`${event.date}-${event.label}`}>
        <span
          className={styles.stem}
          style={{ left: x, top: up ? top + 2 : base + 1, height: up ? base - barTop - top - 4 : top + 18 - base }}
        />
        {event.href.startsWith('http')
          ? <a href={event.href} target="_blank" rel="noreferrer" {...props} />
          : <Link href={event.href} {...props} />}
      </li>
    );
  };

  return (
    <div
      ref={box}
      className={styles.timeline}
      style={lanes ? { height } : undefined}
      role="group"
      aria-label="Papers, projects and posts over daily GitHub contributions, last 12 months"
      onPointerMove={onPointerMove}
      onPointerDown={onPointerMove}
      onPointerLeave={() => setActive(null)}
    >
      {lanes && <>
        <svg className={styles.plot} aria-hidden="true">
          <g transform={`translate(0 ${base})`}>
            {/* the nudge keeps dot edges off half pixels at 125% to 175% zoom, where they would round unevenly */}
            <path className={styles.area} d={area} transform={`translate(${cell / 8} ${cell / 8})`} />
            <path className={styles.bars} d={bars} />
            <path className={styles.baseline} d={`M0 .5H${width}`} />
            <path className={styles.trend} d={trend} />
          </g>
        </svg>
        {months.map(({ day, time }) => (
          <span className={styles.month} style={{ left: day * step }} aria-hidden="true" key={time}>
            {format(time, { month: narrow ? 'narrow' : 'short' })}
          </span>
        ))}
        {active && <span className={styles.cursor} style={{ left: activeX, height: base }} />}
        <ul className={styles.labels}>{[...lanes.up, ...lanes.down].sort((a, b) => a.day - b.day).map(renderLabel)}</ul>
        <span
          className={styles.readout}
          style={!active ? { left: 0 } : activeX > width / 2 ? { right: width - activeX + 6 } : { left: activeX + 6 }}
        >
          {active?.month ? format(start + active.day * DAY, { month: 'short', year: 'numeric' })
            : active ? <>{activeCount !== null && <><b>{activeCount}</b> on </>}{format(start + active.day * DAY, { month: 'short', day: 'numeric' })}</>
              : counts && <><b>{total.toLocaleString('en-US')}</b> GitHub contributions in the last year</>}
        </span>
      </>}
    </div>
  );
}
