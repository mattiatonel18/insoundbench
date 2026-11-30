import { describe, expect, it } from 'vitest';
import { SingularMatrixError, luFactor, luSolve, solveLinear } from '../../src/solver/matrix';

/** Small deterministic pseudo-random generator, so the tests are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function multiply(a: ArrayLike<number>, x: ArrayLike<number>, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += a[i * n + j]! * x[j]!;
    out.push(s);
  }
  return out;
}

describe('solveLinear', () => {
  it('solves a 1x1 system', () => {
    const x = solveLinear([4], [8], 1);
    expect(x[0]).toBeCloseTo(2, 12);
  });

  it('solves a 2x2 system with a known solution', () => {
    // 2x + y = 5 ; x - y = 1  ->  x = 2, y = 1
    const x = solveLinear([2, 1, 1, -1], [5, 1], 2);
    expect(x[0]).toBeCloseTo(2, 12);
    expect(x[1]).toBeCloseTo(1, 12);
  });

  it('solves a 3x3 system with a known solution', () => {
    // x + y + z = 6 ; 2y + 5z = -4 ; 2x + 5y - z = 27  ->  x = 5, y = 3, z = -2
    const x = solveLinear([1, 1, 1, 0, 2, 5, 2, 5, -1], [6, -4, 27], 3);
    expect(x[0]).toBeCloseTo(5, 12);
    expect(x[1]).toBeCloseTo(3, 12);
    expect(x[2]).toBeCloseTo(-2, 12);
  });

  it('pivots when the first diagonal entry is zero', () => {
    const x = solveLinear([0, 1, 1, 0], [3, 7], 2);
    expect(x[0]).toBeCloseTo(7, 12);
    expect(x[1]).toBeCloseTo(3, 12);
  });

  it('solves the identity matrix', () => {
    const x = solveLinear([1, 0, 0, 0, 1, 0, 0, 0, 1], [1, 2, 3], 3);
    expect(Array.from(x)).toEqual([1, 2, 3]);
  });

  it('solves a badly scaled system whose unknowns are independent', () => {
    // A 1 mOhm switch (1000 S) next to a 1 pS leakage path: both must stay usable.
    const x = solveLinear([1e3, 0, 0, 1e-12], [2e3, 3e-12], 2);
    expect(x[0]).toBeCloseTo(2, 12);
    expect(x[1]).toBeCloseTo(3, 12);
  });

  it('keeps a small residual on random diagonally dominant systems', () => {
    const rand = mulberry32(12345);
    const n = 30;
    const a = new Float64Array(n * n);
    const xTrue = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      xTrue[i] = rand() * 2 - 1;
      let rowSum = 0;
      for (let j = 0; j < n; j++) {
        const v = rand() * 2 - 1;
        a[i * n + j] = v;
        rowSum += Math.abs(v);
      }
      a[i * n + i] = a[i * n + i]! + rowSum + 1;
    }
    const b = multiply(a, xTrue, n);
    const x = solveLinear(a, b, n);
    for (let i = 0; i < n; i++) {
      expect(x[i]).toBeCloseTo(xTrue[i]!, 10);
    }
  });
});

describe('luFactor / luSolve', () => {
  it('reuses one factorization for several right-hand sides', () => {
    const f = luFactor([2, 1, 1, -1], 2);
    const x1 = luSolve(f, [5, 1]);
    const x2 = luSolve(f, [3, 0]);
    expect(x1[0]).toBeCloseTo(2, 12);
    expect(x1[1]).toBeCloseTo(1, 12);
    // 2x + y = 3 ; x - y = 0  ->  x = y = 1
    expect(x2[0]).toBeCloseTo(1, 12);
    expect(x2[1]).toBeCloseTo(1, 12);
  });

  it('writes into the output array when one is given', () => {
    const f = luFactor([2, 1, 1, -1], 2);
    const out = new Float64Array(2);
    const result = luSolve(f, [5, 1], out);
    expect(result).toBe(out);
    expect(out[0]).toBeCloseTo(2, 12);
  });

  it('does not modify the input matrix', () => {
    const a = new Float64Array([2, 1, 1, -1]);
    luFactor(a, 2);
    expect(Array.from(a)).toEqual([2, 1, 1, -1]);
  });

  it('rejects the same array as input and output', () => {
    const f = luFactor([2, 1, 1, -1], 2);
    const b = new Float64Array([5, 1]);
    expect(() => luSolve(f, b, b)).toThrow();
  });
});

describe('error handling', () => {
  it('detects an exactly singular matrix', () => {
    expect(() => luFactor([1, 2, 2, 4], 2)).toThrow(SingularMatrixError);
  });

  it('detects a singular matrix hidden by rounding errors', () => {
    expect(() => luFactor([0.1, 0.2, 0.3, 0.6], 2)).toThrow(SingularMatrixError);
  });

  it('detects a zero column (a floating node)', () => {
    expect(() => luFactor([1, 0, 0, 0], 2)).toThrow(SingularMatrixError);
  });

  it('rejects NaN entries', () => {
    expect(() => luFactor([1, Number.NaN, 0, 1], 2)).toThrow(SingularMatrixError);
  });

  it('reports the column where elimination failed', () => {
    try {
      luFactor([1, 0, 0, 0], 2);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(SingularMatrixError);
      expect((e as SingularMatrixError).column).toBe(1);
    }
  });

  it('validates sizes', () => {
    expect(() => luFactor([1, 2, 3], 2)).toThrow(RangeError);
    expect(() => luFactor([], 0)).toThrow(RangeError);
    const f = luFactor([1, 0, 0, 1], 2);
    expect(() => luSolve(f, [1, 2, 3])).toThrow(RangeError);
    expect(() => luSolve(f, [1, 2], new Float64Array(3))).toThrow(RangeError);
  });
});
