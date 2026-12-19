import { describe, expect, it } from 'vitest';
import { JFET_MODELS, registerCorePlugins } from '../../src/components';
import { njfet } from '../../src/components/jfet';
import type { CircuitDefinition, ComponentInstance, Net } from '../../src/format';
import { CircuitSolver, createPluginRegistry } from '../../src/solver';

const VDD = 9;
const RD = 4700;
const RS = 1000;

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
  params: Record<string, number | string> = {},
): ComponentInstance => ({ id, type, params });

function solverFor(circuit: CircuitDefinition): CircuitSolver {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  return new CircuitSolver(circuit, registry, { dt: 1 / 48_000 });
}

/** Self-biased stage: gate to ground through 1 M, source resistor, drain resistor. */
const selfBiasN = (model: string, extra: Record<string, number> = {}): CircuitDefinition => ({
  components: [
    part('V1', 'core/voltage-source', { voltage: VDD }),
    part('RG', 'core/resistor', { resistance: 1e6 }),
    part('RS', 'core/resistor', { resistance: RS }),
    part('RD', 'core/resistor', { resistance: RD }),
    part('J1', 'core/njfet', { model, ...extra }),
  ],
  nets: [
    net('gnd', 'V1.minus', 'RG.b', 'RS.b'),
    net('vdd', 'V1.plus', 'RD.a'),
    net('gate', 'RG.a', 'J1.g'),
    net('drain', 'RD.b', 'J1.d'),
    net('source', 'J1.s', 'RS.a'),
  ],
});

/** The mirror image with a P-channel part: all the voltages turned round (negative supply). */
const selfBiasP = (model: string): CircuitDefinition => ({
  components: [
    part('V1', 'core/voltage-source', { voltage: VDD }),
    part('RG', 'core/resistor', { resistance: 1e6 }),
    part('RS', 'core/resistor', { resistance: RS }),
    part('RD', 'core/resistor', { resistance: RD }),
    part('J1', 'core/pjfet', { model }),
  ],
  nets: [
    net('gnd', 'V1.plus', 'RG.b', 'RS.b'),
    net('neg', 'V1.minus', 'RD.a'),
    net('gate', 'RG.a', 'J1.g'),
    net('drain', 'RD.b', 'J1.d'),
    net('source', 'J1.s', 'RS.a'),
  ],
});

/** Reference, independent of the model code: scalar equation of the saturation current. */
function referenceId(model: keyof typeof JFET_MODELS): number {
  const { vto, beta, lambda } = JFET_MODELS[model];
  let lo = 0;
  let hi = 0.02;
  for (let k = 0; k < 200; k++) {
    const id = (lo + hi) / 2;
    const vgs = -id * RS;
    const vds = VDD - id * (RD + RS);
    const model_id = beta * (vgs - vto) ** 2 * (1 + lambda * vds);
    if (vgs - vto > 0 && model_id > id) lo = id;
    else hi = id;
  }
  return (lo + hi) / 2;
}

describe('JFET: derivatives', () => {
  it('match finite differences in cut-off, triode, saturation and with the drain reversed', () => {
    const ctx = { param: () => 'j201', numberParam: () => 0 } as never;
    const evaluate = (v: number[]) => {
      const i = new Float64Array(1);
      const jac = new Float64Array(2);
      njfet.model.ports!.evaluate(ctx, Float64Array.from(v), i, jac);
      return { i: i[0]!, jac };
    };
    for (const v of [
      [-1.2, 3],
      [-0.3, 0.2],
      [-0.3, 3],
      [0, 0.5],
      [-0.2, -0.4],
    ]) {
      const a = evaluate(v);
      for (let c = 0; c < 2; c++) {
        const w = [...v];
        w[c]! += 1e-7;
        const slope = (evaluate(w).i - a.i) / 1e-7;
        expect(Math.abs(slope - a.jac[c]!)).toBeLessThan(1e-6 * (1 + Math.abs(slope)) + 1e-9);
      }
    }
  });
});

describe('JFET: bias point against an independent calculation', () => {
  for (const model of ['j201', '2n5457'] as const) {
    it(`N-channel ${model}: drain voltage`, () => {
      const id = referenceId(model);
      const s = solverFor(selfBiasN(model));
      s.solveDc();
      expect(Math.abs(s.netVoltage('drain') - (VDD - id * RD))).toBeLessThan(2e-4);
      expect(Math.abs(s.netVoltage('source') - id * RS)).toBeLessThan(2e-4);
    });

    it(`P-channel ${model}: the same circuit upside down`, () => {
      const id = referenceId(model);
      const s = solverFor(selfBiasP(model));
      s.solveDc();
      expect(Math.abs(s.netVoltage('drain') + (VDD - id * RD))).toBeLessThan(2e-4);
      expect(Math.abs(s.netVoltage('source') + id * RS)).toBeLessThan(2e-4);
    });
  }

  it('in the triode region (hard load) the drain current follows the triode equation', () => {
    const { vto, beta, lambda } = JFET_MODELS.j201;
    const load = 20000;
    const c: CircuitDefinition = {
      components: [
        part('V1', 'core/voltage-source', { voltage: VDD }),
        part('RL', 'core/resistor', { resistance: load }),
        part('J1', 'core/njfet', { model: 'j201' }),
      ],
      nets: [
        net('gnd', 'V1.minus', 'J1.g', 'J1.s'),
        net('vdd', 'V1.plus', 'RL.a'),
        net('d', 'RL.b', 'J1.d'),
      ],
    };
    const s = solverFor(c);
    s.solveDc();
    const vds = s.netVoltage('d');
    expect(vds).toBeLessThan(-vto); // in triode: below the overdrive voltage
    const id = beta * vds * (2 * -vto - vds) * (1 + lambda * vds);
    expect(Math.abs(id - (VDD - vds) / load)).toBeLessThan(1e-8);
  });

  it('a hard pinched-off part (gate far below threshold) carries no current', () => {
    const c = selfBiasN('j201');
    c.components = c.components.filter((p) => p.id !== 'RG');
    c.components.push(part('VG', 'core/voltage-source', { voltage: 5 }));
    c.nets = [
      net('gnd', 'V1.minus', 'VG.plus', 'RS.b'),
      net('vdd', 'V1.plus', 'RD.a'),
      net('gate', 'VG.minus', 'J1.g'),
      net('drain', 'RD.b', 'J1.d'),
      net('source', 'J1.s', 'RS.a'),
    ];
    const s = solverFor(c);
    s.solveDc();
    expect(Math.abs(s.netVoltage('drain') - VDD)).toBeLessThan(1e-6);
  });
});

describe('JFET: common-source amplifier', () => {
  it('has the gain -gm Rd / (1 + gm Rs) of the small-signal model, within 3 %', () => {
    const lambda = 0;
    const c = selfBiasN('custom', { vto: -0.8, beta: 7.8e-4, lambda });
    c.components.push(
      part('S1', 'core/sine-source', { frequency: 1000, amplitude: 1e-3, offset: 0 }),
      part('C1', 'core/capacitor', { capacitance: 1e-5 }),
    );
    c.nets = c.nets.map((n) =>
      n.id === 'gnd'
        ? { ...n, pins: [...n.pins, { component: 'S1', pin: 'minus' }] }
        : n.id === 'gate'
          ? { ...n, pins: [...n.pins, { component: 'C1', pin: 'b' }] }
          : n,
    );
    c.nets.push(net('in', 'S1.plus', 'C1.a'));
    const s = solverFor(c);
    s.solveDc();
    const vds0 = s.netVoltage('drain');
    const id = (VDD - vds0) / RD;
    const gm = 2 * Math.sqrt(7.8e-4 * id);
    for (let k = 0; k < 480; k++) s.step();
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 96; k++) {
      s.step();
      lo = Math.min(lo, s.netVoltage('drain'));
      hi = Math.max(hi, s.netVoltage('drain'));
    }
    const gain = (hi - lo) / 2 / 1e-3;
    const expected = (gm * RD) / (1 + gm * RS);
    expect(Math.abs(gain / expected - 1)).toBeLessThan(0.03);
  });
});
