import { describe, expect, it } from 'vitest';
import { Editor, EditorController, analyze, pinPosition } from '../../src/editor';
import type { Point } from '../../src/editor';
import { kinds } from './helpers';

const p = (x: number, y: number): Point => ({ x, y });

function setup(): { editor: Editor; c: EditorController } {
  const editor = new Editor();
  return { editor, c: new EditorController(editor, kinds) };
}

/** Clicks: pointer down and up at the same place. */
function click(c: EditorController, at: Point): void {
  c.pointerMove(at);
  c.pointerDown(at);
  c.pointerUp(at);
}

describe('placing components', () => {
  it('puts the center of the symbol under the pointer, on the grid', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'place', type: 'core/resistor' });
    click(c, p(203, 118)); // resistor 60 x 20: top-left = (173, 108) -> snapped (170, 110)
    const r = editor.schematic.components[0]!;
    expect({ id: r.id, x: r.x, y: r.y }).toEqual({ id: 'R1', x: 170, y: 110 });
    click(c, p(400, 300));
    expect(editor.schematic.components.map((x) => x.id)).toEqual(['R1', 'R2']);
    expect(c.tool).toEqual({ kind: 'place', type: 'core/resistor' });
  });

  it('shows where the component would go', () => {
    const { c } = setup();
    c.setTool({ kind: 'place', type: 'core/resistor' });
    expect(c.cursor).toBe(null);
    c.pointerMove(p(203, 118));
    expect(c.cursor).toEqual(p(170, 110));
    c.pointerLeave();
    expect(c.cursor).toBe(null);
  });

  it('ignores an unknown type', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'place', type: 'core/ghost' });
    click(c, p(100, 100));
    expect(editor.schematic.components.length).toBe(0);
  });
});

describe('selecting and moving', () => {
  function withResistor(): { editor: Editor; c: EditorController } {
    const s = setup();
    s.c.setTool({ kind: 'place', type: 'core/resistor' });
    click(s.c, p(100, 100)); // R1 at (70, 90): pins (70,100) (130,100)
    s.c.setTool({ kind: 'select' });
    return s;
  }

  it('selects what is clicked and clears on empty space', () => {
    const { c } = withResistor();
    click(c, p(100, 100));
    expect(c.selection).toEqual({ kind: 'component', id: 'R1' });
    click(c, p(500, 500));
    expect(c.selection).toBe(null);
  });

  it('drags a component in one undo step, snapped to the grid', () => {
    const { editor, c } = withResistor();
    c.pointerMove(p(100, 100));
    c.pointerDown(p(100, 100));
    c.pointerMove(p(143, 131));
    expect(c.drag).toMatchObject({ id: 'R1', x: 110, y: 120, dx: 40, dy: 30 });
    expect(editor.schematic.components[0]!.x).toBe(70); // not moved until the pointer is released
    c.pointerUp(p(143, 131));
    expect(c.drag).toBe(null);
    const r = editor.schematic.components[0]!;
    expect({ x: r.x, y: r.y }).toEqual({ x: 110, y: 120 });
    editor.undo();
    expect(editor.schematic.components[0]!.x).toBe(70);
    expect(editor.canUndo).toBe(true); // the placement is still there
    editor.undo();
    expect(editor.canUndo).toBe(false);
  });

  it('a click without movement does not add a history step', () => {
    const { editor, c } = withResistor();
    editor.undo();
    editor.redo();
    click(c, p(100, 100));
    editor.undo();
    expect(editor.schematic.components.length).toBe(0);
  });

  it('rotates, mirrors and deletes the selection with the keyboard', () => {
    const { editor, c } = withResistor();
    click(c, p(100, 100));
    expect(c.key({ key: 'r' })).toBe(true);
    expect(editor.schematic.components[0]!.rotation).toBe(90);
    expect(c.key({ key: 'M' })).toBe(true);
    expect(editor.schematic.components[0]!.mirrored).toBe(true);
    expect(c.key({ key: 'Delete' })).toBe(true);
    expect(editor.schematic.components.length).toBe(0);
    expect(c.selection).toBe(null);
    expect(c.key({ key: 'r' })).toBe(false);
  });

  it('undo and redo with the keyboard, and the selection does not outlive its object', () => {
    const { editor, c } = withResistor();
    click(c, p(100, 100));
    expect(c.key({ key: 'z', ctrlKey: true })).toBe(true); // undo the placement
    expect(editor.schematic.components.length).toBe(0);
    expect(c.selection).toBe(null);
    expect(c.key({ key: 'z', ctrlKey: true, shiftKey: true })).toBe(true);
    expect(editor.schematic.components.length).toBe(1);
    c.key({ key: 'z', metaKey: true });
    c.key({ key: 'y', ctrlKey: true });
    expect(editor.schematic.components.length).toBe(1);
    expect(c.key({ key: 'c', ctrlKey: true })).toBe(false);
  });
});

describe('wires', () => {
  it('draws an L as two wires in one step and goes on from its end', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'wire' });
    click(c, p(101, 99)); // start (100, 100)
    expect(c.wireStart).toEqual(p(100, 100));
    click(c, p(200, 160)); // L: (100,100) -> (200,100) -> (200,160)
    expect(editor.schematic.wires.map((w) => [w.a, w.b])).toEqual([
      [p(100, 100), p(200, 100)],
      [p(200, 100), p(200, 160)],
    ]);
    expect(c.wireStart).toEqual(p(200, 160));
    editor.undo(); // both segments at once
    expect(editor.schematic.wires.length).toBe(0);
  });

  it('draws a straight wire when the points are in line', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'wire' });
    click(c, p(0, 0));
    click(c, p(0, 50));
    expect(editor.schematic.wires.length).toBe(1);
  });

  it('ends by itself on a pin, snapping to it, and a double click or Escape ends it', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'place', type: 'core/resistor' });
    click(c, p(100, 100)); // pins (70,100) and (130,100)
    c.setTool({ kind: 'wire' });
    click(c, p(0, 100));
    click(c, p(74, 103)); // near the pin: snaps to (70, 100) and ends there
    expect(editor.schematic.wires[0]!.b).toEqual(p(70, 100));
    expect(c.wireStart).toBe(null);
    click(c, p(300, 300));
    expect(c.wireStart).toEqual(p(300, 300));
    c.doubleClick();
    expect(c.wireStart).toBe(null);
    click(c, p(300, 300));
    expect(c.key({ key: 'Escape' })).toBe(true);
    expect(c.wireStart).toBe(null);
    expect(c.tool).toEqual({ kind: 'wire' });
    c.key({ key: 'Escape' });
    expect(c.tool).toEqual({ kind: 'select' });
  });

  it('ignores a click on the start point', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'wire' });
    click(c, p(100, 100));
    click(c, p(101, 101));
    expect(editor.schematic.wires.length).toBe(0);
    expect(c.wireStart).toEqual(p(100, 100));
  });

  it('selects and deletes a wire', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'wire' });
    click(c, p(0, 0));
    click(c, p(100, 0));
    c.setTool({ kind: 'select' });
    click(c, p(50, 2));
    expect(c.selection).toEqual({ kind: 'wire', id: 'w1' });
    c.key({ key: 'Backspace' });
    expect(editor.schematic.wires.length).toBe(0);
  });
});

describe('labels', () => {
  it('adds a named label on the grid, or on the pin next to it', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'place', type: 'core/resistor' });
    click(c, p(100, 100));
    c.setTool({ kind: 'label', name: 'gnd' });
    click(c, p(133, 98)); // near pin (130, 100)
    click(c, p(300, 303));
    expect(editor.schematic.labels.map((l) => [l.name, l.at])).toEqual([
      ['gnd', p(130, 100)],
      ['gnd', p(300, 300)],
    ]);
  });
});

describe('a whole drawing session', () => {
  it('draws a divider that the analysis understands', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'place', type: 'core/voltage-source' }); // 40 x 60
    click(c, p(60, 100)); // V1 at (40, 70): plus (60,70), minus (60,130)
    c.setTool({ kind: 'place', type: 'core/resistor' });
    click(c, p(200, 70)); // R1 at (170, 60): pins (170,70) (230,70)
    click(c, p(340, 70)); // R2 at (310, 60): pins (310,70) (370,70)
    c.setTool({ kind: 'wire' });
    click(c, p(60, 70)); // V1.plus
    click(c, p(170, 70)); // R1.a: straight, ends on the pin
    click(c, p(230, 70)); // R1.b
    click(c, p(310, 70)); // R2.a
    c.setTool({ kind: 'label', name: 'gnd' });
    click(c, p(60, 130));
    click(c, p(370, 70));
    const a = analyze(editor.schematic, kinds);
    expect(a.issues).toEqual([]);
    expect(a.pinNet.get('V1.plus')).toBe(a.pinNet.get('R1.a'));
    expect(a.pinNet.get('R1.b')).toBe(a.pinNet.get('R2.a'));
    expect(a.pinNet.get('R2.b')).toBe('gnd');
    expect(a.pinNet.get('V1.minus')).toBe('gnd');
  });
});

describe('pins on the grid and parameters', () => {
  it('lines up a capacitor with the pin of a resistor', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'place', type: 'core/resistor' });
    click(c, p(100, 100)); // pin b at (130, 100)
    c.setTool({ kind: 'place', type: 'core/capacitor' });
    click(c, p(150, 103)); // the capacitor is near: its pin a is at the same height
    const pinOf = (id: string, pin: string) => {
      const comp = editor.schematic.components.find((x) => x.id === id)!;
      return pinPosition(kinds(comp.type)!, comp, pin);
    };
    expect(pinOf('C1', 'a').y).toBe(pinOf('R1', 'b').y);
    expect(pinOf('C1', 'a').y % 10).toBe(0);
  });

  it('keeps the pins on the grid after a turn', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'place', type: 'core/capacitor' });
    click(c, p(100, 100));
    c.setTool({ kind: 'select' });
    click(c, p(100, 100));
    c.key({ key: 'r' });
    const comp = editor.schematic.components[0]!;
    const q = pinPosition(kinds(comp.type)!, comp, 'a');
    expect(q.x % 10).toBe(0);
    expect(q.y % 10).toBe(0);
    editor.undo(); // the turn and the realignment are one step
    expect(editor.schematic.components[0]!.rotation).toBe(0);
  });

  it('changes a parameter in one undo step', () => {
    const { editor, c } = setup();
    c.setTool({ kind: 'place', type: 'core/resistor' });
    click(c, p(100, 100));
    c.setParam('R1', 'resistance', 4700);
    expect(editor.schematic.components[0]!.params).toEqual({ resistance: 4700 });
    editor.undo();
    expect(editor.schematic.components[0]!.params).toEqual({});
  });
});
