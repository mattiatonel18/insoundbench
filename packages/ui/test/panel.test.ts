import { describe, expect, it } from 'vitest';
import { Editor, EditorController, addComponent, emptySchematic } from '../src/editor';
import { panelControls, panelLights } from '../src/panel';
import { coreKinds } from '../src/core';

describe('panelControls', () => {
  it('makes a control for each potentiometer, switch and pushbutton', () => {
    let s = emptySchematic;
    s = addComponent(s, coreKinds, 'core/resistor', { x: 0, y: 0 });
    s = addComponent(
      s,
      coreKinds,
      'core/potentiometer',
      { x: 100, y: 0 },
      { params: { position: 0.8 } },
    );
    s = addComponent(s, coreKinds, 'core/switch', { x: 200, y: 0 }, { params: { closed: true } });
    s = addComponent(s, coreKinds, 'core/pushbutton', { x: 300, y: 0 });
    expect(panelControls(s)).toEqual([
      { component: 'RV1', kind: 'knob', param: 'position', value: 0.8 },
      { component: 'SW1', kind: 'switch', param: 'closed', value: true },
      { component: 'SW2', kind: 'button', param: 'pressed', value: false },
    ]);
  });

  it('makes a switch of a change-over switch, driven by "thrown"', () => {
    const s = addComponent(
      emptySchematic,
      coreKinds,
      'core/switch-spdt',
      { x: 0, y: 0 },
      { params: { thrown: true } },
    );
    expect(panelControls(s)).toEqual([
      { component: 'SW1', kind: 'switch', param: 'thrown', value: true },
    ]);
  });

  describe('LED lights', () => {
    const led = (params: Record<string, string | boolean> = {}) =>
      addComponent(
        emptySchematic,
        coreKinds,
        'core/diode',
        { x: 0, y: 0 },
        { params: { model: 'led', ...params } },
      );
    const modelDefault = (_type: string, param: string) =>
      param === 'model' ? 'silicon' : param === 'panel' ? true : undefined;

    it('shows an LED by default', () => {
      expect(panelControls(led(), modelDefault)).toEqual([
        { component: 'D1', kind: 'led', param: 'panel', value: false },
      ]);
      expect(panelLights(panelControls(led(), modelDefault))).toEqual(['D1']);
    });

    it('hides it when "show on panel" is off', () => {
      expect(panelControls(led({ panel: false }), modelDefault)).toEqual([]);
    });

    it('has no light for other diodes', () => {
      expect(panelControls(led({ model: 'silicon' }), modelDefault)).toEqual([]);
      const plain = addComponent(emptySchematic, coreKinds, 'core/diode', { x: 0, y: 0 });
      expect(panelControls(plain, modelDefault)).toEqual([]);
    });
  });

  it('uses the default of the parameter when the value is not set', () => {
    const s = addComponent(emptySchematic, coreKinds, 'core/potentiometer', { x: 0, y: 0 });
    expect(panelControls(s)[0]!.value).toBe(0.5);
    expect(panelControls(s, () => 0.25)[0]!.value).toBe(0.25);
  });

  it('has no controls in a circuit without them', () => {
    expect(panelControls(emptySchematic)).toEqual([]);
  });
});

describe('live parameters', () => {
  it('do not fill the history', () => {
    const editor = new Editor();
    const c = new EditorController(editor, coreKinds);
    editor.apply((s) => addComponent(s, coreKinds, 'core/potentiometer', { x: 0, y: 0 }));
    for (let i = 1; i <= 50; i++) c.setLiveParam('RV1', 'position', i / 50);
    expect(editor.schematic.components[0]!.params['position']).toBe(1);
    editor.undo(); // undoes the placement, not 50 knob moves
    expect(editor.schematic.components.length).toBe(0);
    expect(editor.canUndo).toBe(false);
  });
});
