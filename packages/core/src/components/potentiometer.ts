import type { ComponentPlugin } from '../plugin';

/** Smallest resistance of one side, in ohms: the wiper never makes a perfect short. */
const MIN_SIDE = 1e-3;

/** Share of the track between pin `a` and the wiper, for a knob position from 0 to 1. */
export function wiperFraction(taper: string, position: number): number {
  // Log tapers follow an exponential curve: about 18 % of the track at mid-travel.
  const log = (p: number): number => (Math.pow(20, p) - 1) / 19;
  if (taper === 'log') return log(position);
  if (taper === 'revlog') return 1 - log(1 - position);
  return position;
}

/**
 * Potentiometer: a track of `resistance` between `a` and `b`, with a wiper `w`. At `position` 0 the
 * wiper is at `a`, at 1 it is at `b`. The track is split in two resistors, so turning the knob only
 * changes the matrix: the circuit is not recompiled.
 */
export const potentiometer: ComponentPlugin = {
  id: 'core/potentiometer',
  label: 'Potentiometer',
  category: 'control',
  pins: [
    { id: 'a', label: 'A' },
    { id: 'w', label: 'W' },
    { id: 'b', label: 'B' },
  ],
  params: [
    {
      id: 'resistance',
      label: 'Resistance',
      kind: 'resistance',
      unit: 'Ω',
      default: 10000,
      min: 1,
      max: 1e8,
      series: 'E12',
      live: true,
    },
    {
      id: 'position',
      label: 'Position',
      kind: 'ratio',
      default: 0.5,
      min: 0,
      max: 1,
      live: true,
    },
    {
      id: 'taper',
      label: 'Taper',
      kind: 'choice',
      choices: ['linear', 'log', 'revlog'],
      default: 'linear',
    },
  ],
  symbol: {
    width: 60,
    height: 40,
    pins: { a: { x: 0, y: 30 }, w: { x: 30, y: 0 }, b: { x: 60, y: 30 } },
    svg:
      '<g fill="none" stroke="currentColor" stroke-width="2">' +
      '<path d="M0 30H15M45 30H60"/><rect x="15" y="24" width="30" height="12"/>' +
      '<path d="M30 0V24M24 18L30 24L36 18"/></g>',
    // The wiper arrow moves along the track with the knob: pin `a` side at 0, pin `b` side at 1.
    dynamic(param) {
      const f = wiperFraction(String(param('taper')), Number(param('position')));
      const x = Math.round((15 + 30 * Math.min(1, Math.max(0, f))) * 100) / 100;
      return (
        '<g fill="none" stroke="currentColor" stroke-width="2">' +
        '<path d="M0 30H15M45 30H60"/><rect x="15" y="24" width="30" height="12"/>' +
        `<path d="M30 0V8H${x}V24M${x - 6} 18L${x} 24L${x + 6} 18"/></g>`
      );
    },
  },
  model: {
    nonlinear: false,
    stateSize: 0,
    stampMatrix(ctx) {
      const total = ctx.numberParam('resistance');
      const f = wiperFraction(String(ctx.param('taper')), ctx.numberParam('position'));
      const ra = Math.max(f * total, MIN_SIDE);
      const rb = Math.max((1 - f) * total, MIN_SIDE);
      ctx.addConductance('a', 'w', 1 / ra);
      ctx.addConductance('w', 'b', 1 / rb);
    },
    stampRhs() {
      // Only constant conductances: nothing changes between samples.
    },
  },
};
