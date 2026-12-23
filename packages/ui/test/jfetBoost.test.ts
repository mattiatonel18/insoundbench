import { describe, expect, it } from 'vitest';
import example from '../../../circuits/jfet-booster.json';
import type { CircuitDefinition } from '../src/core';
import { coreKinds } from '../src/core';
import { fromFile, parseFile } from '../src/file';
import { measureTone } from '../src/measure';
import { solveOperatingPoint } from '../src/simulate';

/**
 * `circuits/jfet-booster.json`: a J201 in common source. The tests check the bias point against the
 * scalar equation of the stage, and that the example behaves as its description says.
 */
const file = parseFile(JSON.stringify(example));

function withKnob(name: string, position: number): CircuitDefinition {
  const copy = JSON.parse(JSON.stringify(file.circuit)) as CircuitDefinition;
  const part = copy.components.find((c) => c.id === name)!;
  part.params = { ...part.params, position };
  return copy;
}

function tone(gain: number, amplitude: number) {
  const result = measureTone(withKnob('Gain', gain), {
    frequency: 1000,
    amplitude,
    oversampling: 1,
  });
  if (!result.ok) throw new Error(`could not measure: ${result.reason}`);
  const a = result.analysis;
  return {
    gain: a.fundamental / amplitude,
    thd: a.thd,
    h2: (a.harmonics[1]?.level ?? 0) / a.fundamental,
    h3: (a.harmonics[2]?.level ?? 0) / a.fundamental,
  };
}

describe('jfet-booster.json', () => {
  it('opens as a drawing with a net for every pin', () => {
    expect(fromFile(file, coreKinds).redrawn).toBe(false);
  });

  it('has the bias point of the scalar equation of the stage', () => {
    // J201 preset: vto -0.8 V, beta 7.8e-4 A/V^2, lambda 0.02 1/V; Rs 2.2 k, Rd 22 k, 9 V.
    const [vto, beta, lambda, rs, rd] = [-0.8, 7.8e-4, 0.02, 2200, 22000];
    let lo = 0;
    let hi = 1e-3;
    for (let k = 0; k < 200; k++) {
      const id = (lo + hi) / 2;
      const vds = 9 - id * (rd + rs);
      const model = beta * (-id * rs - vto) ** 2 * (1 + lambda * vds);
      if (model > id) lo = id;
      else hi = id;
    }
    const id = (lo + hi) / 2;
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
    expect(Math.abs(v('J1.s') - id * rs)).toBeLessThan(2e-4);
    expect(Math.abs(v('J1.d') - (9 - id * rd))).toBeLessThan(2e-3);
  });

  it('Gain turned up gives more than twice the gain of Gain turned down', () => {
    expect(tone(1, 0.01).gain).toBeGreaterThan(2 * tone(0, 0.01).gain);
  });

  it('distortion is mostly second harmonic, and grows with the level', () => {
    const quiet = tone(1, 0.01);
    const loud = tone(1, 0.1);
    expect(loud.thd).toBeGreaterThan(quiet.thd);
    expect(loud.h2).toBeGreaterThan(5 * loud.h3);
    expect(loud.thd).toBeGreaterThan(0.02);
  });

  it('clips with odd harmonics too when driven hard', () => {
    expect(tone(1, 1).h3).toBeGreaterThan(0.1);
  });
});
