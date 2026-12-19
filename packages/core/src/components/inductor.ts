import type { ComponentPlugin } from '../plugin';

/** Conductance that stands for the short circuit of an inductor in DC analysis (1 µΩ). */
const DC_CONDUCTANCE = 1e6;

/**
 * Ideal inductor, trapezoidal integration (second order, no artificial damping).
 *
 * With `v = V(a) - V(b)` and the current `i` flowing from `a` to `b`, one step of the method is
 * `i = g * (v + vPrev) + iPrev` with `g = dt / (2 L)`. That is a conductance `g` in parallel with a
 * current source `g * vPrev + iPrev`. The state keeps `iPrev`. In DC analysis `dt` is infinite and
 * the inductor is a short circuit, written as a very large conductance.
 */
function conductance(dt: number, henries: number): number {
  return Number.isFinite(dt) ? dt / (2 * henries) : DC_CONDUCTANCE;
}

export const inductor: ComponentPlugin = {
  id: 'core/inductor',
  label: 'Inductor',
  category: 'passive',
  pins: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  params: [
    {
      id: 'inductance',
      label: 'Inductance',
      kind: 'inductance',
      unit: 'H',
      default: 0.1,
      min: 1e-9,
      max: 100,
      series: 'E12',
      live: true,
    },
  ],
  symbol: {
    width: 40,
    height: 30,
    pins: { a: { x: 0, y: 15 }, b: { x: 40, y: 15 } },
    svg:
      '<g fill="none" stroke="currentColor" stroke-width="2">' +
      '<path d="M0 15H6A5 5 0 0 1 16 15A5 5 0 0 1 26 15A5 5 0 0 1 36 15H40"/></g>',
  },
  model: {
    nonlinear: false,
    stateSize: 1,
    stampMatrix(ctx) {
      ctx.addConductance('a', 'b', conductance(ctx.dt, ctx.numberParam('inductance')));
    },
    stampRhs(ctx) {
      const g = conductance(ctx.dt, ctx.numberParam('inductance'));
      const vPrev = ctx.previousVoltage('a') - ctx.previousVoltage('b');
      ctx.addCurrent('a', 'b', g * vPrev + (ctx.state[0] ?? 0));
    },
    commit(ctx) {
      const g = conductance(ctx.dt, ctx.numberParam('inductance'));
      const v = ctx.voltage('a') - ctx.voltage('b');
      const vPrev = ctx.previousVoltage('a') - ctx.previousVoltage('b');
      ctx.state[0] = g * (v + vPrev) + (ctx.state[0] ?? 0);
    },
  },
};
