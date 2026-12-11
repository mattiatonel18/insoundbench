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

/** Input stage: a sigmoid with slope 1 at 0 that tends to +-1. */
const sigmoid = (r: number): number => r / Math.sqrt(1 + r * r);

/** Output stage: the soft knee of the rails, `s(u) = u / (1 + u^8)^(1/8)`. */
const softSign = (u: number): number => u / Math.pow(1 + Math.pow(u, 8), 0.125);

/** Integrator limit: `x = lim * s16(free / lim)` with `lim = 1.5 * h`. */
const limitX = (free: number, h: number): number => {
  const u = free / (1.5 * h);
  return 1.5 * h * (u / Math.pow(1 + Math.pow(u, 16), 1 / 16));
};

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
  slew?: number;
}

/** DC output of the amplifier at the operating point, from the scalar equation. */
function referenceOut(s: AmpSpec): number {
  const gain = s.gain ?? 1e5;
  const gbw = s.gbw ?? 1e6;
  const slew = s.slew ?? 5e5;
  const vlin = slew / (2 * Math.PI * gbw);
  const rout = s.rout ?? 75;
  const vcc = s.vcc ?? 9;
  const vee = s.vee ?? -9;
  const span = vcc - vee;
  const mid = (vcc + vee) / 2;
  const h = span / 2;
  const beta = s.rf === undefined ? 1 : (s.rg ?? 1) / ((s.rg ?? 1) + s.rf);
  const iPerVolt = (s.rf === undefined ? 0 : 1 / ((s.rg ?? 1) + s.rf)) + (s.load ? 1 / s.load : 0);
  return bisect(
    (out) => {
      const vd = s.vin - beta * out;
      const x = limitX(gain * vlin * sigmoid(vd / vlin), h);
      return out * (1 + rout * iPerVolt) - (mid + h * softSign(x / h));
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
  if (s.slew !== undefined) params.slew = s.slew;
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
    const values: Record<string, number> = { gain: 1e5, gbw: 1e6, rout: 75, slew: 5e5 };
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

  // [name, dt, state [x, rate], controls [vd, span]]
  const points: [string, number, [number, number], number[]][] = [
    ['dc, linear zone', Infinity, [0, 0], [1e-5, 18]],
    ['dc, knee of the rails', Infinity, [0, 0], [1.1e-3, 18]],
    ['dc, at the limit of the integrator', Infinity, [0, 0], [1.7e-3, 18]],
    ['dc, saturated', Infinity, [0, 0], [-3e-2, 18]],
    ['transient with history', 1 / 48000, [2, 1e5], [2e-2, 18]],
    ['transient, small supply', 1 / 48000, [-1, -1e5], [-3e-2, 5]],
    ['transient, integrator at the limit', 1 / 48000, [13, 0], [5e-2, 18]],
    ['transient, small input', 1 / 48000, [0.3, 1e3], [4e-6, 18]],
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

describe('op-amp: slew rate', () => {
  /** Steps a follower from 0 to `target` volts and returns the output, one value per step. */
  function followerStep(
    target: number,
    dt: number,
    steps: number,
    extra: Partial<AmpSpec> = {},
  ): Float64Array {
    const s = solverFor(buildAmp({ vin: 0, ...extra }), { dt });
    s.solveDc();
    s.setParam('Vin', 'voltage', target);
    const out = new Float64Array(steps);
    for (let k = 0; k < steps; k++) {
      s.step();
      out[k] = s.netVoltage('out');
    }
    return out;
  }

  /** Mean slope (V/s) of the output between two voltage levels. */
  function slope(out: Float64Array, dt: number, from: number, to: number): number {
    const a = out.findIndex((v) => v >= from);
    const b = out.findIndex((v) => v >= to);
    return (to - from) / ((b - a) * dt);
  }

  it('a big step in a follower rises at the slew rate', () => {
    const dt = 1e-8;
    const out = followerStep(4, dt, 2000, { rout: 1 });
    expect(Math.abs(slope(out, dt, 1, 3) / 5e5 - 1)).toBeLessThan(0.03);
  });

  it('follows the slew parameter and not the gain-bandwidth product', () => {
    const dt = 1e-8;
    const fast = followerStep(4, dt, 1000, { rout: 1, slew: 2e6 });
    expect(Math.abs(slope(fast, dt, 1, 3) / 2e6 - 1)).toBeLessThan(0.03);
    const wide = followerStep(4, dt, 2000, { rout: 1, gbw: 1e7 });
    expect(Math.abs(slope(wide, dt, 1, 3) / 5e5 - 1)).toBeLessThan(0.03);
  });

  it('a small step is not slew-limited: it follows the gain-bandwidth product', () => {
    const dt = 1e-8;
    const out = followerStep(0.01, dt, 3000, { rout: 1 });
    // Follower: a single pole at gbw. The step response is 1 - exp(-2 pi gbw t).
    const t = 500 * dt;
    expect(Math.abs(out[499]! / (0.01 * (1 - Math.exp(-2 * Math.PI * 1e6 * t))) - 1)).toBeLessThan(
      0.02,
    );
  });

  it('a comparator switches in about the same time whatever the overdrive', () => {
    // Open loop (the inverting input at 0 V), the input steps from -d to +d: the time to reach 0 V
    // at the output. With a slew rate it is set by the swing, not by d.
    const dt = 1e-8;
    const comparator = (d: number): CircuitDefinition => ({
      components: [V('Vin', -d), V('VP', 9), V('VN', 9), { id: 'OA', type: 'core/opamp' }],
      nets: [
        net('gnd', 'Vin.minus', 'VP.minus', 'VN.plus', 'OA.inn'),
        net('in', 'Vin.plus', 'OA.inp'),
        net('vcc', 'VP.plus', 'OA.vcc'),
        net('vee', 'VN.minus', 'OA.vee'),
        net('out', 'OA.out'),
      ],
    });
    const timeToCross = (d: number): number => {
      const s = solverFor(comparator(d), { dt });
      s.solveDc();
      s.setParam('Vin', 'voltage', d);
      for (let k = 1; k <= 8000; k++) {
        s.step();
        if (s.netVoltage('out') > 0) return k * dt;
      }
      return Infinity;
    };
    const slow = timeToCross(0.2);
    const fast = timeToCross(5);
    // The integrator goes from -13.5 V to 0 at 0.5 V/us: 27 us.
    expect(fast).toBeGreaterThan(2e-5);
    expect(fast).toBeLessThan(3.2e-5);
    expect(Math.abs(slow / fast - 1)).toBeLessThan(0.1);
  });
});

/** A relaxation oscillator: R and C on the inverting input, a 1:1 divider on the other. */
function relaxation(op: Record<string, number>): CircuitDefinition {
  return {
    components: [
      V('VP', 9),
      V('VN', 9),
      { id: 'U1', type: 'core/opamp', params: op },
      R('R', 10e3),
      { id: 'C', type: 'core/capacitor', params: { capacitance: 10e-9 } },
      R('R1', 10e3),
      R('R2', 10e3),
      R('RK', 10e6), // a 1 mV push to leave the unstable balance at 0 V
      V('VK', 0.001),
    ],
    nets: [
      net('vcc', 'VP.plus', 'U1.vcc'),
      net('vee', 'VN.minus', 'U1.vee'),
      net('gnd', 'VP.minus', 'VN.plus', 'C.b', 'R2.b', 'VK.minus'),
      net('o', 'U1.out', 'R.a', 'R1.a'),
      net('n', 'U1.inn', 'R.b', 'C.a'),
      net('p', 'U1.inp', 'R1.b', 'R2.a', 'RK.a'),
      net('k', 'RK.b', 'VK.plus'),
    ],
  };
}

/** Period (s) of the steady oscillation of `o`, from the rising zero crossings after 6 ms. */
function period(
  op: Record<string, number>,
  dt: number,
  options: SolverOptions = {},
): { period: number; failed: number } {
  const s = solverFor(relaxation(op), { dt, ...options });
  s.solveDc();
  const edges: number[] = [];
  let previous = 0;
  let failed = 0;
  const steps = Math.round(0.03 / dt);
  for (let k = 1; k <= steps; k++) {
    s.step();
    if (!s.converged) failed++;
    const out = s.netVoltage('o');
    if (previous < 0 && out >= 0 && k * dt > 0.006) edges.push((k - out / (out - previous)) * dt);
    previous = out;
  }
  return { period: (edges[edges.length - 1]! - edges[0]!) / (edges.length - 1), failed };
}

describe('op-amp: relaxation oscillator', () => {
  // With an ideal comparator the period is 2 R C ln((1 + b) / (1 - b)), b = 1/2: 219.7 us.
  const ideal = 2 * 10e3 * 10e-9 * Math.log(3);
  const tl072 = { gbw: 3e6, slew: 13e6 };

  it('has the period of the formula, plus the delay of the switching (a TL072)', () => {
    const { period: measured, failed } = period(tl072, 0.5e-6);
    expect(failed).toBe(0);
    expect(measured).toBeGreaterThan(ideal);
    expect(measured / ideal).toBeLessThan(1.05);
  });

  it('is much slower with a slow op-amp, because of its slew rate (a 741)', () => {
    const { period: slow } = period({}, 0.5e-6);
    expect(slow / ideal).toBeGreaterThan(1.2);
    expect(slow / ideal).toBeLessThan(1.4);
  });

  it('converges as the time step gets smaller', () => {
    const fine = period(tl072, 0.5e-6).period;
    const medium = period(tl072, 2.6e-6).period;
    const coarse = period(tl072, 10.4e-6).period;
    expect(Math.abs(medium / fine - 1)).toBeLessThan(0.02);
    expect(Math.abs(coarse / fine - 1)).toBeLessThan(0.04);
  });

  it('at the audio rate every step converges, thanks to the smaller steps', () => {
    const audio = period(tl072, 1 / 48000);
    expect(audio.failed).toBe(0);
    expect(Math.abs(audio.period / period(tl072, 0.5e-6).period - 1)).toBeLessThan(0.05);
  });

  it('without subdividing steps, many steps do not converge', () => {
    const { failed } = period(tl072, 1 / 48000, { maxSubdivisions: 0 });
    expect(failed).toBeGreaterThan(100);
  });

  it('a divided step keeps the time and says how many solves it took', () => {
    const dt = 1 / 48000;
    const s = solverFor(relaxation(tl072), { dt });
    s.solveDc();
    let most = 1;
    for (let k = 1; k <= 400; k++) {
      s.step();
      most = Math.max(most, s.substeps);
      expect(s.time).toBeCloseTo(k * dt, 12);
    }
    expect(most).toBeGreaterThan(1);
  });
});
