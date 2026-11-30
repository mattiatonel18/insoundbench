import type { ComponentPlugin } from '../plugin';

export const resistor: ComponentPlugin = {
  id: 'core/resistor',
  label: 'Resistor',
  category: 'passive',
  pins: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  params: [
    {
      id: 'resistance',
      label: 'Resistance',
      kind: 'resistance',
      unit: 'Ω',
      default: 1000,
      min: 1e-3,
      max: 1e12,
      series: 'E24',
      live: true,
    },
  ],
  symbol: {
    width: 60,
    height: 20,
    pins: { a: { x: 0, y: 10 }, b: { x: 60, y: 10 } },
    svg:
      '<g fill="none" stroke="currentColor" stroke-width="2">' +
      '<path d="M0 10H15M45 10H60"/><rect x="15" y="4" width="30" height="12"/></g>',
  },
  model: {
    nonlinear: false,
    stateSize: 0,
    stampMatrix(ctx) {
      ctx.addConductance('a', 'b', 1 / ctx.numberParam('resistance'));
    },
    stampRhs() {
      // A resistor only has a constant conductance: nothing changes between samples.
    },
  },
};
