import { describe, expect, it } from 'vitest';
import { pluckVelocity, stringAt, stringsCrossed } from '../src/stringPick';

const ys = [10, 30, 50, 70, 90, 110];

describe('stringsCrossed', () => {
  it('lists the strings in the order the pointer reaches them', () => {
    expect(stringsCrossed(0, 60, ys)).toEqual([0, 1, 2]);
    expect(stringsCrossed(120, 60, ys)).toEqual([5, 4, 3]);
  });

  it('counts a string once, and takes none when the pointer stays put', () => {
    expect(stringsCrossed(20, 20, ys)).toEqual([]);
    expect(stringsCrossed(0, 5, ys)).toEqual([]);
    expect(stringsCrossed(0, 10, ys)).toEqual([0]);
    expect(stringsCrossed(10, 0, ys)).toEqual([]);
    expect(stringsCrossed(10, 30, ys)).toEqual([1]);
  });
});

describe('stringAt', () => {
  it('finds the nearest string within reach', () => {
    expect(stringAt(52, ys, 6)).toBe(2);
    expect(stringAt(60, ys, 6)).toBe(-1);
    expect(stringAt(20, ys, 10)).toBe(0);
  });
});

describe('pluckVelocity', () => {
  it('goes from soft to full as the pointer is faster', () => {
    expect(pluckVelocity(0)).toBe(0.3);
    expect(pluckVelocity(Number.NaN)).toBe(0.3);
    expect(pluckVelocity(0.5)).toBeCloseTo(0.6, 6);
    expect(pluckVelocity(10)).toBe(1);
  });
});
