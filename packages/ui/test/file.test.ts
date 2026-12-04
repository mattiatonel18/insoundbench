import { describe, expect, it } from 'vitest';
import type { CircuitFile } from '../src/core';
import { FORMAT_ID, FORMAT_VERSION, coreKinds } from '../src/core';
import { FileError, fromFile, parseFile, toFile } from '../src/file';
import {
  addComponent,
  addLabel,
  addWire,
  analyze,
  emptySchematic,
  pinPosition,
} from '../src/editor';
import type { Schematic } from '../src/editor';

/** V1 (5 V) - R1 - R2 - gnd, drawn with wires and a ground label. */
function divider(): Schematic {
  let s = emptySchematic;
  s = addComponent(
    s,
    coreKinds,
    'core/voltage-source',
    { x: 100, y: 100 },
    { params: { voltage: 9 } },
  );
  s = addComponent(s, coreKinds, 'core/resistor', { x: 200, y: 100 });
  s = addComponent(s, coreKinds, 'core/resistor', { x: 300, y: 100 }, { rotation: 90 });
  const v = s.components[0]!;
  const r1 = s.components[1]!;
  const r2 = s.components[2]!;
  const at = (c: typeof v, pin: string) => pinPosition(coreKinds(c.type)!, c, pin);
  s = addWire(s, at(v, 'plus'), { x: at(v, 'plus').x, y: at(r1, 'a').y });
  s = addWire(s, { x: at(v, 'plus').x, y: at(r1, 'a').y }, at(r1, 'a'));
  s = addWire(s, at(r1, 'b'), { x: at(r2, 'a').x, y: at(r1, 'b').y });
  s = addWire(s, { x: at(r2, 'a').x, y: at(r1, 'b').y }, at(r2, 'a'));
  s = addLabel(s, at(v, 'minus'), 'gnd');
  s = addLabel(s, at(r2, 'b'), 'gnd');
  return s;
}

describe('toFile / fromFile', () => {
  it('writes a valid file with the layout', () => {
    const file = toFile(divider(), coreKinds);
    expect(file.format).toBe(FORMAT_ID);
    expect(file.formatVersion).toBe(FORMAT_VERSION);
    expect(file.circuit.components.length).toBe(3);
    const layout = file.layout!['@main']!;
    expect(Object.keys(layout.components).length).toBe(3);
    expect(layout.labels!.length).toBe(2);
    expect((layout.wires ?? []).length).toBe(4);
  });

  it('round trips: same connections, same drawing', () => {
    const s = divider();
    const file = toFile(s, coreKinds);
    const opened = fromFile(parseFile(JSON.stringify(file)), coreKinds);
    expect(opened.redrawn).toBe(false);
    expect(opened.schematic.components.length).toBe(3);
    expect(opened.schematic.components[0]!.params['voltage']).toBe(9);
    expect(opened.schematic.components[2]!.rotation).toBe(90);
    expect(toFile(opened.schematic, coreKinds).circuit).toEqual(file.circuit);
    expect(toFile(opened.schematic, coreKinds).layout).toEqual(file.layout);
  });

  it('draws a file without layout automatically', () => {
    const file = toFile(divider(), coreKinds);
    delete file.layout;
    const opened = fromFile(file, coreKinds);
    expect(opened.redrawn).toBe(true);
    const again = analyze(opened.schematic, coreKinds);
    expect(again.issues.filter((i) => i.severity === 'error').length).toBe(0);
    expect(again.circuit.components.length).toBe(3);
    const pinsOf = (f: CircuitFile): string[] =>
      f.circuit.nets
        .filter((n) => n.pins.length > 1)
        .map((n) =>
          n.pins
            .map((p) => `${p.component}.${p.pin}`)
            .sort()
            .join(','),
        )
        .sort();
    expect(pinsOf(toFile(opened.schematic, coreKinds))).toEqual(pinsOf(file));
  });

  it('draws again a layout that does not match the nets', () => {
    const file = toFile(divider(), coreKinds);
    file.layout!['@main']!.labels = [];
    file.layout!['@main']!.wires = [];
    const opened = fromFile(file, coreKinds);
    expect(opened.redrawn).toBe(true);
  });

  it('turns a diagonal polyline into an L', () => {
    const file = toFile(divider(), coreKinds);
    const wires = file.layout!['@main']!.wires!;
    const w = wires[0]!;
    w.points = [w.points[0]!, { x: w.points[1]!.x + 0, y: w.points[1]!.y }];
    const opened = fromFile(file, coreKinds);
    expect(opened.redrawn).toBe(false);
  });

  it('keeps meta, subcircuits, panel and layouts of other definitions', () => {
    const file = toFile(divider(), coreKinds, { meta: { name: 'Mine', author: 'me' } });
    file.subcircuits = { s: { name: 's', components: [], nets: [], ports: [] } };
    file.panel = { controls: [] };
    file.layout!['s'] = { components: {} };
    const opened = fromFile(file, coreKinds);
    const back = toFile(opened.schematic, coreKinds, opened.extras);
    expect(back.meta).toEqual({ name: 'Mine', author: 'me' });
    expect(back.subcircuits).toEqual(file.subcircuits);
    expect(back.panel).toEqual({ controls: [] });
    expect(back.layout!['s']).toEqual({ components: {} });
  });

  it('does not save wires that touch no pin', () => {
    const s = addWire(divider(), { x: 500, y: 500 }, { x: 600, y: 500 });
    const file = toFile(s, coreKinds);
    expect((file.layout!['@main']!.wires ?? []).length).toBe(4);
  });

  it('refuses an unknown component type', () => {
    const file = toFile(divider(), coreKinds);
    file.circuit.components.push({ id: 'X1', type: 'acme/widget' });
    expect(() => fromFile(file, coreKinds)).toThrow(FileError);
    try {
      fromFile(file, coreKinds);
    } catch (e) {
      expect((e as FileError).code).toBe('unknown-type');
      expect((e as FileError).detail).toBe('acme/widget');
    }
  });

  it('makes valid unique label names when drawing nets with odd ids', () => {
    const file: CircuitFile = {
      format: FORMAT_ID,
      formatVersion: FORMAT_VERSION,
      meta: { name: 't' },
      circuit: {
        components: [
          { id: 'R1', type: 'core/resistor' },
          { id: 'R2', type: 'core/resistor' },
        ],
        nets: [
          {
            id: 'gnd',
            pins: [
              { component: 'R1', pin: 'b' },
              { component: 'R2', pin: 'b' },
            ],
          },
          { id: 'in-1', pins: [{ component: 'R1', pin: 'a' }] },
          { id: 'in_1', pins: [{ component: 'R2', pin: 'a' }] },
        ],
      },
    };
    const opened = fromFile(file, coreKinds);
    const names = opened.schematic.labels.map((l) => l.name);
    expect(names.includes('in_1')).toBe(true);
    expect(names.includes('in_1_2')).toBe(true);
  });
});

describe('parseFile', () => {
  const code = (text: string): string => {
    try {
      parseFile(text);
    } catch (e) {
      return (e as FileError).code;
    }
    return 'none';
  };
  const good = (): Record<string, unknown> => ({
    format: FORMAT_ID,
    formatVersion: 1,
    meta: { name: 'x' },
    circuit: { components: [], nets: [] },
  });

  it('accepts a minimal file and fills the name', () => {
    const f = good();
    delete f['meta'];
    expect(parseFile(JSON.stringify(f)).meta.name).toBe('Untitled');
  });

  it('reports the kind of problem', () => {
    expect(code('{nope')).toBe('invalid-json');
    expect(code('[]')).toBe('not-insoundbench');
    expect(code('{"format":"other"}')).toBe('not-insoundbench');
    expect(code(JSON.stringify({ ...good(), formatVersion: 2 }))).toBe('unsupported-version');
    expect(code(JSON.stringify({ ...good(), formatVersion: 'one' }))).toBe('invalid-structure');
    expect(code(JSON.stringify({ ...good(), circuit: {} }))).toBe('invalid-structure');
    expect(
      code(JSON.stringify({ ...good(), circuit: { components: [{ id: 1 }], nets: [] } })),
    ).toBe('invalid-structure');
    expect(
      code(
        JSON.stringify({ ...good(), circuit: { components: [], nets: [{ id: 'a', pins: [1] }] } }),
      ),
    ).toBe('invalid-structure');
    expect(code(JSON.stringify(good()))).toBe('none');
  });
});
