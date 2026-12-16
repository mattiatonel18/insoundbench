import { describe, expect, it } from 'vitest';
import example from '../../../circuits/clipper-thd-test.json';
import type { CircuitDefinition } from '../src/core';
import { coreKinds } from '../src/core';
import { analyze, hasErrors, pinPosition } from '../src/editor';
import type { ItemRef } from '../src/editor';
import { fromFile, parseFile } from '../src/file';
import { measureTone } from '../src/measure';
import {
  kindsWithSubcircuits,
  simulationCircuit,
  subcircuitKind,
  usedSubcircuits,
} from '../src/subcircuit';
import {
  closeDefinition,
  createSubcircuit,
  editOf,
  freshSubcircuitId,
  isValidSubcircuitId,
  openDefinition,
  portCandidates,
  refitInstances,
  setExposed,
} from '../src/subcircuitEdit';

const opened = fromFile(parseFile(JSON.stringify(example)), coreKinds);
const drawing = opened.schematic;
const ids = (type: string) => drawing.components.filter((c) => c.type === type).map((c) => c.id);

/** R1, the diodes and the switch: everything between the input and the output. */
const inside: ItemRef[] = drawing.components
  .filter((c) => !['core/audio-input', 'core/audio-output'].includes(c.type))
  .map((c) => ({ kind: 'component', id: c.id }));

function measure(circuit: CircuitDefinition) {
  const result = measureTone(circuit, { frequency: 1000, amplitude: 1, oversampling: 1 });
  if (!result.ok) throw new Error(`could not measure: ${result.reason}`);
  return result.analysis;
}

describe('isValidSubcircuitId', () => {
  it('takes a short name made of letters, digits, - and _', () => {
    expect(isValidSubcircuitId('clip')).toBe(true);
    expect(isValidSubcircuitId('Tone-stack_2')).toBe(true);
    expect(isValidSubcircuitId('')).toBe(false);
    expect(isValidSubcircuitId('2a')).toBe(false);
    expect(isValidSubcircuitId('a b')).toBe(false);
  });
});

describe('createSubcircuit', () => {
  it('does nothing without a component', () => {
    expect(createSubcircuit(drawing, coreKinds, [], { id: 'x', name: 'X' })).toBeNull();
  });

  const made = createSubcircuit(drawing, coreKinds, inside, { id: 'clip', name: 'Clipper' });

  it('moves the parts into the definition and puts an instance in their place', () => {
    expect(made).not.toBeNull();
    if (made === null) return;
    expect(made.definition.components.map((c) => c.id).sort()).toEqual(
      inside.map((i) => i.id).sort(),
    );
    expect(made.schematic.components.map((c) => c.id).sort()).toEqual(
      [...ids('core/audio-input'), ...ids('core/audio-output'), made.instance].sort(),
    );
    expect(made.schematic.components.find((c) => c.id === made.instance)?.type).toBe('sub:clip');
  });

  it('makes a port of each net that leaves the selection, and not of the ground', () => {
    if (made === null) throw new Error('made');
    const names = made.definition.ports.map((p) => p.id).sort();
    expect(names.length).toBe(2);
    expect(names.includes('gnd')).toBe(false);
    expect(names.includes('out')).toBe(true);
    for (const port of made.definition.ports) {
      expect(made.definition.nets.some((n) => n.id === port.net)).toBe(true);
    }
  });

  it('keeps the inside a drawing with the same connections', () => {
    if (made === null) throw new Error('made');
    const flatInside = made.definition.nets.filter((n) => n.pins.length > 0);
    const original = analyze(drawing, coreKinds).circuit.nets.filter((n) =>
      n.pins.some((p) => inside.some((i) => i.id === p.component)),
    );
    // Same groups of pins (the net ids can differ for nets that no port or label names).
    const groups = (nets: { pins: { component: string; pin: string }[] }[]) =>
      nets
        .map((n) =>
          n.pins
            .filter((p) => inside.some((i) => i.id === p.component))
            .map((p) => `${p.component}.${p.pin}`)
            .sort()
            .join(','),
        )
        .sort();
    expect(groups(flatInside)).toEqual(groups(original));
  });

  it('leaves a drawing that is connected, with no errors', () => {
    if (made === null) throw new Error('made');
    const known = kindsWithSubcircuits(coreKinds, () => ({ clip: made.definition }));
    const analysis = analyze(made.schematic, known);
    expect(analysis.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(hasErrors(analysis.issues)).toBe(false);
  });

  it('measures like the drawing it was made from', () => {
    if (made === null) throw new Error('made');
    const known = kindsWithSubcircuits(coreKinds, () => ({ clip: made.definition }));
    const circuit = simulationCircuit(made.schematic, known, { clip: made.definition });
    const got = measure(circuit);
    const want = measure(analyze(drawing, coreKinds).circuit as CircuitDefinition);
    expect(Math.abs(got.fundamental / want.fundamental - 1)).toBeLessThan(1e-4);
    expect(Math.abs(got.thd / want.thd - 1)).toBeLessThan(1e-3);
  });

  it('also works for a part of the selection only (a part of the net goes outside)', () => {
    const one = createSubcircuit(
      drawing,
      coreKinds,
      [{ kind: 'component', id: ids('core/resistor')[0] ?? '' }],
      { id: 'r', name: 'R' },
    );
    expect(one).not.toBeNull();
    if (one === null) return;
    expect(one.definition.ports.length).toBe(2);
    const known = kindsWithSubcircuits(coreKinds, () => ({ r: one.definition }));
    const circuit = simulationCircuit(one.schematic, known, { r: one.definition });
    const got = measure(circuit);
    const want = measure(analyze(drawing, coreKinds).circuit as CircuitDefinition);
    expect(Math.abs(got.fundamental / want.fundamental - 1)).toBeLessThan(1e-4);
  });
});

describe('freshSubcircuitId', () => {
  it('makes an id from the name, and a new one if it is used', () => {
    expect(freshSubcircuitId('Tone stack', {})).toBe('Tone-stack');
    expect(freshSubcircuitId('Tone stack', { 'Tone-stack': 1 })).toBe('Tone-stack-2');
    expect(freshSubcircuitId('  ', {})).toBe('sub');
    expect(freshSubcircuitId('3 stage!', {})).toBe('stage');
    expect(isValidSubcircuitId(freshSubcircuitId('ñ é ü', {}))).toBe(true);
  });
});

describe('usedSubcircuits', () => {
  const def = (inner: string[]) => ({
    name: 'D',
    components: inner.map((type, i) => ({ id: `C${i}`, type })),
    nets: [],
    ports: [],
  });

  it('keeps what a circuit uses, also through other definitions, and drops the rest', () => {
    const table = { a: def(['sub:b']), b: def(['core/resistor']), c: def([]) };
    expect(Object.keys(usedSubcircuits([{ type: 'sub:a' }], table)).sort()).toEqual(['a', 'b']);
    expect(Object.keys(usedSubcircuits([{ type: 'core/resistor' }], table))).toEqual([]);
    // A definition that contains itself is not followed for ever.
    expect(Object.keys(usedSubcircuits([{ type: 'sub:x' }], { x: def(['sub:x']) }))).toEqual(['x']);
  });
});

describe('opening and closing a definition', () => {
  const made = createSubcircuit(drawing, coreKinds, inside, { id: 'clip', name: 'Clipper' });
  if (made === null) throw new Error('made');
  const known = kindsWithSubcircuits(coreKinds, () => ({ clip: made.definition }));

  it('gives back the same definition (parts, nets and ports)', () => {
    const inner = openDefinition(made.definition, made.layout, known);
    const back = closeDefinition(inner, known, editOf(made.definition)).definition;
    expect(back.components.map((c) => c.id).sort()).toEqual(
      made.definition.components.map((c) => c.id).sort(),
    );
    expect(back.ports).toEqual(made.definition.ports);
    const pins = (d: typeof back) =>
      d.nets
        .map((n) =>
          n.pins
            .map((p) => `${p.component}.${p.pin}`)
            .sort()
            .join(','),
        )
        .sort();
    expect(pins(back)).toEqual(pins(made.definition));
  });

  it('opens a definition that has no drawing, with its ports named', () => {
    const bare = { ...made.definition };
    const inner = openDefinition(bare, undefined, known);
    const names = new Set(inner.labels.map((l) => l.name));
    for (const port of bare.ports) expect(names.has(port.net)).toBe(true);
  });

  it('drops a port or an exposed parameter that is gone from the drawing', () => {
    const inner = openDefinition(made.definition, made.layout, known);
    const edit = {
      ...editOf(made.definition),
      ports: [...made.definition.ports, { id: 'nowhere', net: 'nowhere' }],
      params: [{ id: 'x', component: 'GONE', param: 'p' }],
    };
    const back = closeDefinition(inner, known, edit).definition;
    expect(back.ports).toEqual(made.definition.ports);
    expect(back.params).toBeUndefined();
  });

  it('offers the named nets that are not ports yet', () => {
    const inner = openDefinition(made.definition, made.layout, known);
    const names = portCandidates(inner, known, made.definition.ports);
    for (const port of made.definition.ports) expect(names.includes(port.net)).toBe(false);
    expect(portCandidates(inner, known, []).includes('out')).toBe(true);
    expect(portCandidates(inner, known, []).includes('gnd')).toBe(false);
  });
});

describe('setExposed', () => {
  it('adds a parameter once, names it, and takes it away', () => {
    let params = setExposed([], 'RV1', 'position', true, 'Level');
    params = setExposed(params, 'RV1', 'position', true, 'Level');
    expect(params).toEqual([
      { id: 'RV1_position', label: 'Level', component: 'RV1', param: 'position' },
    ]);
    expect(setExposed(params, 'RV1', 'position', false)).toEqual([]);
  });
});

describe('refitInstances', () => {
  const made = createSubcircuit(drawing, coreKinds, inside, { id: 'clip', name: 'Clipper' });
  if (made === null) throw new Error('made');
  const before = kindsWithSubcircuits(coreKinds, () => ({ clip: made.definition }));

  it('keeps the net of the ports that stay when another port goes', () => {
    const keep = made.definition.ports.find((p) => p.id === 'out');
    if (keep === undefined) throw new Error('port');
    const after = { ...made.definition, ports: [keep] };
    const fitted = refitInstances(made.schematic, before, 'clip', made.definition, after);
    const known = kindsWithSubcircuits(coreKinds, () => ({ clip: after }));
    const analysis = analyze(fitted, known);
    const net = analyze(made.schematic, before).pinNet.get(`${made.instance}.out`);
    expect(analysis.pinNet.get(`${made.instance}.out`)).toBe(net);
    expect(net !== undefined).toBe(true);
  });

  it('keeps the nets when a port is added in front of the others', () => {
    const extra = { id: 'extra', net: made.definition.nets[0]?.id ?? 'x' };
    const after = { ...made.definition, ports: [extra, ...made.definition.ports] };
    const fitted = refitInstances(made.schematic, before, 'clip', made.definition, after);
    const known = kindsWithSubcircuits(coreKinds, () => ({ clip: after }));
    const was = analyze(made.schematic, before);
    const now = analyze(fitted, known);
    for (const port of made.definition.ports) {
      expect(now.pinNet.get(`${made.instance}.${port.id}`)).toBe(
        was.pinNet.get(`${made.instance}.${port.id}`),
      );
    }
    expect(subcircuitKind('sub:clip', after).pins.length).toBe(3);
    expect(
      pinPosition(subcircuitKind('sub:clip', after), made.schematic.components[0]!, 'extra').x,
    ).toBe(made.schematic.components[0]!.x);
  });

  it('takes away the values of parameters that are not exposed any more', () => {
    const withValue = {
      ...made.schematic,
      components: made.schematic.components.map((c) =>
        c.id === made.instance ? { ...c, params: { gone: 1, kept: 2 } } : c,
      ),
    };
    const after = {
      ...made.definition,
      params: [{ id: 'kept', component: 'R1', param: 'resistance' }],
    };
    const fitted = refitInstances(withValue, before, 'clip', made.definition, after);
    expect(fitted.components.find((c) => c.id === made.instance)?.params).toEqual({ kept: 2 });
  });
});
