/** Values with SI prefixes (4.7k, 100n) and the standard series of preferred values. */

const PREFIXES: readonly { exponent: number; symbol: string }[] = [
  { exponent: -12, symbol: 'p' },
  { exponent: -9, symbol: 'n' },
  { exponent: -6, symbol: 'µ' },
  { exponent: -3, symbol: 'm' },
  { exponent: 0, symbol: '' },
  { exponent: 3, symbol: 'k' },
  { exponent: 6, symbol: 'M' },
  { exponent: 9, symbol: 'G' },
  { exponent: 12, symbol: 'T' },
];

/** Formats a value with an SI prefix and three significant digits: `4700` is `4.7 kΩ`. */
export function formatSi(value: number, unit = ''): string {
  if (!Number.isFinite(value)) return String(value);
  if (value === 0) return unit === '' ? '0' : `0 ${unit}`;
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  let index = Math.floor(Math.log10(abs) / 3) + 4; // index of the prefix with exponent 0 is 4
  index = Math.max(0, Math.min(PREFIXES.length - 1, index));
  let mantissa = Number((abs / 10 ** PREFIXES[index]!.exponent).toPrecision(3));
  if (mantissa >= 1000 && index < PREFIXES.length - 1) {
    index++;
    mantissa = Number((abs / 10 ** PREFIXES[index]!.exponent).toPrecision(3));
  }
  const prefix = PREFIXES[index]!.symbol;
  const text = `${sign}${mantissa}`;
  return unit === '' && prefix === '' ? text : `${text} ${prefix}${unit}`;
}

const MULTIPLIERS: Readonly<Record<string, number>> = {
  f: 1e-15,
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  µ: 1e-6,
  μ: 1e-6,
  m: 1e-3,
  r: 1,
  R: 1,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  g: 1e9,
  G: 1e9,
  t: 1e12,
  T: 1e12,
};

/**
 * Reads a value written by a person: `4.7k`, `4k7`, `100n`, `2u2`, `1M`, `1meg`, `10 kΩ`, `47uF`,
 * `1e-7`, `0,5`. `m` is milli and `M` is mega. Returns null if the text is not a number.
 */
export function parseSi(text: string): number | null {
  let s = text.trim().replace(/\s+/g, '').replace(',', '.');
  if (s === '') return null;
  // Unit names that follow the number or its prefix: ohm, Ω, F, V, A, Hz, s.
  s = s.replace(/(ohms?|Ω|Hz|[FVAs])$/, '');
  const plain = Number(s);
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(s) && Number.isFinite(plain)) return plain;
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(meg|[fpnuµμmrRkKMgGtT])(\d*)$/.exec(s);
  if (match === null) return null;
  const [, sign = '', whole = '', fraction = '', prefix = '', tail = ''] = match;
  if (tail !== '' && fraction !== '') return null; // 4.7k3 means nothing
  if (whole === '' && fraction === '' && tail === '') return null;
  const multiplier = prefix.toLowerCase() === 'meg' ? 1e6 : MULTIPLIERS[prefix];
  if (multiplier === undefined) return null;
  const digits = `${whole === '' ? '0' : whole}.${tail !== '' ? tail : fraction === '' ? '0' : fraction}`;
  const number = Number(digits);
  if (!Number.isFinite(number)) return null;
  return Number(((sign === '-' ? -1 : 1) * number * multiplier).toPrecision(12));
}

export type SeriesName = 'E12' | 'E24' | 'E96';

const E12 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
const E24 = [
  1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6,
  6.2, 6.8, 7.5, 8.2, 9.1,
];
const E96 = [
  1.0, 1.02, 1.05, 1.07, 1.1, 1.13, 1.15, 1.18, 1.21, 1.24, 1.27, 1.3, 1.33, 1.37, 1.4, 1.43, 1.47,
  1.5, 1.54, 1.58, 1.62, 1.65, 1.69, 1.74, 1.78, 1.82, 1.87, 1.91, 1.96, 2.0, 2.05, 2.1, 2.15, 2.21,
  2.26, 2.32, 2.37, 2.43, 2.49, 2.55, 2.61, 2.67, 2.74, 2.8, 2.87, 2.94, 3.01, 3.09, 3.16, 3.24,
  3.32, 3.4, 3.48, 3.57, 3.65, 3.74, 3.83, 3.92, 4.02, 4.12, 4.22, 4.32, 4.42, 4.53, 4.64, 4.75,
  4.87, 4.99, 5.11, 5.23, 5.36, 5.49, 5.62, 5.76, 5.9, 6.04, 6.19, 6.34, 6.49, 6.65, 6.81, 6.98,
  7.15, 7.32, 7.5, 7.68, 7.87, 8.06, 8.25, 8.45, 8.66, 8.87, 9.09, 9.31, 9.53, 9.76,
];

/** The values of a series within one decade (from 1 to just below 10). */
export function seriesMantissas(series: SeriesName): readonly number[] {
  return series === 'E12' ? E12 : series === 'E24' ? E24 : E96;
}

const clean = (x: number): number => Number(x.toPrecision(10));

/** The next value of the series above (`direction` 1) or below (`direction` -1) `value`. */
export function stepInSeries(value: number, direction: 1 | -1, series: SeriesName): number {
  if (!(value > 0) || !Number.isFinite(value)) return value;
  const list = seriesMantissas(series);
  let decade = Math.floor(Math.log10(value));
  let mantissa = value / 10 ** decade;
  if (mantissa >= 10 - 1e-9) {
    decade++;
    mantissa = value / 10 ** decade;
  }
  const tolerance = 1e-6;
  if (direction === 1) {
    const next = list.find((m) => m > mantissa * (1 + tolerance));
    return next === undefined ? clean(list[0]! * 10 ** (decade + 1)) : clean(next * 10 ** decade);
  }
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i]! < mantissa * (1 - tolerance)) return clean(list[i]! * 10 ** decade);
  }
  return clean(list[list.length - 1]! * 10 ** (decade - 1));
}

/** The value of the series closest to `value` (in ratio). */
export function nearestInSeries(value: number, series: SeriesName): number {
  if (!(value > 0) || !Number.isFinite(value)) return value;
  const list = seriesMantissas(series);
  const decade = Math.floor(Math.log10(value));
  let best = value;
  let bestError = Infinity;
  for (const d of [decade - 1, decade, decade + 1]) {
    for (const m of [...list, 10]) {
      const candidate = m * 10 ** d;
      const error = Math.abs(Math.log(candidate / value));
      if (error < bestError) {
        best = candidate;
        bestError = error;
      }
    }
  }
  return clean(best);
}
