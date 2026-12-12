import { describe, expect, it } from 'vitest';
import type { CircuitDefinition } from '../src/core';
import { measureResponsePoint } from '../src/measure';
import {
  coherentTone,
  findCorners,
  logSweep,
  responseAt,
  toneComponent,
  type ResponsePoint,
} from '../src/response';
import { drawResponse, gainScale, responseX } from '../src/responseDraw';
import type { SpectrumContext } from '../src/spectrumDraw';

const FS = 48000;

describe('sweep and tones', () => {
  it('spaces the frequencies evenly on a log axis, ends included', () => {
    const f = logSweep(20, 20000, 10);
    expect(f.length).toBe(31);
    expect(f[0]).toBeCloseTo(20, 9);
    expect(f[f.length - 1]).toBeCloseTo(20000, 6);
    expect(f[10]! / f[0]!).toBeCloseTo(10, 6);
    expect(() => logSweep(0, 10, 5)).toThrow(RangeError);
    expect(() => logSweep(10, 5, 5)).toThrow(RangeError);
  });

  it('fits a whole number of cycles in the record', () => {
    for (const target of [20, 137, 1000, 9876]) {
      const tone = coherentTone(target, FS, 2400);
      expect(tone.length).toBeGreaterThanOrEqual(1);
      expect(tone.frequency).toBeCloseTo((tone.cycles * FS) / tone.length, 9);
      expect(Math.abs(tone.frequency / target - 1)).toBeLessThan(0.01);
    }
  });

  it('reads the complex amplitude of a tone', () => {
    const tone = coherentTone(1000, FS, 4800);
    const x = new Float32Array(tone.length);
    for (let n = 0; n < tone.length; n++) {
      x[n] = 0.5 * Math.sin((2 * Math.PI * tone.frequency * n) / FS + 0.3) + 2; // with DC
    }
    const c = toneComponent(x, 0, tone.length, tone.cycles);
    expect(Math.hypot(c.re, c.im)).toBeCloseTo(0.5, 6);
  });

  it('gives the gain and the phase of a gain and a delay', () => {
    const tone = coherentTone(1000, FS, 4800);
    const total = 3 * tone.length;
    const input = new Float32Array(total);
    const output = new Float32Array(total);
    const lag = 0.4; // rad, a delay
    for (let n = 0; n < total; n++) {
      const phase = (2 * Math.PI * tone.frequency * n) / FS;
      input[n] = Math.sin(phase);
      output[n] = 0.5 * Math.sin(phase - lag);
    }
    const point = responseAt(input, output, tone.length, tone);
    expect(point.gainDb).toBeCloseTo(-6.0206, 4);
    expect(point.phase).toBeCloseTo((-lag * 180) / Math.PI, 4);
    // A latency of L samples is taken out of the phase.
    const shifted = responseAt(input, output, tone.length, tone, 2);
    expect(shifted.phase - point.phase).toBeCloseTo((360 * tone.frequency * 2) / FS, 6);
  });
});

describe('corners', () => {
  const rc = (f: number): ResponsePoint => ({
    frequency: f,
    gainDb: -10 * Math.log10(1 + (f / 1000) ** 2),
    phase: 0,
  });

  it('finds the -3 dB frequency of a low-pass', () => {
    const corners = findCorners(logSweep(20, 20000, 10).map(rc))!;
    expect(corners.low).toBeNull();
    expect(corners.high!).toBeGreaterThan(950);
    expect(corners.high!).toBeLessThan(1050);
    expect(corners.peakDb).toBeCloseTo(0, 2);
  });

  it('finds both corners of a band-pass and none when the gain never falls', () => {
    const band = (f: number): ResponsePoint => ({
      frequency: f,
      gainDb: rc(f).gainDb - 10 * Math.log10(1 + (100 / f) ** 2),
      phase: 0,
    });
    const corners = findCorners(logSweep(10, 100000, 20).map(band))!;
    expect(corners.low!).toBeGreaterThan(80);
    expect(corners.low!).toBeLessThan(130);
    expect(corners.high!).toBeGreaterThan(800);
    expect(corners.high!).toBeLessThan(1300);
    const flat = findCorners([20, 200, 2000].map((f) => ({ frequency: f, gainDb: 0, phase: 0 })))!;
    expect(flat.low).toBeNull();
    expect(flat.high).toBeNull();
    expect(findCorners([])).toBeNull();
  });
});

describe('a circuit measured through the engine', () => {
  const p = (component: string, pin: string) => ({ component, pin });
  const lowPass: CircuitDefinition = {
    components: [
      { id: 'IN1', type: 'core/audio-input' },
      { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
      { id: 'C1', type: 'core/capacitor', params: { capacitance: 159.1549e-9 } },
    ],
    nets: [
      { id: 'in', pins: [p('IN1', 'plus'), p('R1', 'a')] },
      { id: 'out', pins: [p('R1', 'b'), p('C1', 'a')] },
      { id: 'gnd', pins: [p('IN1', 'minus'), p('C1', 'b')] },
    ],
  };
  const ideal = (f: number) => ({
    gain: -10 * Math.log10(1 + (f / 1000) ** 2),
    phase: (-Math.atan(f / 1000) * 180) / Math.PI,
  });

  it('follows the formula of an RC low-pass, at 4x oversampling, up to 10 kHz', () => {
    for (const f of [20, 100, 1000, 5000, 10000]) {
      const r = measureResponsePoint(lowPass, f, 0.01, 4);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(Math.abs(r.point.gainDb - ideal(r.point.frequency).gain)).toBeLessThan(0.15);
      expect(Math.abs(r.point.phase - ideal(r.point.frequency).phase)).toBeLessThan(0.25);
      expect(r.failedSteps).toBe(0);
    }
  });

  it('gets closer to the formula with more oversampling (the error is the integration step)', () => {
    const error = (os: 1 | 2 | 4) => {
      const r = measureResponsePoint(lowPass, 10000, 0.01, os);
      if (!r.ok) throw new Error('failed');
      return Math.abs(r.point.gainDb - ideal(r.point.frequency).gain);
    };
    expect(error(2)).toBeLessThan(error(1) / 3);
    expect(error(4)).toBeLessThan(error(2) / 2);
  });

  it('gives the same phase whatever the oversampling (the filter delay is taken out)', () => {
    const a = measureResponsePoint(lowPass, 2000, 0.01, 1);
    const b = measureResponsePoint(lowPass, 2000, 0.01, 4);
    if (!a.ok || !b.ok) throw new Error('failed');
    expect(Math.abs(a.point.phase - b.point.phase)).toBeLessThan(0.3);
  });

  it('says why it cannot measure', () => {
    const noInput: CircuitDefinition = {
      ...lowPass,
      components: lowPass.components.filter((c) => c.id !== 'IN1'),
      nets: lowPass.nets.map((n) => ({ ...n, pins: n.pins.filter((q) => q.component !== 'IN1') })),
    };
    expect(measureResponsePoint(noInput, 1000, 0.01, 1)).toEqual({ ok: false, reason: 'no-input' });
  });
});

describe('response screen', () => {
  const points: ResponsePoint[] = [
    { frequency: 20, gainDb: 6, phase: -2 },
    { frequency: 200, gainDb: 2, phase: -170 },
    { frequency: 2000, gainDb: -12, phase: 175 },
    { frequency: 20000, gainDb: -28, phase: 170 },
  ];

  it('chooses round lines that hold the gains, at least 40 dB high', () => {
    expect(gainScale(points)).toEqual({ top: 10, bottom: -30 });
    expect(
      gainScale([
        { frequency: 1, gainDb: -3, phase: 0 },
        { frequency: 2, gainDb: -62, phase: 0 },
      ]),
    ).toEqual({ top: 0, bottom: -70 });
    expect(gainScale([{ frequency: 1, gainDb: 3, phase: 0 }])).toEqual({ top: 10, bottom: -30 });
    expect(gainScale([])).toEqual({ top: 10, bottom: -30 });
  });

  it('maps frequencies on a log axis', () => {
    expect(responseX(20, 20, 20000)).toBeCloseTo(0, 9);
    expect(responseX(20000, 20, 20000)).toBeCloseTo(1, 9);
  });

  it('draws, and does not join the two sides of a phase wrap', () => {
    const calls: string[] = [];
    const ctx: SpectrumContext = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      fillRect: () => {},
      beginPath: () => {},
      moveTo: () => calls.push('moveTo'),
      lineTo: () => calls.push('lineTo'),
      closePath: () => {},
      stroke: () => {},
      fill: () => {},
      fillText: (text) => calls.push(`text:${text}`),
    };
    const joins = () => calls.filter((c) => c === 'lineTo').length;
    drawResponse(ctx, 400, 300, null);
    expect(calls).toContain('text:1k');
    const grid = joins();
    calls.length = 0;
    drawResponse(ctx, 400, 300, points);
    // Gain: 3 joins. Phase: the jump from 168° to -170° between 200 Hz and 2 kHz is not joined.
    expect(joins() - grid).toBe(3 + 2);
  });
});
