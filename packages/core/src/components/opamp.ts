import type { ComponentPlugin, NonlinearContext, RhsContext } from '../plugin';

/**
 * Rail-to-rail operational amplifier with a dominant pole and soft saturation.
 *
 * The differential input `vd = V(inp) - V(inn)` goes through a single-pole low-pass (open-loop DC
 * gain `gain`, gain-bandwidth product `gbw`, so the pole is at `gbw / gain`). The result sets a
 * target output voltage inside the supply rails:
 *
 *   target = vee + span * w,   w = (1 + s(u)) / 2,   u = 2 * gain * vf / span,   span = vcc - vee
 *   s(u) = u / (1 + u^4)^(1/4)       (linear near 0, tends to +-1; a fairly sharp knee)
 *
 * The output is that target behind the output resistance `rout`: the current `(target - Vout) / rout`
 * flows into the `out` pin. The `-Vout / rout` part is a plain conductance between `out` and `vee`
 * (linear, so the matrix always has a path at the output). The source part `span * w / rout` is
 * nonlinear; it is taken from `vcc` with weight `w` and from `vee` with weight `1 - w`, so the
 * supply pins carry a plausible current. Inputs draw no current. There is no slew-rate limit,
 * offset or quiescent current. The model is the same for any supply voltage.
 */

/** Weights of the pole filter for one step: `vf = alpha * vd + beta` (trapezoidal integration). */
function poleAlpha(dt: number, gain: number, gbw: number): number {
  if (!Number.isFinite(dt)) return 1;
  const k = (dt * Math.PI * gbw) / gain; // dt * wp / 2, with wp = 2 pi gbw / gain
  return k / (1 + k);
}

function poleBeta(ctx: NonlinearContext, gain: number, gbw: number): number {
  if (!Number.isFinite(ctx.dt)) return 0;
  const k = (ctx.dt * Math.PI * gbw) / gain;
  return ((1 - k) * ctx.state[0]! + k * ctx.state[1]!) / (1 + k);
}

/**
 * Largest change of the knee variable `u` in one Newton step. A step that jumps deep into
 * saturation lands where the slope is nearly 0 and the iteration would crawl, so big steps of the
 * input voltage are cut (like `pnjlim` for diodes).
 */
const MAX_U_STEP = 1;

/** Smallest supply span used in the formulas, so an unpowered op-amp does not divide by zero. */
const MIN_SPAN = 1e-3;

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
    stateSize: 2, // [filtered input, input at the previous step]
    stampMatrix(ctx) {
      ctx.addConductance('out', 'vee', 1 / ctx.numberParam('rout'));
    },
    stampRhs() {
      // The source part is in the nonlinear part.
    },
    commit(ctx: RhsContext) {
      const vd = ctx.voltage('inp') - ctx.voltage('inn');
      const gain = ctx.numberParam('gain');
      const gbw = ctx.numberParam('gbw');
      const dt = ctx.dt;
      const state = ctx.state;
      if (!Number.isFinite(dt)) {
        state[0] = vd;
      } else {
        const k = (dt * Math.PI * gbw) / gain;
        state[0] = ((1 - k) * state[0]! + k * (vd + state[1]!)) / (1 + k);
      }
      state[1] = vd;
    },
    ports: {
      limit(ctx, control, vNew, vOld) {
        if (control !== 0) return vNew;
        const span = Math.max(ctx.voltage('vcc') - ctx.voltage('vee'), MIN_SPAN);
        const gain = ctx.numberParam('gain');
        const alpha = poleAlpha(ctx.dt, gain, ctx.numberParam('gbw'));
        // The allowed step grows with |vOld|, so a deeply saturated input is reached in a few steps.
        const knee = (MAX_U_STEP * span) / (2 * gain * alpha);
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
        const gbw = ctx.numberParam('gbw');
        const g = 1 / ctx.numberParam('rout');
        const alpha = poleAlpha(ctx.dt, gain, gbw);
        const vf = alpha * v[0]! + poleBeta(ctx, gain, gbw);
        const span = Math.max(v[1]!, MIN_SPAN);
        const spanSlope = v[1]! > MIN_SPAN ? 1 : 0;

        const u = (2 * gain * vf) / span;
        const s4 = 1 + u * u * u * u;
        const q = Math.sqrt(Math.sqrt(s4));
        const sig = u / q;
        const dSig = 1 / (s4 * q); // s'(u)
        const w = 0.5 + 0.5 * sig;

        const src = span * w * g; // source current, split between the two supply pins
        // Derivatives of w and of the source current with respect to the two controls.
        const dwVd = (alpha * gain * dSig) / span; // 0.5 * s' * du/dvd
        const dwSpan = (-0.5 * u * dSig * spanSlope) / span; // 0.5 * s' * du/dspan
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
