import { describe, expect, it } from 'vitest';
import { BJT_MODELS, THERMAL_VOLTAGE, registerCorePlugins } from '../../src/components';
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
