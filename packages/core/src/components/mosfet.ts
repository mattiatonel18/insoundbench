import type { ComponentPlugin, ModelContext } from '../plugin';
import { channel } from './square-law';

/**
 * Typical parameters of a small-signal enhancement MOSFET of each polarity: threshold voltage `vto`
 * in volts (a positive magnitude for both polarities), transconductance parameter `kp` in A/V²
 * (SPICE `KP W / L` of the whole device: saturation current `kp / 2 (vgs - vto)^2`) and channel
 * length modulation `lambda` in 1/V. They are rounded values from the data sheets, so a real part
 * can differ a lot (the threshold alone varies by a volt or more). Use `custom` for others.
 */
export const MOSFET_MODELS = {
  '2n7000': { vto: 2.1, kp: 0.1, lambda: 0.01 },
  bs250: { vto: 2.0, kp: 0.15, lambda: 0.02 },
} as const;

type Field = 'vto' | 'kp' | 'lambda';

function value(ctx: ModelContext, field: Field): number {
  const model = ctx.param('model');
  return model === 'custom'
    ? ctx.numberParam(field)
    : MOSFET_MODELS[model as keyof typeof MOSFET_MODELS][field];
}

type Polarity = 'n' | 'p';

/**
 * Enhancement MOSFET with the bulk tied to the source (three pins), square-law model (SPICE level
 * 1): no gate current, no capacitances, no temperature and no body diode. The channel is symmetric:
 * with the drain below the source (N-channel) the two swap roles, so for a negative drain-source
 * voltage the part conducts when the gate is above the drain by more than the threshold, and not
 * through the body diode that a real part has.
 *
 * The control voltages are gate-source and drain-source, the output the drain current. For the
 * P-channel part both voltages and the current are turned round.
 */
function mosfet(polarity: Polarity): ComponentPlugin {
  const n = polarity === 'n';
  const tmp = new Float64Array(3);
  return {
    id: `core/${n ? 'nmos' : 'pmos'}`,
    label: n ? 'N-channel MOSFET' : 'P-channel MOSFET',
    category: 'semiconductor',
    pins: [
      { id: 'd', label: 'D' },
      { id: 'g', label: 'G' },
      { id: 's', label: 'S' },
    ],
    params: [
      {
        id: 'model',
        label: 'Type',
        kind: 'choice',
        choices: n ? ['2n7000', 'custom'] : ['bs250', 'custom'],
        default: n ? '2n7000' : 'bs250',
      },
      {
        id: 'vto',
        label: 'Threshold voltage (custom)',
        kind: 'number',
        unit: 'V',
        default: 2,
        min: 0.1,
        max: 10,
      },
      {
        id: 'kp',
        label: 'Transconductance parameter (custom)',
        kind: 'number',
        unit: 'A/V²',
        default: 0.1,
        min: 1e-6,
        max: 100,
      },
      {
        id: 'lambda',
        label: 'Channel length modulation (custom)',
        kind: 'number',
        unit: '1/V',
        default: 0.01,
        min: 0,
        max: 0.5,
      },
    ],
    symbol: {
      width: 40,
      height: 60,
      pins: { g: { x: 0, y: 30 }, d: { x: 40, y: 10 }, s: { x: 40, y: 50 } },
      svg:
        '<g fill="none" stroke="currentColor" stroke-width="2">' +
        '<path d="M0 30H10M10 16V44M18 14V22M18 28V32M18 38V46M18 18H34V10H40M18 42H34V50H40M18 30H34V50"/></g>' +
        (n
          ? '<path fill="currentColor" d="M18 30L26 26V34Z"/>'
          : '<path fill="currentColor" d="M34 30L26 26V34Z"/>'),
    },
    model: {
      nonlinear: true,
      stateSize: 0,
      stampMatrix() {
        // The whole transistor is in the nonlinear part.
      },
      stampRhs() {
        // The whole transistor is in the nonlinear part.
      },
      ports: {
        controls: n
          ? [
              { plus: 'g', minus: 's' },
              { plus: 'd', minus: 's' },
            ]
          : [
              { plus: 's', minus: 'g' },
              { plus: 's', minus: 'd' },
            ],
        outputs: [n ? { from: 'd', to: 's' } : { from: 's', to: 'd' }],
        damping: false,
        evaluate(ctx, v, i, jac) {
          const vto = Math.abs(value(ctx, 'vto')); // a magnitude for both polarities
          const beta = value(ctx, 'kp') / 2;
          const lambda = value(ctx, 'lambda');
          const vgs = v[0]!;
          const vds = v[1]!;
          if (vds >= 0) {
            channel(vgs, vds, vto, beta, lambda, tmp);
            i[0] = tmp[0]!;
            jac[0] = tmp[1]!;
            jac[1] = tmp[2]!;
          } else {
            // Drain and source swap: the current flows the other way, controlled by the gate-drain
            // voltage `vgs - vds` and by `-vds`.
            channel(vgs - vds, -vds, vto, beta, lambda, tmp);
            i[0] = -tmp[0]!;
            jac[0] = -tmp[1]!;
            jac[1] = tmp[1]! + tmp[2]!;
          }
        },
      },
    },
  };
}

export const nmos: ComponentPlugin = mosfet('n');
export const pmos: ComponentPlugin = mosfet('p');
