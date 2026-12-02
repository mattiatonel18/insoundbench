import { describe, expect, it } from 'vitest';
import { onSegment, pointKey, snap, transformOffset } from '../../src/editor';

describe('geometry', () => {
  it('snaps to the grid without negative zero', () => {
    expect(snap(14)).toBe(10);
    expect(snap(15)).toBe(20);
    expect(snap(-3)).toBe(0);
    expect(Object.is(snap(-3), 0)).toBe(true);
    expect(snap(12, 5)).toBe(10);
  });

  it('turns offsets clockwise (y grows downwards)', () => {
    expect(transformOffset(10, 0, 0, false)).toEqual({ x: 10, y: 0 });
    expect(transformOffset(10, 0, 90, false)).toEqual({ x: 0, y: 10 });
    expect(transformOffset(10, 0, 180, false)).toEqual({ x: -10, y: 0 });
    expect(transformOffset(10, 0, 270, false)).toEqual({ x: 0, y: -10 });
    expect(transformOffset(10, 5, 90, false)).toEqual({ x: -5, y: 10 });
  });

  it('mirrors left-right before rotating', () => {
    expect(transformOffset(10, 5, 0, true)).toEqual({ x: -10, y: 5 });
    expect(transformOffset(10, 5, 90, true)).toEqual({ x: -5, y: -10 });
  });

  it('finds points on horizontal and vertical segments, ends included', () => {
    expect(onSegment({ x: 5, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(true);
    expect(onSegment({ x: 10, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(true);
    expect(onSegment({ x: 11, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(false);
    expect(onSegment({ x: 5, y: 1 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(false);
    expect(onSegment({ x: 3, y: 7 }, { x: 3, y: 10 }, { x: 3, y: 0 })).toBe(true);
    expect(onSegment({ x: 1, y: 1 }, { x: 0, y: 0 }, { x: 10, y: 10 })).toBe(false);
  });

  it('gives the same key to points that are the same', () => {
    expect(pointKey({ x: 10, y: 20 })).toBe(pointKey({ x: 10.0000001, y: 20 }));
    expect(pointKey({ x: 10, y: 20 })).not.toBe(pointKey({ x: 20, y: 10 }));
    expect(pointKey({ x: -0, y: 0 })).toBe(pointKey({ x: 0, y: 0 }));
  });
});
