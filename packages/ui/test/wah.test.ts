import { describe, expect, it } from 'vitest';
import example from '../../../circuits/wah-filter.json';
import type { CircuitDefinition } from '../src/core';
import { coreKinds } from '../src/core';
import { fromFile, parseFile } from '../src/file';
import { measureResponsePoint } from '../src/measure';
import { pedalIssues } from '../src/pedalboard';
import { solveOperatingPoint } from '../src/simulate';

/**
 * `circuits/wah-filter.json`: two NPN stages, the second with an inductor in its collector. The
 * tests check the bias point, and that the treadle does what a wah does: the gain peak moves up in
 * frequency as the pot goes from heel to toe, from about 400 Hz to about 2.2 kHz.
 */
const file = parseFile(JSON.stringify(example));

function withTreadle(position: number): CircuitDefinition {
  const copy = JSON.parse(JSON.stringify(file.circuit)) as CircuitDefinition;
  const part = copy.components.find((c) => c.id === 'Wah')!;
  part.params = { ...part.params, position };
  return copy;
}

const FREQUENCIES = Array.from({ length: 25 }, (_, i) => Math.round(250 * 2 ** (i / 6)));

function peak(position: number): { frequency: number; gain: number } {
  const circuit = withTreadle(position);
  let best = { frequency: 0, gain: -Infinity };
  for (const f of FREQUENCIES) {
    const r = measureResponsePoint(circuit, f, 0.01, 1);
    if (!r.ok) throw new Error(`could not measure: ${r.reason}`);
    if (r.point.gainDb > best.gain) best = { frequency: f, gain: r.point.gainDb };
  }
  return best;
}

describe('wah-filter.json', () => {
  it('opens as a drawing and can be a pedal', () => {
    expect(fromFile(file, coreKinds).redrawn).toBe(false);
    expect(pedalIssues(file)).toEqual([]);
  });

  it('shows the Wah pot as a treadle', () => {
    const control = file.panel?.controls?.find((c) => c.target.component === 'Wah');
    expect(control?.kind).toBe('knob');
    expect(control?.kind === 'knob' ? control.display : undefined).toBe('treadle');
  });

  it('has a sensible bias point', () => {
    const op = solveOperatingPoint(file.circuit);
    if (!op.ok) throw new Error(op.message);
    const v = (pin: string): number => {
      const [component, name] = pin.split('.');
      const net = file.circuit.nets.find((n) =>
        n.pins.some((p) => p.component === component && p.pin === name),
      )!;
      return op.voltages.find((x) => x.net === net.id)!.volts;
    };
    // Both stages are in the middle of their range: base near 2.3 V, emitter 0.65 V below.
    expect(Math.abs(v('Q1.b') - 2.27)).toBeLessThan(0.3);
    expect(Math.abs(v('Q1.b') - v('Q1.e') - 0.65)).toBeLessThan(0.15);
    expect(v('Q1.c')).toBeGreaterThan(3);
    expect(v('Q1.c')).toBeLessThan(8);
    // The inductor has no resistance: the collector of Q2 is at the supply less the drop of its resistor.
    expect(v('Q2.c')).toBeGreaterThan(6.5);
    expect(v('Q2.c')).toBeLessThan(8.9);
  });

  it('moves the gain peak up from about 400 Hz at the heel to about 2.2 kHz at the toe', () => {
    const peaks = [0, 0.25, 0.5, 0.75, 1].map(peak);
    expect(peaks[0]!.frequency).toBeGreaterThan(300);
    expect(peaks[0]!.frequency).toBeLessThan(600);
    expect(peaks[4]!.frequency).toBeGreaterThan(1800);
    expect(peaks[4]!.frequency).toBeLessThan(3000);
    for (let i = 1; i < peaks.length; i++) {
      expect(peaks[i]!.frequency).toBeGreaterThanOrEqual(peaks[i - 1]!.frequency);
    }
    // A real peak, from 8 to 25 dB over the stage.
    for (const p of peaks) {
      expect(p.gain).toBeGreaterThan(8);
      expect(p.gain).toBeLessThan(25);
    }
  }, 60_000);
});
