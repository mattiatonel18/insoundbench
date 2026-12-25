import { describe, expect, it } from 'vitest';
import {
  Editor,
  EditorController,
  addComponent,
  addWire,
  emptySchematic,
  layoutLabels,
  setTextPlacement,
  textWidth,
} from '../../src/editor';
import type { Point } from '../../src/editor';
import { coreKinds } from '../../src/core';
import { fromFile, parseFile, toFile } from '../../src/file';
import { kinds } from './helpers';

const p = (x: number, y: number): Point => ({ x, y });
const value = () => '1 kΩ';

function resistor() {
  // R1 at (100,100): pins (100,110) and (160,110)
  return addComponent(emptySchematic, kinds, 'core/resistor', p(100, 100), { id: 'R1' });
}

describe('the name and the value of a component', () => {
  it('go above and below the symbol when nothing is there', () => {
    const spots = layoutLabels(resistor(), kinds, value).get('R1')!;
    expect(spots.name!.y).toBeLessThan(100);
    expect(spots.value!.y).toBeGreaterThan(120);
    expect(spots.name!.manual).toBe(false);
  });

  it('keep away from a wire that crosses the usual place', () => {
    const s = addWire(resistor(), p(130, 60), p(130, 100)); // a wire right above the symbol
    const spots = layoutLabels(s, kinds, value).get('R1')!;
    const w = textWidth('R1');
    const hitsWire =
      Math.abs(spots.name!.x - 130) < w / 2 && spots.name!.y > 60 && spots.name!.y < 100;
    expect(hitsWire).toBe(false);
  });

  it('do not cover each other', () => {
    const s = addComponent(resistor(), kinds, 'core/resistor', p(100, 130), { id: 'R2' });
    const spots = layoutLabels(s, kinds, value);
    const all = [...spots.values()].flatMap((l) => [l.name!, l.value!]);
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!;
        const b = all[j]!;
        const near =
          Math.abs(a.x - b.x) < (textWidth(a.text) + textWidth(b.text)) / 2 &&
          Math.abs(a.y - b.y) < 14;
        expect(near).toBe(false);
      }
    }
  });

  it('stay where a person put them, and can be hidden', () => {
    let s = setTextPlacement(resistor(), 'R1', 'name', { dx: 5, dy: -40 });
    s = setTextPlacement(s, 'R1', 'value', { hidden: true });
    const spots = layoutLabels(s, kinds, value).get('R1')!;
    expect(spots.name).toMatchObject({ x: 135, y: 70, manual: true });
    expect(spots.value).toBe(null);
    const back = setTextPlacement(s, 'R1', 'value', null);
    expect(back.components[0]!.valueLabel).toBe(undefined);
  });

  it('are saved in the file and read back', () => {
    let s = setTextPlacement(resistor(), 'R1', 'name', { dx: 5, dy: -40 });
    s = setTextPlacement(s, 'R1', 'value', { hidden: true });
    const file = toFile(s, coreKinds);
    const opened = fromFile(parseFile(JSON.stringify(file)), coreKinds).schematic;
    const c = opened.components[0]!;
    expect(c.nameLabel).toEqual({ dx: 5, dy: -40 });
    expect(c.valueLabel).toEqual({ hidden: true });
  });

  it('are moved by dragging and shown again with the controls', () => {
    const editor = new Editor();
    const c = new EditorController(editor, kinds);
    c.setTool({ kind: 'place', type: 'core/resistor' });
    c.pointerMove(p(130, 110));
    c.pointerDown(p(130, 110));
    c.pointerUp(p(130, 110));
    c.setTool({ kind: 'select' });
    const id = editor.schematic.components[0]!.id;
    const spot = layoutLabels(editor.schematic, kinds, value).get(id)!.name!;
    c.startTextDrag(id, 'name', p(spot.x, spot.y), p(spot.x, spot.y));
    c.pointerMove(p(spot.x + 30, spot.y - 20));
    c.pointerUp(p(spot.x + 30, spot.y - 20));
    const moved = layoutLabels(editor.schematic, kinds, value).get(id)!.name!;
    expect(moved.manual).toBe(true);
    expect(Math.abs(moved.x - (spot.x + 30))).toBeLessThanOrEqual(2.5);
    expect(Math.abs(moved.y - (spot.y - 20))).toBeLessThanOrEqual(2.5);
    c.resetText(id, 'name');
    expect(layoutLabels(editor.schematic, kinds, value).get(id)!.name!.manual).toBe(false);
    c.setTextVisible(id, 'value', false);
    expect(layoutLabels(editor.schematic, kinds, value).get(id)!.value).toBe(null);
    c.setTextVisible(id, 'value', true);
    expect(editor.schematic.components[0]!.valueLabel).toBe(undefined);
  });
});
