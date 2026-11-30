import { describe, expect, it } from 'vitest';
import { registerCorePlugins } from '../../src/components';
import type { CircuitDefinition, ComponentInstance, Net } from '../../src/format';
import type { ComponentPlugin } from '../../src/plugin';
import {
  CircuitError,
  CircuitSolver,
  SingularMatrixError,
  createPluginRegistry,
} from '../../src/solver';
import type { SolverOptions } from '../../src/solver';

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
const I = (id: string, amps: number): ComponentInstance => ({
  id,
  type: 'core/current-source',
  params: { current: amps },
});

/** Builds a net from pin references written as `Component.pin`. */
function net(id: string, ...refs: string[]): Net {
  return {
    id,
    pins: refs.map((ref) => {
      const [component = '', pin = ''] = ref.split('.');
      return { component, pin };
    }),
  };
}

/** Builds a solver. By default gmin is off, so results can be compared with exact formulas. */
function solverFor(
  circuit: CircuitDefinition,
  extra: ComponentPlugin[] = [],
  options: SolverOptions = { gmin: 0 },
): CircuitSolver {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  for (const plugin of extra) registry.register(plugin);
  return new CircuitSolver(circuit, registry, options);
}

/** The error code thrown by `fn`, or `undefined` if it did not throw a `CircuitError`. */
function errorCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof CircuitError ? e.code : `not a CircuitError: ${String(e)}`;
  }
  return undefined;
}

const divider = (r1: number, r2: number): CircuitDefinition => ({
  components: [V('V1', 9), R('R1', r1), R('R2', r2)],
  nets: [net('gnd', 'V1.minus', 'R2.b'), net('in', 'V1.plus', 'R1.a'), net('out', 'R1.b', 'R2.a')],
});

describe('DC analysis: formulas', () => {
  it('solves a voltage divider (Vout = V * R2 / (R1 + R2))', () => {
    const s = solverFor(divider(10_000, 10_000));
    s.solveDc();
    expect(s.netVoltage('in')).toBeCloseTo(9, 9);
    expect(s.netVoltage('out')).toBeCloseTo(4.5, 9);
    expect(s.netVoltage('gnd')).toBe(0);

    const s2 = solverFor(divider(1000, 2000));
    s2.solveDc();
    expect(s2.netVoltage('out')).toBeCloseTo(6, 9);
  });

  it('gives the source current with the SPICE sign (negative when delivering power)', () => {
    const s = solverFor(divider(1000, 2000));
    s.solveDc();
    expect(s.branchCurrent('V1')).toBeCloseTo(-9 / 3000, 12);
  });

  it('combines series and parallel resistors', () => {
    // 1 k in series with (2 k || 2 k) = 1 k: the middle node sits at half the supply.
    const s = solverFor({
      components: [V('V1', 10), R('R1', 1000), R('R2', 2000), R('R3', 2000)],
      nets: [
        net('gnd', 'V1.minus', 'R2.b', 'R3.b'),
        net('in', 'V1.plus', 'R1.a'),
        net('mid', 'R1.b', 'R2.a', 'R3.a'),
      ],
    });
    s.solveDc();
    expect(s.netVoltage('mid')).toBeCloseTo(5, 9);
  });

  it('solves a current source into a resistor (V = I * R)', () => {
    // The current flows through the source from plus to minus, so it enters the net on `minus`.
    const s = solverFor({
      components: [I('I1', 0.001), R('R1', 4700)],
      nets: [net('gnd', 'I1.plus', 'R1.b'), net('x', 'I1.minus', 'R1.a')],
    });
    s.solveDc();
    expect(s.netVoltage('x')).toBeCloseTo(4.7, 9);

    const reversed = solverFor({
      components: [I('I1', 0.001), R('R1', 4700)],
      nets: [net('gnd', 'I1.minus', 'R1.b'), net('x', 'I1.plus', 'R1.a')],
    });
    reversed.solveDc();
    expect(reversed.netVoltage('x')).toBeCloseTo(-4.7, 9);
  });

  it('solves a bridge circuit with the exact voltages and satisfies Kirchhoff current law', () => {
    const s = solverFor({
      components: [
        V('V1', 10),
        R('R1', 1000),
        R('R2', 2000),
        R('R3', 3000),
        R('R4', 4000),
        R('R5', 1000),
      ],
      nets: [
        net('gnd', 'V1.minus', 'R2.b', 'R4.b'),
        net('in', 'V1.plus', 'R1.a', 'R3.a'),
        net('a', 'R1.b', 'R2.a', 'R5.a'),
        net('b', 'R3.b', 'R4.a', 'R5.b'),
      ],
    });
    s.solveDc();
    const va = s.netVoltage('a');
    const vb = s.netVoltage('b');
    // Solved by hand from the two node equations.
    expect(va).toBeCloseTo(460 / 71, 9);
    expect(vb).toBeCloseTo(440 / 71, 9);
    // Current balance at nodes a and b.
    expect((10 - va) / 1000 - va / 2000 - (va - vb) / 1000).toBeCloseTo(0, 12);
    expect((10 - vb) / 3000 - vb / 4000 + (va - vb) / 1000).toBeCloseTo(0, 12);
  });
});

describe('DC analysis: gmin', () => {
  it('shifts the default results by less than 1 ppm for a 10 k circuit', () => {
    const s = solverFor(divider(10_000, 10_000), [], {});
    s.solveDc();
    // The 1 pS leakage to ground slightly lowers the voltage: about 5 parts per billion here.
    expect(Math.abs(s.netVoltage('out') - 4.5) / 4.5).toBeLessThan(1e-6);
  });
});

describe('DC analysis: control', () => {
  it('follows a parameter change without recompiling the circuit', () => {
    const s = solverFor(divider(10_000, 10_000));
    s.solveDc();
    expect(s.netVoltage('out')).toBeCloseTo(4.5, 9);

    s.setParam('R2', 'resistance', 30_000);
    s.solveDc();
    expect(s.netVoltage('out')).toBeCloseTo(6.75, 9);

    s.setParam('V1', 'voltage', 12);
    s.solveDc();
    expect(s.netVoltage('out')).toBeCloseTo(9, 9);
  });

  it('rejects invalid parameter changes', () => {
    const s = solverFor(divider(10_000, 10_000));
    expect(errorCode(() => s.setParam('R2', 'resistance', 0))).toBe('invalid-param');
    expect(errorCode(() => s.setParam('R2', 'resistance', Number.NaN))).toBe('invalid-param');
    expect(errorCode(() => s.setParam('R2', 'resistance', '10k'))).toBe('invalid-param');
    expect(errorCode(() => s.setParam('R2', 'colour', 1))).toBe('invalid-param');
    expect(errorCode(() => s.setParam('R9', 'resistance', 1000))).toBe('unknown-component');
  });

  it('reports unknown nets and voltage sources', () => {
    const s = solverFor(divider(1000, 1000));
    s.solveDc();
    expect(errorCode(() => s.netVoltage('nope'))).toBe('unknown-net');
    expect(() => s.branchCurrent('R1')).toThrow(RangeError);
    expect(errorCode(() => s.branchCurrent('R9'))).toBe('unknown-component');
  });

  it('keeps a sub-network without a path to ground at 0 V thanks to gmin', () => {
    const floating: CircuitDefinition = {
      components: [V('V1', 9), R('R0', 1000), R('R1', 1000)],
      nets: [
        net('gnd', 'V1.minus', 'R0.b'),
        net('in', 'V1.plus', 'R0.a'),
        net('x', 'R1.a'),
        net('y', 'R1.b'),
      ],
    };
    const s = solverFor(floating, [], {});
    s.solveDc();
    expect(s.netVoltage('x')).toBeCloseTo(0, 9);
    expect(s.netVoltage('in')).toBeCloseTo(9, 9);

    const strict = solverFor(floating, [], { gmin: 0 });
    expect(() => strict.solveDc()).toThrow(SingularMatrixError);
  });
});

/** A voltage-controlled current source, only for tests: checks the transconductance stamp. */
const vccs: ComponentPlugin = {
  id: 'test/vccs',
  label: 'VCCS',
  category: 'active',
  pins: [
    { id: 'outp', label: 'out+' },
    { id: 'outn', label: 'out-' },
    { id: 'inp', label: 'in+' },
    { id: 'inn', label: 'in-' },
  ],
  params: [{ id: 'gm', label: 'Transconductance', kind: 'number', default: 0.002 }],
  symbol: { width: 40, height: 40, pins: {}, svg: '' },
  model: {
    nonlinear: false,
    stateSize: 0,
    stampMatrix(ctx) {
      ctx.addTransconductance('outp', 'outn', 'inp', 'inn', ctx.numberParam('gm'));
    },
    stampRhs() {
      // Nothing to add on the right-hand side.
    },
  },
};

describe('DC analysis: plugin contract', () => {
  it('stamps a transconductance (gain stage: Vout = -gm * Vin * Rload)', () => {
    const s = solverFor(
      {
        components: [
          V('V1', 1),
          { id: 'G1', type: 'test/vccs', params: { gm: 0.002 } },
          R('RL', 1000),
        ],
        nets: [
          net('gnd', 'V1.minus', 'G1.outn', 'G1.inn', 'RL.b'),
          net('in', 'V1.plus', 'G1.inp'),
          net('out', 'G1.outp', 'RL.a'),
        ],
      },
      [vccs],
    );
    s.solveDc();
    expect(s.netVoltage('out')).toBeCloseTo(-2, 9);
  });

  it('rejects nonlinear models until they are supported', () => {
    const diode: ComponentPlugin = {
      ...vccs,
      id: 'test/nonlinear',
      model: { ...vccs.model, nonlinear: true },
    };
    const circuit: CircuitDefinition = {
      components: [{ id: 'X1', type: 'test/nonlinear' }],
      nets: [net('gnd', 'X1.outn', 'X1.inn'), net('a', 'X1.outp', 'X1.inp')],
    };
    expect(errorCode(() => solverFor(circuit, [diode]))).toBe('unsupported-model');
  });
});

describe('compile errors', () => {
  const base = (): CircuitDefinition => divider(1000, 1000);

  it('rejects an unknown component type', () => {
    const c = base();
    c.components.push({ id: 'X1', type: 'acme/widget' });
    expect(errorCode(() => solverFor(c))).toBe('unknown-component-type');
  });

  it('rejects subcircuit instances that were not flattened', () => {
    const c = base();
    c.components.push({ id: 'X1', type: 'sub:amp' });
    expect(errorCode(() => solverFor(c))).toBe('subcircuit-not-flattened');
  });

  it('rejects duplicate component and net ids', () => {
    const c1 = base();
    c1.components.push(R('R1', 1000));
    expect(errorCode(() => solverFor(c1))).toBe('duplicate-component');

    const c2 = base();
    c2.nets.push(net('out'));
    expect(errorCode(() => solverFor(c2))).toBe('duplicate-net');
  });

  it('rejects unknown components and pins in nets', () => {
    const c1 = base();
    c1.nets.push(net('extra', 'R9.a'));
    expect(errorCode(() => solverFor(c1))).toBe('unknown-component');

    const c2 = base();
    c2.nets.push(net('extra', 'R1.c'));
    expect(errorCode(() => solverFor(c2))).toBe('unknown-pin');
  });

  it('rejects a pin that is in two nets, or in none', () => {
    const c1 = base();
    c1.nets.push(net('extra', 'R1.a'));
    expect(errorCode(() => solverFor(c1))).toBe('pin-in-multiple-nets');

    const c2 = base();
    c2.nets = c2.nets.filter((n) => n.id !== 'out');
    expect(errorCode(() => solverFor(c2))).toBe('pin-not-connected');
  });

  it('rejects a circuit without ground or without any other node', () => {
    const c1 = base();
    c1.nets = c1.nets.map((n) => (n.id === 'gnd' ? { ...n, id: 'zero' } : n));
    expect(errorCode(() => solverFor(c1))).toBe('no-ground');

    const c2: CircuitDefinition = {
      components: [R('R1', 1000)],
      nets: [net('gnd', 'R1.a', 'R1.b')],
    };
    expect(errorCode(() => solverFor(c2))).toBe('empty-circuit');
  });

  it('rejects invalid parameters in the description', () => {
    const unknown = base();
    unknown.components[1] = { id: 'R1', type: 'core/resistor', params: { colour: 1 } };
    expect(errorCode(() => solverFor(unknown))).toBe('invalid-param');

    const tooLow = base();
    tooLow.components[1] = R('R1', 0);
    expect(errorCode(() => solverFor(tooLow))).toBe('invalid-param');

    const notNumber = base();
    notNumber.components[1] = { id: 'R1', type: 'core/resistor', params: { resistance: '1k' } };
    expect(errorCode(() => solverFor(notNumber))).toBe('invalid-param');
  });

  it('rejects an invalid gmin', () => {
    expect(() => solverFor(base(), [], { gmin: -1 })).toThrow(RangeError);
  });
});

describe('plugin registry', () => {
  it('registers, finds and lists plugins, and refuses duplicates', () => {
    const registry = createPluginRegistry();
    registry.register(vccs);
    expect(registry.get('test/vccs')).toBe(vccs);
    expect(registry.get('test/other')).toBe(undefined);
    expect(registry.list().length).toBe(1);
    expect(() => registry.register(vccs)).toThrow();
  });
});
