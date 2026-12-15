import { describe, expect, it } from 'vitest';
import file from '../../../circuits/clipper-thd-test.json';
import type { CircuitDefinition } from '../src/core';
import { MEASURE_LENGTH, MEASURE_RATE, measureTone } from '../src/measure';
import { analyzeTone } from '../src/spectrum';

/**
 * The clipper of `circuits/clipper-thd-test.json` has no memory: the output at each moment is the
 * solution of one equation, so its distortion can be computed apart from the simulator (and
 * from its time step). These tests compare the two. `docs/validation.md` explains it.
 */
const IS = 2.52e-9; // silicon, as in core/diode
const N = 1.752;
const VT = 0.025852;
const R = 1000;

/** The output voltage for an input voltage, by bisection (the equation grows steadily). */
function clipped(vin: number, symmetric: boolean): number {
  const diode = (v: number) => IS * (Math.exp(v / (N * VT)) - 1);
  // Current into the output node: from the resistor, and from the second diode if it is there.
  const balance = (v: number) => (vin - v) / R - diode(v) + (symmetric ? diode(-v) : 0);
  let low = -Math.abs(vin) - 1;
  let high = Math.abs(vin) + 1;
  for (let i = 0; i < 200; i++) {
    const mid = (low + high) / 2;
    if (balance(mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

function circuit(symmetric: boolean): CircuitDefinition {
  const copy = JSON.parse(JSON.stringify(file.circuit)) as CircuitDefinition;
  const switchPart = copy.components.find((c) => c.type === 'core/switch')!;
  switchPart.params = { ...switchPart.params, closed: symmetric };
  return copy;
}

const AMPLITUDE = 1;

function measured(symmetric: boolean, oversampling: 1 | 2 | 4) {
  const result = measureTone(circuit(symmetric), {
    frequency: 1000,
    amplitude: AMPLITUDE,
    oversampling,
  });
  if (!result.ok) throw new Error(`could not measure: ${result.reason}`);
  return result.analysis;
}

function computed(symmetric: boolean, frequency: number) {
  const signal = Float64Array.from({ length: MEASURE_LENGTH }, (_, i) =>
    clipped(AMPLITUDE * Math.sin((2 * Math.PI * frequency * i) / MEASURE_RATE), symmetric),
  );
  return analyzeTone(signal, MEASURE_RATE, frequency);
}

const db = (a: number, b: number) => 20 * Math.log10(a / b);

describe('clipper-thd-test.json against the equation', () => {
  it('symmetric: the fundamental and the odd harmonics are those of the equation, the even ones are nothing', () => {
    const got = measured(true, 4);
    const want = computed(true, got.frequency);
    expect(Math.abs(got.fundamental / want.fundamental - 1)).toBeLessThan(0.002);
    expect(Math.abs(got.thd / want.thd - 1)).toBeLessThan(0.01);
    for (const order of [3, 5]) {
      const g = got.harmonics[order - 1]!.level;
      const w = want.harmonics[order - 1]!.level;
      expect(Math.abs(db(g, w))).toBeLessThan(0.1);
    }
    // A symmetric clipper has no even harmonics: they are far below the odd ones.
    for (const order of [2, 4, 6]) {
      expect(db(got.harmonics[order - 1]!.level, got.fundamental)).toBeLessThan(-100);
    }
  });

  it('asymmetric: it makes the even harmonics too, as the equation says', () => {
    const got = measured(false, 4);
    const want = computed(false, got.frequency);
    expect(Math.abs(got.fundamental / want.fundamental - 1)).toBeLessThan(0.002);
    expect(Math.abs(got.thd / want.thd - 1)).toBeLessThan(0.01);
    for (const order of [2, 3, 4]) {
      const g = got.harmonics[order - 1]!.level;
      const w = want.harmonics[order - 1]!.level;
      expect(Math.abs(db(g, w))).toBeLessThan(0.1);
    }
    expect(db(got.harmonics[1]!.level, got.fundamental)).toBeGreaterThan(-30);
  });

  it('does not depend on the oversampling (the circuit has no memory)', () => {
    const one = measured(true, 1);
    const four = measured(true, 4);
    expect(Math.abs(one.thd / four.thd - 1)).toBeLessThan(0.002);
  });
});
