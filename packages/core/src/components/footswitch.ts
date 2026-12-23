import type { ComponentPlugin } from '../plugin';
import { CONTACT_OFF, CONTACT_ON } from './switch';

/**
 * Footswitch with true bypass, the block a pedal circuit uses to be switched on and off: a 3PDT
 * latching switch with its three poles wired the usual way.
 *
 * - Engaged: the signal goes `in` -> `send` (to the circuit of the pedal) and `ret` (from it) ->
 *   `out`; `in` and `out` are not connected to each other.
 * - Bypassed: `in` is connected straight to `out`, and `send` and `ret` are left open.
 * - The third pole, `lamp_a` and `lamp_b`, is closed while the pedal is engaged: it switches the
 *   supply of an indicator LED.
 *
 * Contacts are those of `core/switch`: a closed one is `CONTACT_ON`, an open one nothing at all.
 * `engaged` can change while the circuit runs.
 */
function routing(engaged: boolean): string {
  // A plain box with the name of every pin written next to it, and the state in the middle.
  const text = (x: number, y: number, label: string, anchor = 'start') =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}">${label}</text>`;
  return (
    '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">' +
    '<rect x="12" y="-2" width="56" height="64" rx="5" stroke-width="1.5"/>' +
    '<path d="M0 10H12M68 10H80M0 40H12M68 40H80M20 62V70M60 62V70"/>' +
    `<circle cx="40" cy="45" r="4"${engaged ? ' fill="currentColor"' : ''}/>` +
    '</g>' +
    '<g fill="currentColor" font-size="8" font-family="sans-serif">' +
    text(16, 13, 'IN') +
    text(64, 13, 'OUT', 'end') +
    text(16, 43, 'LED') +
    text(64, 43, 'LED', 'end') +
    text(15, 57, 'SEND') +
    text(65, 57, 'RET', 'end') +
    '</g>' +
    '<g fill="currentColor" font-size="9" font-weight="bold" font-family="sans-serif">' +
    text(40, 27, engaged ? 'ON' : 'BYPASS', 'middle') +
    '</g>'
  );
}

export const footswitch: ComponentPlugin = {
  id: 'core/footswitch',
  label: 'Footswitch (true bypass)',
  category: 'control',
  pins: [
    { id: 'in', label: 'IN' },
    { id: 'out', label: 'OUT' },
    { id: 'send', label: 'SEND' },
    { id: 'ret', label: 'RET' },
    { id: 'lamp_a', label: 'LA' },
    { id: 'lamp_b', label: 'LB' },
  ],
  params: [{ id: 'engaged', label: 'Engaged', kind: 'boolean', default: true, live: true }],
  symbol: {
    width: 80,
    height: 70,
    pins: {
      in: { x: 0, y: 10 },
      out: { x: 80, y: 10 },
      lamp_a: { x: 0, y: 40 },
      lamp_b: { x: 80, y: 40 },
      send: { x: 20, y: 70 },
      ret: { x: 60, y: 70 },
    },
    svg: routing(true),
    dynamic: (param) => routing(param('engaged') !== false),
  },
  model: {
    nonlinear: false,
    stateSize: 0,
    stampMatrix(ctx) {
      const engaged = ctx.param('engaged') !== false;
      const on = 1 / CONTACT_ON;
      const off = 1 / CONTACT_OFF;
      ctx.addConductance('in', 'send', engaged ? on : off);
      ctx.addConductance('ret', 'out', engaged ? on : off);
      ctx.addConductance('in', 'out', engaged ? off : on);
      ctx.addConductance('lamp_a', 'lamp_b', engaged ? on : off);
    },
    stampRhs() {
      // Only constant conductances: nothing changes between samples.
    },
  },
};
