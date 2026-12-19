import type { ComponentPlugin, ModelContext } from '../plugin';
import { THERMAL_VOLTAGE, pnjlim } from './diode';

/**
 * Typical parameters of a silicon and a germanium transistor: saturation current `is` (A), forward
 * and reverse current gain `bf` and `br`. They are approximate (a general purpose small-signal
 * silicon transistor, and a germanium audio transistor of the AC128 kind, as in the first fuzz
 * pedals). Use `custom` for others. The presets have no Early effect (`vaf` 0 means none); set it
 * with `custom`.
 */
export const BJT_MODELS = {
  silicon: { is: 1e-14, bf: 200, br: 2, vaf: 0 },
  germanium: { is: 1e-7, bf: 80, br: 5, vaf: 0 },
} as const;

/** Above this exponent the exponential is continued by its tangent, to avoid overflow. */
const X_MAX = 40;

type Field = 'is' | 'bf' | 'br' | 'vaf';

function value(ctx: ModelContext, field: Field): number {
  const model = ctx.param('model');
  return model === 'custom'
    ? ctx.numberParam(field)
    : BJT_MODELS[model as keyof typeof BJT_MODELS][field];
}

const junction = (x: number): number =>
  x > X_MAX ? Math.exp(X_MAX) * (1 + x - X_MAX) : Math.exp(x);
const junctionSlope = (x: number): number => Math.exp(Math.min(x, X_MAX));

type Polarity = 'npn' | 'pnp';

/**
 * Bipolar transistor, Ebers-Moll model in its transport form, with the Early effect as an option
 * (no capacitances).
 *
 * Two junction voltages are the control voltages: base-emitter and base-collector for the NPN, with
 * the signs turned round for the PNP. With `If = is (exp(vbe / Vt) - 1)` and
 * `Ir = is (exp(vbc / Vt) - 1)`, the model is three currents: `If / bf` through the base-emitter
 * junction, `Ir / br` through the base-collector junction, and the transport current `If - Ir`
 * from collector to emitter. For the PNP all the currents flow the other way.
 *
 * Early effect: with `vaf` (V) above 0 the transport current is multiplied by `1 - vbc / vaf`, so
 * the collector current grows with the collector voltage in the active region (output resistance
 * about `(vaf + vce) / ic`). The factor is kept at 0.1 or more, so it never turns the current round.
 */
function transistor(polarity: Polarity): ComponentPlugin {
  const npn = polarity === 'npn';
  // The pin the current enters first: the base side of an NPN junction is `plus`, of a PNP `minus`.
  const [be, bc, ce] = npn
    ? [
        { from: 'b', to: 'e' },
        { from: 'b', to: 'c' },
        { from: 'c', to: 'e' },
      ]
    : [
        { from: 'e', to: 'b' },
        { from: 'c', to: 'b' },
        { from: 'e', to: 'c' },
      ];
  return {
    id: `core/${polarity}`,
    label: npn ? 'NPN transistor' : 'PNP transistor',
    category: 'semiconductor',
    pins: [
      { id: 'c', label: 'C' },
      { id: 'b', label: 'B' },
      { id: 'e', label: 'E' },
    ],
    params: [
      {
        id: 'model',
        label: 'Type',
        kind: 'choice',
        choices: ['silicon', 'germanium', 'custom'],
        default: 'silicon',
      },
      {
        id: 'is',
        label: 'Saturation current (custom)',
        kind: 'number',
        unit: 'A',
        default: 1e-14,
        min: 1e-24,
        max: 1e-3,
      },
      {
        id: 'bf',
        label: 'Forward gain (custom)',
        kind: 'number',
        default: 200,
        min: 1,
        max: 10000,
      },
      {
        id: 'br',
        label: 'Reverse gain (custom)',
        kind: 'number',
        default: 2,
        min: 0.01,
        max: 1000,
      },
      {
        id: 'vaf',
        label: 'Early voltage (custom, 0 = none)',
        kind: 'number',
        unit: 'V',
        default: 0,
        min: 0,
        max: 10000,
      },
    ],
    symbol: {
      width: 40,
      height: 60,
      pins: npn
        ? { b: { x: 0, y: 30 }, c: { x: 40, y: 10 }, e: { x: 40, y: 50 } }
        : { b: { x: 0, y: 30 }, e: { x: 40, y: 10 }, c: { x: 40, y: 50 } },
      svg:
        '<g fill="none" stroke="currentColor" stroke-width="2">' +
        '<path d="M0 30H16M16 14V46M16 22L32 10H40M16 38L32 50H40"/></g>' +
        (npn
          ? '<path fill="currentColor" d="M30 48.5L22.3 47.1L26.5 41.5Z"/>'
          : '<path fill="currentColor" d="M20 19L27.7 17.6L23.5 12Z"/>'),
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
        controls: npn
          ? [
              { plus: 'b', minus: 'e' },
              { plus: 'b', minus: 'c' },
            ]
          : [
              { plus: 'e', minus: 'b' },
              { plus: 'c', minus: 'b' },
            ],
        outputs: [be, bc, ce],
        damping: false,
        evaluate(ctx, v, i, jac) {
          const is = value(ctx, 'is');
          const bf = value(ctx, 'bf');
          const br = value(ctx, 'br');
          const vaf = value(ctx, 'vaf');
          const xf = v[0]! / THERMAL_VOLTAGE;
          const xr = v[1]! / THERMAL_VOLTAGE;
          const ifw = is * (junction(xf) - 1);
          const irv = is * (junction(xr) - 1);
          const gf = (is * junctionSlope(xf)) / THERMAL_VOLTAGE;
          const gr = (is * junctionSlope(xr)) / THERMAL_VOLTAGE;
          i[0] = ifw / bf;
          i[1] = irv / br;
          // Early factor and its slope with respect to the base-collector voltage.
          const raw = vaf > 0 ? 1 - v[1]! / vaf : 1;
          const early = Math.max(raw, 0.1);
          const dEarly = vaf > 0 && raw > 0.1 ? -1 / vaf : 0;
          i[2] = (ifw - irv) * early;
          // Row j, column c: derivative of output j with respect to control c.
          jac[0] = gf / bf;
          jac[1] = 0;
          jac[2] = 0;
          jac[3] = gr / br;
          jac[4] = gf * early;
          jac[5] = -gr * early + (ifw - irv) * dEarly;
        },
        limit(ctx, _control, vNew, vOld) {
          const is = value(ctx, 'is');
          const vCrit = THERMAL_VOLTAGE * Math.log(THERMAL_VOLTAGE / (Math.SQRT2 * is));
          return pnjlim(vNew, vOld, THERMAL_VOLTAGE, vCrit);
        },
      },
    },
  };
}

export const npn: ComponentPlugin = transistor('npn');
export const pnp: ComponentPlugin = transistor('pnp');
