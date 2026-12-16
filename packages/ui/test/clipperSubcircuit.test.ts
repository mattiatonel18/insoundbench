import { describe, expect, it } from 'vitest';
import flat from '../../../circuits/clipper-thd-test.json';
import example from '../../../circuits/clipper-subcircuit.json';
import type { CircuitDefinition } from '../src/core';
import { coreKinds } from '../src/core';
import { fromFile, parseFile, toFile } from '../src/file';
import { measureTone } from '../src/measure';
import { kindsWithSubcircuits, simulationCircuit } from '../src/subcircuit';

/**
 * `circuits/clipper-subcircuit.json` is the symmetric clipper of `clipper-thd-test.json` written as
 * a subcircuit. Flattened, it has to be the same circuit: the same measurements.
 */
const file = parseFile(JSON.stringify(example));
const table = file.subcircuits ?? {};
const kinds = kindsWithSubcircuits(coreKinds, () => table);

function flatReference(): CircuitDefinition {
  const copy = JSON.parse(JSON.stringify(flat.circuit)) as CircuitDefinition;
  const part = copy.components.find((c) => c.type === 'core/switch')!;
  part.params = { ...part.params, closed: true };
  return copy;
}

function measure(circuit: CircuitDefinition) {
  const result = measureTone(circuit, { frequency: 1000, amplitude: 1, oversampling: 1 });
  if (!result.ok) throw new Error(`could not measure: ${result.reason}`);
  return result.analysis;
}

describe('clipper-subcircuit.json', () => {
  it('opens with its subcircuit, and is saved with it again', () => {
    const opened = fromFile(file, kinds);
    expect(opened.schematic.components.map((c) => c.type)).toContain('sub:clip');
    expect(Object.keys(opened.extras.subcircuits ?? {})).toEqual(['clip']);
    const saved = toFile(opened.schematic, kinds, opened.extras);
    expect(saved.subcircuits).toEqual(file.subcircuits);
  });

  it('measures as the same clipper drawn without the subcircuit', () => {
    const opened = fromFile(file, kinds);
    const circuit = simulationCircuit(opened.schematic, kinds, table);
    expect(
      circuit.components
        .map((c) => c.id)
        .sort()
        .join(','),
    ).toBe('IN1,OUT1,X1.D1,X1.D2,X1.R1');
    const got = measure(circuit);
    const want = measure(flatReference());
    expect(Math.abs(got.fundamental / want.fundamental - 1)).toBeLessThan(1e-4); // only the order of the nodes differs: rounding
    expect(Math.abs(got.thd / want.thd - 1)).toBeLessThan(1e-3);
  });

  it('follows the parameter that the subcircuit exposes', () => {
    const opened = fromFile(file, kinds);
    const x = opened.schematic.components.find((c) => c.id === 'X1')!;
    const changed = {
      ...opened.schematic,
      components: opened.schematic.components.map((c) =>
        c.id === 'X1' ? { ...c, params: { ...x.params, resistance: 10000 } } : c,
      ),
    };
    const base = measure(simulationCircuit(opened.schematic, kinds, table));
    const more = measure(simulationCircuit(changed, kinds, table));
    // A bigger resistor into the same diodes lets less of the signal through.
    expect(more.fundamental < base.fundamental).toBe(true);
  });
});
