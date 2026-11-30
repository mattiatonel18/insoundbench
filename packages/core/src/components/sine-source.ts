import type { ComponentPlugin } from '../plugin';

/**
 * Ideal sine voltage source: `offset + amplitude * sin(2 pi f t)` between `plus` and `minus`.
 * Mainly for tests and measurements; the audio input sources come in Phase 4.
 */
export const sineSource: ComponentPlugin = {
  id: 'core/sine-source',
  label: 'Sine source',
  category: 'source',
  pins: [
    { id: 'plus', label: '+' },
    { id: 'minus', label: '−' },
  ],
  params: [
    { id: 'amplitude', label: 'Amplitude', kind: 'voltage', unit: 'V', default: 1, live: true },
    {
      id: 'frequency',
      label: 'Frequency',
      kind: 'number',
      unit: 'Hz',
      default: 1000,
      min: 0,
      live: true,
    },
    { id: 'offset', label: 'Offset', kind: 'voltage', unit: 'V', default: 0, live: true },
  ],
  symbol: {
    width: 40,
    height: 60,
    pins: { plus: { x: 20, y: 0 }, minus: { x: 20, y: 60 } },
    svg:
      '<g fill="none" stroke="currentColor" stroke-width="2">' +
      '<path d="M20 0V16M20 44V60"/><circle cx="20" cy="30" r="14"/>' +
      '<path d="M12 30C15 22 18 22 20 30C22 38 25 38 28 30"/></g>',
  },
  model: {
    nonlinear: false,
    stateSize: 0,
    stampMatrix(ctx) {
      ctx.addVoltageSource('plus', 'minus');
    },
    stampRhs(ctx) {
      const phase = 2 * Math.PI * ctx.numberParam('frequency') * ctx.time;
      ctx.setVoltage(0, ctx.numberParam('offset') + ctx.numberParam('amplitude') * Math.sin(phase));
    },
  },
};
