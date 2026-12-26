import { useEffect, type RefObject } from 'react';

/** Pixels the mouse may wander before a press counts as a drag and not a click. */
const SLOP = 4;
/** Glide after letting go: the time in which the speed falls to 1/e, ms. */
const GLIDE = 325;

/**
 * Lets the mouse drag a sideways scroller, with a glide on release. Touch and trackpads already scroll it
 * natively. While dragging, the element carries `data-dragging`.
 */
export function useDragScroll(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useEffect(() => {
    const element = ref.current;
    if (!element || !enabled) return undefined;
    let pointer = -1;
    let startX = 0;
    let startScroll = 0;
    let dragged = false;
    let trail: { x: number; time: number }[] = [];
    let frame = 0;

    const stop = () => { cancelAnimationFrame(frame); frame = 0; };
    const down = (event: PointerEvent) => {
      stop();
      dragged = false;
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      pointer = event.pointerId;
      startX = event.clientX;
      startScroll = element.scrollLeft;
      trail = [{ x: startX, time: event.timeStamp }];
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      if (!dragged) {
        if (Math.abs(event.clientX - startX) < SLOP) return;
        dragged = true;
        element.dataset.dragging = '';
        element.setPointerCapture(pointer);
      }
      element.scrollLeft = startScroll - (event.clientX - startX);
      trail = [...trail.filter((point) => event.timeStamp - point.time < 80), { x: event.clientX, time: event.timeStamp }];
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointer) return;
      pointer = -1;
      if (!dragged) return;
      delete element.dataset.dragging;
      const recent = trail.filter((point) => event.timeStamp - point.time < 80);
      const [first, last] = [recent[0], recent[recent.length - 1]];
      const speed = first && last && last.time > first.time ? (first.x - last.x) / (last.time - first.time) : 0;
      if (Math.abs(speed) < 0.05 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const from = element.scrollLeft;
      const began = performance.now();
      const glide = (now: number) => {
        const decay = Math.exp(-Math.max(0, now - began) / GLIDE);
        element.scrollLeft = from + speed * GLIDE * (1 - decay);
        frame = decay > 0.01 ? requestAnimationFrame(glide) : 0;
      };
      frame = requestAnimationFrame(glide);
    };
    // letting go over a label must not open it
    const click = (event: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    };
    // links would start a native drag of their own
    const dragStart = (event: DragEvent) => event.preventDefault();

    element.addEventListener('pointerdown', down);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', up);
    element.addEventListener('pointercancel', up);
    element.addEventListener('wheel', stop, { passive: true });
    element.addEventListener('click', click, true);
    element.addEventListener('dragstart', dragStart);
    return () => {
      stop();
      delete element.dataset.dragging;
      element.removeEventListener('pointerdown', down);
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', up);
      element.removeEventListener('pointercancel', up);
      element.removeEventListener('wheel', stop);
      element.removeEventListener('click', click, true);
      element.removeEventListener('dragstart', dragStart);
    };
  }, [ref, enabled]);
}
