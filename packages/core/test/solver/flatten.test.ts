import { describe, expect, it } from 'vitest';
import { registerCorePlugins } from '../../src/components';
import type { CircuitDefinition, SubcircuitDefinition } from '../../src/format';
import {
  CircuitError,
  CircuitSolver,
  createPluginRegistry,
  flattenCircuit,
  resolveParamTarget,
} from '../../src/solver';

const registry = createPluginRegistry();
registerCorePlugins(registry);

/** A divider: R1 from `in` to `mid`, R2 from `mid` to ground. Ports: in, out (= mid). */
const divider: SubcircuitDefinition = {
  name: 'Divider',
  components: [
    { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
    { id: 'R2', type: 'core/resistor', params: { resistance: 1000 } },
  ],
  nets: [
    { id: 'a', pins: [{ component: 'R1', pin: 'a' }] },
    {
      id: 'mid',
      pins: [
        { component: 'R1', pin: 'b' },
        { component: 'R2', pin: 'a' },
      ],
    },
    { id: 'gnd', pins: [{ component: 'R2', pin: 'b' }] },
  ],
  ports: [
    { id: 'in', net: 'a' },
    { id: 'out', net: 'mid' },
  ],
  params: [{ id: 'top', component: 'R1', param: 'resistance' }],
};

/** IN1 drives the divider D1; OUT1 listens to its output. */
function top(params?: Record<string, number>): CircuitDefinition {
  return {
    components: [
      { id: 'IN1', type: 'core/audio-input' },
      { id: 'D1', type: 'sub:divider', ...(params === undefined ? {} : { params }) },
      { id: 'OUT1', type: 'core/audio-output' },
    ],
    nets: [
      {
        id: 'in',
        pins: [
          { component: 'IN1', pin: 'plus' },
          { component: 'D1', pin: 'in' },
        ],
      },
      {
        id: 'out',
        pins: [
          { component: 'D1', pin: 'out' },
          { component: 'OUT1', pin: 'signal' },
        ],
      },
      { id: 'gnd', pins: [{ component: 'IN1', pin: 'minus' }] },
    ],
  };
}

describe('flattenCircuit', () => {
  it('gives back a circuit without subcircuits as it is', () => {
    const plain: CircuitDefinition = { components: [], nets: [] };
    expect(flattenCircuit(plain, {})).toBe(plain);
  });

  it('names the inner parts and joins the ports to the outer nets', () => {
    const flat = flattenCircuit(top(), { divider });
    const ids = flat.components.map((c) => c.id);
    expect(ids.includes('D1.R1') && ids.includes('D1.R2') && !ids.includes('D1')).toBe(true);
    const net = (id: string) => flat.nets.find((n) => n.id === id);
    expect(net('in')?.pins.some((p) => p.component === 'D1.R1' && p.pin === 'a')).toBe(true);
    expect(net('out')?.pins.some((p) => p.component === 'D1.R2' && p.pin === 'a')).toBe(true);
    expect(net('out')?.pins.some((p) => p.component === 'D1.R1' && p.pin === 'b')).toBe(true);
    expect(net('gnd')?.pins.some((p) => p.component === 'D1.R2' && p.pin === 'b')).toBe(true);
    // The inner nets that an outer net joins do not stay as nets of their own.
    expect(flat.nets.some((n) => n.id.startsWith('D1.'))).toBe(false);
  });

  it('is solved like the circuit drawn without the subcircuit', () => {
    const driven: CircuitDefinition = {
      components: [
        { id: 'V1', type: 'core/voltage-source', params: { voltage: 9 } },
        { id: 'D1', type: 'sub:divider', params: { top: 3000 } },
      ],
      nets: [
        {
          id: 'in',
          pins: [
            { component: 'V1', pin: 'plus' },
            { component: 'D1', pin: 'in' },
          ],
        },
        { id: 'out', pins: [{ component: 'D1', pin: 'out' }] },
        { id: 'gnd', pins: [{ component: 'V1', pin: 'minus' }] },
      ],
    };
    const solver = new CircuitSolver(flattenCircuit(driven, { divider }), registry);
    solver.solveDc();
    expect(solver.netVoltage('in')).toBeCloseTo(9, 9);
    expect(solver.netVoltage('out')).toBeCloseTo(2.25, 6); // 9 V * 1k / (3k + 1k)
  });

  it('gives a parameter to the part it is exposed for', () => {
    const flat = flattenCircuit(top({ top: 4700 }), { divider });
    expect(flat.components.find((c) => c.id === 'D1.R1')?.params?.['resistance']).toBe(4700);
    expect(flat.components.find((c) => c.id === 'D1.R2')?.params?.['resistance']).toBe(1000);
  });

  it('keeps an inner net that no outer net joins, with the prefix', () => {
    const sub: SubcircuitDefinition = {
      ...divider,
      ports: [{ id: 'in', net: 'a' }],
    };
    const alone: CircuitDefinition = {
      components: [{ id: 'D1', type: 'sub:divider' }],
      nets: [{ id: 'in', pins: [{ component: 'D1', pin: 'in' }] }],
    };
    const flat = flattenCircuit(alone, { divider: sub });
    expect(flat.nets.some((n) => n.id === 'D1.mid')).toBe(true);
    expect(flat.nets.some((n) => n.id === 'D1.a')).toBe(false);
  });

  it('makes two instances independent', () => {
    const two: CircuitDefinition = {
      components: [
        { id: 'D1', type: 'sub:divider' },
        { id: 'D2', type: 'sub:divider', params: { top: 2200 } },
      ],
      nets: [
        {
          id: 'x',
          pins: [
            { component: 'D1', pin: 'out' },
            { component: 'D2', pin: 'in' },
          ],
        },
      ],
    };
    const flat = flattenCircuit(two, { divider });
    expect(
      flat.components
        .map((c) => c.id)
        .sort()
        .join(','),
    ).toBe('D1.R1,D1.R2,D2.R1,D2.R2');
    expect(flat.components.find((c) => c.id === 'D2.R1')?.params?.['resistance']).toBe(2200);
    expect(flat.components.find((c) => c.id === 'D1.R1')?.params?.['resistance']).toBe(1000);
    const x = flat.nets.find((n) => n.id === 'x');
    expect(x?.pins.length).toBe(3); // D1.R1.b, D1.R2.a, D2.R1.a
  });

  it('flattens a subcircuit inside a subcircuit, and passes a parameter down', () => {
    const outerSub: SubcircuitDefinition = {
      name: 'Two dividers',
      components: [
        { id: 'A', type: 'sub:divider' },
        { id: 'B', type: 'sub:divider' },
      ],
      nets: [
        {
          id: 'in',
          pins: [{ component: 'A', pin: 'in' }],
        },
        {
          id: 'link',
          pins: [
            { component: 'A', pin: 'out' },
            { component: 'B', pin: 'in' },
          ],
        },
        { id: 'end', pins: [{ component: 'B', pin: 'out' }] },
      ],
      ports: [
        { id: 'in', net: 'in' },
        { id: 'out', net: 'end' },
      ],
      params: [{ id: 'second', component: 'B', param: 'top' }],
    };
    const circuit: CircuitDefinition = {
      components: [{ id: 'U', type: 'sub:pair', params: { second: 3300 } }],
      nets: [],
    };
    const flat = flattenCircuit(circuit, { divider, pair: outerSub });
    expect(
      flat.components
        .map((c) => c.id)
        .sort()
        .join(','),
    ).toBe('U.A.R1,U.A.R2,U.B.R1,U.B.R2');
    expect(flat.components.find((c) => c.id === 'U.B.R1')?.params?.['resistance']).toBe(3300);
    expect(flat.components.find((c) => c.id === 'U.A.R1')?.params?.['resistance']).toBe(1000);
    const link = flat.nets.find((n) =>
      n.pins.some((p) => p.component === 'U.B.R1' && p.pin === 'a'),
    );
    expect(link?.pins.some((p) => p.component === 'U.A.R1' && p.pin === 'b')).toBe(true);
  });

  it('joins an outer net to the ground when a port is bound to it', () => {
    const grounded: SubcircuitDefinition = {
      name: 'Ground pin',
      components: [{ id: 'R1', type: 'core/resistor' }],
      nets: [
        { id: 'a', pins: [{ component: 'R1', pin: 'a' }] },
        { id: 'gnd', pins: [{ component: 'R1', pin: 'b' }] },
      ],
      ports: [
        { id: 'p', net: 'a' },
        { id: 'g', net: 'gnd' },
      ],
    };
    const circuit: CircuitDefinition = {
      components: [
        { id: 'S', type: 'sub:ground-pin' },
        { id: 'R9', type: 'core/resistor' },
      ],
      nets: [
        {
          id: 'low',
          pins: [
            { component: 'S', pin: 'g' },
            { component: 'R9', pin: 'b' },
          ],
        },
      ],
    };
    const flat = flattenCircuit(circuit, { 'ground-pin': grounded });
    expect(flat.nets.some((n) => n.id === 'low')).toBe(false);
    const gnd = flat.nets.find((n) => n.id === 'gnd');
    expect(gnd?.pins.some((p) => p.component === 'R9' && p.pin === 'b')).toBe(true);
    expect(gnd?.pins.some((p) => p.component === 'S.R1' && p.pin === 'b')).toBe(true);
  });

  function codeOf(run: () => unknown): string {
    try {
      run();
    } catch (error) {
      if (error instanceof CircuitError) return error.code;
      throw error;
    }
    return 'none';
  }

  it('refuses what cannot be flattened', () => {
    expect(codeOf(() => flattenCircuit(top(), {}))).toBe('unknown-subcircuit');
    const loop: SubcircuitDefinition = {
      name: 'Loop',
      components: [{ id: 'X', type: 'sub:loop' }],
      nets: [],
      ports: [],
    };
    expect(
      codeOf(() =>
        flattenCircuit({ components: [{ id: 'L', type: 'sub:loop' }], nets: [] }, { loop }),
      ),
    ).toBe('subcircuit-cycle');
    const badPin = top();
    badPin.nets[0]?.pins.push({ component: 'D1', pin: 'nothing' });
    expect(codeOf(() => flattenCircuit(badPin, { divider }))).toBe('unknown-pin');
    expect(codeOf(() => flattenCircuit(top({ nothing: 1 }), { divider }))).toBe('invalid-param');
    const badPort: SubcircuitDefinition = { ...divider, ports: [{ id: 'in', net: 'zzz' }] };
    expect(codeOf(() => flattenCircuit(top(), { divider: badPort }))).toBe('unknown-net');
  });
});

describe('resolveParamTarget', () => {
  it('leaves a target on a normal component as it is', () => {
    expect(resolveParamTarget(top(), { divider }, { component: 'IN1', param: 'x' })).toEqual({
      component: 'IN1',
      param: 'x',
    });
  });

  it('follows an exposed parameter to the inner part', () => {
    expect(resolveParamTarget(top(), { divider }, { component: 'D1', param: 'top' })).toEqual({
      component: 'D1.R1',
      param: 'resistance',
    });
    expect(() =>
      resolveParamTarget(top(), { divider }, { component: 'D1', param: 'zzz' }),
    ).toThrow();
  });
});
