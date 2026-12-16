import { describe, expect, it } from 'vitest';
import {
  Editor,
  EditorController,
  addComponent,
  addLabel,
  addWire,
  allItems,
  emptySchematic,
  itemsInRect,
  moveItems,
  normalizedRect,
  pinPosition,
  removeItems,
} from '../../src/editor';
import type { Point, Schematic } from '../../src/editor';
import { kinds } from './helpers';

const p = (x: number, y: number): Point => ({ x, y });

/** R1 at (100,100) (60 x 20), R2 at (300,100), a wire between them, a ground label under R1. */
function drawing(): Schematic {
  let s = emptySchematic;
  s = addComponent(s, kinds, 'core/resistor', p(100, 100));
  s = addComponent(s, kinds, 'core/resistor', p(300, 100));
  s = addWire(s, p(160, 110), p(300, 110));
  s = addLabel(s, p(100, 110), 'gnd');
  return s;
}

function setup(): { editor: Editor; c: EditorController } {
  const editor = new Editor(drawing());
  return { editor, c: new EditorController(editor, kinds) };
}

function drag(c: EditorController, from: Point, to: Point, additive = false): void {
  c.pointerMove(from);
  c.pointerDown(from, additive);
  c.pointerMove(to);
  c.pointerUp(to);
}

describe('operations on several parts', () => {
  it('moves components, wires and labels in one edit', () => {
    const s = drawing();
    const moved = moveItems(s, allItems(s), 20, -10);
    expect(moved.components.map((c) => [c.x, c.y])).toEqual([
      [120, 90],
      [320, 90],
    ]);
    expect(moved.wires[0]).toMatchObject({ a: p(180, 100), b: p(320, 100) });
    expect(moved.labels[0]!.at).toEqual(p(120, 100));
    expect(moveItems(s, allItems(s), 0, 0)).toBe(s);
    expect(() => moveItems(s, [], Number.NaN, 0)).toThrow();
  });

  it('moves only what is given', () => {
    const s = drawing();
    const moved = moveItems(s, [{ kind: 'label', id: 'l2' }], 0, 30);
    expect(moved.labels[0]!.at).toEqual(p(100, 140));
    expect(moved.components).toBe(s.components);
    expect(moved.wires).toBe(s.wires);
  });

  it('removes several parts at once', () => {
    const s = drawing();
    const left = removeItems(s, [
      { kind: 'component', id: 'R1' },
      { kind: 'wire', id: 'w1' },
    ]);
    expect(left.components.map((c) => c.id)).toEqual(['R2']);
    expect(left.wires).toEqual([]);
    expect(left.labels.length).toBe(1);
  });

  it('takes only what is entirely inside a rubber band drawn as a window, and what it touches when crossing', () => {
    const s = drawing();
    const rect = (a: Point, b: Point, crossing = false) =>
      itemsInRect(s, kinds, normalizedRect(a, b), crossing);
    // Window: R1 (100..160 x 100..120) is inside, and so is the ground label.
    expect(rect(p(90, 90), p(170, 125))).toEqual([
      { kind: 'component', id: 'R1' },
      { kind: 'label', id: 'l2' },
    ]);
    // A band that cuts R1 takes nothing as a window...
    expect(rect(p(130, 90), p(200, 125))).toEqual([]);
    // ...and takes it, and the wire that it crosses, when crossing.
    expect(rect(p(130, 90), p(200, 125), true)).toEqual([
      { kind: 'component', id: 'R1' },
      { kind: 'wire', id: 'w1' },
    ]);
    // Around everything, both ways take everything.
    expect(rect(p(0, 0), p(500, 300)).length).toBe(4);
    expect(rect(p(0, 0), p(500, 300), true).length).toBe(4);
    // A wire with one end outside is not taken by a window, but is by a crossing band.
    expect(rect(p(200, 100), p(250, 120))).toEqual([]);
    expect(rect(p(200, 100), p(250, 120), true)).toEqual([{ kind: 'wire', id: 'w1' }]);
    // Nothing touched: nothing taken.
    expect(rect(p(200, 300), p(250, 320), true)).toEqual([]);
    expect(normalizedRect(p(5, 9), p(1, 2))).toEqual({ x: 1, y: 2, width: 4, height: 7 });
  });
});

describe('selecting several parts', () => {
  it('adds to the selection and takes off with Shift', () => {
    const { c } = setup();
    c.pointerMove(p(130, 110));
    c.pointerDown(p(130, 110));
    c.pointerUp(p(130, 110));
    expect(c.selected).toEqual([{ kind: 'component', id: 'R1' }]);
    c.pointerDown(p(330, 110), true);
    c.pointerUp(p(330, 110));
    expect(c.selected).toEqual([
      { kind: 'component', id: 'R1' },
      { kind: 'component', id: 'R2' },
    ]);
    c.pointerDown(p(130, 110), true);
    c.pointerUp(p(130, 110));
    expect(c.selected).toEqual([{ kind: 'component', id: 'R2' }]);
  });

  it('selects an area with a rubber band, and adds a second one with Shift', () => {
    const { c } = setup();
    drag(c, p(90, 60), p(180, 150));
    expect(c.selected).toEqual([
      { kind: 'component', id: 'R1' },
      { kind: 'label', id: 'l2' },
    ]);
    expect(c.band).toBeNull();
    drag(c, p(280, 60), p(380, 150), true);
    expect(c.selected.map((i) => i.id)).toEqual(['R1', 'l2', 'R2']);
  });

  it('takes only what is entirely inside when drawn left to right, and what it touches right to left', () => {
    const { c } = setup();
    // Over R1 and the left part of the wire, cutting R1 at 130.
    drag(c, p(130, 80), p(200, 140));
    expect(c.selected).toEqual([]);
    c.pointerMove(p(200, 80));
    c.pointerDown(p(200, 80));
    c.pointerMove(p(130, 140));
    expect(c.band).toMatchObject({ crossing: true });
    c.pointerUp(p(130, 140));
    expect(c.selected).toEqual([
      { kind: 'component', id: 'R1' },
      { kind: 'wire', id: 'w1' },
    ]);
  });

  it('shows the band while it is drawn, and a plain click on empty space clears', () => {
    const { c } = setup();
    c.pointerMove(p(10, 10));
    c.pointerDown(p(10, 10));
    c.pointerMove(p(60, 40));
    expect(c.band).toEqual({ x: 10, y: 10, width: 50, height: 30, crossing: false });
    c.pointerUp(p(60, 40));
    expect(c.band).toBeNull();
    c.selectAll();
    expect(c.selected.length).toBe(4);
    c.pointerDown(p(600, 600));
    c.pointerUp(p(600, 600));
    expect(c.selected).toEqual([]);
  });

  it('selects everything with Ctrl+A and clears with Escape', () => {
    const { c } = setup();
    expect(c.key({ key: 'a', ctrlKey: true })).toBe(true);
    expect(c.selected.length).toBe(4);
    c.key({ key: 'Escape' });
    expect(c.selected).toEqual([]);
  });
});

describe('moving a selection', () => {
  it('drags all the selected parts together, in one undo step, snapped to the grid', () => {
    const { editor, c } = setup();
    c.selectAll();
    c.pointerMove(p(130, 110));
    c.pointerDown(p(130, 110));
    c.pointerMove(p(153, 142));
    expect(c.drag).toMatchObject({ dx: 20, dy: 30 });
    expect(editor.schematic.components[0]!.x).toBe(100); // not moved until the pointer is released
    c.pointerUp(p(153, 142));
    const s = editor.schematic;
    expect(s.components.map((x) => [x.x, x.y])).toEqual([
      [120, 130],
      [320, 130],
    ]);
    expect(s.wires[0]).toMatchObject({ a: p(180, 140), b: p(320, 140) });
    expect(s.labels[0]!.at).toEqual(p(120, 140));
    expect(c.selected.length).toBe(4); // still selected
    editor.undo();
    expect(editor.schematic.components[0]!.x).toBe(100);
    expect(editor.schematic.labels[0]!.at).toEqual(p(100, 110));
  });

  it('keeps the pins connected inside a group that moves', () => {
    const { editor, c } = setup();
    c.selectAll();
    drag(c, p(130, 110), p(170, 190));
    const s = editor.schematic;
    const r1 = s.components[0]!;
    const end = pinPosition(kinds('core/resistor')!, r1, 'b');
    expect(s.wires[0]!.a).toEqual(end);
  });

  it('moves a lone label (a ground) and a lone wire', () => {
    const { editor, c } = setup();
    drag(c, p(100, 110), p(100, 150)); // the label is on top of the pin of R1: it wins the click
    expect(editor.schematic.labels[0]!.at).toEqual(p(100, 150));
    expect(editor.schematic.components[0]!.y).toBe(100);
    drag(c, p(230, 110), p(230, 70));
    expect(editor.schematic.wires[0]).toMatchObject({ a: p(160, 70), b: p(300, 70) });
  });

  it('dragging a part that is not selected selects only it', () => {
    const { editor, c } = setup();
    c.selectAll();
    drag(c, p(330, 110), p(330, 110), true); // Shift click: take R2 off
    expect(c.selected.some((i) => i.id === 'R2')).toBe(false);
    drag(c, p(330, 110), p(350, 110));
    expect(c.selected).toEqual([{ kind: 'component', id: 'R2' }]);
    expect(editor.schematic.components[1]!.x).toBe(320);
    expect(editor.schematic.components[0]!.x).toBe(100);
  });

  it('moves the selection with the arrow keys, one grid step each, and ignores them with nothing selected', () => {
    const { editor, c } = setup();
    expect(c.key({ key: 'ArrowLeft' })).toBe(false);
    c.setSelected([{ kind: 'component', id: 'R1' }]);
    expect(c.key({ key: 'ArrowRight' })).toBe(true);
    c.key({ key: 'ArrowDown' });
    expect([editor.schematic.components[0]!.x, editor.schematic.components[0]!.y]).toEqual([
      110, 110,
    ]);
    editor.undo();
    editor.undo();
    expect(editor.schematic.components[0]!.x).toBe(100);
  });

  it('Escape in the middle of a drag cancels it', () => {
    const { editor, c } = setup();
    c.setSelected([{ kind: 'component', id: 'R1' }]);
    c.pointerMove(p(130, 110));
    c.pointerDown(p(130, 110));
    c.pointerMove(p(190, 150));
    c.key({ key: 'Escape' });
    c.pointerUp(p(190, 150));
    expect(editor.schematic.components[0]!.x).toBe(100);
    expect(c.drag).toBeNull();
  });
});

describe('with several parts selected', () => {
  it('deletes them all in one undo step', () => {
    const { editor, c } = setup();
    c.selectAll();
    expect(c.key({ key: 'Delete' })).toBe(true);
    expect(allItems(editor.schematic)).toEqual([]);
    editor.undo();
    expect(allItems(editor.schematic).length).toBe(4);
  });

  it('rotates, mirrors and copies a group (see group.test.ts for what they do)', () => {
    const { editor, c } = setup();
    c.selectAll();
    expect(c.key({ key: 'r' })).toBe(true);
    expect(c.key({ key: 'm' })).toBe(true);
    expect(c.key({ key: 'c', ctrlKey: true })).toBe(true);
    expect(c.key({ key: 'v', ctrlKey: true })).toBe(true);
    expect(editor.schematic.components.length).toBe(4);
  });

  it('drops the parts that are deleted from the selection', () => {
    const { editor, c } = setup();
    c.selectAll();
    editor.apply((s) => removeItems(s, [{ kind: 'component', id: 'R2' }]));
    expect(c.selected.map((i) => i.id)).toEqual(['R1', 'w1', 'l2']);
  });
});

describe('replaceSelection', () => {
  it('replaces the selected parts in one edit, selects what is named, and undoes at once', () => {
    const { editor, c } = setup();
    c.setSelected([{ kind: 'component', id: 'R1' }]);
    const done = c.replaceSelection((s, items) => {
      expect(items.length).toBe(1);
      return {
        schematic: removeItems(s, items),
        select: [{ kind: 'component', id: 'R2' }],
      };
    });
    expect(done).toBe(true);
    expect(editor.schematic.components.map((k) => k.id)).toEqual(['R2']);
    expect(c.selected.map((i) => i.id)).toEqual(['R2']);
    editor.undo();
    expect(editor.schematic.components.length).toBe(2);
  });

  it('does nothing without a selection, or when it gives nothing', () => {
    const { editor, c } = setup();
    expect(c.replaceSelection(() => null)).toBe(false);
    c.setSelected([{ kind: 'component', id: 'R1' }]);
    expect(c.replaceSelection(() => null)).toBe(false);
    expect(editor.schematic.components.length).toBe(2);
  });
});
