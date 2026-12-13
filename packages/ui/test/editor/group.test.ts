import { describe, expect, it } from 'vitest';
import {
  Editor,
  EditorController,
  addComponent,
  addLabel,
  addWire,
  allItems,
  analyze,
  emptySchematic,
  groupBounds,
  mirrorItems,
  pasteSnapshot,
  pinPosition,
  pivotOf,
  rotateItems,
  snapshotOf,
} from '../../src/editor';
import type { ItemRef, Point, Schematic } from '../../src/editor';
import { kinds } from './helpers';

const p = (x: number, y: number): Point => ({ x, y });

/** R1 and R2 joined by a wire, a ground label on R1.a, and a capacitor that is not in the group. */
function drawing(): Schematic {
  let s = emptySchematic;
  s = addComponent(s, kinds, 'core/resistor', p(100, 100));
  s = addComponent(s, kinds, 'core/resistor', p(300, 100));
  s = addComponent(s, kinds, 'core/capacitor', p(100, 300));
  s = addWire(s, pin(s, 'R1', 'b'), pin(s, 'R2', 'a'));
  s = addLabel(s, pin(s, 'R1', 'a'), 'gnd');
  return s;
}

const pin = (s: Schematic, id: string, name: string): Point => {
  const c = s.components.find((x) => x.id === id)!;
  return pinPosition(kinds(c.type)!, c, name);
};

const group: ItemRef[] = [
  { kind: 'component', id: 'R1' },
  { kind: 'component', id: 'R2' },
  { kind: 'wire', id: 'w1' },
  { kind: 'label', id: 'l2' },
];

/** The pin positions of the group, relative to its pivot. */
function pinsOf(s: Schematic): Point[] {
  return ['R1', 'R2'].flatMap((id) => ['a', 'b'].map((name) => pin(s, id, name)));
}

const onGrid = (v: number) => Math.abs(v / 10 - Math.round(v / 10)) < 1e-9;

describe('rotateItems', () => {
  it('turns every pin a quarter turn clockwise around the pivot, and keeps them on the grid', () => {
    const s = drawing();
    const o = pivotOf(groupBounds(s, kinds, group)!);
    const turned = rotateItems(s, kinds, group);
    const before = pinsOf(s);
    const after = pinsOf(turned);
    before.forEach((b, i) => {
      expect(after[i]!.x).toBeCloseTo(o.x - (b.y - o.y), 9);
      expect(after[i]!.y).toBeCloseTo(o.y + (b.x - o.x), 9);
      expect(onGrid(after[i]!.x) && onGrid(after[i]!.y)).toBe(true);
    });
    expect(turned.components.find((c) => c.id === 'R1')!.rotation).toBe(90);
  });

  it('keeps the circuit the same', () => {
    const s = drawing();
    const nets = (x: Schematic) =>
      analyze(x, kinds)
        .circuit.nets.map((n) =>
          n.pins
            .map((q) => `${q.component}.${q.pin}`)
            .sort()
            .join(' '),
        )
        .sort();
    expect(nets(rotateItems(s, kinds, group))).toEqual(nets(s));
  });

  it('leaves the parts that are not in the group where they are', () => {
    const s = drawing();
    const turned = rotateItems(s, kinds, group);
    expect(turned.components.find((c) => c.id === 'C1')).toEqual(
      s.components.find((c) => c.id === 'C1'),
    );
  });

  it('four turns give the drawing back', () => {
    const s = drawing();
    let t = s;
    for (let i = 0; i < 4; i++) t = rotateItems(t, kinds, group);
    pinsOf(s).forEach((b, i) => {
      expect(pinsOf(t)[i]!.x).toBeCloseTo(b.x, 9);
      expect(pinsOf(t)[i]!.y).toBeCloseTo(b.y, 9);
    });
  });

  it('does nothing for nothing', () => {
    const s = drawing();
    expect(rotateItems(s, kinds, [])).toBe(s);
  });
});

describe('mirrorItems', () => {
  it('flips every pin left to right around the pivot', () => {
    const s = drawing();
    const o = pivotOf(groupBounds(s, kinds, group)!);
    const flipped = mirrorItems(s, kinds, group);
    pinsOf(s).forEach((b, i) => {
      expect(pinsOf(flipped)[i]!.x).toBeCloseTo(2 * o.x - b.x, 9);
      expect(pinsOf(flipped)[i]!.y).toBeCloseTo(b.y, 9);
    });
  });

  it('also does it for symbols that are turned and for ones that are already mirrored', () => {
    let s = drawing();
    s = rotateItems(s, kinds, group);
    s = mirrorItems(s, kinds, [{ kind: 'component', id: 'R1' }]);
    const o = pivotOf(groupBounds(s, kinds, group)!);
    const flipped = mirrorItems(s, kinds, group);
    pinsOf(s).forEach((b, i) => {
      expect(pinsOf(flipped)[i]!.x).toBeCloseTo(2 * o.x - b.x, 9);
      expect(pinsOf(flipped)[i]!.y).toBeCloseTo(b.y, 9);
    });
  });

  it('twice gives the drawing back', () => {
    const s = drawing();
    const t = mirrorItems(mirrorItems(s, kinds, group), kinds, group);
    pinsOf(s).forEach((b, i) => {
      expect(pinsOf(t)[i]!.x).toBeCloseTo(b.x, 9);
      expect(pinsOf(t)[i]!.y).toBeCloseTo(b.y, 9);
    });
  });
});

describe('copying a group', () => {
  it('pastes copies with new ids, moved, with the wires and labels between them', () => {
    const s = drawing();
    const { schematic, items } = pasteSnapshot(s, kinds, snapshotOf(s, group), 0, 200);
    expect(schematic.components.map((c) => c.id)).toEqual(['R1', 'R2', 'C1', 'R3', 'R4']);
    expect(schematic.wires.length).toBe(2);
    expect(schematic.labels.length).toBe(2);
    expect(items.length).toBe(4);
    expect(pin(schematic, 'R3', 'a')).toEqual(p(pin(s, 'R1', 'a').x, pin(s, 'R1', 'a').y + 200));
    // The copy is joined like the original: R3.b to R4.a.
    const nets = analyze(schematic, kinds).circuit.nets.map((n) =>
      n.pins
        .map((q) => `${q.component}.${q.pin}`)
        .sort()
        .join(' '),
    );
    expect(nets).toContain('R3.b R4.a');
    expect(nets).toContain('R1.b R2.a');
  });
});

describe('the controller with a group', () => {
  function setup() {
    const editor = new Editor(drawing());
    return { editor, c: new EditorController(editor, kinds) };
  }

  it('rotates the selection in one undo step', () => {
    const { editor, c } = setup();
    c.setSelected(group);
    expect(c.rotateSelection()).toBe(true);
    expect(editor.schematic.components.find((x) => x.id === 'R1')!.rotation).toBe(90);
    editor.undo();
    expect(editor.schematic.components.find((x) => x.id === 'R1')!.rotation).toBe(0);
  });

  it('copies and pastes a group, and selects the copy', () => {
    const { editor, c } = setup();
    c.setSelected(group);
    expect(c.copySelection()).toBe(true);
    expect(c.paste()).toBe(true);
    expect(editor.schematic.components.length).toBe(5);
    expect(c.selected.length).toBe(4);
    expect(c.selected.every((i) => !group.some((g) => g.kind === i.kind && g.id === i.id))).toBe(
      true,
    );
    editor.undo();
    expect(allItems(editor.schematic).length).toBe(5); // C1, R1, R2, w1, l2
  });

  it('pastes under the pointer, centred on it', () => {
    const { editor, c } = setup();
    c.setSelected(group);
    c.copySelection();
    const o = pivotOf(groupBounds(editor.schematic, kinds, group)!);
    c.pointerMove(p(o.x + 200, o.y + 100));
    c.paste();
    const copy = c.selected.filter((i) => i.kind === 'component').map((i) => i.id);
    const at = pin(editor.schematic, copy[0]!, 'a');
    expect(at.x).toBe(pin(editor.schematic, 'R1', 'a').x + 200);
    expect(at.y).toBe(pin(editor.schematic, 'R1', 'a').y + 100);
  });

  it('copying one component again goes back to pasting that component', () => {
    const { editor, c } = setup();
    c.setSelected(group);
    c.copySelection();
    c.setSelected([{ kind: 'component', id: 'C1' }]);
    c.copySelection();
    c.paste();
    expect(editor.schematic.components.filter((x) => x.type === 'core/capacitor').length).toBe(2);
    expect(editor.schematic.components.length).toBe(4);
  });
});
