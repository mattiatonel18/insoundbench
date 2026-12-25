/**
 * The oscilloscope's logic, without any drawing: the buffer that keeps the last samples of each
 * probe, the trigger, the scales and the measurements. `scopeDraw.ts` draws what this computes.
 */

/** Divisions of the screen, as on a bench oscilloscope. */
export const DIVISIONS_X = 10;
export const DIVISIONS_Y = 8;

/** Seconds per division the person can choose. */
export const TIME_PER_DIV = [0.0001, 0.0002, 0.0005, 0.001, 0.002, 0.005, 0.01, 0.02] as const;

/** Volts per division the person can choose. */
export const VOLTS_PER_DIV = [
  0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10,
] as const;

/** How much of the screen is before the trigger point. */
const PRE_TRIGGER = 0.1;

/** The last samples of each probed net, kept in order and without gaps. */
export class ScopeBuffer {
  private nets_: string[] = [];
  private data: Float32Array[] = [];
  private length_ = 0;
  private next = -1;

  /** @param capacity How many samples are kept for each net. */
  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('The capacity must be a positive integer');
    }
  }

  get nets(): readonly string[] {
    return this.nets_;
  }

  /** How many samples each net has now. */
  get length(): number {
    return this.length_;
  }

  /** The samples of a net, oldest first (a view: it changes with the next `push`). */
  trace(net: string): Float32Array | null {
    const i = this.nets_.indexOf(net);
    return i < 0 ? null : this.data[i]!.subarray(0, this.length_);
  }

  clear(): void {
    this.length_ = 0;
    this.next = -1;
  }

  /**
   * Adds a frame. A frame for other nets, or one that does not follow the previous one (frames
   * were lost), starts the buffer again: the samples kept are always contiguous.
   */
  push(nets: readonly string[], startSample: number, data: readonly Float32Array[]): void {
    if (nets.length === 0 || data.length !== nets.length) return;
    const same = nets.length === this.nets_.length && nets.every((n, i) => n === this.nets_[i]);
    if (!same) {
      this.nets_ = [...nets];
      this.data = nets.map(() => new Float32Array(this.capacity));
      this.clear();
    } else if (startSample !== this.next) {
      this.clear();
    }
    const frame = data[0]!.length;
    const keep = Math.min(frame, this.capacity);
    const skip = frame - keep;
    const overflow = Math.max(0, this.length_ + keep - this.capacity);
    for (let i = 0; i < data.length; i++) {
      const target = this.data[i]!;
      if (overflow > 0) target.copyWithin(0, overflow, this.length_);
      target.set(data[i]!.subarray(skip), this.length_ - overflow);
    }
    this.length_ = this.length_ - overflow + keep;
    this.next = startSample + frame;
  }
}

/** How a trace starts: on a crossing of a level, or as soon as there are samples. */
export interface Trigger {
  edge: 'off' | 'rising' | 'falling';
  /** The level, in volts. */
  level: number;
}

/**
 * Where the screen starts in `samples`. With a trigger, the latest crossing of the level that
 * leaves a whole screen after it (the crossing is a little after the left edge). Returns null if
 * there is no such crossing: the caller then shows the latest samples, untriggered.
 */
export function findTriggerStart(
  samples: Float32Array,
  windowLength: number,
  trigger: Trigger,
): number | null {
  if (trigger.edge === 'off' || windowLength < 2) return null;
  const before = Math.floor(windowLength * PRE_TRIGGER);
  const last = samples.length - windowLength + before;
  for (let i = last; i >= Math.max(before, 1); i--) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    const crossed =
      trigger.edge === 'rising'
        ? a < trigger.level && b >= trigger.level
        : a > trigger.level && b <= trigger.level;
    if (crossed) return i - before;
  }
  return null;
}

/** How many samples the screen covers. */
export function windowSamples(timePerDiv: number, sampleRate: number): number {
  return Math.max(2, Math.round(timePerDiv * DIVISIONS_X * sampleRate));
}

/** The smallest volts per division with which a peak fits on the screen (with some margin). */
export function suggestVoltsPerDiv(peak: number): number {
  const half = DIVISIONS_Y / 2;
  for (const step of VOLTS_PER_DIV) {
    if (peak <= step * (half - 0.4)) return step;
  }
  return VOLTS_PER_DIV[VOLTS_PER_DIV.length - 1]!;
}

/**
 * The automatic volts per division, which holds still: it opens at once when the trace goes off the
 * screen, but otherwise only after the peak has asked for it for a while (zooming in also needs
 * some room to spare), so the reading does not jump around with every screen.
 */
export class AutoScale {
  /** How long a larger scale is asked for before it is taken (ms). */
  static readonly OUT_HOLD = 600;
  /** How long a smaller scale is asked for before it is taken (ms). */
  static readonly IN_HOLD = 2500;
  /** A smaller scale needs the peak to fill at most this part of the screen it would give. */
  static readonly IN_FILL = 0.75;
  private step: number | null = null;
  private wantsOut: number | null = null;
  private wantsIn: number | null = null;
  private last = 0;

  /** Starts again from the next peak. */
  reset(): void {
    this.step = null;
    this.wantsOut = null;
    this.wantsIn = null;
  }

  /** The volts per division for this peak, `now` in milliseconds. */
  update(peak: number, now: number): number {
    if (this.step === null || now - this.last > 1500) {
      this.reset();
      this.step = suggestVoltsPerDiv(peak);
      this.last = now;
      return this.step;
    }
    this.last = now;
    const half = DIVISIONS_Y / 2;
    if (peak > this.step * half) {
      // Off the screen: no time to lose.
      this.wantsOut = this.wantsIn = null;
      this.step = suggestVoltsPerDiv(peak);
      return this.step;
    }
    if (suggestVoltsPerDiv(peak) > this.step) {
      this.wantsIn = null;
      this.wantsOut ??= now;
      if (now - this.wantsOut >= AutoScale.OUT_HOLD) {
        this.step = suggestVoltsPerDiv(peak);
        this.wantsOut = null;
      }
    } else {
      this.wantsOut = null;
      const smaller = suggestVoltsPerDiv(peak / AutoScale.IN_FILL);
      if (smaller < this.step) {
        this.wantsIn ??= now;
        if (now - this.wantsIn >= AutoScale.IN_HOLD) {
          this.step = smaller;
          this.wantsIn = null;
        }
      } else {
        this.wantsIn = null;
      }
    }
    return this.step;
  }
}

export interface Measurement {
  min: number;
  max: number;
  /** Peak to peak: `max - min`. */
  peakToPeak: number;
  /** The DC part. */
  mean: number;
  /** RMS of the AC part (the mean taken away). */
  rms: number;
}

/** Measures `count` samples from `start`. */
export function measure(samples: Float32Array, start: number, count: number): Measurement {
  const end = Math.min(samples.length, start + count);
  const from = Math.max(0, start);
  if (end <= from) return { min: 0, max: 0, peakToPeak: 0, mean: 0, rms: 0 };
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  for (let i = from; i < end; i++) {
    const v = samples[i]!;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  const n = end - from;
  const mean = sum / n;
  let squares = 0;
  for (let i = from; i < end; i++) {
    const d = samples[i]! - mean;
    squares += d * d;
  }
  return { min, max, peakToPeak: max - min, mean, rms: Math.sqrt(squares / n) };
}

/**
 * The points of a trace as `[x0, v0, x1, v1, …]`, with x in pixels (0 to `width`) and v in volts.
 * With many more samples than pixels, each column gets its lowest and highest sample, so that
 * narrow peaks are not lost.
 */
export function tracePoints(
  samples: Float32Array,
  start: number,
  count: number,
  width: number,
  offset = 0,
): Float32Array {
  const end = Math.min(samples.length, start + count);
  const n = end - start;
  if (n < 2 || width <= 0) return new Float32Array(0);
  if (n <= width * 2) {
    const out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      out[i * 2] = (i * width) / (n - 1);
      out[i * 2 + 1] = samples[start + i]! - offset;
    }
    return out;
  }
  const columns = Math.floor(width);
  const out = new Float32Array(columns * 4);
  for (let x = 0; x < columns; x++) {
    const from = start + Math.floor((x * n) / columns);
    const to =
      start + Math.max(Math.floor(((x + 1) * n) / columns), Math.floor((x * n) / columns) + 1);
    let min = Infinity;
    let max = -Infinity;
    for (let i = from; i < to && i < end; i++) {
      const v = samples[i]!;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    out[x * 4] = x;
    out[x * 4 + 1] = min - offset;
    out[x * 4 + 2] = x;
    out[x * 4 + 3] = max - offset;
  }
  return out;
}

export interface ScopeSettings {
  timePerDiv: number;
  /** A number of volts, or `auto` to fit the largest trace. */
  voltsPerDiv: number | 'auto';
  /** `ac` takes the DC part of each trace away, so a biased signal is centered. */
  coupling: 'dc' | 'ac';
  trigger: Trigger;
}

export interface ScopeTrace {
  net: string;
  /** The first sample and the number of samples shown. */
  points: Float32Array;
  measurement: Measurement;
  /** What is subtracted to center the trace (the mean in AC coupling, else 0). */
  offset: number;
}

export interface ScopeView {
  start: number;
  count: number;
  /** False if the trigger found no crossing (or is off): the latest samples are shown. */
  triggered: boolean;
  voltsPerDiv: number;
  traces: ScopeTrace[];
}

/** What the screen shows now. Returns null while there are not enough samples. */
export function computeScopeView(
  buffer: ScopeBuffer,
  settings: ScopeSettings,
  sampleRate: number,
  width: number,
  auto?: { scale: AutoScale; now: number },
): ScopeView | null {
  const count = windowSamples(settings.timePerDiv, sampleRate);
  if (buffer.nets.length === 0 || buffer.length < Math.min(count, buffer.capacity)) return null;
  const shown = Math.min(count, buffer.length);
  const source = buffer.trace(buffer.nets[0]!)!;
  const found = findTriggerStart(source, shown, settings.trigger);
  const start = found ?? Math.max(0, buffer.length - shown);
  const traces: ScopeTrace[] = [];
  let peak = 0;
  for (const net of buffer.nets) {
    const samples = buffer.trace(net)!;
    const measurement = measure(samples, start, shown);
    const offset = settings.coupling === 'ac' ? measurement.mean : 0;
    peak = Math.max(peak, Math.abs(measurement.max - offset), Math.abs(measurement.min - offset));
    traces.push({
      net,
      points: tracePoints(samples, start, shown, width, offset),
      measurement,
      offset,
    });
  }
  const voltsPerDiv =
    settings.voltsPerDiv !== 'auto'
      ? settings.voltsPerDiv
      : auto === undefined
        ? suggestVoltsPerDiv(peak)
        : auto.scale.update(peak, auto.now);
  return { start, count: shown, triggered: found !== null, voltsPerDiv, traces };
}

/**
 * True when the screen can be frozen on a trigger: there are enough samples for a whole screen
 * and, if the trigger is on, a crossing of the level that leaves a whole screen after it. It is
 * what "single" waits for.
 */
export function captureReady(
  buffer: ScopeBuffer,
  settings: ScopeSettings,
  sampleRate: number,
): boolean {
  const count = windowSamples(settings.timePerDiv, sampleRate);
  if (buffer.nets.length === 0 || buffer.length < Math.min(count, buffer.capacity)) return false;
  if (settings.trigger.edge === 'off') return true;
  const shown = Math.min(count, buffer.length);
  return findTriggerStart(buffer.trace(buffer.nets[0]!)!, shown, settings.trigger) !== null;
}
