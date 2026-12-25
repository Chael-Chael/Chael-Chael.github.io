'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import styles from './Flow.module.css';

/**
 * The section rail for windows without room for titles, after Orca's message rail
 * (stablyai/orca, native-chat/viewport/rail): one faint 2px tick per section, centered in the window.
 * Pointing at a tick lights it in the accent and shows that one title beside it; its neighbours swell
 * towards it, and the ticks curve like a wheel (equal steps projected on a cylinder: fainter away from the
 * middle). The section being read keeps its dark tick. Scrolling the mouse
 * wheel over the rail steps one section at a time; a click or Enter jumps there.
 */

export interface WheelEntry { id: string; label: string; level: 2 | 3 }

const PITCH = 11; // px between ticks, as in Orca
const HALF_ARC = 1.06; // radians of the cylinder on each side of the middle
const STEP_PX = 48; // wheel delta per section for pixel-mode (trackpad) wheels

const wheelHeight = (count: number) => count * PITCH;
const wheelY = (slot: number, count: number) => {
  const half = wheelHeight(count) / 2;
  return half * (1 + Math.sin(((slot * 2) / count - 1) * HALF_ARC) / Math.sin(HALF_ARC));
};
const wheelDepth = (slot: number, count: number) => Math.cos((((slot + 0.5) * 2) / count - 1) * HALF_ARC);

export default function RailWheel({ entries, active, onJump }: { entries: WheelEntry[]; active: string; onJump: (id: string) => void }) {
  const [focus, setFocus] = useState<number | null>(null);
  const [cap, setCap] = useState(31);
  const ref = useRef<HTMLDivElement>(null);
  const acc = useRef(0);
  const activeIndex = Math.max(0, entries.findIndex((e) => e.id === active));
  const open = focus !== null;
  const center = focus ?? activeIndex;

  // as many ticks as fit in about 60% of the window, odd so the middle one sits at the wheel's front
  useEffect(() => {
    const fit = () => setCap(Math.max(9, Math.floor((window.innerHeight * 0.6) / PITCH) | 1));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const count = Math.min(entries.length, cap);
  const start = Math.min(Math.max(0, center - (count >> 1)), entries.length - count);
  const lit = focus ?? activeIndex;

  // the wheel must not scroll the page, so it needs a non-passive native listener
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      acc.current += e.deltaMode === WheelEvent.DOM_DELTA_LINE ? Math.sign(e.deltaY) * STEP_PX : e.deltaY;
      const steps = Math.trunc(acc.current / STEP_PX);
      if (!steps) return;
      acc.current -= steps * STEP_PX;
      setFocus((f) => Math.min(entries.length - 1, Math.max(0, (f ?? activeIndex) + steps)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [entries.length, activeIndex]);

  const close = () => { setFocus(null); acc.current = 0; };
  const onKey = (e: KeyboardEvent) => {
    const from = focus ?? activeIndex;
    const next = e.key === 'ArrowDown' ? from + 1 : e.key === 'ArrowUp' ? from - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? entries.length - 1 : null;
    if (e.key === 'Escape') { close(); return; }
    if (next === null) return;
    e.preventDefault();
    setFocus(Math.min(entries.length - 1, Math.max(0, next)));
  };

  // keyboard focus follows the lit tick
  useEffect(() => {
    if (focus === null || !ref.current?.contains(document.activeElement)) return;
    ref.current.querySelector<HTMLButtonElement>(`[data-i="${focus}"]`)?.focus({ preventScroll: true });
  }, [focus]);

  // the title card outlives the pointer by its fade. Each visit gets a new card, so it appears at the tick
  // instead of flying in from the last one; within a visit it glides and its text rolls the same way
  const tip = useRef({ visit: 0, open: false, index: 0, roll: 1, y: 0 });
  if (open && !tip.current.open) tip.current.visit += 1;
  if (open && lit !== tip.current.index) tip.current.roll = lit > tip.current.index ? 1 : -1;
  if (open) { tip.current.index = lit; tip.current.y = wheelY(lit - start + 0.5, count); }
  tip.current.open = open;
  const label = entries[tip.current.index]?.label ?? '';
  const tipRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const card = tipRef.current;
    const text = card?.firstElementChild as HTMLElement | null | undefined;
    if (card && text) card.style.width = `${text.offsetWidth + 23}px`; // 10px padding and 1px border a side, 1px for rounding
  }, [label, open]);

  if (!count) return null;

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-orientation="vertical"
      aria-label="Sections"
      className={styles.wheel}
      style={{ height: wheelHeight(count) }}
      onPointerLeave={close}
      onKeyDown={onKey}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(); }}
    >
      <span className={styles.wheelCount} data-open={open} style={{ bottom: '100%' }}>{lit}</span>
      {entries.slice(start, start + count).map((entry, slot) => {
        const i = start + slot;
        const depth = wheelDepth(slot, count);
        const on = i === lit;
        const here = entry.id === active;
        const swell = Math.exp(-((i - lit) ** 2) / 5);
        const width = open ? (on ? 24 : (8 + 12 * swell) * depth) : on ? 14 : entry.level === 2 ? 10 : 7;
        const opacity = open ? (on || here ? 1 : depth ** 2 * (0.3 + 0.4 * swell)) : on ? 0.85 : 0.22;
        return (
          <button
            key={entry.id}
            type="button"
            data-i={i}
            tabIndex={on ? 0 : -1}
            aria-label={entry.label}
            aria-current={here ? 'true' : undefined}
            data-lit={open && on ? '' : undefined}
            style={{ height: wheelY(slot + 1, count) - wheelY(slot, count) }}
            onPointerMove={(e) => { if (e.pointerType !== 'touch' && focus !== i) setFocus(i); }}
            onFocus={() => { if (focus !== i) setFocus(i); }}
            onClick={() => { onJump(entry.id); close(); }}
          >
            <i style={{ width, opacity } as CSSProperties} />
          </button>
        );
      })}
      <span className={styles.wheelCount} data-open={open} style={{ top: '100%' }}>{entries.length - lit - 1}</span>
      {tip.current.visit > 0 && (
        <span key={tip.current.visit} ref={tipRef} className={styles.wheelTip} data-open={open} aria-hidden="true" style={{ transform: `translateY(calc(${tip.current.y}px - 50%))` }}>
          <span key={tip.current.index} data-roll={tip.current.roll}>{label}</span>
        </span>
      )}
    </div>
  );
}
