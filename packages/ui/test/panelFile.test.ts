import { describe, expect, it } from 'vitest';
import { coreKinds, type PanelDefinition } from '../src/core';
import { addComponent, emptySchematic } from '../src/editor';
import { fromFile, parseFile, toFile } from '../src/file';
import type { PanelControl } from '../src/panel';
import { CELL, MARGIN, layoutPanel, snapPosition } from '../src/panelLayout';
import {
  applySettings,
  panelForFile,
  renameSetting,
  resetPositions,
  setDisplay,
  setLabel,
  setPosition,
  settingsFromPanel,
} from '../src/panelFile';

const knob = (component: string): PanelControl => ({
  component,
  kind: 'knob',
  param: 'position',
  value: 0.5,
});
const sw = (component: string): PanelControl => ({
  component,
  kind: 'switch',
  param: 'closed',
  value: false,
});

describe('settingsFromPanel', () => {
  it('reads the labels and the positions by component', () => {
    const panel: PanelDefinition = {
      controls: [
        {
          id: 'a',
          kind: 'knob',
          label: 'Drive',
          target: { component: 'RV1', param: 'position' },
          position: { x: 64, y: 80 },
        },
        { id: 'b', kind: 'switch', label: '  ', target: { component: 'SW1', param: 'closed' } },
      ],
    };
    expect(settingsFromPanel(panel)).toEqual({
      RV1: { label: 'Drive', position: { x: 64, y: 80 } },
    });
  });

  it('ignores what is malformed, and a missing panel', () => {
    expect(settingsFromPanel(undefined)).toEqual({});
    const bad = { controls: [{}, { target: { component: 3 } }, { label: 'x', target: null }] };
    expect(settingsFromPanel(bad as unknown as PanelDefinition)).toEqual({});
  });
});

describe('applySettings', () => {
  it('names a control after its component unless it has a label, and adds the position', () => {
    const shown = applySettings([knob('RV1'), sw('SW1')], {
      RV1: { label: 'Drive', position: { x: 200, y: 100 } },
    });
    expect(shown[0]).toMatchObject({ label: 'Drive', position: { x: 200, y: 100 } });
    expect(shown[1]!.label).toBe('SW1');
    expect(shown[1]!.position).toBeUndefined();
  });
});

describe('editing the settings', () => {
  it('a blank label goes back to the name of the component, and nothing is left over', () => {
    let s = setLabel({}, 'RV1', 'Drive');
    expect(s).toEqual({ RV1: { label: 'Drive' } });
    s = setLabel(s, 'RV1', '   ');
    expect(s).toEqual({});
  });

  it('keeps the label when the position changes, and the position when the label does', () => {
    let s = setLabel({}, 'RV1', 'Drive');
    s = setPosition(s, 'RV1', { x: 64, y: 72 });
    expect(s).toEqual({ RV1: { label: 'Drive', position: { x: 64, y: 72 } } });
    s = setLabel(s, 'RV1', 'Gain');
    expect(s['RV1']).toEqual({ label: 'Gain', position: { x: 64, y: 72 } });
    s = setPosition(s, 'RV1', null);
    expect(s).toEqual({ RV1: { label: 'Gain' } });
  });

  it('resets every position and keeps the labels', () => {
    let s = setPosition(setLabel({}, 'A', 'One'), 'A', { x: 64, y: 72 });
    s = setPosition(s, 'B', { x: 64, y: 72 });
    expect(resetPositions(s)).toEqual({ A: { label: 'One' } });
  });

  it('follows a rename; a label that was the old name goes back to following the name', () => {
    const s = { RV1: { label: 'RV1', position: { x: 64, y: 72 } }, RV2: { label: 'Tone' } };
    const renamed = renameSetting(s, 'RV1', 'Drive');
    expect(Object.keys(renamed).sort()).toEqual(['Drive', 'RV2']);
    expect(renamed['Drive']).toEqual({ position: { x: 64, y: 72 } });
    expect(renamed['RV2']).toEqual({ label: 'Tone' });
    const second = renameSetting(s, 'RV2', 'T2');
    expect(second['RV1']).toEqual(s.RV1);
    expect(second['T2']).toEqual({ label: 'Tone' });
    expect(renameSetting(s, 'X', 'Y')).toBe(s);
  });
});

describe('panelForFile', () => {
  const controls = [knob('RV1'), sw('SW1')];

  it('saves nothing when nothing was changed and the file had no panel', () => {
    expect(panelForFile(controls, {})).toBeUndefined();
  });

  it('saves an entry for each control that has a setting', () => {
    const panel = panelForFile(controls, {
      RV1: { label: 'Drive' },
      SW1: { position: { x: 160, y: 72 } },
    });
    expect(panel?.controls).toEqual([
      { id: 'RV1', kind: 'knob', label: 'Drive', target: { component: 'RV1', param: 'position' } },
      {
        id: 'SW1',
        kind: 'switch',
        label: 'SW1',
        target: { component: 'SW1', param: 'closed' },
        position: { x: 160, y: 72 },
      },
    ]);
  });

  it('keeps the entries it does not draw, and drops the ones it does when reset', () => {
    const previous: PanelDefinition = {
      controls: [
        { id: 'x', kind: 'knob', label: 'Inner', target: { component: 'SUB1', param: 'gain' } },
        { id: 'RV1', kind: 'knob', label: 'Old', target: { component: 'RV1', param: 'position' } },
      ],
    };
    const panel = panelForFile(controls, {}, previous);
    expect(panel?.controls.map((c) => c.id)).toEqual(['x']);
  });
});

describe('placing controls by hand', () => {
  it('a control with a position goes there; the others keep their slots', () => {
    const layout = layoutPanel([{ ...knob('A'), position: { x: 400, y: 72 } }, knob('B')]);
    const [a, b] = layout.items;
    expect(a).toMatchObject({ x: 400, y: 72, custom: true });
    expect(b).toMatchObject({ x: MARGIN + CELL.width * 1.5, custom: false });
  });

  it('the panel grows to hold a control placed far away', () => {
    const near = layoutPanel([knob('A')]);
    const far = layoutPanel([{ ...knob('A'), position: { x: 600, y: 400 } }]);
    expect(far.width).toBe(600 + CELL.width / 2 + MARGIN);
    expect(far.height).toBe(400 + CELL.height / 2 + MARGIN);
    expect(far.width > near.width && far.height > near.height).toBe(true);
  });

  it('snaps to a grid and keeps the control inside the panel', () => {
    expect(snapPosition(203, 117)).toEqual({ x: 200, y: 120 });
    expect(snapPosition(-50, -50)).toEqual({
      x: MARGIN + CELL.width / 2,
      y: MARGIN + CELL.height / 2,
    });
  });
});

describe('the panel in a file', () => {
  it('is saved, read back and drawn the same', () => {
    let schematic = addComponent(emptySchematic, coreKinds, 'core/potentiometer', { x: 0, y: 0 });
    schematic = addComponent(schematic, coreKinds, 'core/switch-spdt', { x: 100, y: 0 });
    const controls = [knob('RV1'), sw('SW1')];
    const settings = { RV1: { label: 'Drive', position: { x: 200, y: 96 } } };
    const panel = panelForFile(controls, settings);
    const text = JSON.stringify(toFile(schematic, coreKinds, panel === undefined ? {} : { panel }));
    const opened = fromFile(parseFile(text), coreKinds);
    expect(settingsFromPanel(opened.extras.panel)).toEqual(settings);
  });
});

describe('keys of the parameters a subcircuit exposes', () => {
  const exposed: PanelControl = {
    component: 'X1',
    key: 'X1.level',
    name: 'X1 Level',
    kind: 'knob',
    param: 'level',
    value: 0.5,
  };

  it('keeps a label and a place under the key, and writes it back with the key as the id', () => {
    let settings = setLabel({}, 'X1.level', 'Gain');
    settings = setPosition(settings, 'X1.level', { x: 48, y: 56 });
    expect(applySettings([exposed], settings)[0]?.label).toBe('Gain');
    const panel = panelForFile([exposed], settings);
    expect(panel?.controls[0]?.id).toBe('X1.level');
    expect(panel?.controls[0]?.target).toEqual({ component: 'X1', param: 'level' });
    expect(settingsFromPanel(panel)['X1.level']?.label).toBe('Gain');
  });

  it('is named after the instance and the parameter when it has no label', () => {
    expect(applySettings([exposed], {})[0]?.label).toBe('X1 Level');
  });

  it('follows the instance when it is renamed', () => {
    const settings = setLabel(setLabel({}, 'X1.level', 'Gain'), 'X1', 'Mine');
    const renamed = renameSetting(settings, 'X1', 'Y2');
    expect(renamed['Y2.level']?.label).toBe('Gain');
    expect(renamed['Y2']?.label).toBe('Mine');
    expect(renamed['X1.level']).toBeUndefined();
  });
});

describe('a knob drawn as a rocker pedal', () => {
  it('is read from the file only for a knob', () => {
    const panel = {
      controls: [
        {
          id: 'P1',
          kind: 'knob',
          label: 'Wah',
          target: { component: 'P1', param: 'position' },
          display: 'treadle',
        },
        {
          id: 'S1',
          kind: 'switch',
          label: 'S',
          target: { component: 'S1', param: 'closed' },
          display: 'treadle',
        },
      ],
    } as unknown as PanelDefinition;
    expect(settingsFromPanel(panel)).toEqual({
      P1: { label: 'Wah', display: 'treadle' },
      S1: { label: 'S' },
    });
  });

  it('is set and taken away, and the label and the place stay', () => {
    const named = setPosition(setLabel({}, 'P1', 'Wah'), 'P1', { x: 56, y: 64 });
    const treadle = setDisplay(named, 'P1', 'treadle');
    expect(treadle['P1']).toEqual({ label: 'Wah', position: { x: 56, y: 64 }, display: 'treadle' });
    expect(setLabel(treadle, 'P1', 'Pedal')['P1']!.display).toBe('treadle');
    expect(setPosition(treadle, 'P1', null)['P1']).toEqual({ label: 'Wah', display: 'treadle' });
    expect(setDisplay(treadle, 'P1', undefined)['P1']).toEqual({
      label: 'Wah',
      position: { x: 56, y: 64 },
    });
    expect(setDisplay(setDisplay({}, 'P1', 'treadle'), 'P1', undefined)).toEqual({});
  });

  it('goes to the controls and to the file, for a knob only', () => {
    const settings = setDisplay(setDisplay({}, 'P1', 'treadle'), 'S1', 'treadle');
    const controls = applySettings([knob('P1'), sw('S1')], settings);
    expect(controls[0]!.display).toBe('treadle');
    expect(controls[1]!.display).toBeUndefined();
    const saved = panelForFile([knob('P1'), sw('S1')], settings)!;
    expect(saved.controls.find((c) => c.id === 'P1')).toMatchObject({ display: 'treadle' });
    expect('display' in saved.controls.find((c) => c.id === 'S1')!).toBe(false);
  });

  it('follows the component when it is renamed', () => {
    const renamed = renameSetting(setDisplay({}, 'P1', 'treadle'), 'P1', 'P2');
    expect(renamed['P2']).toEqual({ display: 'treadle' });
  });
});
