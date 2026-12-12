/**
 * Spectrum and distortion of a steady tone. Pure functions on sample arrays: the circuit is run
 * elsewhere (see `renderOffline`). The tone is coherent with the analysis (a whole number of
 * cycles), and a 4-term Blackman-Harris window keeps its leakage below -92 dB, so harmonics down
 * to about -90 dB are measured without the smear of a plain FFT.
 */

/** In-place radix-2 FFT. The length must be a power of two. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n !== im.length || n < 1 || (n & (n - 1)) !== 0) {
    throw new RangeError('the length must be a power of two, the same for re and im');
  }
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci;
        const ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
}

/** The 4-term Blackman-Harris window (periodic form, for the FFT). */
export function blackmanHarris(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = (2 * Math.PI * i) / n;
    w[i] = 0.35875 - 0.48829 * Math.cos(x) + 0.14128 * Math.cos(2 * x) - 0.01168 * Math.cos(3 * x);
  }
  return w;
}

/** Half width, in bins, of the main lobe of the window: a tone is the sum of the bins around it. */
export const LOBE_BINS = 4;

/**
 * The frequency closest to `target` that fits a whole number of cycles in `length` samples, so the
 * tone falls exactly on a bin. `cycles` is odd, so it has no common factor with the power-of-two
 * length and the samples of the tone do not repeat inside the record.
 */
export function coherentFrequency(
  target: number,
  rate: number,
  length: number,
): { frequency: number; cycles: number } {
  let cycles = Math.round((target * length) / rate);
  if (cycles % 2 === 0) {
    const up = cycles + 1;
    const down = cycles - 1;
    cycles =
      down >= 1 &&
      Math.abs(down - (target * length) / rate) < Math.abs(up - (target * length) / rate)
        ? down
        : up;
  }
  cycles = Math.max(1, cycles);
  return { frequency: (cycles * rate) / length, cycles };
}

/** A sine wave of peak `amplitude` volts. */
export function sineWave(
  frequency: number,
  amplitude: number,
  rate: number,
  length: number,
): Float32Array {
  const out = new Float32Array(length);
  const step = (2 * Math.PI * frequency) / rate;
  for (let i = 0; i < length; i++) out[i] = amplitude * Math.sin(step * i);
  return out;
}

/** Power of each bin from 0 to Nyquist (`length / 2 + 1` values), of the windowed signal. */
function windowedPower(signal: ArrayLike<number>): {
  power: Float64Array;
  length: number;
  windowPower: number;
  windowSum: number;
} {
  const n = signal.length;
  const w = blackmanHarris(n);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let windowPower = 0;
  let windowSum = 0;
  for (let i = 0; i < n; i++) {
    re[i] = signal[i]! * w[i]!;
    windowPower += w[i]! * w[i]!;
    windowSum += w[i]!;
  }
  fft(re, im);
  const power = new Float64Array(n / 2 + 1);
  for (let k = 0; k <= n / 2; k++) power[k] = re[k]! * re[k]! + im[k]! * im[k]!;
  return { power, length: n, windowPower, windowSum };
}

/** Peak amplitude of a tone from the power of the bins of its lobe. */
function lobeAmplitude(
  power: Float64Array,
  centre: number,
  length: number,
  windowPower: number,
): number {
  let sum = 0;
  for (
    let k = Math.max(0, centre - LOBE_BINS);
    k <= Math.min(power.length - 1, centre + LOBE_BINS);
    k++
  ) {
    sum += power[k]!;
  }
  return 2 * Math.sqrt(sum / (length * windowPower));
}

export interface Harmonic {
  /** 1 is the fundamental. */
  order: number;
  frequency: number;
  /** Peak amplitude, volts. */
  level: number;
}

export interface ToneAnalysis {
  /** Frequency of the fundamental, Hz. */
  frequency: number;
  /** Peak amplitude of the fundamental, volts. */
  fundamental: number;
  /** The fundamental and its harmonics up to the limit. */
  harmonics: Harmonic[];
  /** Total harmonic distortion: rms of the harmonics 2.. over the fundamental (a ratio, 0.01 = 1%). */
  thd: number;
  /** Distortion plus noise: everything but the fundamental and DC, over the fundamental. */
  thdPlusNoise: number;
}

export interface AnalyzeOptions {
  /** Harmonics counted, the fundamental included (default 10). Those above 0.45 of the rate are left out. */
  harmonicCount?: number;
}

/**
 * Measures a tone of known frequency. The record should hold a whole number of cycles and have a
 * power-of-two length (see `coherentFrequency`).
 */
export function analyzeTone(
  signal: ArrayLike<number>,
  rate: number,
  frequency: number,
  options: AnalyzeOptions = {},
): ToneAnalysis {
  const { power, length, windowPower } = windowedPower(signal);
  const binWidth = rate / length;
  const centre = Math.round(frequency / binWidth);
  const count = options.harmonicCount ?? 10;
  const harmonics: Harmonic[] = [];
  for (let order = 1; order <= count; order++) {
    const bin = order * centre;
    if (bin * binWidth > 0.45 * rate || bin + LOBE_BINS >= power.length) break;
    harmonics.push({
      order,
      frequency: bin * binWidth,
      level: lobeAmplitude(power, bin, length, windowPower),
    });
  }
  const fundamental = harmonics[0]?.level ?? 0;
  let harmonicPower = 0;
  for (const h of harmonics.slice(1)) harmonicPower += h.level * h.level;

  // Everything except DC (and its lobe) and the fundamental (and its lobe).
  let rest = 0;
  for (let k = LOBE_BINS + 1; k < power.length; k++) {
    if (Math.abs(k - centre) <= LOBE_BINS) continue;
    rest += power[k]!;
  }
  const restAmplitudeSquared = (4 * rest) / (length * windowPower);
  return {
    frequency: centre * binWidth,
    fundamental,
    harmonics,
    thd: fundamental > 0 ? Math.sqrt(harmonicPower) / fundamental : 0,
    thdPlusNoise: fundamental > 0 ? Math.sqrt(restAmplitudeSquared) / fundamental : 0,
  };
}

/** A point of a spectrum: frequency and peak amplitude in dB relative to 1 V. */
export interface SpectrumPoint {
  frequency: number;
  db: number;
}

/** Floor of the plot, dB: a bin with no energy is shown here instead of at minus infinity. */
export const FLOOR_DB = -160;

/** The spectrum from the first bin after DC to Nyquist: dBV of the peak amplitude of a tone on the bin. */
export function spectrum(signal: ArrayLike<number>, rate: number): SpectrumPoint[] {
  const { power, length, windowSum } = windowedPower(signal);
  const points: SpectrumPoint[] = [];
  for (let k = 1; k < power.length; k++) {
    // A sine on this bin reads its own peak amplitude.
    const amplitude = (2 * Math.sqrt(power[k]!)) / windowSum;
    points.push({
      frequency: (k * rate) / length,
      db: amplitude > 0 ? Math.max(FLOOR_DB, 20 * Math.log10(amplitude)) : FLOOR_DB,
    });
  }
  return points;
}

/** dB of a ratio of amplitudes (`0.01` is -40 dB); `-Infinity` for zero. */
export function ratioToDb(ratio: number): number {
  return 20 * Math.log10(ratio);
}
