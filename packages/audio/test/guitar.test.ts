import { describe, expect, it } from 'vitest';
import { GuitarSynth, MAX_FRET, STRING_HERTZ, fretHertz } from '../src/guitar';

const FS = 48000;

function render(synth: GuitarSynth, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(FS * seconds));
  for (let i = 0; i < out.length; i += 128)
    synth.process(out.subarray(i, Math.min(i + 128, out.length)));
  return out;
}

/** Fundamental from the autocorrelation peak near the expected pitch, refined between samples. */
function pitch(x: Float32Array, expected: number, from: number, length: number): number {
  const corr = (lag: number): number => {
    let sum = 0;
    for (let i = from; i < from + length; i++) sum += x[i]! * x[i + lag]!;
    return sum;
  };
  const lo = Math.floor(FS / (expected * 1.1));
  const hi = Math.ceil(FS / (expected / 1.1));
  let best = lo;
  for (let lag = lo; lag <= hi; lag++) if (corr(lag) > corr(best)) best = lag;
  const a = corr(best - 1);
  const b = corr(best);
  const c = corr(best + 1);
  const shift = (0.5 * (a - c)) / (a - 2 * b + c);
  return FS / (best + shift);
}

describe('GuitarSynth', () => {
  it('is silent until a string is plucked', () => {
    const out = render(new GuitarSynth(FS), 0.1);
    expect(out.every((v) => v === 0)).toBe(true);
  });

  it('plays each string at its pitch, within 5 cents', () => {
    STRING_HERTZ.forEach((hertz, string) => {
      const synth = new GuitarSynth(FS);
      synth.pluck(string, 1);
      const out = render(synth, 0.6);
      const measured = pitch(out, hertz, 4800, 9600);
      const cents = 1200 * Math.log2(measured / hertz);
      expect(Math.abs(cents)).toBeLessThan(5);
    });
  });

  it('is a plausible guitar level, rings and dies away', () => {
    const synth = new GuitarSynth(FS);
    synth.pluck(1, 1);
    const out = render(synth, 6);
    const peak = (from: number, to: number): number =>
      out.subarray(from, to).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak(0, 4800)).toBeGreaterThan(0.1);
    expect(peak(0, 4800)).toBeLessThan(0.8);
    expect(peak(FS * 3, FS * 3 + 4800)).toBeLessThan(peak(0, 4800) * 0.5);
    expect(peak(FS * 3, FS * 3 + 4800)).toBeGreaterThan(0.001);
  });

  it('a softer pluck is quieter', () => {
    const loud = new GuitarSynth(FS);
    loud.pluck(2, 1);
    const soft = new GuitarSynth(FS);
    soft.pluck(2, 0.3);
    const peak = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak(render(soft, 0.1))).toBeLessThan(peak(render(loud, 0.1)) * 0.6);
  });

  it('plays several strings at once and rejects a string that does not exist', () => {
    const synth = new GuitarSynth(FS);
    for (let s = 0; s < 6; s++) synth.pluck(s, 0.8);
    const out = render(synth, 0.2);
    expect(out.every((v) => Number.isFinite(v))).toBe(true);
    expect(() => synth.pluck(6)).toThrow(RangeError);
    expect(() => new GuitarSynth(100)).toThrow(RangeError);
  });

  it('plays a pressed string a semitone higher for each fret, within 5 cents', () => {
    for (const [string, fret] of [
      [0, 3],
      [2, 5],
      [5, 12],
    ] as const) {
      const synth = new GuitarSynth(FS);
      synth.pluck(string, 1, fret);
      const out = render(synth, 0.6);
      const wanted = STRING_HERTZ[string]! * 2 ** (fret / 12);
      const measured = pitch(out, wanted, 4800, 9600);
      expect(Math.abs(1200 * Math.log2(measured / wanted))).toBeLessThan(5);
    }
  });

  it('keeps the open pitch for a string plucked again without a fret', () => {
    const synth = new GuitarSynth(FS);
    synth.pluck(1, 1, 7);
    render(synth, 0.1);
    synth.pluck(1, 1);
    const measured = pitch(render(synth, 0.6), STRING_HERTZ[1]!, 4800, 9600);
    expect(Math.abs(1200 * Math.log2(measured / STRING_HERTZ[1]!))).toBeLessThan(5);
  });

  it('refuses a fret that does not exist', () => {
    expect(() => fretHertz(0, MAX_FRET + 1)).toThrow(RangeError);
    expect(() => fretHertz(0, -1)).toThrow(RangeError);
    expect(() => fretHertz(0, 1.5)).toThrow(RangeError);
    expect(fretHertz(0, 12)).toBeCloseTo(STRING_HERTZ[0]! * 2, 9);
  });
});
