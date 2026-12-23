import type { ComponentPlugin, ModelContext } from '../plugin';

/** Thermal voltage kT/q at 27 °C, in volts. */
export const THERMAL_VOLTAGE = 0.025852;

/**
 * Typical junction parameters (saturation current `is` in amperes, emission coefficient `n`).
 * They are approximate and give a forward voltage at 1 mA of about 0.58 V (silicon switching
 * diode), 0.30 V (germanium point-contact diode) and 1.70 V (red LED). Use `custom` for others.
 */
export const DIODE_MODELS = {
  silicon: { is: 2.52e-9, n: 1.752 },
  germanium: { is: 1.3e-7, n: 1.3 },
  led: { is: 5e-18, n: 2 },
} as const;

/** Above this exponent the exponential is continued by its tangent, to avoid overflow. */
const X_MAX = 40;

function saturationCurrent(ctx: ModelContext): number {
  const model = ctx.param('model');
  return model === 'custom'
    ? ctx.numberParam('is')
    : DIODE_MODELS[model as keyof typeof DIODE_MODELS].is;
}

/** Slope voltage `n * Vt`: the voltage that multiplies the current by e. */
function slopeVoltage(ctx: ModelContext): number {
  const model = ctx.param('model');
  const n =
    model === 'custom' ? ctx.numberParam('n') : DIODE_MODELS[model as keyof typeof DIODE_MODELS].n;
  return n * THERMAL_VOLTAGE;
}

/**
 * Limits a Newton step of a junction voltage (the `pnjlim` rule of SPICE): above the critical
 * voltage, a big jump is replaced by a logarithmic one so the exponential does not explode.
 */
export function pnjlim(vNew: number, vOld: number, vt: number, vCrit: number): number {
  if (vNew > vCrit && Math.abs(vNew - vOld) > 2 * vt) {
    if (vOld > 0) {
      const arg = (vNew - vOld) / vt;
      return arg > 0 ? vOld + vt * (2 + Math.log(arg - 2)) : vOld - vt * (2 + Math.log(2 - arg));
    }
    return vt * Math.log(vNew / vt);
  }
  return vNew;
}

/** Shockley diode: `i = is * (exp(v / (n Vt)) - 1)`, from anode to cathode. */
export const diode: ComponentPlugin = {
  id: 'core/diode',
  label: 'Diode',
  category: 'semiconductor',
  pins: [
    { id: 'anode', label: 'A' },
    { id: 'cathode', label: 'K' },
  ],
  params: [
    {
      id: 'model',
      label: 'Type',
      kind: 'choice',
      choices: ['silicon', 'germanium', 'led', 'custom'],
      default: 'silicon',
    },
    {
      id: 'is',
      label: 'Saturation current (custom)',
      kind: 'number',
      unit: 'A',
      default: 2.52e-9,
      min: 1e-24,
      max: 1e-3,
    },
    {
      id: 'n',
      label: 'Emission coefficient (custom)',
      kind: 'ratio',
      default: 1.752,
      min: 0.5,
      max: 10,
    },
    {
      id: 'panel',
      label: 'Show on panel (LED only)',
      kind: 'boolean',
      default: true,
    },
  ],
  symbol: {
    width: 40,
    height: 30,
    pins: { anode: { x: 0, y: 15 }, cathode: { x: 40, y: 15 } },
    svg:
      '<g fill="none" stroke="currentColor" stroke-width="2">' +
      '<path d="M0 15H12M28 15H40M28 4V26"/><path d="M12 4V26L28 15Z"/></g>',
  },
  model: {
    nonlinear: true,
    stateSize: 0,
    stampMatrix() {
      // The whole diode is in the nonlinear part.
    },
    stampRhs() {
      // The whole diode is in the nonlinear part.
    },
    ports: {
      controls: [{ plus: 'anode', minus: 'cathode' }],
      outputs: [{ from: 'anode', to: 'cathode' }],
      damping: false,
      evaluate(ctx, v, i, jac) {
        const is = saturationCurrent(ctx);
        const vt = slopeVoltage(ctx);
        const x = v[0]! / vt;
        let e: number;
        let slope: number;
        if (x > X_MAX) {
          slope = Math.exp(X_MAX);
          e = slope * (1 + x - X_MAX);
        } else {
          e = Math.exp(x);
          slope = e;
        }
        i[0] = is * (e - 1);
        jac[0] = (is * slope) / vt;
      },
      limit(ctx, _control, vNew, vOld) {
        const is = saturationCurrent(ctx);
        const vt = slopeVoltage(ctx);
        const vCrit = vt * Math.log(vt / (Math.SQRT2 * is));
        return pnjlim(vNew, vOld, vt, vCrit);
      },
    },
  },
};
