/**
 * Dense linear solver: LU factorization with partial pivoting.
 *
 * Matrices are stored row-major in flat arrays. Circuits in the MVP are small (tens of unknowns),
 * so a dense solver is enough. For a linear circuit the matrix is factorized once and every sample
 * only needs `luSolve`, which does not allocate memory when an output array is given (safe to use
 * inside an AudioWorklet).
 */

/** Default relative threshold below which a pivot is treated as zero (see `luFactor`). */
export const DEFAULT_PIVOT_TOLERANCE = 1e-13;

/** Thrown when the matrix has no usable pivot, for example a floating node or a short circuit. */
export class SingularMatrixError extends Error {
  /** Index of the column where elimination failed. */
  readonly column: number;

  constructor(column: number) {
    super(`Singular matrix: no usable pivot in column ${column}`);
    this.name = 'SingularMatrixError';
    this.column = column;
  }
}

export interface LuFactorization {
  readonly size: number;
  /** L (unit diagonal, below the diagonal) and U (on and above it), row-major, `size * size`. */
  readonly lu: Float64Array;
  /** Row permutation: row `i` of the permuted matrix is row `perm[i]` of the original. */
  readonly perm: Int32Array;
}

/**
 * Factorizes the `size` x `size` matrix `a` (row-major). The input is not modified.
 *
 * A pivot is rejected when `|pivot| <= pivotTolerance * (largest absolute value in its original
 * column)`, which also catches zero columns. Any NaN or infinite entry is rejected too. Throws
 * `SingularMatrixError` in these cases.
 */
export function luFactor(
  a: ArrayLike<number>,
  size: number,
  pivotTolerance: number = DEFAULT_PIVOT_TOLERANCE,
): LuFactorization {
  if (!Number.isInteger(size) || size < 1) {
    throw new RangeError(`Matrix size must be a positive integer, got ${size}`);
  }
  if (a.length !== size * size) {
    throw new RangeError(`Expected ${size * size} matrix entries, got ${a.length}`);
  }

  const n = size;
  const lu = Float64Array.from(a);
  const perm = new Int32Array(n);
  const colMax = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    perm[i] = i;
    for (let j = 0; j < n; j++) {
      const v = Math.abs(lu[i * n + j]!);
      if (!Number.isFinite(v)) throw new SingularMatrixError(j);
      if (v > colMax[j]!) colMax[j] = v;
    }
  }

  for (let k = 0; k < n; k++) {
    let p = k;
    let best = Math.abs(lu[k * n + k]!);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(lu[i * n + k]!);
      if (v > best) {
        best = v;
        p = i;
      }
    }

    if (!Number.isFinite(best) || !(best > pivotTolerance * colMax[k]!)) {
      throw new SingularMatrixError(k);
    }

    if (p !== k) {
      for (let j = 0; j < n; j++) {
        const tmp = lu[k * n + j]!;
        lu[k * n + j] = lu[p * n + j]!;
        lu[p * n + j] = tmp;
      }
      const tp = perm[k]!;
      perm[k] = perm[p]!;
      perm[p] = tp;
    }

    const pivot = lu[k * n + k]!;
    for (let i = k + 1; i < n; i++) {
      const f = lu[i * n + k]! / pivot;
      lu[i * n + k] = f;
      if (f !== 0) {
        for (let j = k + 1; j < n; j++) {
          lu[i * n + j] = lu[i * n + j]! - f * lu[k * n + j]!;
        }
      }
    }
  }

  return { size: n, lu, perm };
}

/**
 * Solves `A x = b` using a factorization from `luFactor`. Writes the result into `x` (allocated if
 * not given) and returns it. `x` must not be the same array as `b`.
 */
export function luSolve(
  f: LuFactorization,
  b: ArrayLike<number>,
  x: Float64Array = new Float64Array(f.size),
): Float64Array {
  const n = f.size;
  if (b.length !== n) {
    throw new RangeError(`Expected ${n} right-hand side entries, got ${b.length}`);
  }
  if (x.length !== n) {
    throw new RangeError(`Expected an output array of ${n} entries, got ${x.length}`);
  }
  if ((x as unknown) === (b as unknown)) {
    throw new Error('luSolve: output array must not be the same as the right-hand side');
  }

  const { lu, perm } = f;

  // Forward substitution: L y = P b
  for (let i = 0; i < n; i++) {
    let s = b[perm[i]!]!;
    for (let j = 0; j < i; j++) s -= lu[i * n + j]! * x[j]!;
    x[i] = s;
  }

  // Back substitution: U x = y
  for (let i = n - 1; i >= 0; i--) {
    let s = x[i]!;
    for (let j = i + 1; j < n; j++) s -= lu[i * n + j]! * x[j]!;
    x[i] = s / lu[i * n + i]!;
  }

  return x;
}

/** Convenience: factorizes `a` and solves `A x = b` in one call. */
export function solveLinear(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  size: number,
  pivotTolerance?: number,
): Float64Array {
  return luSolve(luFactor(a, size, pivotTolerance), b);
}

/**
 * Solves `A x = b` for a small dense system, in place and without allocating memory: `a` and `b`
 * are overwritten and the solution is left in `b`. Gaussian elimination with partial pivoting.
 * Returns false (and leaves the contents undefined) if the matrix is singular or has non-finite
 * entries. Meant for the small systems of the Newton iterations.
 */
export function solveInPlace(a: Float64Array, b: Float64Array, n: number): boolean {
  let scale = 0;
  for (let k = 0; k < n * n; k++) {
    const v = Math.abs(a[k]!);
    if (!(v <= Number.MAX_VALUE)) return false;
    if (v > scale) scale = v;
  }

  for (let k = 0; k < n; k++) {
    let p = k;
    let best = Math.abs(a[k * n + k]!);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(a[i * n + k]!);
      if (v > best) {
        best = v;
        p = i;
      }
    }
    if (!(best > DEFAULT_PIVOT_TOLERANCE * scale)) return false;

    if (p !== k) {
      for (let j = k; j < n; j++) {
        const t = a[k * n + j]!;
        a[k * n + j] = a[p * n + j]!;
        a[p * n + j] = t;
      }
      const tb = b[k]!;
      b[k] = b[p]!;
      b[p] = tb;
    }

    const pivot = a[k * n + k]!;
    for (let i = k + 1; i < n; i++) {
      const f = a[i * n + k]! / pivot;
      if (f !== 0) {
        for (let j = k + 1; j < n; j++) a[i * n + j] = a[i * n + j]! - f * a[k * n + j]!;
        b[i] = b[i]! - f * b[k]!;
      }
    }
  }

  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]!;
    for (let j = i + 1; j < n; j++) s -= a[i * n + j]! * b[j]!;
    b[i] = s / a[i * n + i]!;
  }
  return true;
}
