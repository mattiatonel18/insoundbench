import { describe, expect, it } from 'vitest';
import {
  addComponent,
  addLabel,
  addWire,
  componentBounds,
  distanceToSegment,
  emptySchematic,
  hitTest,
  isConnectionPoint,
  junctionPoints,
  nearestConnectionPoint,
  rotateComponent,
} from '../../src/editor';
import type { Point } from '../../src/editor';
import { kinds } from './helpers';

const p = (x: number, y: number): Point => ({ x, y });

describe('hit testing', () => {
  it('swaps the sides of the bounds when the component is turned', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(100, 100)); // 60 x 20
    const kind = kinds('core/resistor')!;
    expect(componentBounds(kind, s.components[0]!)).toEqual({
      x: 100,
      y: 100,
      width: 60,
      height: 20,
    });
    s = rotateComponent(s, 'R1');
    expect(componentBounds(kind, s.components[0]!)).toEqual({
      x: 120,
      y: 80,
      width: 20,
      height: 60,
    });
  });

  it('finds a component, a wire and a label, labels first', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(100, 100));
    s = addWire(s, p(0, 0), p(50, 0));
    s = addLabel(s, p(25, 0), 'gnd');
    expect(hitTest(s, kinds, p(130, 110))).toEqual({ kind: 'component', id: 'R1' });
    expect(hitTest(s, kinds, p(10, 2))).toEqual({ kind: 'wire', id: 'w1' });
    expect(hitTest(s, kinds, p(25, 0))).toEqual({ kind: 'label', id: 'l2' });
    expect(hitTest(s, kinds, p(300, 300))).toBe(null);
  });

  it('measures the distance to a segment, also beyond its ends', () => {
    expect(distanceToSegment(p(5, 3), p(0, 0), p(10, 0))).toBe(3);
    expect(distanceToSegment(p(-4, 3), p(0, 0), p(10, 0))).toBe(5);
    expect(distanceToSegment(p(1, 1), p(0, 0), p(0, 0))).toBeCloseTo(Math.SQRT2, 12);
  });

  it('finds the closest pin, wire end or label within the radius', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0)); // pins (0,10) (60,10)
    s = addWire(s, p(100, 100), p(100, 150));
    expect(nearestConnectionPoint(s, kinds, p(3, 12), 10)).toEqual(p(0, 10));
    expect(nearestConnectionPoint(s, kinds, p(98, 148), 10)).toEqual(p(100, 150));
    expect(nearestConnectionPoint(s, kinds, p(30, 100), 10)).toBe(null);
  });

  it('knows where a new wire would connect', () => {
    let s = addComponent(emptySchematic, kinds, 'core/resistor', p(0, 0));
    s = addWire(s, p(100, 0), p(100, 100));
    s = addLabel(s, p(200, 200), 'out');
    expect(isConnectionPoint(s, kinds, p(0, 10))).toBe(true);
    expect(isConnectionPoint(s, kinds, p(100, 50))).toBe(true);
    expect(isConnectionPoint(s, kinds, p(200, 200))).toBe(true);
    expect(isConnectionPoint(s, kinds, p(300, 300))).toBe(false);
  });

  it('marks junctions of three or more connections, not corners or crossings', () => {
    let s = addWire(emptySchematic, p(0, 0), p(100, 0)); // main wire
    s = addWire(s, p(50, 0), p(50, 50)); // T-junction at (50,0)
    s = addWire(s, p(100, 0), p(100, 50)); // corner at (100,0): only two ends
    s = addWire(s, p(0, 25), p(100, 25)); // crosses the wire at x=50, ends on the one at x=100
    const found = junctionPoints(s, kinds).map((q) => `${q.x},${q.y}`);
    expect(found.sort()).toEqual(['100,25', '50,0']);
  });
});
