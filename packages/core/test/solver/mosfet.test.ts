import { describe, expect, it } from 'vitest';
import { MOSFET_MODELS, registerCorePlugins } from '../../src/components';
import { nmos } from '../../src/components/mosfet';
import type { CircuitDefinition, ComponentInstance, Net } from '../../src/format';
import { CircuitSolver, createPluginRegistry } from '../../src/solver';

const VDD = 9;
const VG = 3;
const RD = 47;
const RS = 10;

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

/** Gate on a fixed voltage, a resistor in the source and one in the drain. */
const stageN = (params: Record<string, number | string>, vg = VG, rd = RD): CircuitDefinition => ({
  components: [
    part('V1', 'core/voltage-source', { voltage: VDD }),
    part('VG', 'core/voltage-source', { voltage: vg }),
    part('RS', 'core/resistor', { resistance: RS }),
    part('RD', 'core/resistor', { resistance: rd }),
    part('M1', 'core/nmos', params),
  ],
  nets: [
    net('gnd', 'V1.minus', 'VG.minus', 'RS.b'),
    net('vdd', 'V1.plus', 'RD.a'),
    net('gate', 'VG.plus', 'M1.g'),
    net('drain', 'RD.b', 'M1.d'),
    net('source', 'M1.s', 'RS.a'),
  ],
});

/** The mirror image with a P-channel part: all the voltages turned round. */
const stageP = (params: Record<string, number | string>, vg = VG, rd = RD): CircuitDefinition => ({
  components: [
    part('V1', 'core/voltage-source', { voltage: VDD }),
    part('VG', 'core/voltage-source', { voltage: vg }),
    part('RS', 'core/resistor', { resistance: RS }),
    part('RD', 'core/resistor', { resistance: rd }),
    part('M1', 'core/pmos', params),
  ],
  nets: [
    net('gnd', 'V1.plus', 'VG.plus', 'RS.b'),
    net('neg', 'V1.minus', 'RD.a'),
    net('gate', 'VG.minus', 'M1.g'),
    net('drain', 'RD.b', 'M1.d'),
    net('source', 'M1.s', 'RS.a'),
  ],
});

const CUSTOM = { model: 'custom', vto: 2.1, kp: 0.1, lambda: 0.01 };

/** Reference, independent of the model code: scalar equation of the saturation current. */
function referenceId(vto: number, kp: number, lambda: number, vg = VG): number {
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 200; k++) {
    const id = (lo + hi) / 2;
    const vov = vg - id * RS - vto;
    const vds = VDD - id * (RD + RS);
    const model = vov > 0 ? (kp / 2) * vov * vov * (1 + lambda * vds) : 0;
    if (model > id) lo = id;
    else hi = id;
  }
  return (lo + hi) / 2;
}

describe('MOSFET: derivatives', () => {
  it('match finite differences in cut-off, triode, saturation and with the drain reversed', () => {
    const ctx = { param: () => '2n7000', numberParam: () => 0 } as never;
    const evaluate = (v: number[]) => {
      const i = new Float64Array(1);
      const jac = new Float64Array(2);
      nmos.model.ports!.evaluate(ctx, Float64Array.from(v), i, jac);
      return { i: i[0]!, jac };
    };
    for (const v of [
      [1, 3],
      [3, 0.4],
      [3, 3],
      [5, 0],
      [4, -0.6],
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

describe('MOSFET: bias point against an independent calculation', () => {
  it('N-channel 2N7000 preset: drain and source voltages', () => {
    const { vto, kp, lambda } = MOSFET_MODELS['2n7000'];
    const id = referenceId(vto, kp, lambda);
    const s = solverFor(stageN({ model: '2n7000' }));
    s.solveDc();
    expect(Math.abs(s.netVoltage('drain') - (VDD - id * RD))).toBeLessThan(1e-4);
    expect(Math.abs(s.netVoltage('source') - id * RS)).toBeLessThan(1e-4);
  });

  it('P-channel BS250 preset: the same stage upside down', () => {
    const { vto, kp, lambda } = MOSFET_MODELS.bs250;
    const id = referenceId(vto, kp, lambda);
    const s = solverFor(stageP({ model: 'bs250' }));
    s.solveDc();
    expect(Math.abs(s.netVoltage('drain') + (VDD - id * RD))).toBeLessThan(1e-4);
    expect(Math.abs(s.netVoltage('source') + id * RS)).toBeLessThan(1e-4);
  });

  it('custom parameters are used', () => {
    const id = referenceId(1.5, 0.3, 0.05);
    const s = solverFor(stageN({ model: 'custom', vto: 1.5, kp: 0.3, lambda: 0.05 }));
    s.solveDc();
    expect(Math.abs(s.netVoltage('source') - id * RS)).toBeLessThan(1e-4);
  });

  it('in the triode region (gate high, big drain resistor) the current follows the triode equation', () => {
    const rd = 200;
    const s = solverFor(stageN(CUSTOM, 9, rd));
    s.solveDc();
    const vs = s.netVoltage('source');
    const vds = s.netVoltage('drain') - vs;
    const vov = 9 - vs - 2.1;
    expect(vds).toBeLessThan(vov); // triode
    const id = 0.1 * (vov - vds / 2) * vds * (1 + 0.01 * vds);
    expect(Math.abs(id - vs / RS)).toBeLessThan(1e-5);
  });

  it('below the threshold the part carries no current', () => {
    const s = solverFor(stageN(CUSTOM, 1.5));
    s.solveDc();
    expect(Math.abs(s.netVoltage('drain') - VDD)).toBeLessThan(1e-8);
  });
});

describe('MOSFET: common-source amplifier', () => {
  it('has the gain -gm Rd / (1 + gm Rs) of the small-signal model, within 3 %', () => {
    const c = stageN({ model: 'custom', vto: 2.1, kp: 0.1, lambda: 0 });
    c.components.push(
      part('S1', 'core/sine-source', { frequency: 1000, amplitude: 1e-2, offset: 0 }),
      part('C1', 'core/capacitor', { capacitance: 1e-4 }),
      part('RG', 'core/resistor', { resistance: 1e6 }),
    );
    // The gate is on VG through RG, the signal comes in through the capacitor.
    c.nets = [
      net('gnd', 'V1.minus', 'VG.minus', 'RS.b', 'S1.minus'),
      net('vdd', 'V1.plus', 'RD.a'),
      net('bias', 'VG.plus', 'RG.a'),
      net('gate', 'RG.b', 'M1.g', 'C1.b'),
      net('in', 'S1.plus', 'C1.a'),
      net('drain', 'RD.b', 'M1.d'),
      net('source', 'M1.s', 'RS.a'),
    ];
    const s = solverFor(c);
    s.solveDc();
    const id = (VDD - s.netVoltage('drain')) / RD;
    const gm = Math.sqrt(2 * 0.1 * id);
    for (let k = 0; k < 960; k++) s.step();
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 96; k++) {
      s.step();
      lo = Math.min(lo, s.netVoltage('drain'));
      hi = Math.max(hi, s.netVoltage('drain'));
    }
    const gain = (hi - lo) / 2 / 1e-2;
    const expected = (gm * RD) / (1 + gm * RS);
    expect(Math.abs(gain / expected - 1)).toBeLessThan(0.03);
  });
});
