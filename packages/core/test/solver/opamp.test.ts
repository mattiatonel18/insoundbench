import { describe, expect, it } from 'vitest';
import { opamp, registerCorePlugins } from '../../src/components';
import type { CircuitDefinition, ComponentInstance, Net } from '../../src/format';
import type { NonlinearContext } from '../../src/plugin';
import { CircuitError, CircuitSolver, createPluginRegistry } from '../../src/solver';
import type { SolverOptions } from '../../src/solver';

// ---------------------------------------------------------------------------------------------
// Independent reference: the feedback loop is reduced by hand to one scalar equation in the output
// voltage, solved by bisection. It shares no code with the solver or the model.
// ---------------------------------------------------------------------------------------------

const softSign = (u: number): number => u / Math.pow(1 + Math.pow(u, 4), 0.25);

function bisect(f: (x: number) => number, lo: number, hi: number): number {
  let a = lo;
  let b = hi;
  for (let k = 0; k < 200; k++) {
    const mid = (a + b) / 2;
    if (f(mid) < 0) a = mid;
    else b = mid;
  }
  return (a + b) / 2;
}

interface AmpSpec {
  vin: number;
  /** Feedback and ground resistors of a non-inverting amplifier. Omit for a voltage follower. */
  rf?: number;
  rg?: number;
  vcc?: number;
  vee?: number;
  load?: number;
  gain?: number;
  gbw?: number;
  rout?: number;
}

/** DC output of the amplifier at the operating point, from the scalar equation. */
function referenceOut(s: AmpSpec): number {
  const gain = s.gain ?? 1e5;
  const rout = s.rout ?? 75;
  const vcc = s.vcc ?? 9;
  const vee = s.vee ?? -9;
  const span = vcc - vee;
  const mid = (vcc + vee) / 2;
  const beta = s.rf === undefined ? 1 : (s.rg ?? 1) / ((s.rg ?? 1) + s.rf);
  const iPerVolt = (s.rf === undefined ? 0 : 1 / ((s.rg ?? 1) + s.rf)) + (s.load ? 1 / s.load : 0);
  return bisect(
    (out) => {
      const u = (2 * gain * (s.vin - beta * out)) / span;
      return out * (1 + rout * iPerVolt) - (mid + (span / 2) * softSign(u));
    },
    vee - 1,
    vcc + 1,
  );
}

// ---------------------------------------------------------------------------------------------

const R = (id: string, ohms: number): ComponentInstance => ({
  id,
  type: 'core/resistor',
  params: { resistance: ohms },
});
const V = (id: string, volts: number): ComponentInstance => ({
  id,
  type: 'core/voltage-source',
  params: { voltage: volts },
});

function net(id: string, ...refs: string[]): Net {
  return {
    id,
    pins: refs.map((ref) => {
      const [component = '', pin = ''] = ref.split('.');
      return { component, pin };
    }),
  };
}

function buildAmp(s: AmpSpec, source: ComponentInstance = V('Vin', s.vin)): CircuitDefinition {
  const vee = s.vee ?? -9;
  const params: Record<string, number> = {};
  if (s.gain !== undefined) params.gain = s.gain;
  if (s.gbw !== undefined) params.gbw = s.gbw;
  if (s.rout !== undefined) params.rout = s.rout;
  const follower = s.rf === undefined;
  const components: ComponentInstance[] = [
    source,
    V('Vcc', s.vcc ?? 9),
    { id: 'OA', type: 'core/opamp', params },
  ];
  const gnd = ['Vin.minus', 'Vcc.minus'];
  const nets: Net[] = [];
  if (vee !== 0) {
    components.push(V('Vee', vee));
    gnd.push('Vee.minus');
    nets.push(net('vee', 'Vee.plus', 'OA.vee'));
  } else {
    gnd.push('OA.vee');
  }
  const out = ['OA.out'];
  if (follower) {
    out.push('OA.inn');
  } else {
    components.push(R('Rf', s.rf!), R('Rg', s.rg!));
    out.push('Rf.a');
    gnd.push('Rg.b');
    nets.push(net('fb', 'OA.inn', 'Rf.b', 'Rg.a'));
  }
  if (s.load !== undefined) {
    components.push(R('Rl', s.load));
    out.push('Rl.a');
    gnd.push('Rl.b');
  }
  nets.push(net('gnd', ...gnd), net('in', 'Vin.plus', 'OA.inp'), net('out', ...out));
  nets.push(net('vcc', 'Vcc.plus', 'OA.vcc'));
  return { components, nets };
}

function solverFor(circuit: CircuitDefinition, options: SolverOptions = {}): CircuitSolver {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  return new CircuitSolver(circuit, registry, { gmin: 0, ...options });
}

describe('op-amp: DC against the scalar reference', () => {
  const cases: [string, AmpSpec][] = [
    ['follower, small input', { vin: 0.5 }],
    ['follower, input near the positive rail', { vin: 8.9 }],
    ['follower, single supply', { vin: 3, vcc: 9, vee: 0 }],
    ['gain 11, linear', { vin: 0.1, rf: 10000, rg: 1000 }],
    ['gain 11, negative input', { vin: -0.2, rf: 10000, rg: 1000 }],
    ['gain 11, saturated high', { vin: 2, rf: 10000, rg: 1000 }],
    ['gain 11, saturated low', { vin: -2, rf: 10000, rg: 1000 }],
    ['gain 101, load 2k2', { vin: 0.05, rf: 100000, rg: 1000, load: 2200 }],
    ['gain 11, 5 V supply', { vin: 0.3, rf: 10000, rg: 1000, vcc: 2.5, vee: -2.5 }],
    ['low open-loop gain', { vin: 0.2, rf: 10000, rg: 1000, gain: 1000 }],
  ];
  for (const [name, spec] of cases) {
    it(name, () => {
      const s = solverFor(buildAmp(spec));
      s.solveDc();
      expect(s.converged).toBe(true);
      const expected = referenceOut(spec);
      expect(Math.abs(s.netVoltage('out') - expected)).toBeLessThan(1e-6);
    });
  }

  it('stays inside the rails when saturated', () => {
    const high = solverFor(buildAmp({ vin: 3, rf: 10000, rg: 1000 }));
    high.solveDc();
    expect(high.netVoltage('out')).toBeLessThan(9);
    expect(high.netVoltage('out')).toBeGreaterThan(8.5);
    const low = solverFor(buildAmp({ vin: -3, rf: 10000, rg: 1000 }));
    low.solveDc();
    expect(low.netVoltage('out')).toBeGreaterThan(-9);
    expect(low.netVoltage('out')).toBeLessThan(-8.5);
  });

  it('takes its supply current from the rails: they deliver what the load takes', () => {
    const s = solverFor(buildAmp({ vin: 0.4, rf: 10000, rg: 1000, load: 1000 }));
    s.solveDc();
    const out = s.netVoltage('out');
    const delivered = -(s.branchCurrent('Vcc') + s.branchCurrent('Vee'));
    expect(Math.abs(delivered - out * (1 / 1000 + 1 / 11000))).toBeLessThan(1e-9);
  });

  it('does not blow up without a supply (rails at the same voltage)', () => {
    const s = solverFor(buildAmp({ vin: 1, vcc: 0, vee: 0 }));
    s.solveDc();
    expect(Number.isFinite(s.netVoltage('out'))).toBe(true);
    expect(Math.abs(s.netVoltage('out'))).toBeLessThan(1e-2);
  });

  it('rejects parameters out of range', () => {
    const bad = buildAmp({ vin: 0, gain: 1 });
    expect(() => solverFor(bad)).toThrow(CircuitError);
  });
});

/** Peak of |out| over the last period of a sine-driven amplifier, after settling. */
function steadyPeak(spec: AmpSpec, amplitude: number, frequency: number, dt: number): number {
  const source: ComponentInstance = {
    id: 'Vin',
    type: 'core/sine-source',
    params: { amplitude, frequency },
  };
  const s = solverFor(buildAmp(spec, source), { dt });
  s.solveDc();
  const period = Math.round(1 / (frequency * dt));
  const total = period * 40;
  let peak = 0;
  for (let k = 0; k < total; k++) {
    s.step();
    if (k >= total - period) peak = Math.max(peak, Math.abs(s.netVoltage('out')));
  }
  return peak;
}

describe('op-amp: dynamics', () => {
  // Closed loop with a single pole: bandwidth fc = gbw * beta (for large open-loop gain).
  const spec: AmpSpec = { vin: 0, rf: 9000, rg: 1000, rout: 0.01 };
  const gbw = 1e6;
  const fc = gbw / 10;

  it('closed-loop gain falls like a first-order low-pass at gbw / gain', () => {
    const dt = 1e-7;
    for (const f of [10e3, 100e3, 300e3]) {
      const peak = steadyPeak(spec, 0.01, f, dt);
      const expected = (10 * 0.01) / Math.sqrt(1 + (f / fc) ** 2);
      expect(Math.abs(peak / expected - 1)).toBeLessThan(0.02);
    }
  });

  it('follows the gbw parameter', () => {
    const dt = 1e-7;
    const peak = steadyPeak({ ...spec, gbw: 4e6 }, 0.01, 100e3, dt);
    const expected = (10 * 0.01) / Math.sqrt(1 + (100e3 / 400e3) ** 2);
    expect(Math.abs(peak / expected - 1)).toBeLessThan(0.02);
  });

  it('starts from the operating point: no transient with a constant input', () => {
    const s = solverFor(buildAmp({ vin: 2 }));
    s.solveDc();
    const start = s.netVoltage('out');
    let worst = 0;
    for (let k = 0; k < 200; k++) {
      s.step();
      worst = Math.max(worst, Math.abs(s.netVoltage('out') - start));
    }
    expect(worst).toBeLessThan(1e-9);
  });

  it('clips a big sine symmetrically and stays inside the rails', () => {
    const dt = 1 / 48000;
    const source: ComponentInstance = {
      id: 'Vin',
      type: 'core/sine-source',
      params: { amplitude: 2, frequency: 1000 },
    };
    const s = solverFor(buildAmp({ vin: 0, rf: 10000, rg: 1000 }, source), { dt });
    s.solveDc();
    let max = -Infinity;
    let min = Infinity;
    for (let k = 0; k < 480; k++) {
      s.step();
      expect(s.converged).toBe(true);
      const out = s.netVoltage('out');
      max = Math.max(max, out);
      min = Math.min(min, out);
    }
    expect(max).toBeLessThan(9);
    expect(max).toBeGreaterThan(8);
    expect(Math.abs(max + min)).toBeLessThan(0.05);
  });

  it('uses few Newton iterations per sample', () => {
    const source: ComponentInstance = {
      id: 'Vin',
      type: 'core/sine-source',
      params: { amplitude: 1, frequency: 440 },
    };
    const s = solverFor(buildAmp({ vin: 0, rf: 10000, rg: 1000 }, source));
    s.solveDc();
    let total = 0;
    const n = 2000;
    for (let k = 0; k < n; k++) {
      s.step();
      total += s.newtonIterations;
    }
    expect(total / n).toBeLessThan(10);
  });
});

describe('op-amp: Jacobian matches finite differences', () => {
  function context(dt: number, state: [number, number]): NonlinearContext {
    const values: Record<string, number> = { gain: 1e5, gbw: 1e6, rout: 75 };
    return {
      dt,
      state: Float64Array.from(state),
      param: (id) => values[id]!,
      numberParam: (id) => values[id]!,
      voltage: () => 0,
    };
  }
  const evaluate = (ctx: NonlinearContext, v: number[]): { i: number[]; jac: number[] } => {
    const i = new Float64Array(2);
    const jac = new Float64Array(4);
    opamp.model.ports!.evaluate(ctx, Float64Array.from(v), i, jac);
    return { i: [...i], jac: [...jac] };
  };

  const points: [string, number, [number, number], number[]][] = [
    ['dc, linear zone', Infinity, [0, 0], [1e-5, 18]],
    ['dc, knee', Infinity, [0, 0], [1.2e-4, 18]],
    ['dc, saturated', Infinity, [0, 0], [-3e-4, 18]],
    ['transient with history', 1 / 48000, [1e-5, 2e-5], [3e-5, 18]],
    ['transient, small supply', 1 / 48000, [-4e-5, -3e-5], [-1e-4, 5]],
  ];
  for (const [name, dt, state, v] of points) {
    it(name, () => {
      const ctx = context(dt, state);
      const { jac } = evaluate(ctx, v);
      for (let c = 0; c < 2; c++) {
        const h = Math.max(Math.abs(v[c]!) * 1e-6, 1e-12);
        const hi = [...v];
        const lo = [...v];
        hi[c] = v[c]! + h;
        lo[c] = v[c]! - h;
        const a = evaluate(ctx, hi).i;
        const b = evaluate(ctx, lo).i;
        for (let j = 0; j < 2; j++) {
          const numeric = (a[j]! - b[j]!) / (2 * h);
          const analytic = jac[j * 2 + c]!;
          const scale = Math.max(Math.abs(numeric), Math.abs(analytic), 1e-9);
          expect(Math.abs(numeric - analytic) / scale).toBeLessThan(1e-4);
        }
      }
    });
  }
});
