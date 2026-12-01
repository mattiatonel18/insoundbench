import { describe, expect, it } from 'vitest';
import { solveInPlace } from '../../src/solver/matrix';

describe('solveInPlace', () => {
  it('solves a 3x3 system, leaving the solution in b', () => {
    // x + y + z = 6 ; 2y + 5z = -4 ; 2x + 5y - z = 27  ->  x = 5, y = 3, z = -2
    const a = new Float64Array([1, 1, 1, 0, 2, 5, 2, 5, -1]);
    const b = new Float64Array([6, -4, 27]);
    expect(solveInPlace(a, b, 3)).toBe(true);
    expect(b[0]).toBeCloseTo(5, 12);
    expect(b[1]).toBeCloseTo(3, 12);
    expect(b[2]).toBeCloseTo(-2, 12);
  });

  it('pivots when the first diagonal entry is zero', () => {
    const a = new Float64Array([0, 1, 1, 0]);
    const b = new Float64Array([3, 7]);
    expect(solveInPlace(a, b, 2)).toBe(true);
    expect(b[0]).toBeCloseTo(7, 12);
    expect(b[1]).toBeCloseTo(3, 12);
  });

  it('solves a 1x1 system', () => {
    const a = new Float64Array([4]);
    const b = new Float64Array([8]);
    expect(solveInPlace(a, b, 1)).toBe(true);
    expect(b[0]).toBeCloseTo(2, 12);
  });

  it('returns false for singular or non-finite matrices instead of throwing', () => {
    expect(solveInPlace(new Float64Array([1, 2, 2, 4]), new Float64Array([1, 2]), 2)).toBe(false);
    expect(solveInPlace(new Float64Array([0, 0, 0, 0]), new Float64Array([1, 2]), 2)).toBe(false);
    expect(solveInPlace(new Float64Array([1, Number.NaN, 0, 1]), new Float64Array([1, 2]), 2)).toBe(
      false,
    );
  });
});
