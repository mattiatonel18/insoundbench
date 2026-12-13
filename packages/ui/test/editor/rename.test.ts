import { describe, expect, it } from 'vitest';
import {
  Editor,
  EditorController,
  EditorError,
  addComponent,
  addWire,
  analyze,
  emptySchematic,
  isValidComponentId,
  renameComponent,
} from '../../src/editor';
import type { Point } from '../../src/editor';
import { renamePanelTarget, toFile } from '../../src/file';
import { kinds } from './helpers';

const p = (x: number, y: number): Point => ({ x, y });

function twoResistors() {
  let s = emptySchematic;
  s = addComponent(s, kinds, 'core/resistor', p(100, 100));
  s = addComponent(s, kinds, 'core/resistor', p(300, 100));
  s = addWire(s, p(160, 110), p(300, 110));
  return s;
}

describe('renameComponent', () => {
  it('changes the id and nothing else', () => {
    const s = twoResistors();
    const r = renameComponent(s, 'R1', 'Drive');
    expect(r.components.map((c) => c.id)).toEqual(['Drive', 'R2']);
    expect(r.components[0]).toMatchObject({ x: 100, y: 100, type: 'core/resistor' });
    expect(r.wires).toBe(s.wires);
    expect(renameComponent(s, 'R1', 'R1')).toBe(s);
  });

  it('is followed by the circuit: the nets name the component by its new id', () => {
    const r = renameComponent(twoResistors(), 'R1', 'Drive');
    const circuit = analyze(r, kinds).circuit;
    const pins = circuit.nets.flatMap((n) => n.pins.map((q) => q.component));
    expect(pins).toContain('Drive');
    expect(pins).not.toContain('R1');
  });

  it('accepts letters, digits and underscore, not starting with a digit', () => {
    for (const ok of ['Drive', 'tone_2', '_x', 'R10']) expect(isValidComponentId(ok)).toBe(true);
    for (const bad of ['', '2R', 'a b', 'tono!', 'è', 'a-b'])
      expect(isValidComponentId(bad)).toBe(false);
  });

  it('refuses a bad or a used name', () => {
    const s = twoResistors();
    expect(() => renameComponent(s, 'R1', 'two words')).toThrow(EditorError);
    try {
      renameComponent(s, 'R1', 'R2');
    } catch (error) {
      expect((error as EditorError).code).toBe('duplicate-id');
    }
    try {
      renameComponent(s, 'R1', '1x');
    } catch (error) {
      expect((error as EditorError).code).toBe('invalid-id');
    }
    expect(() => renameComponent(s, 'R9', 'Gain')).toThrow(EditorError);
  });
});

describe('renaming with the controller', () => {
  function setup() {
    const editor = new Editor(twoResistors());
    return { editor, c: new EditorController(editor, kinds) };
  }

  it('keeps the component selected, in one undo step', () => {
    const { editor, c } = setup();
    c.setSelected([{ kind: 'component', id: 'R1' }]);
    expect(c.renameComponent('R1', 'Drive')).toBe('ok');
    expect(c.selection).toEqual({ kind: 'component', id: 'Drive' });
    editor.undo();
    expect(editor.schematic.components[0]!.id).toBe('R1');
    editor.redo();
    expect(editor.schematic.components[0]!.id).toBe('Drive');
  });

  it('keeps a group selected, with the renamed component renamed in it', () => {
    const { c } = setup();
    c.selectAll();
    c.renameComponent('R2', 'Tone');
    expect(c.selected.map((i) => i.id)).toEqual(['R1', 'Tone', 'w1']);
  });

  it('says why it cannot, and changes nothing', () => {
    const { editor, c } = setup();
    c.setSelected([{ kind: 'component', id: 'R1' }]);
    expect(c.renameComponent('R1', 'R2')).toBe('duplicate');
    expect(c.renameComponent('R1', 'not valid')).toBe('invalid');
    expect(editor.schematic.components.map((x) => x.id)).toEqual(['R1', 'R2']);
    expect(c.selection).toEqual({ kind: 'component', id: 'R1' });
    expect(editor.canUndo).toBe(false);
  });

  it('frees the old name for the next component', () => {
    const { editor, c } = setup();
    c.renameComponent('R1', 'Drive');
    c.setTool({ kind: 'place', type: 'core/resistor' });
    c.pointerMove(p(500, 300));
    c.pointerDown(p(500, 300));
    expect(editor.schematic.components.map((x) => x.id)).toEqual(['Drive', 'R2', 'R1']);
  });
});

describe('the panel of a file when a component is renamed', () => {
  const panel = {
    controls: [
      {
        id: 'a',
        kind: 'knob' as const,
        label: 'Drive',
        target: { component: 'R1', param: 'resistance' },
      },
      {
        id: 'b',
        kind: 'knob' as const,
        label: 'Tone',
        target: { component: 'R2', param: 'resistance' },
      },
    ],
  };

  it('points the controls at the new name', () => {
    const renamed = renamePanelTarget(panel, 'R1', 'Drive')!;
    expect(renamed.controls.map((x) => x.target.component)).toEqual(['Drive', 'R2']);
    expect(renamePanelTarget(undefined, 'R1', 'x')).toBeUndefined();
  });

  it('leaves out of the saved file the controls of a component that is not there', () => {
    const file = toFile(twoResistors(), kinds, { panel: renamePanelTarget(panel, 'R1', 'Gone') });
    expect(file.panel!.controls.map((x) => x.id)).toEqual(['b']);
    const kept = toFile(twoResistors(), kinds, { panel });
    expect(kept.panel!.controls.length).toBe(2);
  });
});
