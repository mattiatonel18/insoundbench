import type { ComponentPlugin } from '../plugin';

/**
 * The audio coming into the circuit: an ideal voltage source between `plus` and `minus`, whose
 * value is the audio input (the engine sets `signal` at every sample, in volts). The scale between
 * a full-scale sample and volts is set by the engine.
 */
export const audioInput: ComponentPlugin = {
  id: 'core/audio-input',
  label: 'Audio input',
  category: 'source',
  pins: [
    { id: 'plus', label: '+' },
    { id: 'minus', label: '−' },
  ],
  params: [
    {
      id: 'signal',
      label: 'Signal',
      kind: 'voltage',
      unit: 'V',
      default: 0,
      live: true,
      hidden: true,
    },
  ],
  symbol: {
    width: 40,
    height: 60,
    pins: { plus: { x: 20, y: 0 }, minus: { x: 20, y: 60 } },
    svg:
      '<g fill="none" stroke="currentColor" stroke-width="2">' +
      '<path d="M20 0V12M20 48V60"/><rect x="6" y="12" width="28" height="36" rx="4"/></g>' +
      '<text x="20" y="34" text-anchor="middle" font-size="11" font-family="sans-serif" ' +
      'fill="currentColor">IN</text>',
  },
  model: {
    nonlinear: false,
    stateSize: 0,
    stampMatrix(ctx) {
      ctx.addVoltageSource('plus', 'minus');
    },
    stampRhs(ctx) {
      ctx.setVoltage(0, ctx.numberParam('signal'));
    },
  },
};

/**
 * Where the circuit is heard: a probe with one pin. The engine plays the voltage of the net it is
 * on (relative to ground). It does not load the circuit.
 */
export const audioOutput: ComponentPlugin = {
  id: 'core/audio-output',
  label: 'Audio output',
  category: 'port',
  pins: [{ id: 'signal', label: 'OUT' }],
  params: [],
  symbol: {
    width: 40,
    height: 20,
    pins: { signal: { x: 0, y: 10 } },
    svg:
      '<g fill="none" stroke="currentColor" stroke-width="2">' +
      '<path d="M0 10H8"/><rect x="8" y="0" width="32" height="20" rx="4"/></g>' +
      '<text x="24" y="14" text-anchor="middle" font-size="10" font-family="sans-serif" ' +
      'fill="currentColor">OUT</text>',
  },
  model: {
    nonlinear: false,
    stateSize: 0,
    stampMatrix() {
      // Reads a voltage only.
    },
    stampRhs() {
      // Nothing to add.
    },
  },
};
