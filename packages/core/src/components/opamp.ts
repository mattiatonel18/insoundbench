import type { ComponentPlugin, RhsContext } from '../plugin';

/**
 * Rail-to-rail operational amplifier with a slew rate.
 *
 * The model has the structure of a real op-amp: an input stage that turns the differential input
 * `vd = V(inp) - V(inn)` into a current that saturates, an integrator that this current charges
 * (it gives the gain-bandwidth product), and an output stage limited by the supply rails. The
 * variable of the integrator is `x`, the open-loop output voltage before the rails, in volts:
 *
 *   dx/dt = slew * ( sigmoid(vd / vlin) - x / (gain * vlin) ),   |x| kept within kappa * h
 *   sigmoid(r) = r / sqrt(1 + r^2)
 *
 * with `vlin = slew / (2 pi gbw)` and `h = (vcc - vee) / 2`.
 *
 * - For small signals this is `x = gain * vd` through a single pole at `gbw / gain`: the gain and
 *   the gain-bandwidth product are the parameters.
 * - For a large input the right-hand side saturates and `x` moves at the slew rate `slew` (volts per
 *   second), whatever the overdrive. A comparator therefore switches in about `span / slew`, not in
 *   a time that grows with the gain.
 * - `x` is kept within `kappa * h` (a little beyond the rails) by a steep smooth limit, and the
 *   rate that pushes further out is dropped from the history, so the integrator does not wind up
 *   and the recovery from saturation takes a realistic time.
 *
 * The integration is trapezoidal. Without the limit the step is a closed formula (the equation is
 * linear in `x`); the limit is applied to its result, with exact derivatives for the circuit
 * solver.
 *
 * The output voltage is `target = vee + span * w`, `w = (1 + s(u)) / 2`, `u = x / h`,
 * `s(u) = u / (1 + u^8)^(1/8)` (linear near 0, a sharp knee, tends to +-1). The output is that
 * target behind the output resistance `rout`: the current `(target - Vout) / rout` flows into the
 * `out` pin. The `-Vout / rout` part is a plain conductance between `out` and `vee` (linear, so
 * the matrix always has a path at the output). The source part `span * w / rout` is nonlinear; it
 * is taken from `vcc` with weight `w` and from `vee` with weight `1 - w`, so the supply pins carry a
 * plausible current. Inputs draw no current. There is no offset, noise or quiescent current. The
 * model is the same for any supply voltage.
 */

/** Where the integrator is limited, in units of half the supply span. */
const KAPPA = 1.5;

/** Smallest input-stage range, in volts (so a huge GBW with a tiny slew rate stays solvable). */
const MIN_VLIN = 1e-6;

/** Smallest supply span used in the formulas, so an unpowered op-amp does not divide by zero. */
const MIN_SPAN = 1e-3;

/** Where `integrate` leaves its result (the model is single-threaded). */
const solved = { x: 0, dxDvd: 0, dxDh: 0 };

/**
 * One step of the integrator for the input `vd`. `dt` is `Infinity` for the DC solution
 * (`dx/dt = 0`). `x0` and `f0` are the state and its rate at the previous step. Fills `solved`
 * with `x` and its derivatives with respect to `vd` and to the half-span `h`.
 */
function integrate(
  dt: number,
  vd: number,
  h: number,
  x0: number,
  f0: number,
  gain: number,
  slew: number,
  vlin: number,
): void {
  const ratio = vd / vlin;
  const norm = Math.sqrt(1 + ratio * ratio);
  const t = ratio / norm; // the input stage: a sigmoid with slope 1 at 0 that tends to +-1
  const dT = 1 / (norm * norm * norm * vlin);
  const leak = 1 / (gain * vlin);
  let free: number; // the integrator without the limit
  let dFree: number; // its derivative with respect to vd
  if (!Number.isFinite(dt)) {
    free = t / leak;
    dFree = dT / leak;
  } else {
    const a = (dt / 2) * slew;
    const den = 1 + a * leak;
    free = (x0 + (dt / 2) * f0 + a * t) / den;
    dFree = (a * dT) / den;
  }
  // The limit: x = lim * s(free / lim), with s(u) = u / (1 + u^16)^(1/16).
  const lim = KAPPA * h;
  const xi = Math.min(1e4, Math.max(-1e4, free / lim));
  const xi2 = xi * xi;
  const xi4 = xi2 * xi2;
  const xi8 = xi4 * xi4;
  const base = 1 + xi8 * xi8;
  const root = Math.sqrt(Math.sqrt(Math.sqrt(Math.sqrt(base)))); // base^(1/16)
  const sig = xi / root;
  const slope = 1 / (base * root); // s'(xi)
  solved.x = lim * sig;
  solved.dxDvd = slope * dFree;
  solved.dxDh = KAPPA * (sig - xi * slope);
}

/**
 * Rate of change of the integrator at `x`, for the history of the next step. A rate that pushes
 * `x` further beyond the limit is dropped (no wind-up).
 */
function rate(x: number, vd: number, h: number, gain: number, slew: number, vlin: number): number {
  const ratio = vd / vlin;
  const f = slew * (ratio / Math.sqrt(1 + ratio * ratio) - x / (gain * vlin));
  return Math.abs(x) >= 0.98 * KAPPA * h && f * x > 0 ? 0 : f;
}

/** Half of the supply span, from the control voltage. */
const halfSpan = (span: number): number => Math.max(span, MIN_SPAN) / 2;

/** The input-stage range that gives the slew rate at this gain-bandwidth product. */
const inputRange = (slew: number, gbw: number): number =>
  Math.max(slew / (2 * Math.PI * gbw), MIN_VLIN);

/**
 * Largest change of the input voltage in one Newton step. A step that jumps deep into saturation
 * lands where the slope is nearly 0 and the iteration would crawl, so big steps of the input
 * voltage are cut (like `pnjlim` for diodes).
 */
const MAX_U_STEP = 1;

export const opamp: ComponentPlugin = {
  id: 'core/opamp',
  label: 'Op-amp',
  category: 'active',
  pins: [
    { id: 'inp', label: '+' },
    { id: 'inn', label: '-' },
    { id: 'out', label: 'OUT' },
    { id: 'vcc', label: 'V+' },
    { id: 'vee', label: 'V-' },
  ],
  params: [
    {
      id: 'gain',
      label: 'Open-loop gain',
      kind: 'ratio',
      default: 1e5,
      min: 10,
      max: 1e8,
    },
    {
      id: 'gbw',
      label: 'Gain-bandwidth product',
      kind: 'number',
      unit: 'Hz',
      default: 1e6,
      min: 1e3,
      max: 1e10,
    },
    {
      id: 'rout',
      label: 'Output resistance',
      kind: 'resistance',
      unit: 'Ω',
      default: 75,
      min: 1e-3,
      max: 1e6,
    },
    {
      id: 'slew',
      label: 'Slew rate',
      kind: 'number',
      unit: 'V/s',
      default: 5e5,
      min: 1e3,
      max: 1e12,
    },
  ],
  symbol: {
    width: 60,
    height: 60,
    pins: {
      inp: { x: 0, y: 20 },
      inn: { x: 0, y: 40 },
      out: { x: 60, y: 30 },
      vcc: { x: 30, y: 0 },
      vee: { x: 30, y: 60 },
    },
    svg:
      '<g fill="none" stroke="currentColor" stroke-width="2">' +
      '<path d="M0 20H10M0 40H10M50 30H60M30 0V18M30 60V42"/><path d="M10 6V54L50 30Z"/>' +
      '<path d="M14 20H20M17 17V23M14 40H20"/></g>',
  },
  model: {
    nonlinear: true,
    stateSize: 2, // [open-loop output x, its rate at the previous step]
    stampMatrix(ctx) {
      ctx.addConductance('out', 'vee', 1 / ctx.numberParam('rout'));
    },
    stampRhs() {
      // The source part is in the nonlinear part.
    },
    commit(ctx: RhsContext) {
      const vd = ctx.voltage('inp') - ctx.voltage('inn');
      const h = halfSpan(ctx.voltage('vcc') - ctx.voltage('vee'));
      const gain = ctx.numberParam('gain');
      const slew = ctx.numberParam('slew');
      const vlin = inputRange(slew, ctx.numberParam('gbw'));
      const state = ctx.state;
      integrate(ctx.dt, vd, h, state[0]!, state[1]!, gain, slew, vlin);
      state[0] = solved.x;
      state[1] = Number.isFinite(ctx.dt) ? rate(solved.x, vd, h, gain, slew, vlin) : 0;
    },
    ports: {
      limit(ctx, control, vNew, vOld) {
        if (control !== 0) return vNew;
        const h = halfSpan(ctx.voltage('vcc') - ctx.voltage('vee'));
        const vlin = inputRange(ctx.numberParam('slew'), ctx.numberParam('gbw'));
        // The allowed step grows with |vOld|, so a deeply saturated input is reached in a few steps.
        const knee = MAX_U_STEP * Math.max(h / ctx.numberParam('gain'), vlin);
        // Coming out of saturation and jumping to the other side would skip the knee, where the
        // solution often is: stop at the center of the knee and continue from there.
        if (vOld * vNew < 0 && Math.abs(vOld) > knee) return 0;
        const maxStep = knee + Math.abs(vOld);
        const step = vNew - vOld;
        if (step > maxStep) return vOld + maxStep;
        if (step < -maxStep) return vOld - maxStep;
        return vNew;
      },
      controls: [
        { plus: 'inp', minus: 'inn' },
        { plus: 'vcc', minus: 'vee' },
      ],
      outputs: [
        { from: 'vcc', to: 'out' },
        { from: 'vee', to: 'out' },
      ],
      evaluate(ctx, v, i, jac) {
        const gain = ctx.numberParam('gain');
        const slew = ctx.numberParam('slew');
        const vlin = inputRange(slew, ctx.numberParam('gbw'));
        const g = 1 / ctx.numberParam('rout');
        const span = Math.max(v[1]!, MIN_SPAN);
        const spanSlope = v[1]! > MIN_SPAN ? 1 : 0;
        const h = span / 2;

        integrate(ctx.dt, v[0]!, h, ctx.state[0]!, ctx.state[1]!, gain, slew, vlin);
        const u = solved.x / h;
        const u8 = u * u * u * u * u * u * u * u;
        const s8 = 1 + u8;
        const q = Math.sqrt(Math.sqrt(Math.sqrt(s8)));
        const sig = u / q;
        const dSig = 1 / (s8 * q); // s'(u)
        const w = 0.5 + 0.5 * sig;

        const src = span * w * g; // source current, split between the two supply pins
        // Derivatives of w and of the source current with respect to the two controls.
        const dwVd = (0.5 * dSig * solved.dxDvd) / h;
        const dwSpan = (0.5 * dSig * (0.5 * spanSlope * (solved.dxDh - u))) / h;
        const dSrcVd = span * dwVd * g;
        const dSrcSpan = (w * spanSlope + span * dwSpan) * g;

        // Output 0 (from vcc): src * w. Output 1 (from vee): src * (1 - w).
        i[0] = src * w;
        i[1] = src * (1 - w);
        jac[0] = dSrcVd * w + src * dwVd;
        jac[1] = dSrcSpan * w + src * dwSpan;
        jac[2] = dSrcVd * (1 - w) - src * dwVd;
        jac[3] = dSrcSpan * (1 - w) - src * dwSpan;
      },
    },
  },
};
