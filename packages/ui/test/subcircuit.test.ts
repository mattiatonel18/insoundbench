import { describe, expect, it } from 'vitest';
import { coreKinds } from '../src/core';
import type { SubcircuitDefinition } from '../src/core';
import { addComponent, addLabel, emptySchematic, pinPosition } from '../src/editor';
import type { Schematic } from '../src/editor';
import {
  kindsWithSubcircuits,
  simulationCircuit,
  subcircuitId,
  subcircuitKind,
  subcircuitSymbol,
} from '../src/subcircuit';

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
    { id: 'sense', net: 'mid' },
  ],
};

const table = { divider };
const kinds = kindsWithSubcircuits(coreKinds, () => table);

describe('subcircuit kinds', () => {
  it('knows the id of an instance type', () => {
    expect(subcircuitId('sub:divider')).toBe('divider');
    expect(subcircuitId('core/resistor')).toBeNull();
  });

  it('puts the ports on the two sides, on the grid', () => {
    const kind = subcircuitKind('sub:divider', divider);
    expect(kind.pins.map((p) => `${p.id}:${p.x},${p.y}`)).toEqual([
      'in:0,20',
      'out:0,40',
      'sense:80,20',
    ]);
    expect(kind.height).toBe(60);
    for (const pin of kind.pins) {
      expect(pin.x % 10).toBe(0);
      expect(pin.y % 10).toBe(0);
    }
  });

  it('is found through the lookup, with the core kinds still there', () => {
    expect(kinds('sub:divider')?.prefix).toBe('X');
    expect(kinds('sub:nothing')).toBeUndefined();
    expect(kinds('core/resistor')?.prefix).toBe('R');
  });

  it('draws a symbol with the names of the ports, safely', () => {
    const svg = subcircuitSymbol({ ...divider, ports: [{ id: '<b>', net: 'a' }] });
    expect(svg.includes('<b>')).toBe(false);
    expect(subcircuitSymbol(divider).includes('>sense<')).toBe(true);
  });
});

describe('simulationCircuit', () => {
  /** An instance of the divider whose `in` pin has the label `top` and `out` has the label `mid`. */
  function drawn(): Schematic {
    let s = addComponent(emptySchematic, kinds, 'sub:divider', { x: 100, y: 100 }, { id: 'X1' });
    const kind = kinds('sub:divider');
    if (kind === undefined) throw new Error('kind');
    const at = (pin: string) => pinPosition(kind, s.components[0]!, pin);
    s = addLabel(s, at('in'), 'top');
    s = addLabel(s, at('out'), 'mid');
    return s;
  }

  it('flattens the instance', () => {
    const circuit = simulationCircuit(drawn(), kinds, table);
    expect(
      circuit.components
        .map((c) => c.id)
        .sort()
        .join(','),
    ).toBe('X1.R1,X1.R2');
    expect(circuit.nets.some((n) => n.id === 'top')).toBe(true);
  });

  it('gives the circuit as it is when it cannot be flattened', () => {
    const circuit = simulationCircuit(drawn(), kinds, {});
    expect(circuit.components.some((c) => c.type === 'sub:divider')).toBe(true);
  });
});
