/**
 * Frequency response of a circuit (a Bode plot) from steady sine tones: the gain and the phase of
 * the output against the input at each frequency. Pure functions on sample arrays; the circuit is
 * run elsewhere (see `measureResponsePoint`). Each tone fits a whole number of cycles in the record,
 * so one DFT bin gives its complex amplitude exactly, and the harmonics of a distorting circuit do
 * not leak into it.
 */

/** Frequencies from `start` to `end` (Hz), `perDecade` of them in each factor of 10, evenly on a log axis. */
export function logSweep(start: number, end: number, perDecade: number): number[] {
  if (!(start > 0) || !(end > start) || !(perDecade > 0)) {
    throw new RangeError('the sweep needs 0 < start < end and a positive density');
  }
  const count = Math.max(2, Math.round(Math.log10(end / start) * perDecade) + 1);
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(start * (end / start) ** (i / (count - 1)));
  return out;
}

export interface Tone {
  /** The frequency used, Hz: `cycles * rate / length`, the closest to the target that fits. */
  frequency: number;
  cycles: number;
  /** Samples of the record, a whole number of cycles. */
  length: number;
}

/** A tone near `target` whose record of about `minSamples` samples holds a whole number of cycles. */
export function coherentTone(target: number, rate: number, minSamples: number): Tone {
  const cycles = Math.max(1, Math.round((target * minSamples) / rate));
  const length = Math.max(1, Math.round((cycles * rate) / target));
  return { frequency: (cycles * rate) / length, cycles, length };
}

/** Complex amplitude (peak) of the tone of `cycles` cycles in `length` samples from `offset`. */
export function toneComponent(
  x: ArrayLike<number>,
  offset: number,
  length: number,
  cycles: number,
): { re: number; im: number } {
  let re = 0;
  let im = 0;
  const step = (2 * Math.PI * cycles) / length;
  for (let n = 0; n < length; n++) {
    const v = x[offset + n]!;
    re += v * Math.cos(step * n);
    im -= v * Math.sin(step * n);
  }
  return { re: (2 * re) / length, im: (2 * im) / length };
}

export interface ResponsePoint {
  frequency: number;
  /** Output over input, dB. */
  gainDb: number;
  /** Phase of the output against the input, degrees in (-180, 180]. Negative is a delay. */
  phase: number;
}

/**
 * Gain and phase at the tone, from the input and the output over the same record. `latency` is the
 * delay of the output filter in samples (the engine reports it), taken out of the phase.
 */
export function responseAt(
  input: ArrayLike<number>,
  output: ArrayLike<number>,
  offset: number,
  tone: Tone,
  latency = 0,
): ResponsePoint {
  const x = toneComponent(input, offset, tone.length, tone.cycles);
  const y = toneComponent(output, offset, tone.length, tone.cycles);
  const gain = Math.hypot(y.re, y.im) / Math.hypot(x.re, x.im);
  let phase = Math.atan2(y.im, y.re) - Math.atan2(x.im, x.re);
  phase += (2 * Math.PI * tone.cycles * latency) / tone.length;
  phase = Math.atan2(Math.sin(phase), Math.cos(phase));
  return {
    frequency: tone.frequency,
    gainDb: gain > 0 ? 20 * Math.log10(gain) : -Infinity,
    phase: (phase * 180) / Math.PI,
  };
}

export interface Corners {
  /** Highest gain of the sweep, dB. */
  peakDb: number;
  /** Frequency of that peak. */
  peakFrequency: number;
  /** First frequency below the peak where the gain is 3 dB under it, or null. */
  low: number | null;
  /** Last frequency above the peak where the gain is 3 dB under it, or null. */
  high: number | null;
}

/** Where the gain falls 3 dB under its peak, by linear interpolation on the log frequency axis. */
export function findCorners(points: readonly ResponsePoint[]): Corners | null {
  const finite = points.filter((p) => Number.isFinite(p.gainDb));
  if (finite.length === 0) return null;
  let peak = finite[0]!;
  for (const p of finite) if (p.gainDb > peak.gainDb) peak = p;
  const level = peak.gainDb - 3;
  const cross = (a: ResponsePoint, b: ResponsePoint): number => {
    const t = (level - a.gainDb) / (b.gainDb - a.gainDb);
    return Math.exp(Math.log(a.frequency) + t * (Math.log(b.frequency) - Math.log(a.frequency)));
  };
  const at = finite.indexOf(peak);
  let low: number | null = null;
  for (let i = at; i > 0; i--) {
    if (finite[i - 1]!.gainDb < level) {
      low = cross(finite[i - 1]!, finite[i]!);
      break;
    }
  }
  let high: number | null = null;
  for (let i = at; i < finite.length - 1; i++) {
    if (finite[i + 1]!.gainDb < level) {
      high = cross(finite[i]!, finite[i + 1]!);
      break;
    }
  }
  return { peakDb: peak.gainDb, peakFrequency: peak.frequency, low, high };
}
