import { describe, expect, it } from 'vitest';
import example from '../../../circuits/fuzz-two-transistor.json';
import type { CircuitDefinition } from '../src/core';
import { coreKinds } from '../src/core';
import { fromFile, parseFile } from '../src/file';
import { measureTone } from '../src/measure';
import { solveOperatingPoint } from '../src/simulate';

/**
 * `circuits/fuzz-two-transistor.json`: two germanium PNP transistors, direct coupled. The tests
 * check the bias point (Q2 collector near -4.7 V, as worked out by hand from the resistors), and
 * that the knob does what its name says: more Fuzz, more distortion, even harmonics as well.
 */
const file = parseFile(JSON.stringify(example));

function withKnob(name: string, position: number): CircuitDefinition {
  const copy = JSON.parse(JSON.stringify(file.circuit)) as CircuitDefinition;
  const part = copy.components.find((c) => c.id === name)!;
  part.params = { ...part.params, position };
  return copy;
}

function distortion(fuzz: number, amplitude: number) {
  const circuit = withKnob('Fuzz', fuzz);
  const result = measureTone(circuit, { frequency: 1000, amplitude, oversampling: 1 });
  if (!result.ok) throw new Error(`could not measure: ${result.reason}`);
  const a = result.analysis;
  return {
    thd: a.thd,
    h2: (a.harmonics[1]?.level ?? 0) / a.fundamental,
    fundamental: a.fundamental,
  };
}

describe('fuzz-two-transistor.json', () => {
  it('opens as a drawing with a net for every pin', () => {
    const opened = fromFile(file, coreKinds);
    expect(opened.redrawn).toBe(false);
  });

  it('has the bias point of the hand calculation', () => {
    const op = solveOperatingPoint(file.circuit);
    if (!op.ok) throw new Error(op.message);
    // The nets have no names in the drawing, so a net is found by one of its pins.
    const v = (pin: string): number => {
      const [component, name] = pin.split('.');
      const net = file.circuit.nets.find((n) =>
        n.pins.some((p) => p.component === component && p.pin === name),
      )!;
      return op.voltages.find((x) => x.net === net.id)!.volts;
    };
    // Germanium base-emitter voltage about -0.2 V; Q1 collector 1 V below ground; Q2 collector
    // 9 V - Ic * 5.6 k with Ic = (e2 voltage) / 1 k.
    expect(Math.abs(v('Q1.b') + 0.2)).toBeLessThan(0.02);
    expect(v('Q1.c')).toBeLessThan(-0.9);
    expect(v('Q1.c')).toBeGreaterThan(-1.1);
    expect(Math.abs(v('Q2.c') + 4.7)).toBeLessThan(0.3);
    const ie2 = -v('Q2.e') / 1000;
    expect(Math.abs(v('Q2.c') - (-9 + ie2 * 5600)) / 5600).toBeLessThan(5e-5);
  });

  it('the Fuzz knob makes more distortion as it goes up', () => {
    const low = distortion(0.1, 0.1);
    const mid = distortion(0.4, 0.1);
    const high = distortion(0.7, 0.1);
    expect(low.thd).toBeLessThan(mid.thd);
    expect(mid.thd).toBeLessThan(high.thd);
    expect(low.thd).toBeLessThan(0.05);
    expect(high.thd).toBeGreaterThan(0.2);
  });

  it('clips asymmetrically at full Fuzz: even harmonics as well as odd', () => {
    expect(distortion(1, 0.1).h2).toBeGreaterThan(0.1);
  });

  it('stays clean for a small signal and a low Fuzz', () => {
    expect(distortion(0.4, 0.01).thd).toBeLessThan(0.01);
  });
});
