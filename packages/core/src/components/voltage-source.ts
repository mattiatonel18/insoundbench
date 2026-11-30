import type { ComponentPlugin } from '../plugin';

/** Ideal DC voltage source. The `plus` pin is at `voltage` volts above the `minus` pin. */
export const voltageSource: ComponentPlugin = {
  id: 'core/voltage-source',
  label: 'Voltage source',
  category: 'source',
  pins: [
    { id: 'plus', label: '+' },
    { id: 'minus', label: '−' },
  ],
  params: [
    {
      id: 'voltage',
      label: 'Voltage',
      kind: 'voltage',
      unit: 'V',
      default: 9,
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
      '<path d="M20 20V26M17 23H23M17 38H23"/></g>',
  },
  model: {
    nonlinear: false,
    stateSize: 0,
    stampMatrix(ctx) {
      ctx.addVoltageSource('plus', 'minus');
    },
    stampRhs(ctx) {
      ctx.setVoltage(0, ctx.numberParam('voltage'));
    },
  },
};
