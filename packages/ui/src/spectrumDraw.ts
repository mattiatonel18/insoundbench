/** Draws a spectrum on a canvas: frequency on a log axis, level in dBV, like an analyzer. */
import type { Harmonic, SpectrumPoint } from './spectrum';
import type { ScopeContext } from './scopeDraw';

export const MIN_FREQUENCY = 20;
export const MAX_FREQUENCY = 20000;
/** Height of the plot, dB. */
export const RANGE_DB = 120;
/** The top of the plot is the highest peak rounded up to this many dB, so the scale does not jitter. */
const TOP_STEP = 20;
const GRID_DB = 20;

const BACKGROUND = '#101418';
const GRID = '#2c3640';
const TRACE = '#4cc9f0';
const MARK = '#f9c74f';
const LABEL = '#8fa1b3';

/** The part of a 2D canvas context that is used here (so a test can give a fake one). */
export interface SpectrumContext extends ScopeContext {
  font: string;
  textAlign: CanvasTextAlign;
  fillText(text: string, x: number, y: number): void;
}

/** x position (0 to 1) of a frequency on the log axis. */
export function frequencyToX(frequency: number): number {
  return Math.log(frequency / MIN_FREQUENCY) / Math.log(MAX_FREQUENCY / MIN_FREQUENCY);
}

/** The level of the top line of the plot for these points: the highest peak, rounded up. */
export function plotTop(points: readonly SpectrumPoint[]): number {
  let peak = -Infinity;
  for (const p of points) {
    if (p.frequency >= MIN_FREQUENCY && p.frequency <= MAX_FREQUENCY && p.db > peak) peak = p.db;
  }
  if (!Number.isFinite(peak)) return 0;
  return Math.ceil(peak / TOP_STEP) * TOP_STEP;
}

/** For each pixel column, the highest level of the bins that fall in it (NaN where there is none). */
export function traceColumns(points: readonly SpectrumPoint[], width: number): Float64Array {
  const columns = new Float64Array(width).fill(Number.NaN);
  for (const p of points) {
    if (p.frequency < MIN_FREQUENCY || p.frequency > MAX_FREQUENCY) continue;
    const x = Math.min(width - 1, Math.floor(frequencyToX(p.frequency) * width));
    if (Number.isNaN(columns[x]!) || p.db > columns[x]!) columns[x] = p.db;
  }
  return columns;
}

function frequencyLabel(frequency: number): string {
  return frequency >= 1000 ? `${frequency / 1000}k` : String(frequency);
}

export function drawSpectrum(
  ctx: SpectrumContext,
  width: number,
  height: number,
  points: readonly SpectrumPoint[] | null,
  harmonics: readonly Harmonic[] = [],
): void {
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, width, height);
  const top = points === null ? 0 : plotTop(points);
  const y = (db: number) => ((top - db) / RANGE_DB) * height;

  ctx.lineWidth = 1;
  ctx.strokeStyle = GRID;
  ctx.fillStyle = LABEL;
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'left';
  ctx.beginPath();
  for (let db = top; db > top - RANGE_DB; db -= GRID_DB) {
    const line = Math.round(y(db)) + 0.5;
    ctx.moveTo(0, line);
    ctx.lineTo(width, line);
  }
  for (const decade of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
    const x = Math.round(frequencyToX(decade) * width) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  ctx.stroke();
  for (let db = top; db > top - RANGE_DB; db -= GRID_DB) ctx.fillText(`${db}`, 3, y(db) + 12);
  ctx.textAlign = 'center';
  for (const f of [100, 1000, 10000]) {
    ctx.fillText(frequencyLabel(f), frequencyToX(f) * width, height - 3);
  }
  if (points === null) return;

  // The harmonics: a tick over each one that was counted.
  ctx.strokeStyle = MARK;
  ctx.beginPath();
  for (const h of harmonics) {
    if (h.frequency < MIN_FREQUENCY || h.frequency > MAX_FREQUENCY) continue;
    const x = Math.round(frequencyToX(h.frequency) * width) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 8);
  }
  ctx.stroke();

  const columns = traceColumns(points, width);
  ctx.strokeStyle = TRACE;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  let drawing = false;
  for (let x = 0; x < width; x++) {
    const db = columns[x]!;
    if (Number.isNaN(db)) {
      drawing = false;
      continue;
    }
    const py = Math.min(height, Math.max(0, y(db)));
    if (drawing) ctx.lineTo(x + 0.5, py);
    else ctx.moveTo(x + 0.5, py);
    drawing = true;
  }
  ctx.stroke();
}
