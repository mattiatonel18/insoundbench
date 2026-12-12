/** Draws a frequency response: the gain in dB over the phase in degrees, on a log frequency axis. */
import type { ResponsePoint } from './response';
import type { SpectrumContext } from './spectrumDraw';

const BACKGROUND = '#101418';
const GRID = '#2c3640';
const GAIN = '#4cc9f0';
const PHASE = '#f9c74f';
const LABEL = '#8fa1b3';
const BAND = '#6b7d90';
/** Top of the audio band, Hz: a line marks it when the plot goes past it. */
export const AUDIO_BAND_END = 20000;
const GAIN_STEP = 10;
/** Share of the height taken by the gain plot (the rest is the phase). */
export const GAIN_SHARE = 0.62;

export interface GainScale {
  /** dB at the top line. */
  top: number;
  /** dB at the bottom line. */
  bottom: number;
}

/** A scale with round lines that holds all the gains, at least 40 dB high. */
export function gainScale(points: readonly ResponsePoint[]): GainScale {
  const gains = points.map((p) => p.gainDb).filter((g) => Number.isFinite(g));
  if (gains.length === 0) return { top: 10, bottom: -30 };
  // A line at least 1 dB above the highest gain, so the trace does not run along the border.
  const top = Math.ceil((Math.max(...gains) + 1) / GAIN_STEP) * GAIN_STEP;
  const lowest = Math.floor(Math.min(...gains) / GAIN_STEP) * GAIN_STEP;
  // `|| 0` turns a negative zero into a zero (the rounding of a small negative gain gives -0).
  return { top: top || 0, bottom: Math.min(lowest, top - 40) || 0 };
}

/** x position (0 to 1) of a frequency on the log axis between `first` and `last`. */
export function responseX(frequency: number, first: number, last: number): number {
  return Math.log(frequency / first) / Math.log(last / first);
}

function labelFor(frequency: number): string {
  return frequency >= 1000 ? `${frequency / 1000}k` : String(frequency);
}

export function drawResponse(
  ctx: SpectrumContext,
  width: number,
  height: number,
  points: readonly ResponsePoint[] | null,
): void {
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, width, height);
  const gainHeight = height * GAIN_SHARE;
  const first = points && points.length > 1 ? points[0]!.frequency : 20;
  const last = points && points.length > 1 ? points[points.length - 1]!.frequency : 20000;
  const scale = points === null ? gainScale([]) : gainScale(points);
  const gainY = (db: number) => ((scale.top - db) / (scale.top - scale.bottom)) * (gainHeight - 4);
  const phaseTop = gainHeight + 4;
  const phaseY = (degrees: number) => phaseTop + ((180 - degrees) / 360) * (height - phaseTop - 14);

  ctx.lineWidth = 1;
  ctx.strokeStyle = GRID;
  ctx.fillStyle = LABEL;
  ctx.font = '11px sans-serif';
  ctx.textAlign = 'left';
  ctx.beginPath();
  for (let db = scale.top; db >= scale.bottom; db -= GAIN_STEP) {
    const y = Math.round(gainY(db)) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  for (const degrees of [180, 90, 0, -90, -180]) {
    const y = Math.round(phaseY(degrees)) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  const marks: number[] = [];
  for (let decade = 1; decade <= 1e6; decade *= 10) {
    for (const m of [1, 2, 5]) {
      const f = decade * m;
      if (f >= first && f <= last) marks.push(f);
    }
  }
  for (const f of marks) {
    const x = Math.round(responseX(f, first, last) * width) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height - 14);
  }
  ctx.stroke();
  for (let db = scale.top; db >= scale.bottom; db -= GAIN_STEP) {
    if ((scale.top - db) % (2 * GAIN_STEP) === 0)
      ctx.fillText(`${db} dB`, 3, db === scale.top ? gainY(db) + 12 : gainY(db) - 3);
  }
  for (const degrees of [90, 0, -90]) ctx.fillText(`${degrees}°`, 3, phaseY(degrees) - 2);
  ctx.textAlign = 'center';
  for (const f of marks) {
    if (String(f).startsWith('1'))
      ctx.fillText(
        labelFor(f),
        Math.min(width - 10, Math.max(10, responseX(f, first, last) * width)),
        height - 2,
      );
  }
  if (first < AUDIO_BAND_END && last > AUDIO_BAND_END) {
    const x = Math.round(responseX(AUDIO_BAND_END, first, last) * width) + 0.5;
    ctx.strokeStyle = BAND;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height - 14);
    ctx.stroke();
    ctx.fillStyle = BAND;
    ctx.textAlign = 'right';
    ctx.fillText('20k', x - 3, height - 2);
  }
  if (points === null || points.length === 0) return;

  const trace = (
    color: string,
    y: (p: ResponsePoint) => number,
    usable: (p: ResponsePoint) => boolean,
    wraps = false,
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.75;
    ctx.beginPath();
    let before: ResponsePoint | null = null;
    for (const p of points) {
      if (!usable(p)) {
        before = null;
        continue;
      }
      const x = responseX(p.frequency, first, last) * width;
      // The phase jumps by 360° where it wraps: do not join the two sides.
      const join = before !== null && !(wraps && Math.abs(p.phase - before.phase) > 180);
      if (join) ctx.lineTo(x, y(p));
      else ctx.moveTo(x, y(p));
      before = p;
    }
    ctx.stroke();
  };
  trace(
    GAIN,
    (p) => Math.min(gainHeight, Math.max(0, gainY(p.gainDb))),
    (p) => Number.isFinite(p.gainDb),
  );
  trace(
    PHASE,
    (p) => phaseY(p.phase),
    () => true,
    true,
  );
}
