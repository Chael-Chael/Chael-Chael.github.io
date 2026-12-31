'use client';

import { useEffect, useRef } from 'react';
import { thresholdAt } from '@/lib/dither';
import styles from './InkFill.module.css';

/** Cell size and the width of the dithered rim, CSS px and cells. */
const CELL = 2;
const RIM = 16;
/** Time to cover the whole button, ms. */
const DURATION = 380;

/**
 * The hover fill of a button spreads from where the pointer came in and draws back when it
 * leaves. Goes inside the link; keyboard focus fills from the middle.
 */
export default function InkFill() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const button = canvas?.parentElement;
    const context = canvas?.getContext('2d');
    if (!canvas || !button || !context) return undefined;

    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let last = 0;
    let radius = 0;
    let target = 0;
    let x = 0;
    let y = 0;

    const draw = (now: number) => {
      const { width, height } = canvas;
      const step = still.matches ? Infinity : ((now - last) / DURATION) * (Math.hypot(width, height) + RIM);
      last = now;
      radius = target > radius ? Math.min(target, radius + step) : Math.max(target, radius - step);
      context.clearRect(0, 0, width, height);
      for (let row = 0; row < height; row += 1) {
        for (let column = 0; column < width; column += 1) {
          const tone = (radius - Math.hypot(column - x, row - y)) / RIM;
          if (tone > thresholdAt('bayer4', column, row)) context.fillRect(column, row, 1, 1);
        }
      }
      frame = radius === target ? 0 : requestAnimationFrame(draw);
      // the button's own ground would show through the antialiased corners of a full fill
      button.style.backgroundColor = !frame && target ? String(context.fillStyle) : '';
    };

    const run = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    };

    // Canvas pixels retain the previous palette while the pointer stays still.
    const scheme = new MutationObserver(() => {
      context.fillStyle = getComputedStyle(canvas).color;
      run();
    });

    const fill = (clientX?: number, clientY?: number) => {
      scheme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
      const box = button.getBoundingClientRect();
      const width = Math.ceil(box.width / CELL) + 2;
      const height = Math.ceil(box.height / CELL) + 2;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        canvas.style.width = `${width * CELL}px`;
        canvas.style.height = `${height * CELL}px`;
      }
      context.fillStyle = getComputedStyle(canvas).color;
      x = clientX === undefined ? width / 2 : (clientX - box.left) / CELL + 1;
      y = clientY === undefined ? height / 2 : (clientY - box.top) / CELL + 1;
      target = Math.hypot(width, height) + RIM;
      run();
    };
    const drain = () => { scheme.disconnect(); target = 0; run(); };

    // a tap would leave the fill stuck, so touch is ignored
    const enter = (event: PointerEvent) => { if (event.pointerType !== 'touch') fill(event.clientX, event.clientY); };
    const leave = (event: PointerEvent) => {
      if (event.pointerType === 'touch' || button.matches(':focus-visible')) return;
      if (radius === target) {
        // full: draw back towards where the pointer went; mid-way the origin stays, or the shape would jump
        const box = button.getBoundingClientRect();
        x = (event.clientX - box.left) / CELL + 1;
        y = (event.clientY - box.top) / CELL + 1;
      }
      drain();
    };
    const focus = () => { if (button.matches(':focus-visible') && !target) fill(); };
    const blur = () => { if (!button.matches(':hover')) drain(); };

    button.addEventListener('pointerenter', enter);
    button.addEventListener('pointerleave', leave);
    button.addEventListener('focus', focus);
    button.addEventListener('blur', blur);
    return () => {
      scheme.disconnect();
      cancelAnimationFrame(frame);
      button.removeEventListener('pointerenter', enter);
      button.removeEventListener('pointerleave', leave);
      button.removeEventListener('focus', focus);
      button.removeEventListener('blur', blur);
    };
  }, []);

  return <canvas className={styles.fill} ref={canvasRef} width={0} height={0} aria-hidden="true" />;
}
