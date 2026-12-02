import { describe, expect, it } from 'vitest';
import {
  addComponent,
  addLabel,
  addWire,
  analyze,
  emptySchematic,
  hasErrors,
  pinPosition,
  rotateComponent,
} from '../../src/editor';
import type { Point, Schematic } from '../../src/editor';
import { kinds } from './helpers';

const p = (x: number, y: number): Point => ({ x, y });
const codes = (s: Schematic): string[] =>
  analyze(s, kinds)
    .issues.map((i) => i.code)
    .sort();

/** Pin position of a component of the schematic. */
function pin(s: Schematic, id: string, pinId: string): Point {
  const c = s.components.find((x) => x.id === id)!;
  return pinPosition(kinds(c.type)!, c, pinId);
}

/**
 * A voltage divider: V1 (vertical, pins at (20,0) and (20,60)) on the left, R1 and R2 in series
 * on the right, drawn with wires. Ground by labels.
 */
function divider(): Schematic {
  let s = addComponent(emptySchematic, kinds, 'core/voltage-source', p(0, 0), {
    params: { voltage: 9 },
  });
  s = addComponent(s, kinds, 'core/resistor', p(100, 0), { params: { resistance: 1000 } });
  s = addComponent(s, kinds, 'core/resistor', p(200, 0), { params: { resistance: 2000 } });
  // V1.plus (20,0) -> up to y=-20, over to R1.a (100,10): wires in an L shape.
  s = addWire(s, p(20, 0), p(20, 10));
  s = addWire(s, p(20, 10), p(100, 10));
  // R1.b (160,10) to R2.a (200,10).
  s = addWire(s, p(160, 10), p(200, 10));
  // Ground: V1.minus (20,60) and R2.b (260,10) get a `gnd` label.
  s = addLabel(s, p(20, 60), 'gnd');
  s = addLabel(s, p(260, 10), 'gnd');
  return s;
}

describe('nets of a drawn circuit', () => {
  it('turns a voltage divider into the right nets', () => {
    const a = analyze(divider(), kinds);
    expect(a.issues).toEqual([]);
    expect(a.circuit.components).toEqual([
      { id: 'V1', type: 'core/voltage-source', params: { voltage: 9 } },
      { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
      { id: 'R2', type: 'core/resistor', params: { resistance: 2000 } },
    ]);
    const net = (id: string) => a.circuit.nets.find((n) => n.id === id)!.pins;
    expect(net('gnd')).toEqual([
      { component: 'V1', pin: 'minus' },
      { component: 'R2', pin: 'b' },
    ]);
    expect(a.circuit.nets.length).toBe(3);
    expect(a.pinNet.get('V1.plus')).toBe(a.pinNet.get('R1.a'));
    expect(a.pinNet.get('R1.b')).toBe(a.pinNet.get('R2.a'));
    expect(a.pinNet.get('R1.a')).not.toBe(a.pinNet.get('R1.b'));
    expect(a.pinNet.get('R2.b')).toBe('gnd');
  });

  it('is the same for an empty list of wires redrawn in another order', () => {
    const s = divider();
    const reversed = { ...s, wires: [...s.wires].reverse() };
    const a = analyze(s, kinds).circuit;
    const b = analyze(reversed, kinds).circuit;
    expect(b).toEqual(a);
  });

  it('connects pins that are at the same point', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0));
    s = addComponent(s, kinds, 'core/resistor', p(60, 0)); // R2.a is at R1.b
    s = addLabel(s, p(0, 10), 'gnd');
    s = addLabel(s, p(120, 10), 'gnd');
    const a = analyze(s, kinds);
    expect(a.pinNet.get('R1.b')).toBe(a.pinNet.get('R2.a'));
    expect(codes(s)).toEqual([]);
  });

  it('connects a T-junction but not a plain crossing', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0)); // pins (0,10) (60,10)
    s = addComponent(s, kinds, 'core/resistor', p(0, 100)); // pins (0,110) (60,110)
    // A long vertical wire at x = 30 from y = -50 to y = 150, crossing between the resistors.
    s = addWire(s, p(30, -50), p(30, 150));
    // A horizontal wire from R1.b ends on the vertical one: T-junction.
    s = addWire(s, p(60, 10), p(30, 10));
    // A horizontal wire from R2.b to x = 10 crosses nothing; R2.a goes to x=30 also on the vertical.
    s = addWire(s, p(0, 110), p(30, 110));
    const a = analyze(s, kinds);
    expect(a.pinNet.get('R1.b')).toBe(a.pinNet.get('R2.a'));
  });

  it('does not connect two wires that only cross', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0));
    s = addComponent(s, kinds, 'core/resistor', p(100, 100)); // pins (100,110) (160,110)
    // Horizontal wire from R1.b to x=200 and vertical wire at x=130 through y=10 and y=110.
    s = addWire(s, p(60, 10), p(200, 10));
    s = addWire(s, p(130, -20), p(130, 40)); // crosses the horizontal wire at (130,10)
    s = addWire(s, p(100, 110), p(130, 110));
    s = addWire(s, p(130, 110), p(130, 60)); // stops short of the other vertical wire
    const a = analyze(s, kinds);
    expect(a.pinNet.get('R1.b')).not.toBe(a.pinNet.get('R2.a'));
  });

  it('connects a pin that lies on the middle of a wire', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0)); // a at (0,10)
    s = addWire(s, p(-40, 10), p(40, 10));
    s = addComponent(s, kinds, 'core/resistor', p(40, 0), { rotation: 0 }); // R2.a at (40,10): end
    s = addComponent(s, kinds, 'core/resistor', p(-100, 0)); // R3.b at (-40,10): the other end
    const a = analyze(s, kinds);
    expect(a.pinNet.get('R1.a')).toBe(a.pinNet.get('R2.a'));
    expect(a.pinNet.get('R1.a')).toBe(a.pinNet.get('R3.b'));
  });

  it('joins labels with the same name, even far apart', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0));
    s = addComponent(s, kinds, 'core/resistor', p(0, 200));
    s = addLabel(s, p(60, 10), 'sig');
    s = addLabel(s, p(0, 210), 'sig');
    const a = analyze(s, kinds);
    expect(a.pinNet.get('R1.b')).toBe('sig');
    expect(a.pinNet.get('R2.a')).toBe('sig');
  });

  it('follows rotation: a turned resistor connects at its new pins', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(100, 100));
    s = rotateComponent(s, 'R1'); // vertical: pins at (130,80) and (130,140)
    expect(pin(s, 'R1', 'a')).toEqual({ x: 130, y: 80 });
    s = addLabel(s, p(130, 80), 'top');
    s = addLabel(s, p(130, 140), 'gnd');
    const a = analyze(s, kinds);
    expect(a.pinNet.get('R1.a')).toBe('top');
    expect(a.pinNet.get('R1.b')).toBe('gnd');
  });

  it('numbers the nets without clashing with a label named n1', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0));
    s = addLabel(s, p(0, 10), 'n1');
    s = addLabel(s, p(60, 10), 'gnd');
    const a = analyze(s, kinds);
    expect(a.circuit.nets.map((n) => n.id).sort()).toEqual(['gnd', 'n1']);
    let t = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0));
    t = addLabel(t, p(0, 10), 'n1');
    t = addComponent(t, kinds, 'core/resistor', p(0, 100));
    const ids = analyze(t, kinds).circuit.nets.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('checks', () => {
  it('reports an empty circuit', () => {
    expect(codes(emptySchematic)).toEqual(['empty-circuit']);
    expect(hasErrors(analyze(emptySchematic, kinds).issues)).toBe(true);
  });

  it('reports pins that touch nothing, and a missing ground', () => {
    const s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0));
    expect(codes(s)).toEqual(['no-ground', 'pin-unconnected', 'pin-unconnected']);
  });

  it('warns about a net with a single pin, but not for ground', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0));
    s = addWire(s, p(60, 10), p(100, 10)); // dead end
    s = addLabel(s, p(0, 10), 'gnd');
    expect(codes(s)).toEqual(['net-dangling']);
    const a = analyze(s, kinds);
    expect(hasErrors(a.issues)).toBe(false);
  });

  it('reports two different names on one net', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0));
    s = addLabel(s, p(0, 10), 'gnd');
    s = addLabel(s, p(0, 10), 'vcc');
    s = addLabel(s, p(60, 10), 'out');
    const a = analyze(s, kinds);
    expect(a.issues.some((i) => i.code === 'label-conflict')).toBe(true);
    expect(a.pinNet.get('R1.a')).toBe('gnd'); // ground wins
  });

  it('reports a short-circuited source as an error and other parts as a warning', () => {
    let s = addComponent(emptySchematic, kinds, 'core/voltage-source', p(0, 0));
    s = addWire(s, p(20, 0), p(60, 0));
    s = addWire(s, p(60, 0), p(60, 60));
    s = addWire(s, p(60, 60), p(20, 60));
    s = addLabel(s, p(60, 30), 'gnd');
    expect(codes(s)).toEqual(['source-shorted']);
    let t = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0));
    t = addWire(t, p(0, 10), p(0, 40));
    t = addWire(t, p(0, 40), p(60, 40));
    t = addWire(t, p(60, 40), p(60, 10));
    t = addLabel(t, p(30, 40), 'gnd');
    expect(codes(t)).toEqual(['component-shorted']);
    expect(hasErrors(analyze(t, kinds).issues)).toBe(false);
  });

  it('reports a component of an unknown type and leaves it out of the circuit', () => {
    const s = {
      ...emptySchematic,
      components: [
        {
          id: 'X1',
          type: 'core/ghost',
          x: 0,
          y: 0,
          rotation: 0 as const,
          mirrored: false,
          params: {},
        },
      ],
    };
    const a = analyze(s, kinds);
    expect(a.issues.map((i) => i.code)).toContain('unknown-type');
    expect(a.circuit.components).toEqual([]);
  });

  it('a complete divider has no issue', () => {
    expect(analyze(divider(), kinds).issues).toEqual([]);
  });
});
