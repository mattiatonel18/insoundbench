import { describe, expect, it } from 'vitest';
import { registerCorePlugins } from '../../src/components';
import type { CircuitDefinition, ComponentInstance, Net } from '../../src/format';
import { CircuitSolver, createPluginRegistry } from '../../src/solver';

const FS = 48_000;
const R = 1000;
const FC = 1600;
const L = R / (2 * Math.PI * FC);

function net(id: string, ...refs: string[]): Net {
  return {
    id,
    pins: refs.map((ref) => {
      const [component = '', pin = ''] = ref.split('.');
      return { component, pin };
    }),
  };
}

const sine = (frequency: number, offset = 0, amplitude = 1): ComponentInstance => ({
  id: 'S1',
  type: 'core/sine-source',
  params: { frequency, amplitude, offset },
});

/** Source - R - out - L - ground: a high-pass filter with cutoff R / (2 pi L). */
const highPass = (f: number, offset = 0, amplitude = 1): CircuitDefinition => ({
  components: [
    sine(f, offset, amplitude),
    { id: 'R1', type: 'core/resistor', params: { resistance: R } },
    { id: 'L1', type: 'core/inductor', params: { inductance: L } },
  ],
  nets: [net('gnd', 'S1.minus', 'L1.b'), net('in', 'S1.plus', 'R1.a'), net('out', 'R1.b', 'L1.a')],
});

function solverFor(circuit: CircuitDefinition): CircuitSolver {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  return new CircuitSolver(circuit, registry, { gmin: 0, dt: 1 / FS });
}

function gain(f: number): number {
  const s = solverFor(highPass(f));
  s.solveDc();
  const perPeriod = Math.round(FS / f);
  for (let k = 0; k < perPeriod * 30; k++) s.step();
  let xr = 0;
  let xi = 0;
  let yr = 0;
  let yi = 0;
  for (let k = 0; k < perPeriod * 20; k++) {
    s.step();
    const w = 2 * Math.PI * f * s.time;
    const x = s.netVoltage('in');
    const y = s.netVoltage('out');
    xr += x * Math.cos(w);
    xi -= x * Math.sin(w);
    yr += y * Math.cos(w);
    yi -= y * Math.sin(w);
  }
  return Math.sqrt((yr * yr + yi * yi) / (xr * xr + xi * xi));
}

describe('inductor', () => {
  it('is a short circuit in DC analysis', () => {
    const s = solverFor(highPass(1000, 1, 0));
    s.solveDc();
    expect(Math.abs(s.netVoltage('out'))).toBeLessThan(1e-8);
    expect(Math.abs(s.netVoltage('in') - 1)).toBeLessThan(1e-12);
  });

  it('starts transient analysis from its DC current (no jump)', () => {
    const s = solverFor(highPass(1000, 1, 0));
    s.solveDc();
    for (let k = 0; k < 100; k++) s.step();
    expect(Math.abs(s.netVoltage('out'))).toBeLessThan(1e-7);
  });

  it('high-pass: gain 1/sqrt(2) at the cutoff frequency, within 1 %', () => {
    expect(Math.abs(gain(FC) / Math.SQRT1_2 - 1)).toBeLessThan(0.01);
  });

  it('high-pass: gain within 1 % of the formula at fc/10 and at 1.5 fc', () => {
    for (const f of [160, 2400]) {
      const a = f / FC;
      const expected = a / Math.hypot(1, a);
      expect(Math.abs(gain(f) / expected - 1)).toBeLessThan(0.01);
    }
  });

  it('follows a change of inductance while running', () => {
    const s = solverFor(highPass(FC));
    s.solveDc();
    for (let k = 0; k < 2000; k++) s.step();
    s.setParam('L1', 'inductance', L / 4);
    for (let k = 0; k < 2000; k++) s.step();
    expect(Number.isFinite(s.netVoltage('out'))).toBe(true);
  });
});
