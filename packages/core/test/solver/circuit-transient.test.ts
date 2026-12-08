import { describe, expect, it } from 'vitest';
import { registerCorePlugins } from '../../src/components';
import type { CircuitDefinition, ComponentInstance, Net } from '../../src/format';
import { CircuitError, CircuitSolver, createPluginRegistry } from '../../src/solver';

const FS = 48_000;
const R = 1000;
/** Capacitor that gives a cutoff frequency of exactly 1600 Hz with 1 kOhm: 30 samples per period. */
const FC = 1600;
const C = 1 / (2 * Math.PI * R * FC);
const TAU = R * C;

function net(id: string, ...refs: string[]): Net {
  return {
    id,
    pins: refs.map((ref) => {
      const [component = '', pin = ''] = ref.split('.');
      return { component, pin };
    }),
  };
}

const resistor = (id: string, ohms: number): ComponentInstance => ({
  id,
  type: 'core/resistor',
  params: { resistance: ohms },
});
const capacitor = (id: string, farads: number): ComponentInstance => ({
  id,
  type: 'core/capacitor',
  params: { capacitance: farads },
});
const sine = (id: string, frequency: number, amplitude = 1, offset = 0): ComponentInstance => ({
  id,
  type: 'core/sine-source',
  params: { frequency, amplitude, offset },
});

function solverFor(circuit: CircuitDefinition, fs = FS): CircuitSolver {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  // gmin is off: these circuits have a DC path to ground everywhere, and exact formulas are compared.
  return new CircuitSolver(circuit, registry, { gmin: 0, dt: 1 / fs });
}

const lowPass = (f: number): CircuitDefinition => ({
  components: [sine('S1', f), resistor('R1', R), capacitor('C1', C)],
  nets: [net('gnd', 'S1.minus', 'C1.b'), net('in', 'S1.plus', 'R1.a'), net('out', 'R1.b', 'C1.a')],
});

const highPass = (f: number): CircuitDefinition => ({
  components: [sine('S1', f), capacitor('C1', C), resistor('R1', R)],
  nets: [net('gnd', 'S1.minus', 'R1.b'), net('in', 'S1.plus', 'C1.a'), net('out', 'C1.b', 'R1.a')],
});

/**
 * Measures gain and phase (degrees) of out/in at frequency `f` with a lock-in over whole periods.
 * `f` must divide the sample rate exactly, so the sums over whole periods are exact.
 */
function measure(circuit: CircuitDefinition, f: number): { gain: number; phase: number } {
  const s = solverFor(circuit);
  s.solveDc();
  const perPeriod = Math.round(FS / f);
  expect(perPeriod * f).toBe(FS);
  const settle = perPeriod * Math.max(10, Math.ceil(60 * TAU * f));
  for (let k = 0; k < settle; k++) s.step();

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
  const d = xr * xr + xi * xi;
  const hr = (yr * xr + yi * xi) / d;
  const hi = (yi * xr - yr * xi) / d;
  return { gain: Math.hypot(hr, hi), phase: (Math.atan2(hi, hr) * 180) / Math.PI };
}

const lowPassGain = (f: number): number => 1 / Math.hypot(1, 2 * Math.PI * f * TAU);
const highPassGain = (f: number): number => {
  const a = 2 * Math.PI * f * TAU;
  return a / Math.hypot(1, a);
};

/**
 * Declared accuracy: the gain is within 1 % of the formula for frequencies up to fs / 20 (2.4 kHz
 * at 48 kHz). Above that the trapezoidal rule warps the frequency axis and the error grows.
 */
describe('RC filters: gain and phase against the formulas', () => {
  it('low-pass: gain 1/sqrt(2) and phase -45 degrees at the cutoff frequency', () => {
    const m = measure(lowPass(FC), FC);
    expect(Math.abs(m.gain / Math.SQRT1_2 - 1)).toBeLessThan(0.01);
    expect(Math.abs(m.phase + 45)).toBeLessThan(0.5);
  });

  it('low-pass: gain within 1 % at fc/10 and at 1.5 fc', () => {
    for (const f of [160, 2400]) {
      const m = measure(lowPass(f), f);
      expect(Math.abs(m.gain / lowPassGain(f) - 1)).toBeLessThan(0.01);
    }
  });

  it('high-pass: gain 1/sqrt(2) and phase +45 degrees at the cutoff frequency', () => {
    const m = measure(highPass(FC), FC);
    expect(Math.abs(m.gain / Math.SQRT1_2 - 1)).toBeLessThan(0.01);
    expect(Math.abs(m.phase - 45)).toBeLessThan(0.5);
  });

  it('high-pass: gain within 1 % at fc/10 and at 1.5 fc', () => {
    for (const f of [160, 2400]) {
      const m = measure(highPass(f), f);
      expect(Math.abs(m.gain / highPassGain(f) - 1)).toBeLessThan(0.01);
    }
  });
});

describe('capacitor', () => {
  it('is an open circuit in DC analysis', () => {
    const series: CircuitDefinition = {
      components: [
        { id: 'V1', type: 'core/voltage-source', params: { voltage: 9 } },
        resistor('R1', 10_000),
        capacitor('C1', 1e-7),
        resistor('R2', 1e6),
      ],
      nets: [
        net('gnd', 'V1.minus', 'R2.b'),
        net('in', 'V1.plus', 'R1.a'),
        net('mid', 'R1.b', 'C1.a'),
        net('out', 'C1.b', 'R2.a'),
      ],
    };
    const s = solverFor(series);
    s.solveDc();
    expect(s.netVoltage('mid')).toBeCloseTo(9, 9);
    expect(s.netVoltage('out')).toBeCloseTo(0, 9);
  });

  it('charges linearly with a constant current (the trapezoidal rule is exact for a ramp)', () => {
    const s = solverFor({
      components: [
        { id: 'I1', type: 'core/current-source', params: { current: 1e-3 } },
        capacitor('C1', 1e-6),
      ],
      nets: [net('gnd', 'I1.plus', 'C1.b'), net('x', 'I1.minus', 'C1.a')],
    });
    // Starts from uncharged (no DC solution exists for a current source into a capacitor only).
    // The capacitor current starts at 0 while the source already gives 1 mA, so the first step is
    // read as a ramp: the line V = I * (t - dt / 2) / C is followed exactly from then on.
    const dt = 1 / FS;
    for (let k = 1; k <= 48; k++) {
      s.step();
      expect(s.netVoltage('x')).toBeCloseTo((1e-3 / 1e-6) * (s.time - dt / 2), 9);
    }
    expect(s.time).toBeCloseTo(0.001, 12);
  });

  it('follows the exponential step response with second-order accuracy', () => {
    const stepError = (fs: number): number => {
      const s = solverFor(
        {
          components: [
            { id: 'V1', type: 'core/voltage-source', params: { voltage: 0 } },
            resistor('R1', 1000),
            capacitor('C1', 1e-7),
          ],
          nets: [
            net('gnd', 'V1.minus', 'C1.b'),
            net('in', 'V1.plus', 'R1.a'),
            net('out', 'R1.b', 'C1.a'),
          ],
        },
        fs,
      );
      s.solveDc();
      s.setParam('V1', 'voltage', 1);
      const tau = 1e-4;
      const dt = 1 / fs;
      let worst = 0;
      for (let k = 1; k * dt <= 5 * tau; k++) {
        s.step();
        // The trapezoidal rule reads the jump between two samples as a ramp: it acts as a step
        // placed half a sample later.
        const expected = 1 - Math.exp(-(s.time - dt / 2) / tau);
        worst = Math.max(worst, Math.abs(s.netVoltage('out') - expected));
      }
      return worst;
    };
    const e48 = stepError(48_000);
    const e96 = stepError(96_000);
    const e192 = stepError(192_000);
    expect(e48).toBeLessThan(6e-3);
    expect(e192).toBeLessThan(5e-4);
    // Halving the time step divides the error by about 4.
    expect(e48 / e96).toBeGreaterThan(3);
    expect(e96 / e192).toBeGreaterThan(3);
  });

  it('restarts identically after solveDc (time and state are reset)', () => {
    const s = solverFor(lowPass(1600));
    const run = (): number[] => {
      s.solveDc();
      const out: number[] = [];
      for (let k = 0; k < 100; k++) {
        s.step();
        out.push(s.netVoltage('out'));
      }
      return out;
    };
    const first = run();
    expect(s.time).toBeCloseTo(100 / FS, 12);
    const second = run();
    expect(second).toEqual(first);
  });

  it('keeps working when a parameter changes during the simulation', () => {
    const s = solverFor(lowPass(800));
    s.solveDc();
    for (let k = 0; k < 500; k++) s.step();
    s.setParam('C1', 'capacitance', C / 4);
    let peak = 0;
    for (let k = 0; k < 500; k++) {
      s.step();
      peak = Math.max(peak, Math.abs(s.netVoltage('out')));
    }
    expect(Number.isFinite(peak)).toBe(true);
    expect(peak).toBeLessThan(1.05);
    expect(peak).toBeGreaterThan(0.5);
  });
});

describe('sine source and time step', () => {
  it('follows offset + amplitude * sin(2 pi f t)', () => {
    const s = solverFor({
      components: [sine('S1', 1000, 0.5, 2), resistor('R1', 1000)],
      nets: [net('gnd', 'S1.minus', 'R1.b'), net('in', 'S1.plus', 'R1.a')],
    });
    s.solveDc();
    expect(s.netVoltage('in')).toBeCloseTo(2, 12);
    for (const k of [1, 7, 12, 31]) {
      while (Math.round(s.time * FS) < k) s.step();
      const expected = 2 + 0.5 * Math.sin(2 * Math.PI * 1000 * s.time);
      expect(s.netVoltage('in')).toBeCloseTo(expected, 12);
    }
  });

  it('rejects an invalid time step', () => {
    const registry = createPluginRegistry();
    registerCorePlugins(registry);
    const circuit = lowPass(1000);
    expect(() => new CircuitSolver(circuit, registry, { dt: 0 })).toThrow(RangeError);
    expect(() => new CircuitSolver(circuit, registry, { dt: -1 })).toThrow(RangeError);
    expect(() => new CircuitSolver(circuit, registry, { dt: Infinity })).toThrow(RangeError);
  });
});

describe('signalSetter', () => {
  it('sets a source value without rebuilding the matrix', () => {
    const registry = createPluginRegistry();
    registerCorePlugins(registry);
    const solver = new CircuitSolver(
      {
        components: [
          { id: 'V1', type: 'core/voltage-source', params: { voltage: 0 } },
          { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
        ],
        nets: [
          {
            id: 'in',
            pins: [
              { component: 'V1', pin: 'plus' },
              { component: 'R1', pin: 'a' },
            ],
          },
          {
            id: 'gnd',
            pins: [
              { component: 'V1', pin: 'minus' },
              { component: 'R1', pin: 'b' },
            ],
          },
        ],
      },
      registry,
    );
    const set = solver.signalSetter('V1', 'voltage');
    solver.solveDc();
    set(2.5);
    solver.step();
    expect(solver.netVoltage('in')).toBeCloseTo(2.5, 9);
    expect(() => solver.signalSetter('V1', 'nope')).toThrow(CircuitError);
    expect(() => solver.signalSetter('X', 'voltage')).toThrow(CircuitError);
  });
});
