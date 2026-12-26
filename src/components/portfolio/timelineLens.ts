import { isInked } from '@/lib/dither';

export const BAR_HEIGHT = 112;
/** Contributions at which a bar stops growing, so one busy day does not flatten the rest. */
const CAP = 30;
export const barHeight = (count: number) => (Math.min(count, CAP) / CAP) * BAR_HEIGHT;

/** How far the chart curves away from the lens, as on the article rail's wheel (radians at one view's distance). */
const ARC = 1.15;

/**
 * A fisheye over `width` px. The point under `center` and both edges stay where they are, so whatever is
 * under the pointer stays under it; days near the center are spread by `power + 1`, days at the edges squeezed.
 */
export interface Lens { center: number; power: number; width: number }

/** Flat position to seen position. */
export function project({ center, power, width }: Lens, x: number) {
  const side = x < center ? center : width - center;
  if (side < 0.5) return x;
  const t = Math.abs(x - center) / side;
  // past the edge it runs on straight at the edge's own pace
  const seen = t > 1 ? 1 + (t - 1) / (power + 1) : ((power + 1) * t) / (power * t + 1);
  return center + Math.sign(x - center) * side * seen;
}

/** Seen position back to flat position, inside the view. */
export function unproject({ center, power, width }: Lens, seen: number) {
  const side = seen < center ? center : width - center;
  if (side < 0.5) return seen;
  const h = Math.min(1, Math.abs(seen - center) / side);
  return center + (Math.sign(seen - center) * side * h) / (power + 1 - power * h);
}

/** 1 at the lens, 0 a whole view away: drives height, size and ink. */
export function nearness({ center, width }: Lens, seen: number) {
  const angle = Math.min(1, Math.abs(seen - center) / width) * ARC;
  return (Math.cos(angle) - Math.cos(ARC)) / (1 - Math.cos(ARC));
}
export const scaleAt = (near: number) => 0.68 + 0.32 * near;
export const inkAt = (near: number) => 0.42 + 0.58 * near;

export interface PlotData { counts: (number | null)[]; trend: (number | null)[] }
export interface PlotInk { ink: string; accent: string; line: string }

let dots: HTMLCanvasElement | null = null;

/** Draws the days in view through the lens: dotted area, bars, baseline and trend. */
export function drawPlot(
  context: CanvasRenderingContext2D,
  { lens, data, ink, scroll, step, base, height, ratio }: { lens: Lens; data: PlotData; ink: PlotInk; scroll: number; step: number; base: number; height: number; ratio: number },
) {
  const { width } = lens;
  const days = data.counts.length;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);

  // the area's dots are about 1px and whole device pixels, or they come out uneven
  const cell = Math.max(1, Math.round(ratio)) / ratio;
  const floor = Math.round(base * ratio) / ratio;
  // drawn small, one pixel a dot, and blown up in one go: thousands of little rectangles are too slow to animate
  const columns = Math.ceil(width / cell);
  const rows = Math.ceil(BAR_HEIGHT / cell);
  dots ??= document.createElement('canvas');
  if (dots.width !== columns || dots.height !== rows) { dots.width = columns; dots.height = rows; }
  const small = dots.getContext('2d');
  if (small) {
    small.fillStyle = ink.accent;
    const colour = parseInt(String(small.fillStyle).slice(1), 16);
    const image = small.createImageData(columns, rows);
    for (let column = 0; column < columns; column += 1) {
      const seen = (column + 0.5) * cell;
      const day = Math.floor((unproject(lens, seen) + scroll) / step);
      const value = data.trend[Math.max(0, Math.min(days - 1, day))];
      if (!value) continue;
      const near = nearness(lens, seen);
      const tall = Math.min(rows, Math.floor((value * scaleAt(near)) / cell));
      const alpha = Math.round(255 * inkAt(near));
      for (let row = 0; row < tall; row += 1) {
        if (!isInked('bayer4', column, row, 0.1 + 0.85 * ((row + 1) / tall))) continue;
        const at = ((rows - 1 - row) * columns + column) * 4;
        image.data[at] = colour >> 16;
        image.data[at + 1] = (colour >> 8) & 255;
        image.data[at + 2] = colour & 255;
        image.data[at + 3] = alpha;
      }
    }
    small.putImageData(image, 0, 0);
    context.imageSmoothingEnabled = false;
    context.drawImage(dots, 0, floor - rows * cell, columns * cell, rows * cell);
  }

  const first = Math.max(0, Math.floor(scroll / step));
  const last = Math.min(days - 1, Math.ceil((scroll + width) / step));
  context.fillStyle = ink.ink;
  for (let day = first; day <= last; day += 1) {
    const count = data.counts[day];
    if (!count) continue;
    const from = project(lens, day * step - scroll);
    const pitch = project(lens, (day + 1) * step - scroll) - from;
    const near = nearness(lens, from + pitch / 2);
    // never as wide as a day, or busy weeks merge into one block
    const bar = Math.min(Math.max(1.1, pitch * 0.6), pitch * 0.7);
    const tall = Math.max(1.5, barHeight(count) * scaleAt(near));
    context.globalAlpha = inkAt(near);
    context.fillRect(from + (pitch - bar) / 2, base - tall, bar, tall);
  }

  context.globalAlpha = 1;
  context.fillStyle = ink.line;
  context.fillRect(0, floor, width, 1);

  context.strokeStyle = ink.accent;
  context.lineWidth = 1.5;
  context.lineJoin = 'round';
  // in short runs, since the ink changes along the line
  let run = 0;
  let before: [number, number] | null = null;
  context.beginPath();
  for (let day = Math.max(0, first - 1); day <= last + 1; day += 1) {
    const value = day <= last ? data.trend[day] : null;
    const seen = project(lens, (day + 0.5) * step - scroll);
    const near = nearness(lens, seen);
    if (value === null || run === 12) {
      if (run) { context.stroke(); context.beginPath(); }
      if (before && value !== null) context.moveTo(...before);
      run = 0;
    }
    if (value === null) { before = null; continue; }
    if (!run) context.globalAlpha = inkAt(near);
    const point: [number, number] = [seen, base - value * scaleAt(near)];
    if (before) context.lineTo(...point); else context.moveTo(...point);
    before = point;
    run += 1;
  }
  context.globalAlpha = 1;
}
