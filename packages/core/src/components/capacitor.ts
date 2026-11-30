import type { ComponentPlugin } from '../plugin';

/**
 * Ideal capacitor, trapezoidal integration (second order, no artificial damping).
 *
 * With `v = V(a) - V(b)` and the current `i` flowing from `a` to `b`, one step of the method is
 * `i = G * (v - vPrev) - iPrev` with `G = 2 C / dt`. That is a conductance `G` in parallel with a
 * current source `-(G * vPrev + iPrev)`. The state keeps `iPrev`. In DC analysis `dt` is infinite,
 * so `G` is 0 and the capacitor is an open circuit.
 */
export const capacitor: ComponentPlugin = {
  id: 'core/capacitor',
  label: 'Capacitor',
  category: 'passive',
  pins: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  params: [
    {
      id: 'capacitance',
      label: 'Capacitance',
      kind: 'capacitance',
      unit: 'F',
      default: 1e-7,
      min: 1e-15,
      max: 1,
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
      '<path d="M0 15H17M23 15H40M17 3V27M23 3V27"/></g>',
  },
  model: {
    nonlinear: false,
    stateSize: 1,
    stampMatrix(ctx) {
      ctx.addConductance('a', 'b', (2 * ctx.numberParam('capacitance')) / ctx.dt);
    },
    stampRhs(ctx) {
      const g = (2 * ctx.numberParam('capacitance')) / ctx.dt;
      const vPrev = ctx.previousVoltage('a') - ctx.previousVoltage('b');
      const iPrev = ctx.state[0] ?? 0;
      // The history source pushes `g * vPrev + iPrev` from b to a through the device.
      ctx.addCurrent('b', 'a', g * vPrev + iPrev);
    },
    commit(ctx) {
      const g = (2 * ctx.numberParam('capacitance')) / ctx.dt;
      const v = ctx.voltage('a') - ctx.voltage('b');
      const vPrev = ctx.previousVoltage('a') - ctx.previousVoltage('b');
      ctx.state[0] = g * (v - vPrev) - (ctx.state[0] ?? 0);
    },
  },
};
