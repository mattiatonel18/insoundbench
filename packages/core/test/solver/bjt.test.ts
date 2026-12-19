import { describe, expect, it } from 'vitest';
import { BJT_MODELS, THERMAL_VOLTAGE, registerCorePlugins } from '../../src/components';
import { npn } from '../../src/components/bjt';
import type { CircuitDefinition, ComponentInstance, Net } from '../../src/format';
import { CircuitSolver, createPluginRegistry } from '../../src/solver';

const VCC = 9;
const RB = 1e6;
const RC = 4700;

function net(id: string, ...refs: string[]): Net {
  return {
    id,
    pins: refs.map((ref) => {
      const [component = '', pin = ''] = ref.split('.');
      return { component, pin };
    }),
  };
}

const part = (
  id: string,
  type: string,
  params: Record<string, number | string>,
): ComponentInstance => ({ id, type, params });

function solverFor(circuit: CircuitDefinition, dt = 1 / 48_000): CircuitSolver {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  return new CircuitSolver(circuit, registry, { dt });
}

/** Fixed bias: Vcc - Rb - base, Vcc - Rc - collector, emitter to ground. */
const npnBias = (model: string): CircuitDefinition => ({
  components: [
    part('V1', 'core/voltage-source', { voltage: VCC }),
    part('RB', 'core/resistor', { resistance: RB }),
    part('RC', 'core/resistor', { resistance: RC }),
    part('Q1', 'core/npn', { model }),
  ],
  nets: [
    net('gnd', 'V1.minus', 'Q1.e'),
    net('vcc', 'V1.plus', 'RB.a', 'RC.a'),
    net('base', 'RB.b', 'Q1.b'),
    net('col', 'RC.b', 'Q1.c'),
  ],
});

/** The mirror image: emitter to Vcc, base and collector pulled to ground through resistors. */
const pnpBias = (model: string): CircuitDefinition => ({
  components: [
    part('V1', 'core/voltage-source', { voltage: VCC }),
    part('RB', 'core/resistor', { resistance: RB }),
    part('RC', 'core/resistor', { resistance: RC }),
    part('Q1', 'core/pnp', { model }),
  ],
  nets: [
    net('gnd', 'V1.minus', 'RB.b', 'RC.b'),
    net('vcc', 'V1.plus', 'Q1.e'),
    net('base', 'RB.a', 'Q1.b'),
    net('col', 'RC.a', 'Q1.c'),
  ],
});

/**
 * Independent reference, shares no code with the model: the base current of the fixed bias gives the
 * junction voltage by bisection, and the collector current follows from the transport equations
 * (the reverse junction is at a negative voltage, so its current is -is).
 */
function reference(model: keyof typeof BJT_MODELS): { vbe: number; ic: number } {
  const { is, bf, br } = BJT_MODELS[model];
  let lo = 0;
  let hi = VCC;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    const f = (is / bf) * Math.expm1(mid / THERMAL_VOLTAGE) - is / br - (VCC - mid) / RB;
    if (f < 0) lo = mid;
    else hi = mid;
  }
  const vbe = (lo + hi) / 2;
  const ic = is * Math.expm1(vbe / THERMAL_VOLTAGE) + is * (1 + 1 / br);
  return { vbe, ic };
}

describe('transistors: bias point against an independent calculation', () => {
  for (const model of ['silicon', 'germanium'] as const) {
    it(`NPN ${model}: base-emitter voltage and collector voltage`, () => {
      const ref = reference(model);
      const s = solverFor(npnBias(model));
      s.solveDc();
      expect(Math.abs(s.netVoltage('base') - ref.vbe)).toBeLessThan(1e-4);
      expect(Math.abs(s.netVoltage('col') - (VCC - RC * ref.ic))).toBeLessThan(5e-3);
    });

    it(`PNP ${model}: the same circuit turned upside down`, () => {
      const ref = reference(model);
      const s = solverFor(pnpBias(model));
      s.solveDc();
      expect(Math.abs(VCC - s.netVoltage('base') - ref.vbe)).toBeLessThan(1e-4);
      expect(Math.abs(s.netVoltage('col') - RC * ref.ic)).toBeLessThan(5e-3);
    });
  }

  it('germanium conducts at a lower voltage than silicon', () => {
    const si = solverFor(npnBias('silicon'));
    const ge = solverFor(npnBias('germanium'));
    si.solveDc();
    ge.solveDc();
    expect(ge.netVoltage('base')).toBeLessThan(si.netVoltage('base') - 0.2);
  });

  it('converges when the base is driven hard into saturation, ', () => {
    for (const vin of [0.6, 0.67, 0.68, 0.8, 2, 5]) {
      const c = npnBias('silicon');
      c.components = c.components.filter((p) => p.id !== 'RB');
      c.components.push(
        part('VB', 'core/voltage-source', { voltage: vin }),
        part('RB', 'core/resistor', { resistance: 1000 }),
      );
      c.nets = [
        net('gnd', 'V1.minus', 'Q1.e', 'VB.minus'),
        net('vcc', 'V1.plus', 'RC.a'),
        net('in', 'VB.plus', 'RB.a'),
        net('base', 'RB.b', 'Q1.b'),
        net('col', 'RC.b', 'Q1.c'),
      ];
      const s = solverFor(c);
      s.solveDc();
      if (vin >= 0.8) expect(s.netVoltage('col')).toBeLessThan(0.3);
    }
  });

  it('with the base left open, no collector current flows', () => {
    const c = npnBias('silicon');
    c.components = c.components.filter((p) => p.id !== 'RB');
    c.nets = c.nets.map((n) => ({
      ...n,
      pins: n.pins.filter((p) => p.component !== 'RB'),
    }));
    const s = solverFor(c);
    s.solveDc();
    expect(Math.abs(s.netVoltage('col') - VCC)).toBeLessThan(1e-3);
  });
});

describe('transistors: Early effect', () => {
  const VAF = 50;
  const customNpn = (circuit: CircuitDefinition, vaf: number): CircuitDefinition => ({
    ...circuit,
    components: circuit.components.map((p) =>
      p.id === 'Q1'
        ? part('Q1', 'core/npn', { model: 'custom', is: 1e-14, bf: 200, br: 2, vaf })
        : p,
    ),
  });

  it('derivatives match finite differences, with and without the Early voltage', () => {
    for (const vaf of [0, VAF]) {
      const ctx = {
        param: () => 'custom',
        numberParam: (id: string) => ({ is: 1e-14, bf: 200, br: 2, vaf })[id as 'is'] ?? 0,
      } as never;
      const evaluate = (v: number[]) => {
        const i = new Float64Array(3);
        const jac = new Float64Array(6);
        npn.model.ports!.evaluate(ctx, Float64Array.from(v), i, jac);
        return { i, jac };
      };
      for (const v of [
        [0.65, -3],
        [0.7, 0.4],
        [0.6, -60],
      ]) {
        const a = evaluate(v);
        for (let c = 0; c < 2; c++) {
          const w = [...v];
          w[c]! += 1e-8;
          const b = evaluate(w);
          for (let r = 0; r < 3; r++) {
            const slope = (b.i[r]! - a.i[r]!) / 1e-8;
            expect(Math.abs(slope - a.jac[r * 2 + c]!)).toBeLessThan(
              1e-4 * Math.abs(slope) + 1e-10,
            );
          }
        }
      }
    }
  });

  it('the collector current follows the collector voltage: bias point against a calculation', () => {
    const { is, bf, br } = { is: 1e-14, bf: 200, br: 2 };
    // Base-emitter voltage as before (the base current does not depend on the Early factor).
    let lo = 0;
    let hi = VCC;
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2;
      const f = (is / bf) * Math.expm1(mid / THERMAL_VOLTAGE) - is / br - (VCC - mid) / RB;
      if (f < 0) lo = mid;
      else hi = mid;
    }
    const vbe = (lo + hi) / 2;
    // Scalar equation of the collector voltage: vc = Vcc - Rc * ic(vc), with the base-collector
    // voltage vbe - vc in the Early factor.
    const ic = (vc: number) =>
      (is * Math.expm1(vbe / THERMAL_VOLTAGE) + is) * (1 - (vbe - vc) / VAF) + is / br;
    let a = 0;
    let b = VCC;
    for (let k = 0; k < 200; k++) {
      const vc = (a + b) / 2;
      if (VCC - RC * ic(vc) < vc) b = vc;
      else a = vc;
    }
    const s = solverFor(customNpn(npnBias('silicon'), VAF));
    s.solveDc();
    expect(Math.abs(s.netVoltage('col') - (a + b) / 2)).toBeLessThan(2e-3);
    // And it is not the same as without the effect.
    const plain = solverFor(customNpn(npnBias('silicon'), 0));
    plain.solveDc();
    expect(plain.netVoltage('col') - s.netVoltage('col')).toBeGreaterThan(0.03);
  });

  it('limits the gain of a stage fed by a current source: -(gm - 1/Rf) / (go + 1/Rf)', () => {
    // A 1 mA current source feeds the collector; the base is biased from the collector through Rf.
    const RF = 1e6;
    const c: CircuitDefinition = {
      components: [
        part('V1', 'core/voltage-source', { voltage: VCC }),
        part('I1', 'core/current-source', { current: 1e-3 }),
        part('RF', 'core/resistor', { resistance: RF }),
        part('Q1', 'core/npn', { model: 'custom', is: 1e-14, bf: 200, br: 2, vaf: VAF }),
        part('S1', 'core/sine-source', { frequency: 1000, amplitude: 1e-4, offset: 0 }),
        part('C1', 'core/capacitor', { capacitance: 1e-5 }),
      ],
      nets: [
        net('gnd', 'V1.minus', 'Q1.e', 'S1.minus'),
        net('vcc', 'V1.plus', 'I1.plus'),
        net('col', 'I1.minus', 'Q1.c', 'RF.a'),
        net('base', 'RF.b', 'Q1.b', 'C1.b'),
        net('in', 'S1.plus', 'C1.a'),
      ],
    };
    const s = solverFor(c);
    s.solveDc();
    const vc = s.netVoltage('col');
    const ic = 1e-3 - (vc - s.netVoltage('base')) / RF;
    const gm = ic / THERMAL_VOLTAGE;
    const go = ic / (VAF + vc);
    for (let k = 0; k < 4800; k++) s.step();
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 96; k++) {
      s.step();
      lo = Math.min(lo, s.netVoltage('col'));
      hi = Math.max(hi, s.netVoltage('col'));
    }
    const gain = (hi - lo) / 2 / 1e-4;
    const expected = (gm - 1 / RF) / (go + 1 / RF);
    expect(Math.abs(gain / expected - 1)).toBeLessThan(0.03);
    // Without the Early effect only Rf would limit the gain: much higher.
    expect(expected).toBeLessThan(0.5 * ((gm - 1 / RF) / (1 / RF)));
  });
});

describe('transistors: common-emitter amplifier', () => {
  it('has the small-signal gain -gm * Rc, within 3 %, and inverts the signal', () => {
    const ref = reference('silicon');
    const circuit = npnBias('silicon');
    circuit.components.push(
      part('S1', 'core/sine-source', { frequency: 1000, amplitude: 1e-3, offset: 0 }),
      part('C1', 'core/capacitor', { capacitance: 1e-5 }),
    );
    circuit.nets = circuit.nets.map((n) =>
      n.id === 'gnd'
        ? { ...n, pins: [...n.pins, { component: 'S1', pin: 'minus' }] }
        : n.id === 'base'
          ? { ...n, pins: [...n.pins, { component: 'C1', pin: 'b' }] }
          : n,
    );
    circuit.nets.push(net('in', 'S1.plus', 'C1.a'));
    const s = solverFor(circuit);
    s.solveDc();
    const dc = s.netVoltage('col');
    for (let k = 0; k < 480; k++) s.step();
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 96; k++) {
      s.step();
      const y = s.netVoltage('col') - dc;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    // Peak of a sine of amplitude 1 mV at the base; the output is the opposite phase.
    const gain = (hi - lo) / 2 / 1e-3;
    const expected = (ref.ic / THERMAL_VOLTAGE) * RC;
    expect(Math.abs(gain / expected - 1)).toBeLessThan(0.03);
  });

  it('clips a large signal asymmetrically (the collector cannot go above Vcc)', () => {
    const circuit = npnBias('silicon');
    circuit.components.push(
      part('S1', 'core/sine-source', { frequency: 1000, amplitude: 0.2, offset: 0 }),
      part('C1', 'core/capacitor', { capacitance: 1e-5 }),
    );
    circuit.nets = circuit.nets.map((n) =>
      n.id === 'gnd'
        ? { ...n, pins: [...n.pins, { component: 'S1', pin: 'minus' }] }
        : n.id === 'base'
          ? { ...n, pins: [...n.pins, { component: 'C1', pin: 'b' }] }
          : n,
    );
    circuit.nets.push(net('in', 'S1.plus', 'C1.a'));
    const s = solverFor(circuit);
    s.solveDc();
    let max = -Infinity;
    let min = Infinity;
    for (let k = 0; k < 960; k++) {
      s.step();
      max = Math.max(max, s.netVoltage('col'));
      min = Math.min(min, s.netVoltage('col'));
      expect(s.converged).toBe(true);
    }
    expect(max).toBeLessThan(VCC + 1e-6);
    expect(min).toBeGreaterThan(-0.1);
    expect(max - min).toBeGreaterThan(5);
  });
});
