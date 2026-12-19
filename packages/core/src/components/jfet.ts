import type { ComponentPlugin, ModelContext } from '../plugin';

/**
 * Typical parameters of two small-signal N-channel JFETs: threshold (pinch-off) voltage `vto` in
 * volts (negative), transconductance parameter `beta` in A/V² (`idss = beta * vto^2`) and channel
 * length modulation `lambda` in 1/V. They come from the middle of the data sheet ranges, so a real
 * part can differ a lot: JFETs vary 2:1 and more from part to part. Use `custom` for others.
 */
export const JFET_MODELS = {
  j201: { vto: -0.8, beta: 7.8e-4, lambda: 0.02 },
  '2n5457': { vto: -1.4, beta: 1.5e-3, lambda: 0.01 },
} as const;

type Field = 'vto' | 'beta' | 'lambda';

function value(ctx: ModelContext, field: Field): number {
  const model = ctx.param('model');
  return model === 'custom'
    ? ctx.numberParam(field)
    : JFET_MODELS[model as keyof typeof JFET_MODELS][field];
}

/**
 * Drain current and its slopes for the N-channel square law (Shichman-Hodges) with `vds >= 0`:
 * cut-off below `vto`, triode `beta vds (2 (vgs - vto) - vds) (1 + lambda vds)` and saturation
 * `beta (vgs - vto)^2 (1 + lambda vds)`.
 */
function channel(
  vgs: number,
  vds: number,
  vto: number,
  beta: number,
  lambda: number,
  out: Float64Array,
): void {
  const vov = vgs - vto;
  if (vov <= 0) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    return;
  }
  const clm = 1 + lambda * vds;
  if (vds < vov) {
    const core = vds * (2 * vov - vds);
    out[0] = beta * core * clm;
    out[1] = 2 * beta * vds * clm; // d/dvgs
    out[2] = beta * (2 * (vov - vds) * clm + core * lambda); // d/dvds
  } else {
    out[0] = beta * vov * vov * clm;
    out[1] = 2 * beta * vov * clm;
    out[2] = beta * vov * vov * lambda;
  }
}

type Polarity = 'n' | 'p';

/**
 * Junction field-effect transistor, square-law model without gate current (the gate junction is
 * assumed reverse biased, as it is in a pedal), capacitances or temperature. The device is
 * symmetric: with the drain below the source (N-channel) the two swap roles.
 *
 * The control voltages are gate-source and drain-source, the output the drain current. For the
 * P-channel part both voltages and the current are turned round.
 */
function jfet(polarity: Polarity): ComponentPlugin {
  const n = polarity === 'n';
  const tmp = new Float64Array(3);
  return {
    id: `core/${n ? 'njfet' : 'pjfet'}`,
    label: n ? 'N-channel JFET' : 'P-channel JFET',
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
        choices: ['j201', '2n5457', 'custom'],
        default: 'j201',
      },
      {
        id: 'vto',
        label: 'Threshold voltage (custom)',
        kind: 'number',
        unit: 'V',
        default: -1,
        min: -10,
        max: -0.1,
      },
      {
        id: 'beta',
        label: 'Beta (custom)',
        kind: 'number',
        unit: 'A/V²',
        default: 1e-3,
        min: 1e-6,
        max: 1,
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
        '<path d="M0 30H8M16 14V46M16 18H34V10H40M16 42H34V50H40"/></g>' +
        (n
          ? '<path fill="currentColor" d="M16 30L8 26V34Z"/>'
          : '<path fill="currentColor" d="M8 30L16 26V34Z"/>'),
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
        evaluate(ctx, v, i, jac) {
          // The threshold is given as a negative number for both polarities (the P-channel mirror).
          const vto = -Math.abs(value(ctx, 'vto'));
          const beta = value(ctx, 'beta');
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

export const njfet: ComponentPlugin = jfet('n');
export const pjfet: ComponentPlugin = jfet('p');
