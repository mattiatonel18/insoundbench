import { describe, expect, it } from 'vitest';
import example from '../../../circuits/mosfet-overdrive.json';
import type { CircuitDefinition } from '../src/core';
import { coreKinds } from '../src/core';
import { fromFile, parseFile } from '../src/file';
import { measureTone } from '../src/measure';
import { solveOperatingPoint } from '../src/simulate';

/**
 * `circuits/mosfet-overdrive.json`: a 2N7000 gain stage followed by two clipping diodes. The tests
 * check the bias point against the scalar equation of the stage, and that the example behaves as its
 * description says.
 */
const file = parseFile(JSON.stringify(example));

function withKnob(name: string, position: number): CircuitDefinition {
  const copy = JSON.parse(JSON.stringify(file.circuit)) as CircuitDefinition;
  const part = copy.components.find((c) => c.id === name)!;
  part.params = { ...part.params, position };
  return copy;
}

function tone(drive: number, amplitude: number) {
  const result = measureTone(withKnob('Drive', drive), {
    frequency: 1000,
    amplitude,
    oversampling: 1,
  });
  if (!result.ok) throw new Error(`could not measure: ${result.reason}`);
  const a = result.analysis;
  return {
    fundamental: a.fundamental,
    gain: a.fundamental / amplitude,
    thd: a.thd,
    h2: (a.harmonics[1]?.level ?? 0) / a.fundamental,
    h3: (a.harmonics[2]?.level ?? 0) / a.fundamental,
  };
}

describe('mosfet-overdrive.json', () => {
  it('opens as a drawing with a net for every pin', () => {
    expect(fromFile(file, coreKinds).redrawn).toBe(false);
  });

  it('has the bias point of the scalar equation of the stage', () => {
    // 2N7000 preset: vto 2.1 V, kp 0.1 A/V^2, lambda 0.01 1/V. Gate divider 680 k / 330 k from
    // 9 V, Rs 100, Rd 680.
    const [vto, kp, lambda, rs, rd] = [2.1, 0.1, 0.01, 100, 680];
    const vg = (9 * 330e3) / (680e3 + 330e3);
    let lo = 0;
    let hi = 0.1;
    for (let k = 0; k < 200; k++) {
      const id = (lo + hi) / 2;
      const vds = 9 - id * (rd + rs);
      const vov = vg - id * rs - vto;
      const model = vov > 0 ? (kp / 2) * vov * vov * (1 + lambda * vds) : 0;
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
    expect(Math.abs(v('M1.g') - vg)).toBeLessThan(1e-3);
    expect(Math.abs(v('M1.s') - id * rs)).toBeLessThan(1e-3);
    expect(Math.abs(v('M1.d') - (9 - id * rd))).toBeLessThan(2e-3);
  });

  it('Drive turned up gives more than twice the gain of Drive turned down', () => {
    expect(tone(1, 0.01).gain).toBeGreaterThan(2 * tone(0, 0.01).gain);
  });

  it('is clean for a small signal and distorts with the level', () => {
    expect(tone(0, 0.01).thd).toBeLessThan(0.01);
    expect(tone(0, 0.1).thd).toBeGreaterThan(0.05);
    expect(tone(1, 0.1).thd).toBeGreaterThan(tone(1, 0.01).thd);
  });

  it('the diodes limit the output: a bigger input gives hardly more output', () => {
    const medium = tone(1, 0.1).fundamental;
    const large = tone(1, 0.5).fundamental;
    expect(large).toBeLessThan(1.3 * medium);
    expect(large).toBeLessThan(0.9); // the diodes hold the signal near 0.7 V
  });

  it('odd harmonics dominate once the diodes clip', () => {
    const loud = tone(1, 0.5);
    expect(loud.h3).toBeGreaterThan(loud.h2);
  });
});
