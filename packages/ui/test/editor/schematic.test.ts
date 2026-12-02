import { describe, expect, it } from 'vitest';
import {
  EditorError,
  addComponent,
  addLabel,
  addWire,
  emptySchematic,
  mirrorComponent,
  moveComponent,
  pinPosition,
  removeComponent,
  removeLabel,
  removeWire,
  renameLabel,
  rotateComponent,
  setParam,
} from '../../src/editor';
import { kinds } from './helpers';

const res = kinds('core/resistor')!;

describe('components', () => {
  it('gives automatic ids and reuses a freed one', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', { x: 0, y: 0 });
    s = addComponent(s, kinds, 'core/resistor', { x: 0, y: 40 });
    s = addComponent(s, kinds, 'core/capacitor', { x: 0, y: 80 });
    expect(s.components.map((c) => c.id)).toEqual(['R1', 'R2', 'C1']);
    s = removeComponent(s, 'R1');
    s = addComponent(s, kinds, 'core/resistor', { x: 100, y: 0 });
    expect(s.components.map((c) => c.id)).toEqual(['R2', 'C1', 'R1']);
  });

  it('does not change the old schematic (immutable)', () => {
    const a = addComponent(emptySchematic, kinds, 'core/resistor', { x: 0, y: 0 });
    const b = moveComponent(a, 'R1', { x: 50, y: 50 });
    expect(a.components[0]!.x).toBe(0);
    expect(b.components[0]!.x).toBe(50);
    expect(emptySchematic.components.length).toBe(0);
  });

  it('rejects unknown types, duplicate ids and unknown components', () => {
    expect(() => addComponent(emptySchematic, kinds, 'core/nothing', { x: 0, y: 0 })).toThrow(
      EditorError,
    );
    const s = addComponent(emptySchematic, kinds, 'core/resistor', { x: 0, y: 0 });
    expect(() => addComponent(s, kinds, 'core/resistor', { x: 0, y: 0 }, { id: 'R1' })).toThrow(
      EditorError,
    );
    expect(() => moveComponent(s, 'X9', { x: 0, y: 0 })).toThrow(EditorError);
    expect(() => addComponent(s, kinds, 'core/resistor', { x: Number.NaN, y: 0 })).toThrow(
      EditorError,
    );
  });

  it('sets parameters, and returns the same schematic when nothing changes', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', { x: 0, y: 0 });
    s = setParam(s, 'R1', 'resistance', 4700);
    expect(s.components[0]!.params).toEqual({ resistance: 4700 });
    expect(setParam(s, 'R1', 'resistance', 4700)).toBe(s);
    expect(moveComponent(s, 'R1', { x: 0, y: 0 })).toBe(s);
  });

  it('computes pin positions for every rotation and for the mirror', () => {
    // Resistor 60 x 20 at (100, 100): center (130, 110); pins at (100, 110) and (160, 110).
    const place = (rotation: 0 | 90 | 180 | 270, mirrored = false) => {
      let s = addComponent(
        emptySchematic,
        kinds,
        'core/resistor',
        { x: 100, y: 100 },
        { rotation, mirrored },
      );
      s = moveComponent(s, 'R1', { x: 100, y: 100 });
      return s.components[0]!;
    };
    expect(pinPosition(res, place(0), 'a')).toEqual({ x: 100, y: 110 });
    expect(pinPosition(res, place(0), 'b')).toEqual({ x: 160, y: 110 });
    expect(pinPosition(res, place(90), 'a')).toEqual({ x: 130, y: 80 });
    expect(pinPosition(res, place(90), 'b')).toEqual({ x: 130, y: 140 });
    expect(pinPosition(res, place(180), 'a')).toEqual({ x: 160, y: 110 });
    expect(pinPosition(res, place(270), 'a')).toEqual({ x: 130, y: 140 });
    expect(pinPosition(res, place(0, true), 'a')).toEqual({ x: 160, y: 110 });
  });

  it('rotates by steps and mirrors', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', { x: 0, y: 0 });
    s = rotateComponent(s, 'R1');
    s = rotateComponent(s, 'R1');
    expect(s.components[0]!.rotation).toBe(180);
    s = rotateComponent(s, 'R1', 270);
    expect(s.components[0]!.rotation).toBe(90);
    s = mirrorComponent(s, 'R1');
    expect(s.components[0]!.mirrored).toBe(true);
  });
});

describe('wires and labels', () => {
  it('accepts horizontal and vertical wires only', () => {
    const s = addWire(emptySchematic, { x: 0, y: 0 }, { x: 40, y: 0 });
    expect(s.wires.length).toBe(1);
    expect(() => addWire(s, { x: 0, y: 0 }, { x: 10, y: 10 })).toThrow(EditorError);
    expect(() => addWire(s, { x: 5, y: 5 }, { x: 5, y: 5 })).toThrow(EditorError);
  });

  it('does not add the same wire twice, in either direction', () => {
    const s = addWire(emptySchematic, { x: 0, y: 0 }, { x: 40, y: 0 });
    expect(addWire(s, { x: 0, y: 0 }, { x: 40, y: 0 })).toBe(s);
    expect(addWire(s, { x: 40, y: 0 }, { x: 0, y: 0 })).toBe(s);
  });

  it('removes wires and rejects unknown ones', () => {
    const s = addWire(emptySchematic, { x: 0, y: 0 }, { x: 40, y: 0 });
    expect(removeWire(s, s.wires[0]!.id).wires.length).toBe(0);
    expect(() => removeWire(s, 'nope')).toThrow(EditorError);
  });

  it('validates label names and manages labels', () => {
    let s = addLabel(emptySchematic, { x: 0, y: 0 }, 'gnd');
    s = addLabel(s, { x: 10, y: 0 }, 'out_1');
    expect(() => addLabel(s, { x: 0, y: 0 }, '1abc')).toThrow(EditorError);
    expect(() => addLabel(s, { x: 0, y: 0 }, 'a b')).toThrow(EditorError);
    expect(() => addLabel(s, { x: 0, y: 0 }, '')).toThrow(EditorError);
    const id = s.labels[1]!.id;
    s = renameLabel(s, id, 'vcc');
    expect(s.labels[1]!.name).toBe('vcc');
    expect(() => renameLabel(s, 'zz', 'vcc')).toThrow(EditorError);
    s = removeLabel(s, id);
    expect(s.labels.length).toBe(1);
    expect(() => removeLabel(s, id)).toThrow(EditorError);
  });

  it('never reuses an id of a wire or a label', () => {
    let s = addWire(emptySchematic, { x: 0, y: 0 }, { x: 40, y: 0 });
    const first = s.wires[0]!.id;
    s = removeWire(s, first);
    s = addWire(s, { x: 0, y: 0 }, { x: 40, y: 0 });
    expect(s.wires[0]!.id).not.toBe(first);
  });
});
