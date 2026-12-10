/** Draws a `ScopeView` on a canvas. The screen is always dark, like the one of an oscilloscope. */
import { DIVISIONS_X, DIVISIONS_Y, type ScopeView, type Trigger } from './scope';

/** The colors of the traces, in the order of the nets. Each is also named in the legend. */
export const TRACE_COLORS = [
  '#4cc9f0',
  '#f9c74f',
  '#90be6d',
  '#ff6b9d',
  '#f8961e',
  '#b197fc',
  '#e9ecef',
  '#38d9a9',
] as const;

const BACKGROUND = '#101418';
const GRID = '#2c3640';
const AXIS = '#46576a';

/** The part of a 2D canvas context that is used here (so a test can give a fake one). */
export interface ScopeContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  stroke(): void;
  fill(): void;
}

/** Draws the grid and, if there is a view, its traces and the trigger level. */
export function drawScope(
  ctx: ScopeContext,
  width: number,
  height: number,
  view: ScopeView | null,
  trigger?: Trigger,
): void {
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, width, height);

  ctx.lineWidth = 1;
  ctx.strokeStyle = GRID;
  ctx.beginPath();
  for (let i = 1; i < DIVISIONS_X; i++) {
    const x = Math.round((i * width) / DIVISIONS_X) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  for (let j = 1; j < DIVISIONS_Y; j++) {
    const y = Math.round((j * height) / DIVISIONS_Y) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // The axis of zero volts.
  ctx.strokeStyle = AXIS;
  ctx.beginPath();
  const zero = Math.round(height / 2) + 0.5;
  ctx.moveTo(0, zero);
  ctx.lineTo(width, zero);
  ctx.stroke();

  if (view === null) return;
  const perVolt = height / DIVISIONS_Y / view.voltsPerDiv;
  const yOf = (volts: number) => height / 2 - volts * perVolt;

  ctx.lineWidth = 1.5;
  view.traces.forEach((trace, index) => {
    const points = trace.points;
    if (points.length < 4) return;
    ctx.strokeStyle = TRACE_COLORS[index % TRACE_COLORS.length]!;
    ctx.beginPath();
    ctx.moveTo(points[0]!, yOf(points[1]!));
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i]!, yOf(points[i + 1]!));
    ctx.stroke();
  });

  // A small arrow at the right edge for the trigger level (of the first trace).
  const first = view.traces[0];
  if (trigger !== undefined && trigger.edge !== 'off' && first !== undefined) {
    const y = yOf(trigger.level - first.offset);
    if (y >= 0 && y <= height) {
      ctx.fillStyle = TRACE_COLORS[0];
      ctx.beginPath();
      ctx.moveTo(width, y);
      ctx.lineTo(width - 8, y - 5);
      ctx.lineTo(width - 8, y + 5);
      ctx.closePath();
      ctx.fill();
    }
  }
}
