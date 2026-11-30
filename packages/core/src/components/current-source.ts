import type { ComponentPlugin } from '../plugin';

/** Ideal DC current source. The current flows through the source from `plus` to `minus`. */
export const currentSource: ComponentPlugin = {
  id: 'core/current-source',
  label: 'Current source',
  category: 'source',
  pins: [
    { id: 'plus', label: '+' },
    { id: 'minus', label: '−' },
  ],
  params: [
    {
      id: 'current',
      label: 'Current',
      kind: 'number',
      unit: 'A',
      default: 0.001,
      live: true,
    },
  ],
  symbol: {
    width: 40,
    height: 60,
    pins: { plus: { x: 20, y: 0 }, minus: { x: 20, y: 60 } },
    svg:
      '<g fill="none" stroke="currentColor" stroke-width="2">' +
      '<path d="M20 0V16M20 44V60"/><circle cx="20" cy="30" r="14"/>' +
      '<path d="M20 22V38M16 34L20 38L24 34"/></g>',
  },
  model: {
    nonlinear: false,
    stateSize: 0,
    stampMatrix() {
      // The source only adds a current on the right-hand side.
    },
    stampRhs(ctx) {
      ctx.addCurrent('plus', 'minus', ctx.numberParam('current'));
    },
  },
};
