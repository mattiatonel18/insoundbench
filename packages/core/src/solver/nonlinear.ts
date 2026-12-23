/**
 * Nonlinear part of the circuit, solved apart from the linear network.
 *
 * The full system is `A x = z + B i`, where `z` is the linear right-hand side, `i` the currents of
 * the nonlinear devices and `B` says where they are injected. The control voltages of the devices
 * are `v = C x`. With `A` factorized once:
 *
 *   x = xLin + Z i      with  Z = A^-1 B  and  xLin = A^-1 z
 *   v = vLin + K i      with  K = C Z     and  vLin = C xLin
 *
 * so the unknowns of the nonlinear problem are only the control voltages `v`, and the currents are
 * `i = f(v)`. Newton-Raphson solves `v - vLin - K f(v) = 0`: a system as large as the number of
 * control voltages, however large the circuit is. `Z` and `K` are computed when the matrix is
 * factorized; each sample only needs a solve with `A` plus the Newton iterations.
 */
import type { NonlinearContext, NonlinearPorts } from '../plugin';
import { luSolve, solveInPlace } from './matrix';
import type { LuFactorization } from './matrix';

export interface NewtonOptions {
  /** Maximum number of iterations per solve. */
  maxIterations: number;
  /** A step is small enough when it is below `vAbsTol + vRelTol * |v|` (volts). */
  vAbsTol: number;
  vRelTol: number;
}

/** How many times in a row a rejected Newton step can be halved. */
const MAX_BACKTRACKS = 8;

export const DEFAULT_NEWTON: NewtonOptions = {
  maxIterations: 50,
  vAbsTol: 1e-9,
  vRelTol: 1e-9,
};

/** A component with a nonlinear part, with its pins already mapped to nodes (-1 is ground). */
export interface NonlinearDevice {
  readonly id: string;
  readonly ports: NonlinearPorts;
  readonly ctx: NonlinearContext;
  readonly controlPlus: readonly number[];
  readonly controlMinus: readonly number[];
  readonly outputFrom: readonly number[];
  readonly outputTo: readonly number[];
}

interface Slot {
  readonly device: NonlinearDevice;
  readonly ctrlBase: number;
  readonly outBase: number;
  readonly nc: number;
  readonly no: number;
  readonly v: Float64Array;
  readonly i: Float64Array;
  readonly jac: Float64Array;
}

function nodeVoltage(x: Float64Array, node: number): number {
  return node < 0 ? 0 : x[node]!;
}

export class NonlinearNetwork {
  /** Number of control voltages (unknowns of the Newton iteration). */
  readonly controlCount: number;
  /** Number of nonlinear currents. */
  readonly outputCount: number;
  /** Newton iterations of the last solve. */
  iterations = 0;
  /** False if the last solve did not converge. */
  converged = true;

  private readonly options: NewtonOptions;
  private readonly size: number;
  private readonly slots: Slot[] = [];
  private readonly ctrlSlot: Int32Array;
  private readonly ctrlLocal: Int32Array;
  /** The outputs of the device of each control: `[outStart, outEnd)`. Only those depend on it. */
  private readonly outStart: Int32Array;
  private readonly outEnd: Int32Array;
  /** 1 for the controls of devices that take part in the damping of the Newton steps. */
  private readonly damped: Uint8Array;
  private readonly plus: Int32Array;
  private readonly minus: Int32Array;
  private readonly from: Int32Array;
  private readonly to: Int32Array;
  /** Z = A^-1 B, `size` x outputCount, row-major. */
  private readonly zMat: Float64Array;
  /** K = C Z, controlCount x outputCount, row-major. */
  private readonly kMat: Float64Array;
  private readonly v: Float64Array;
  private readonly vLin: Float64Array;
  private readonly f: Float64Array;
  private readonly delta: Float64Array;
  /** Control voltages at the last accepted iteration, to step back from a bad Newton step. */
  private readonly vAccepted: Float64Array;
  private readonly i: Float64Array;
  /** Derivatives of all currents with respect to all control voltages, outputCount x controlCount. */
  private readonly jBig: Float64Array;
  /** Jacobian of the Newton system, controlCount x controlCount. */
  private readonly jac: Float64Array;
  private readonly rhsTmp: Float64Array;
  private readonly solTmp: Float64Array;

  constructor(devices: readonly NonlinearDevice[], size: number, options: NewtonOptions) {
    this.options = options;
    this.size = size;

    let nCtrl = 0;
    let nOut = 0;
    for (const device of devices) {
      const nc = device.ports.controls.length;
      const no = device.ports.outputs.length;
      if (
        device.controlPlus.length !== nc ||
        device.controlMinus.length !== nc ||
        device.outputFrom.length !== no ||
        device.outputTo.length !== no
      ) {
        throw new Error(`Component ${device.id}: ports do not match the node lists`);
      }
      this.slots.push({
        device,
        ctrlBase: nCtrl,
        outBase: nOut,
        nc,
        no,
        v: new Float64Array(nc),
        i: new Float64Array(no),
        jac: new Float64Array(no * nc),
      });
      nCtrl += nc;
      nOut += no;
    }
    this.controlCount = nCtrl;
    this.outputCount = nOut;

    this.ctrlSlot = new Int32Array(nCtrl);
    this.ctrlLocal = new Int32Array(nCtrl);
    this.outStart = new Int32Array(nCtrl);
    this.outEnd = new Int32Array(nCtrl);
    this.damped = new Uint8Array(nCtrl);
    this.plus = new Int32Array(nCtrl);
    this.minus = new Int32Array(nCtrl);
    this.from = new Int32Array(nOut);
    this.to = new Int32Array(nOut);
    this.slots.forEach((slot, s) => {
      for (let c = 0; c < slot.nc; c++) {
        this.ctrlSlot[slot.ctrlBase + c] = s;
        this.ctrlLocal[slot.ctrlBase + c] = c;
        this.outStart[slot.ctrlBase + c] = slot.outBase;
        this.outEnd[slot.ctrlBase + c] = slot.outBase + slot.no;
        this.damped[slot.ctrlBase + c] = slot.device.ports.damping === false ? 0 : 1;
        this.plus[slot.ctrlBase + c] = slot.device.controlPlus[c]!;
        this.minus[slot.ctrlBase + c] = slot.device.controlMinus[c]!;
      }
      for (let j = 0; j < slot.no; j++) {
        this.from[slot.outBase + j] = slot.device.outputFrom[j]!;
        this.to[slot.outBase + j] = slot.device.outputTo[j]!;
      }
    });

    this.zMat = new Float64Array(size * nOut);
    this.kMat = new Float64Array(nCtrl * nOut);
    this.v = new Float64Array(nCtrl);
    this.vLin = new Float64Array(nCtrl);
    this.f = new Float64Array(nCtrl);
    this.delta = new Float64Array(nCtrl);
    this.vAccepted = new Float64Array(nCtrl);
    this.i = new Float64Array(nOut);
    this.jBig = new Float64Array(nOut * nCtrl);
    this.jac = new Float64Array(nCtrl * nCtrl);
    this.rhsTmp = new Float64Array(size);
    this.solTmp = new Float64Array(size);
  }

  /** Computes Z and K for a new factorization of the linear matrix. Allocates nothing large. */
  prepare(factor: LuFactorization): void {
    const nOut = this.outputCount;
    for (let q = 0; q < nOut; q++) {
      this.rhsTmp.fill(0);
      const from = this.from[q]!;
      const to = this.to[q]!;
      // A current leaving `from` and entering `to` through the device (same as `addCurrent`).
      if (from >= 0) this.rhsTmp[from] = this.rhsTmp[from]! - 1;
      if (to >= 0) this.rhsTmp[to] = this.rhsTmp[to]! + 1;
      luSolve(factor, this.rhsTmp, this.solTmp);
      for (let r = 0; r < this.size; r++) this.zMat[r * nOut + q] = this.solTmp[r]!;
    }
    for (let p = 0; p < this.controlCount; p++) {
      const plus = this.plus[p]!;
      const minus = this.minus[p]!;
      for (let q = 0; q < nOut; q++) {
        const a = plus >= 0 ? this.zMat[plus * nOut + q]! : 0;
        const b = minus >= 0 ? this.zMat[minus * nOut + q]! : 0;
        this.kMat[p * nOut + q] = a - b;
      }
    }
  }

  /** Copies the control voltages (the starting point of the next solve) into `target`. */
  saveControls(target: Float64Array): void {
    target.set(this.v);
  }

  /** Puts back control voltages saved by `saveControls`. */
  restoreControls(source: Float64Array): void {
    this.v.set(source);
  }

  /** A copy of what `prepare` computed, to use again with `loadPrepared`. */
  preparedCopy(): { z: Float64Array; k: Float64Array } {
    return { z: this.zMat.slice(), k: this.kMat.slice() };
  }

  /** Puts back what `preparedCopy` saved (for the factorization it was made with). */
  loadPrepared(prepared: { z: Float64Array; k: Float64Array }): void {
    this.zMat.set(prepared.z);
    this.kMat.set(prepared.k);
  }

  /** Forgets the previous solution: the next solve starts from 0 V on every control voltage. */
  reset(): void {
    this.v.fill(0);
    this.iterations = 0;
    this.converged = true;
  }

  /**
   * Turns `x`, the solution of the linear network alone, into the full solution. Starts from the
   * control voltages of the previous solve. Returns false if the iterations did not converge (the
   * best estimate is used anyway). `iterationLimit` lowers the maximum number of iterations for
   * this call (a step that can be divided gives up sooner). Does not allocate memory.
   */
  solve(x: Float64Array, iterationLimit = Infinity): boolean {
    const P = this.controlCount;
    const Q = this.outputCount;
    if (P === 0) {
      this.converged = true;
      return true;
    }
    const { vAbsTol, vRelTol } = this.options;
    const maxIterations = Math.min(this.options.maxIterations, iterationLimit);

    for (let p = 0; p < P; p++) {
      this.vLin[p] = nodeVoltage(x, this.plus[p]!) - nodeVoltage(x, this.minus[p]!);
    }

    let converged = false;
    let iterations = 0;
    let lastNorm = Infinity;
    let backtracks = 0;
    while (iterations < maxIterations) {
      iterations++;
      this.evaluate();

      let norm = 0;
      for (let p = 0; p < P; p++) {
        let s = 0;
        for (let q = 0; q < Q; q++) s += this.kMat[p * Q + q]! * this.i[q]!;
        this.f[p] = this.v[p]! - this.vLin[p]! - s;
        const a = Math.abs(this.f[p]!);
        if (this.damped[p] === 1 && (a > norm || Number.isNaN(a))) norm = a;
      }

      // Damping: if the last step made the residual bigger (typical of a steep curve that was
      // overshot, such as an op-amp leaving saturation), go back and take half of that step.
      if (norm > lastNorm && backtracks < MAX_BACKTRACKS) {
        backtracks++;
        for (let p = 0; p < P; p++) {
          if (this.damped[p] === 0) continue; // a junction keeps its full step
          const base = this.vAccepted[p]!;
          this.v[p] = base + 0.5 * (this.v[p]! - base);
        }
        continue;
      }
      lastNorm = norm;
      backtracks = 0;
      for (let p = 0; p < P; p++) this.vAccepted[p] = this.v[p]!;

      for (let p = 0; p < P; p++) {
        for (let c = 0; c < P; c++) {
          // The current of a device depends only on its own controls: the other terms are zero.
          let kj = 0;
          const end = this.outEnd[c]!;
          for (let q = this.outStart[c]!; q < end; q++) {
            kj += this.kMat[p * Q + q]! * this.jBig[q * P + c]!;
          }
          this.jac[p * P + c] = (p === c ? 1 : 0) - kj;
        }
        this.delta[p] = -this.f[p]!;
      }
      if (!solveInPlace(this.jac, this.delta, P)) break;

      let done = true;
      for (let p = 0; p < P; p++) {
        const old = this.v[p]!;
        const candidate = old + this.delta[p]!;
        const slot = this.slots[this.ctrlSlot[p]!]!;
        const limit = slot.device.ports.limit;
        const next = limit
          ? limit.call(slot.device.ports, slot.device.ctx, this.ctrlLocal[p]!, candidate, old)
          : candidate;
        if (next !== candidate) done = false;
        if (!(Math.abs(this.delta[p]!) <= vAbsTol + vRelTol * Math.abs(next))) done = false;
        if (Number.isFinite(next)) {
          this.v[p] = next;
        } else {
          this.v[p] = 0;
          done = false;
        }
      }
      if (done) {
        converged = true;
        break;
      }
    }

    this.evaluate();
    for (let r = 0; r < this.size; r++) {
      let s = 0;
      for (let q = 0; q < Q; q++) s += this.zMat[r * Q + q]! * this.i[q]!;
      x[r] = x[r]! + s;
    }
    this.iterations = iterations;
    this.converged = converged;
    return converged;
  }

  /** Evaluates all devices at the current control voltages into `i` and `jBig`. */
  private evaluate(): void {
    const P = this.controlCount;
    this.jBig.fill(0);
    for (let s = 0; s < this.slots.length; s++) {
      const slot = this.slots[s]!;
      for (let c = 0; c < slot.nc; c++) slot.v[c] = this.v[slot.ctrlBase + c]!;
      slot.device.ports.evaluate(slot.device.ctx, slot.v, slot.i, slot.jac);
      for (let j = 0; j < slot.no; j++) {
        this.i[slot.outBase + j] = slot.i[j]!;
        for (let c = 0; c < slot.nc; c++) {
          this.jBig[(slot.outBase + j) * P + slot.ctrlBase + c] = slot.jac[j * slot.nc + c]!;
        }
      }
    }
  }
}
