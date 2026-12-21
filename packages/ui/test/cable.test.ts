import { describe, expect, it } from 'vitest';
import { cablePath, chainCables } from '../src/cable';

describe('cablePath', () => {
  it('starts at the output jack and ends at the input jack', () => {
    const d = cablePath({ x: 100, y: 50 }, { x: 300, y: 70 });
    expect(d.startsWith('M100 50 C')).toBe(true);
    expect(d.endsWith(' 300 70')).toBe(true);
  });

  it('hangs below the two jacks', () => {
    const d = cablePath({ x: 0, y: 10 }, { x: 200, y: 10 });
    const numbers = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
    // M x y C x1 y1 x2 y2 x y: both control points are lower than the jacks.
    expect(numbers[3]!).toBeGreaterThan(10);
    expect(numbers[5]!).toBeGreaterThan(10);
  });

  it('is a finite curve also when the next box is behind, on the row below', () => {
    const d = cablePath({ x: 400, y: 40 }, { x: 20, y: 240 });
    expect(d).not.toContain('NaN');
    expect(d.startsWith('M400 40 C')).toBe(true);
  });
});

describe('chainCables', () => {
  const box = (left: number, top = 0) => ({ left, right: left + 100, top, height: 80 });

  it('joins each box to the next, in order', () => {
    const cables = chainCables([box(0), box(150), box(300)]);
    expect(cables.length).toBe(2);
    expect(cables[0]!.from).toEqual({ x: 100, y: 40 });
    expect(cables[0]!.to).toEqual({ x: 150, y: 40 });
    expect(cables[1]!.from).toEqual({ x: 250, y: 40 });
    expect(cables[1]!.to).toEqual({ x: 300, y: 40 });
  });

  it('has no cable for fewer than two boxes', () => {
    expect(chainCables([])).toEqual([]);
    expect(chainCables([box(0)])).toEqual([]);
  });
});
