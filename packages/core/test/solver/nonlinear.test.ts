import { describe, expect, it } from 'vitest';
import { DIODE_MODELS, THERMAL_VOLTAGE, pnjlim, registerCorePlugins } from '../../src/components';
import type { CircuitDefinition, ComponentInstance, Net } from '../../src/format';
import { CircuitError, CircuitSolver, createPluginRegistry } from '../../src/solver';
import type { SolverOptions } from '../../src/solver';

type Junction = { is: number; n: number };

// ---------------------------------------------------------------------------------------------
// Independent reference: the circuits are reduced by hand to scalar equations of the node
// voltages, which are solved here by bisection. This shares no code with the solver.
// ---------------------------------------------------------------------------------------------

const diodeCurrent = (v: number, m: Junction): number =>
  m.is * Math.expm1(v / (m.n * THERMAL_VOLTAGE));

/** Root of an increasing function on [lo, hi] by bisection. */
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

/** Series resistor and one diode to ground: (vs - vd) / r = i(vd). */
function referenceSingleDiode(vs: number, r: number, m: Junction): number {
  return bisect(
    (vd) => diodeCurrent(vd, m) + (vd - vs) / r,
    Math.min(vs, 0) - 1,
    Math.max(vs, 0) + 1,
  );
}

// ---------------------------------------------------------------------------------------------

const R = (id: string, ohms: number): ComponentInstance => ({
  id,
  type: 'core/resistor',
  params: { resistance: ohms },
});
const D = (id: string, model: string, extra: Record<string, number> = {}): ComponentInstance => ({
  id,
  type: 'core/diode',
  params: { model, ...extra },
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

function solverFor(circuit: CircuitDefinition, options: SolverOptions = {}): CircuitSolver {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  return new CircuitSolver(circuit, registry, { gmin: 0, ...options });
}

const seriesDiode = (vs: number, r: number, diode: ComponentInstance): CircuitDefinition => ({
  components: [V('V1', vs), R('R1', r), diode],
  nets: [
    net('gnd', 'V1.minus', `${diode.id}.cathode`),
    net('in', 'V1.plus', 'R1.a'),
    net('d', 'R1.b', `${diode.id}.anode`),
  ],
});

describe('diode: DC against the scalar reference', () => {
  const cases: [string, number, number][] = [
    ['silicon', 5, 1000],
    ['silicon', 9, 10],
    ['silicon', -5, 1000],
    ['silicon', 0.3, 1000],
    ['germanium', 9, 4700],
    ['germanium', 0.5, 100],
    ['led', 9, 470],
    ['led', 1, 470],
  ];
  for (const [model, vs, r] of cases) {
    it(`${model}, ${vs} V through ${r} ohm`, () => {
      const s = solverFor(seriesDiode(vs, r, D('D1', model)));
      s.solveDc();
      const expected = referenceSingleDiode(
        vs,
        r,
        DIODE_MODELS[model as keyof typeof DIODE_MODELS],
      );
      expect(Math.abs(s.netVoltage('d') - expected)).toBeLessThan(1e-8);
      expect(s.converged).toBe(true);
    });
  }

  it('has the forward voltage the presets promise at 1 mA', () => {
    const at1mA = (m: Junction): number => m.n * THERMAL_VOLTAGE * Math.log(1e-3 / m.is + 1);
    expect(Math.abs(at1mA(DIODE_MODELS.silicon) - 0.58)).toBeLessThan(0.01);
    expect(Math.abs(at1mA(DIODE_MODELS.germanium) - 0.3)).toBeLessThan(0.01);
    expect(Math.abs(at1mA(DIODE_MODELS.led) - 1.7)).toBeLessThan(0.01);
  });

  it('uses the custom saturation current and emission coefficient', () => {
    const custom: Junction = { is: 1e-14, n: 1 };
    const s = solverFor(seriesDiode(5, 1000, D('D1', 'custom', { is: custom.is, n: custom.n })));
    s.solveDc();
    expect(Math.abs(s.netVoltage('d') - referenceSingleDiode(5, 1000, custom))).toBeLessThan(1e-8);
  });

  it('follows a change of the diode type without recompiling', () => {
    const s = solverFor(seriesDiode(5, 1000, D('D1', 'silicon')));
    s.solveDc();
    const silicon = s.netVoltage('d');
    s.setParam('D1', 'model', 'germanium');
    s.solveDc();
    const germanium = s.netVoltage('d');
    expect(germanium).toBeLessThan(silicon);
    expect(
      Math.abs(germanium - referenceSingleDiode(5, 1000, DIODE_MODELS.germanium)),
    ).toBeLessThan(1e-8);
  });
});

describe('diode: two coupled nonlinear devices', () => {
  it('solves two diodes in cascade (two control voltages) like the nested reference', () => {
    // 5 V -> 1 k -> n1 (silicon diode to ground) -> 1 k -> n2 (germanium diode to ground)
    const si = DIODE_MODELS.silicon;
    const ge = DIODE_MODELS.germanium;
    const circuit: CircuitDefinition = {
      components: [
        V('V1', 5),
        R('R1', 1000),
        R('R2', 1000),
        D('D1', 'silicon'),
        D('D2', 'germanium'),
      ],
      nets: [
        net('gnd', 'V1.minus', 'D1.cathode', 'D2.cathode'),
        net('in', 'V1.plus', 'R1.a'),
        net('n1', 'R1.b', 'D1.anode', 'R2.a'),
        net('n2', 'R2.b', 'D2.anode'),
      ],
    };
    const s = solverFor(circuit);
    s.solveDc();

    const v2Of = (v1: number): number =>
      bisect((v2) => diodeCurrent(v2, ge) - (v1 - v2) / 1000, -1, Math.max(v1, 0) + 1);
    const v1 = bisect((x) => -((5 - x) / 1000 - diodeCurrent(x, si) - (x - v2Of(x)) / 1000), -1, 6);
    expect(Math.abs(s.netVoltage('n1') - v1)).toBeLessThan(1e-8);
    expect(Math.abs(s.netVoltage('n2') - v2Of(v1))).toBeLessThan(1e-8);
  });
});

describe('diode clipper in the time domain', () => {
  const FS = 48_000;
  const R_CLIP = 10_000;
  const C_CLIP = 1e-8;

  function clipper(model: string): CircuitDefinition {
    return {
      components: [
        { id: 'S1', type: 'core/sine-source', params: { amplitude: 2, frequency: 1000 } },
        R('R1', R_CLIP),
        { id: 'C1', type: 'core/capacitor', params: { capacitance: C_CLIP } },
        { id: 'D1', type: 'core/diode', params: { model } },
        { id: 'D2', type: 'core/diode', params: { model } },
      ],
      nets: [
        net('gnd', 'S1.minus', 'C1.b', 'D1.cathode', 'D2.anode'),
        net('in', 'S1.plus', 'R1.a'),
        net('out', 'R1.b', 'C1.a', 'D1.anode', 'D2.cathode'),
      ],
    };
  }

  /** Reference: trapezoidal capacitor and two antiparallel diodes, solved per sample by bisection. */
  function referenceRun(model: string, steps: number): number[] {
    const m = DIODE_MODELS[model as keyof typeof DIODE_MODELS];
    const dt = 1 / FS;
    const g = (2 * C_CLIP) / dt;
    let vPrev = 0;
    let iPrev = 0;
    const out: number[] = [];
    for (let n = 1; n <= steps; n++) {
      const vin = 2 * Math.sin(2 * Math.PI * 1000 * (n * dt));
      const iCap = (v: number): number => g * (v - vPrev) - iPrev;
      const residual = (v: number): number =>
        (v - vin) / R_CLIP + iCap(v) + diodeCurrent(v, m) - diodeCurrent(-v, m);
      const v = bisect(residual, -3, 3);
      iPrev = iCap(v);
      vPrev = v;
      out.push(v);
    }
    return out;
  }

  for (const model of ['silicon', 'germanium', 'led']) {
    it(`matches the reference sample by sample (${model})`, () => {
      const s = solverFor(clipper(model), { dt: 1 / FS });
      s.solveDc();
      const expected = referenceRun(model, 240); // five periods
      let worst = 0;
      let allConverged = true;
      for (const e of expected) {
        s.step();
        worst = Math.max(worst, Math.abs(s.netVoltage('out') - e));
        allConverged &&= s.converged;
      }
      expect(worst).toBeLessThan(1e-8);
      expect(allConverged).toBe(true);
    });
  }

  it('clips at the forward voltage of each diode type', () => {
    const peak = (model: string): number => {
      const s = solverFor(clipper(model), { dt: 1 / FS });
      s.solveDc();
      let p = 0;
      for (let k = 0; k < 240; k++) {
        s.step();
        p = Math.max(p, Math.abs(s.netVoltage('out')));
      }
      return p;
    };
    const ge = peak('germanium');
    const si = peak('silicon');
    const led = peak('led');
    expect(ge).toBeGreaterThan(0.15);
    expect(ge).toBeLessThan(si);
    expect(si).toBeLessThan(led);
    expect(led).toBeLessThan(2);
  });

  it('needs few Newton iterations per sample', () => {
    const s = solverFor(clipper('silicon'), { dt: 1 / FS });
    s.solveDc();
    let total = 0;
    let worst = 0;
    for (let k = 0; k < 480; k++) {
      s.step();
      total += s.newtonIterations;
      worst = Math.max(worst, s.newtonIterations);
    }
    expect(total / 480).toBeLessThan(5);
    expect(worst).toBeLessThan(25);
  });
});

describe('convergence control', () => {
  it('reports failure on DC analysis when the iteration limit is too low', () => {
    const s = solverFor(seriesDiode(9, 100, D('D1', 'silicon')), { newton: { maxIterations: 1 } });
    let code: string | undefined;
    try {
      s.solveDc();
    } catch (e) {
      code = e instanceof CircuitError ? e.code : 'other';
    }
    expect(code).toBe('no-convergence');
  });

  it('does not throw while running: step() sets `converged` to false', () => {
    const circuit = seriesDiode(0, 100, D('D1', 'silicon'));
    const s = solverFor(circuit, { newton: { maxIterations: 1 } });
    s.solveDc();
    s.setParam('V1', 'voltage', 9);
    s.step();
    expect(s.converged).toBe(false);
  });

  it('rejects an invalid iteration limit', () => {
    const circuit = seriesDiode(5, 1000, D('D1', 'silicon'));
    expect(() => solverFor(circuit, { newton: { maxIterations: 0 } })).toThrow(RangeError);
  });

  it('rejects invalid diode parameters', () => {
    const code = (d: ComponentInstance): string | undefined => {
      try {
        solverFor(seriesDiode(5, 1000, d));
      } catch (e) {
        return e instanceof CircuitError ? e.code : 'other';
      }
      return undefined;
    };
    expect(code(D('D1', 'plutonium'))).toBe('invalid-param');
    expect(code(D('D1', 'custom', { is: 0 }))).toBe('invalid-param');
    expect(code(D('D1', 'custom', { n: 0 }))).toBe('invalid-param');
  });
});

describe('pnjlim', () => {
  const vt = 1.752 * THERMAL_VOLTAGE;
  const vCrit = vt * Math.log(vt / (Math.SQRT2 * 2.52e-9));

  it('leaves small steps and voltages below the critical one alone', () => {
    expect(pnjlim(0.3, 0.2, vt, vCrit)).toBe(0.3);
    expect(pnjlim(vCrit + 0.01, vCrit, vt, vCrit)).toBe(vCrit + 0.01);
  });

  it('shortens a big jump above the critical voltage', () => {
    const limited = pnjlim(5, 0.6, vt, vCrit);
    expect(limited).toBeGreaterThan(0.6);
    expect(limited).toBeLessThan(5);
  });

  it('uses a logarithm when the previous voltage is not positive', () => {
    expect(pnjlim(5, 0, vt, vCrit)).toBeCloseTo(vt * Math.log(5 / vt), 12);
  });
});

describe('portCurrent', () => {
  it('gives the current of a diode, as the drop on its series resistor says', () => {
    const s = solverFor(seriesDiode(9, 470, D('D1', 'led')));
    s.solveDc();
    const viaResistor = (s.netVoltage('in') - s.netVoltage('d')) / 470;
    expect(s.portCurrent('D1')).toBeCloseTo(viaResistor, 6);
    expect(s.portCurrent('D1')).toBeGreaterThan(5e-3);
  });

  it('is negative (about -is) for a diode that is reversed', () => {
    const s = solverFor(seriesDiode(-5, 1000, D('D1', 'silicon')));
    s.solveDc();
    expect(s.portCurrent('D1')).toBeLessThan(0);
    expect(s.portCurrent('D1')).toBeGreaterThan(-1e-6);
  });

  it('refuses a component without a nonlinear part, and an unknown one', () => {
    const s = solverFor(seriesDiode(9, 470, D('D1', 'led')));
    s.solveDc();
    expect(() => s.portCurrent('R1')).toThrow(RangeError);
    expect(() => s.portCurrent('X9')).toThrow(CircuitError);
    expect(() => s.portCurrent('D1', 1)).toThrow(RangeError);
  });
});
