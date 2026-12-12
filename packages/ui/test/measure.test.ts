import { describe, expect, it } from 'vitest';
import type { CircuitDefinition } from '../src/core';
import { MEASURE_LENGTH, measureTone } from '../src/measure';
import { drawSpectrum, frequencyToX, plotTop, traceColumns } from '../src/spectrumDraw';
import type { SpectrumContext } from '../src/spectrumDraw';

const p = (component: string, pin: string) => ({ component, pin });
const divider = (withInput: boolean, withOutput = true): CircuitDefinition => ({
  components: [
    ...(withInput
      ? [{ id: 'IN1', type: 'core/audio-input' }]
      : [{ id: 'V1', type: 'core/voltage-source' }]),
    { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
    { id: 'R2', type: 'core/resistor', params: { resistance: 1000 } },
  ],
  nets: [
    { id: 'in', pins: [p(withInput ? 'IN1' : 'V1', 'plus'), p('R1', 'a')] },
    { id: withOutput ? 'out' : 'mid', pins: [p('R1', 'b'), p('R2', 'a')] },
    { id: 'gnd', pins: [p(withInput ? 'IN1' : 'V1', 'minus'), p('R2', 'b')] },
  ],
});

describe('measureTone', () => {
  it('measures a divider: half the level, no distortion', () => {
    const result = measureTone(divider(true), { frequency: 1000, amplitude: 0.4, oversampling: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.analysis.fundamental).toBeCloseTo(0.2, 3);
    expect(result.analysis.frequency).toBeGreaterThan(990);
    expect(result.analysis.frequency).toBeLessThan(1010);
    expect(result.analysis.thd).toBeLessThan(1e-4);
    expect(result.failedSteps).toBe(0);
    expect(result.spectrum.length).toBe(MEASURE_LENGTH / 2);
  });

  it('says why it cannot measure', () => {
    const settings = { frequency: 1000, amplitude: 0.1, oversampling: 1 as const };
    expect(measureTone(divider(false), settings)).toEqual({ ok: false, reason: 'no-input' });
    expect(measureTone(divider(true, false), settings)).toEqual({ ok: false, reason: 'no-output' });
  });
});

describe('spectrum screen', () => {
  const points = [
    { frequency: 10, db: -10 },
    { frequency: 100, db: -23 },
    { frequency: 1000, db: -41 },
    { frequency: 1010, db: -45 },
    { frequency: 30000, db: -5 },
  ];

  it('puts the frequencies on a log axis from 20 Hz to 20 kHz', () => {
    expect(frequencyToX(20)).toBeCloseTo(0, 9);
    expect(frequencyToX(20000)).toBeCloseTo(1, 9);
    expect(frequencyToX(632.455532)).toBeCloseTo(0.5, 6);
  });

  it('rounds the top up to 20 dB, using only the visible band', () => {
    expect(plotTop(points)).toBe(-20);
    expect(plotTop([])).toBe(0);
  });

  it('keeps the highest bin of each pixel column', () => {
    const columns = traceColumns(points, 100);
    const x = Math.floor(frequencyToX(1000) * 100);
    expect(columns[x]).toBe(-41);
    expect(columns.filter((v) => !Number.isNaN(v)).length).toBe(2);
  });

  it('draws without a spectrum, and with one', () => {
    const calls: string[] = [];
    const ctx: SpectrumContext = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      fillRect: () => calls.push('fillRect'),
      beginPath: () => {},
      moveTo: () => calls.push('moveTo'),
      lineTo: () => calls.push('lineTo'),
      closePath: () => {},
      stroke: () => calls.push('stroke'),
      fill: () => {},
      fillText: (text) => calls.push(`text:${text}`),
    };
    drawSpectrum(ctx, 400, 200, null);
    expect(calls).toContain('fillRect');
    expect(calls).toContain('text:1k');
    const empty = calls.length;
    drawSpectrum(ctx, 400, 200, points, [{ order: 1, frequency: 1000, level: 0.01 }]);
    expect(calls.length).toBeGreaterThan(2 * empty - 5);
    expect(calls.filter((c) => c === 'lineTo').length).toBeGreaterThan(0);
  });
});
