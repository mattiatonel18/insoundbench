import { describe, expect, it } from 'vitest';
import { coreKinds } from '../../src/core';
import {
  addComponent,
  addLabel,
  addWire,
  analyze,
  emptySchematic,
  moveWithWires,
  pinPosition,
} from '../../src/editor';
import type { ItemRef, Schematic } from '../../src/editor';

const at = (s: Schematic, id: string, pin: string) => {
  const c = s.components.find((x) => x.id === id)!;
  return pinPosition(coreKinds(c.type)!, c, pin);
};

/** The pins that are joined together, as sorted text: it does not depend on the names of nets. */
function connections(s: Schematic): string[] {
  return analyze(s, coreKinds)
    .circuit.nets.map((n) =>
      n.pins
        .map((p) => `${p.component}.${p.pin}`)
        .sort()
        .join(' '),
    )
    .sort();
}

function straight(s: Schematic): boolean {
  return s.wires.every((w) => {
    const h = Math.abs(w.a.y - w.b.y) < 1e-6;
    const v = Math.abs(w.a.x - w.b.x) < 1e-6;
    return (h || v) && !(h && v);
  });
}

/** R1 and R2 side by side, R1.b joined to R2.a by a wire. */
function pair(): Schematic {
  let s = addComponent(emptySchematic, coreKinds, 'core/resistor', { x: 0, y: 0 });
  s = addComponent(s, coreKinds, 'core/resistor', { x: 200, y: 0 });
  return addWire(s, at(s, 'R1', 'b'), at(s, 'R2', 'a'));
}

const comp = (id: string): ItemRef => ({ kind: 'component', id });

describe('moveWithWires', () => {
  it('stretches a wire along its own direction', () => {
    const s = pair();
    const before = s.wires[0]!;
    const moved = moveWithWires(s, coreKinds, [comp('R1')], 20, 0);
    expect(connections(moved)).toEqual(connections(s));
    expect(moved.wires.length).toBe(1);
    expect(moved.wires[0]!.id).toBe(before.id);
    const length = (w: Schematic['wires'][number]) => Math.abs(w.b.x - w.a.x);
    expect(length(moved.wires[0]!)).toBe(length(before) - 20);
  });

  it('adds a jog when the part moves across the wire', () => {
    const s = pair();
    const moved = moveWithWires(s, coreKinds, [comp('R1')], 0, 30);
    expect(connections(moved)).toEqual(connections(s));
    expect(straight(moved)).toBe(true);
    expect(moved.wires.length).toBe(2);
    // R2 did not move.
    expect(at(moved, 'R2', 'a')).toEqual(at(s, 'R2', 'a'));
  });

  it('keeps the wires straight when the part moves in both directions', () => {
    const s = pair();
    const moved = moveWithWires(s, coreKinds, [comp('R1')], 40, -20);
    expect(connections(moved)).toEqual(connections(s));
    expect(straight(moved)).toBe(true);
  });

  it('moves a wire as a whole when both of its ends are on parts that move', () => {
    const s = pair();
    const moved = moveWithWires(s, coreKinds, [comp('R1'), comp('R2')], 30, 20);
    expect(connections(moved)).toEqual(connections(s));
    expect(moved.wires.length).toBe(1);
    expect(moved.wires[0]!.a.y).toBe(s.wires[0]!.a.y + 20);
  });

  it('does not disconnect an end that is shared with a pin that stays', () => {
    let s = pair();
    // A third part, turned down, whose pin a is on the same point as R1.b: a junction.
    const p = at(s, 'R1', 'b');
    const probe = addComponent(
      emptySchematic,
      coreKinds,
      'core/resistor',
      { x: 0, y: 0 },
      { rotation: 90 },
    );
    const offset = at(probe, 'R1', 'a');
    s = addComponent(
      s,
      coreKinds,
      'core/resistor',
      { x: p.x - offset.x, y: p.y - offset.y },
      { rotation: 90 },
    );
    expect(connections(s)).toContain('R1.b R2.a R3.a');
    const moved = moveWithWires(s, coreKinds, [comp('R1')], 0, -20);
    expect(connections(moved)).toEqual(connections(s));
    expect(straight(moved)).toBe(true);
  });

  it('carries a ground symbol and its wire, and keeps the circuit the same', () => {
    let s = addComponent(emptySchematic, coreKinds, 'core/resistor', { x: 0, y: 0 });
    s = addLabel(s, { x: 100, y: 60 }, 'gnd');
    s = addWire(s, at(s, 'R1', 'b'), { x: at(s, 'R1', 'b').x, y: 60 });
    s = addWire(s, { x: at(s, 'R1', 'b').x, y: 60 }, { x: 100, y: 60 });
    const before = analyze(s, coreKinds)
      .circuit.nets.map((n) => n.id)
      .sort();
    const moved = moveWithWires(s, coreKinds, [{ kind: 'label', id: s.labels[0]!.id }], 0, 20);
    expect(
      analyze(moved, coreKinds)
        .circuit.nets.map((n) => n.id)
        .sort(),
    ).toEqual(before);
    expect(straight(moved)).toBe(true);
  });

  it('removes a wire that shrinks to nothing, without disconnecting anything', () => {
    const s = pair();
    const gap = s.wires[0]!.b.x - s.wires[0]!.a.x;
    const moved = moveWithWires(s, coreKinds, [comp('R1')], gap, 0);
    expect(connections(moved)).toEqual(connections(s));
    expect(moved.wires.length).toBe(0);
  });

  it('moves a selected wire with its ends joined to the wires that touch it', () => {
    let s = pair();
    const end = s.wires[0]!.b;
    s = addWire(s, end, { x: end.x, y: end.y + 40 });
    const moved = moveWithWires(s, coreKinds, [{ kind: 'wire', id: s.wires[1]!.id }], 20, 0);
    expect(straight(moved)).toBe(true);
    expect(moved.wires.find((w) => w.id === s.wires[1]!.id)!.a.x).toBe(end.x + 20);
  });

  it('does nothing for no move or nothing selected', () => {
    const s = pair();
    expect(moveWithWires(s, coreKinds, [comp('R1')], 0, 0)).toBe(s);
    expect(connections(moveWithWires(s, coreKinds, [], 10, 10))).toEqual(connections(s));
  });
});
