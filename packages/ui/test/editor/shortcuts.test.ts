import { describe, expect, it } from 'vitest';
import { coreKinds } from '../../src/core';
import { Editor, EditorController, addComponent, emptySchematic } from '../../src/editor';

function setup(): { editor: Editor; c: EditorController } {
  const editor = new Editor();
  return { editor, c: new EditorController(editor, coreKinds) };
}

const press = (c: EditorController, key: string, mods: { shift?: boolean; ctrl?: boolean } = {}) =>
  c.key({ key, shiftKey: mods.shift === true, ctrlKey: mods.ctrl === true });

describe('keyboard shortcuts', () => {
  it('Shift + letter chooses the component to place', () => {
    const { c } = setup();
    const expected: Record<string, string> = {
      R: 'core/resistor',
      C: 'core/capacitor',
      D: 'core/diode',
      P: 'core/potentiometer',
      S: 'core/switch',
      V: 'core/voltage-source',
    };
    for (const [key, type] of Object.entries(expected)) {
      expect(press(c, key, { shift: true })).toBe(true);
      expect(c.tool).toEqual({ kind: 'place', type });
    }
  });

  it('W is the wire tool and G the ground', () => {
    const { c } = setup();
    expect(press(c, 'w')).toBe(true);
    expect(c.tool).toEqual({ kind: 'wire' });
    expect(press(c, 'g')).toBe(true);
    expect(c.tool).toEqual({ kind: 'label', name: 'gnd' });
    expect(press(c, 'Escape')).toBe(true);
    expect(c.tool).toEqual({ kind: 'select' });
  });

  it('R still rotates and M still mirrors (without Shift)', () => {
    const { editor, c } = setup();
    editor.apply((s) => addComponent(s, coreKinds, 'core/resistor', { x: 100, y: 100 }));
    c.selection = { kind: 'component', id: 'R1' };
    expect(press(c, 'r')).toBe(true);
    expect(editor.schematic.components[0]!.rotation).toBe(90);
    expect(press(c, 'm')).toBe(true);
    expect(editor.schematic.components[0]!.mirrored).toBe(true);
  });

  it('ignores letters it does not know', () => {
    const { c } = setup();
    expect(press(c, 'q')).toBe(false);
    expect(press(c, 'X', { shift: true })).toBe(false);
    expect(c.tool).toEqual({ kind: 'select' });
  });
});

describe('copy and paste', () => {
  it('copies the selected component with its values and pastes it under the pointer', () => {
    const { editor, c } = setup();
    editor.apply((s) =>
      addComponent(
        s,
        coreKinds,
        'core/resistor',
        { x: 100, y: 100 },
        { params: { resistance: 4700 }, rotation: 90 },
      ),
    );
    c.selection = { kind: 'component', id: 'R1' };
    expect(press(c, 'c', { ctrl: true })).toBe(true);
    c.pointerMove({ x: 300, y: 200 });
    expect(press(c, 'v', { ctrl: true })).toBe(true);
    const [first, copy] = editor.schematic.components;
    expect(first!.id).toBe('R1');
    expect(copy!.id).toBe('R2');
    expect(copy!.params['resistance']).toBe(4700);
    expect(copy!.rotation).toBe(90);
    expect(copy!.x).not.toBe(first!.x);
    expect(c.selection).toEqual({ kind: 'component', id: 'R2' });
  });

  it('without a pointer each paste lands a little further from the original', () => {
    const { editor, c } = setup();
    editor.apply((s) => addComponent(s, coreKinds, 'core/capacitor', { x: 100, y: 100 }));
    c.selection = { kind: 'component', id: 'C1' };
    c.copySelection();
    c.paste();
    c.paste();
    const [a, b, d] = editor.schematic.components;
    expect(b!.x - a!.x).toBe(20);
    expect(d!.x - a!.x).toBe(40);
  });

  it('the paste is one step of the history', () => {
    const { editor, c } = setup();
    editor.apply((s) => addComponent(s, coreKinds, 'core/resistor', { x: 100, y: 100 }));
    c.selection = { kind: 'component', id: 'R1' };
    c.copySelection();
    c.paste();
    editor.undo();
    expect(editor.schematic.components.length).toBe(1);
  });

  it('does nothing when nothing is selected or copied', () => {
    const { editor, c } = setup();
    expect(press(c, 'c', { ctrl: true })).toBe(false);
    expect(press(c, 'v', { ctrl: true })).toBe(false);
    expect(editor.schematic).toBe(emptySchematic);
  });
});
