import { describe, expect, it } from 'vitest';
import type { CircuitDefinition } from '../src/core';
import { createPluginRegistry, registerCorePlugins } from '../src/core';
import { renderOffline } from '../../audio/src/offline';
import {
  analyzeTone,
  blackmanHarris,
  coherentFrequency,
  fft,
  ratioToDb,
  sineWave,
  spectrum,
} from '../src/spectrum';

const FS = 48000;
const N = 16384;

describe('fft', () => {
  it('puts a tone on its bin and nowhere else', () => {
    const re = new Float64Array(64);
    const im = new Float64Array(64);
    for (let i = 0; i < 64; i++) re[i] = Math.cos((2 * Math.PI * 5 * i) / 64);
    fft(re, im);
    expect(re[5]).toBeCloseTo(32, 9);
    expect(re[59]).toBeCloseTo(32, 9);
    expect(Math.abs(re[7]!)).toBeLessThan(1e-9);
    expect(Math.abs(im[5]!)).toBeLessThan(1e-9);
  });

  it('refuses a length that is not a power of two', () => {
    expect(() => fft(new Float64Array(12), new Float64Array(12))).toThrow(RangeError);
  });
});

describe('window and coherent frequency', () => {
  it('has the known sum of the Blackman-Harris window', () => {
    const w = blackmanHarris(1024);
    expect(w.reduce((a, b) => a + b, 0) / 1024).toBeCloseTo(0.35875, 9);
  });

  it('gives an odd number of cycles close to the target', () => {
    const { frequency, cycles } = coherentFrequency(1000, FS, N);
    expect(cycles % 2).toBe(1);
    expect(Math.abs(frequency - 1000)).toBeLessThan(FS / N);
    expect(frequency).toBeCloseTo((cycles * FS) / N, 9);
  });
});

describe('analyzeTone on synthetic signals', () => {
  const { frequency } = coherentFrequency(1000, FS, N);

  it('measures the level of a pure sine and a distortion of nearly zero', () => {
    const a = analyzeTone(sineWave(frequency, 0.5, FS, N), FS, frequency);
    expect(a.fundamental).toBeCloseTo(0.5, 5);
    expect(a.frequency).toBeCloseTo(frequency, 9);
    expect(a.thd).toBeLessThan(1e-5);
    expect(a.thdPlusNoise).toBeLessThan(1e-5);
  });

  it('measures known harmonics', () => {
    const x = sineWave(frequency, 1, FS, N);
    const h2 = sineWave(2 * frequency, 0.01, FS, N);
    const h3 = sineWave(3 * frequency, 0.005, FS, N);
    for (let i = 0; i < N; i++) x[i] = x[i]! + h2[i]! + h3[i]!;
    const a = analyzeTone(x, FS, frequency);
    expect(a.harmonics[1]!.level).toBeCloseTo(0.01, 5);
    expect(a.harmonics[2]!.level).toBeCloseTo(0.005, 5);
    expect(a.thd).toBeCloseTo(Math.sqrt(0.01 ** 2 + 0.005 ** 2), 5);
    // Nothing else is there, so distortion plus noise is the same.
    expect(a.thdPlusNoise).toBeCloseTo(a.thd, 4);
  });

  it('measures a cubic nonlinearity as the formula says', () => {
    // y = x + k x^3 with x = A sin: the fundamental is A + 3kA^3/4 and the third harmonic kA^3/4.
    const A = 0.8;
    const k = 0.2;
    const x = sineWave(frequency, A, FS, N);
    const y = x.map((v) => v + k * v * v * v);
    const a = analyzeTone(y, FS, frequency);
    expect(a.fundamental).toBeCloseTo(A + (3 * k * A ** 3) / 4, 5);
    expect(a.harmonics[2]!.level).toBeCloseTo((k * A ** 3) / 4, 5);
    expect(a.thd).toBeCloseTo((k * A ** 3) / 4 / (A + (3 * k * A ** 3) / 4), 5);
  });

  it('counts a tone that is not a harmonic as noise, not as distortion', () => {
    const x = sineWave(frequency, 1, FS, N);
    const other = sineWave(7.5 * frequency, 0.01, FS, N);
    for (let i = 0; i < N; i++) x[i] = x[i]! + other[i]!;
    const a = analyzeTone(x, FS, frequency);
    expect(a.thd).toBeLessThan(1e-4);
    expect(a.thdPlusNoise).toBeCloseTo(0.01, 3);
  });

  it('ignores a DC offset', () => {
    const x = sineWave(frequency, 1, FS, N).map((v) => v + 3);
    const a = analyzeTone(x, FS, frequency);
    expect(a.fundamental).toBeCloseTo(1, 4);
    expect(a.thdPlusNoise).toBeLessThan(1e-4);
  });

  it('leaves out the harmonics above the usable band', () => {
    const a = analyzeTone(sineWave(10000, 1, FS, N), FS, 10000, { harmonicCount: 10 });
    // 10 kHz, 20 kHz (below 0.45 * 48 kHz = 21.6 kHz) and no more.
    expect(a.harmonics.length).toBe(2);
  });
});

describe('spectrum', () => {
  it('reads the peak of a sine in dBV on its bin', () => {
    const { frequency } = coherentFrequency(2000, FS, N);
    const points = spectrum(sineWave(frequency, 0.1, FS, N), FS);
    const peak = points.reduce((best, p) => (p.db > best.db ? p : best));
    expect(peak.frequency).toBeCloseTo(frequency, 6);
    expect(peak.db).toBeCloseTo(-20, 3);
    expect(points[0]!.frequency).toBeCloseTo(FS / N, 9);
    expect(points.length).toBe(N / 2);
  });

  it('converts ratios to dB', () => {
    expect(ratioToDb(0.1)).toBeCloseTo(-20, 9);
    expect(ratioToDb(0)).toBe(-Infinity);
  });
});

describe('a circuit measured through renderOffline', () => {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  const p = (component: string, pin: string) => ({ component, pin });
  const circuit = (clipping: boolean): CircuitDefinition => ({
    components: [
      { id: 'IN1', type: 'core/audio-input' },
      { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
      ...(clipping
        ? [
            { id: 'D1', type: 'core/diode' },
            { id: 'D2', type: 'core/diode' },
          ]
        : [{ id: 'R2', type: 'core/resistor', params: { resistance: 1e6 } }]),
    ],
    nets: [
      { id: 'in', pins: [p('IN1', 'plus'), p('R1', 'a')] },
      {
        id: 'out',
        pins: clipping
          ? [p('R1', 'b'), p('D1', 'anode'), p('D2', 'cathode')]
          : [p('R1', 'b'), p('R2', 'a')],
      },
      {
        id: 'gnd',
        pins: clipping
          ? [p('IN1', 'minus'), p('D1', 'cathode'), p('D2', 'anode')]
          : [p('IN1', 'minus'), p('R2', 'b')],
      },
    ],
  });
  const options = {
    sampleRate: FS,
    input: { component: 'IN1', param: 'signal' },
    output: 'out',
    limiter: false,
    oversampling: 2 as const,
  };
  const settle = 4096;

  function measure(clipping: boolean, amplitude: number) {
    const { frequency } = coherentFrequency(1000, FS, N);
    const input = sineWave(frequency, amplitude, FS, settle + N);
    const result = renderOffline(circuit(clipping), registry, options, input);
    return {
      failed: result.failedSteps,
      analysis: analyzeTone(result.output.subarray(settle), FS, frequency),
    };
  }

  it('finds almost no distortion in a linear divider', () => {
    const { analysis, failed } = measure(false, 0.5);
    expect(failed).toBe(0);
    expect(analysis.fundamental).toBeCloseTo(0.5, 2);
    expect(analysis.thd).toBeLessThan(1e-4);
  });

  it('finds the odd harmonics of a symmetric diode clipper, and more of them when driven harder', () => {
    const soft = measure(true, 0.3).analysis;
    const hard = measure(true, 2).analysis;
    expect(soft.thd).toBeGreaterThan(1e-3);
    expect(hard.thd).toBeGreaterThan(soft.thd);
    // Symmetric clipping: the third harmonic is far above the second.
    expect(hard.harmonics[2]!.level).toBeGreaterThan(10 * hard.harmonics[1]!.level);
    // The clipper holds the output near the diode drop.
    expect(hard.fundamental).toBeLessThan(0.9);
  });
});
