import type { ComponentPlugin, DeviceModel } from '../plugin';

/** Resistance of a closed contact, in ohms. */
export const CONTACT_ON = 0.01;
/**
 * Resistance of an open contact, in ohms: infinite, so no current flows at all. A large finite
 * value (such as 1e12) is not enough: it is as large as the resistance of the solver's `gmin`
 * (the tiny conductance every node has to ground), so a node behind an open contact would still
 * follow half of the signal.
 */
export const CONTACT_OFF = Infinity;

/** Model of a contact that is closed or open: a resistor of `CONTACT_ON`, or nothing at all. */
export function contactModel(param: string): DeviceModel {
  return {
    nonlinear: false,
    stateSize: 0,
    stampMatrix(ctx) {
      const r = ctx.param(param) === true ? CONTACT_ON : CONTACT_OFF;
      ctx.addConductance('a', 'b', 1 / r);
    },
    stampRhs() {
      // Only a constant conductance: nothing changes between samples.
    },
  };
}

/** Symbol of the switch: the blade lies flat on the second contact when closed, else it is raised. */
function switchSymbol(closed: boolean): string {
  const blade = closed ? 'M10 20L30 20' : 'M10 20L28 8';
  return (
    '<g fill="none" stroke="currentColor" stroke-width="2">' +
    `<path d="M0 20H10M30 20H40${blade}"/><circle cx="10" cy="20" r="2"/>` +
    '<circle cx="30" cy="20" r="2"/></g>'
  );
}

/** Symbol of the push button: the bar is raised, or pressed down onto the contacts. */
function pushbuttonSymbol(pressed: boolean): string {
  const bar = pressed ? 18 : 14;
  const top = pressed ? 10 : 6;
  return (
    '<g fill="none" stroke="currentColor" stroke-width="2">' +
    `<path d="M0 20H10M30 20H40M8 ${bar}H32M20 ${bar}V${top}M14 ${top}H26"/>` +
    '<circle cx="10" cy="20" r="2"/><circle cx="30" cy="20" r="2"/></g>'
  );
}

/** Single-pole on/off switch. `closed` can change while the circuit runs. */
export const toggleSwitch: ComponentPlugin = {
  id: 'core/switch',
  label: 'Switch',
  category: 'control',
  pins: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  params: [{ id: 'closed', label: 'Closed', kind: 'boolean', default: false, live: true }],
  symbol: {
    width: 40,
    height: 30,
    pins: { a: { x: 0, y: 20 }, b: { x: 40, y: 20 } },
    svg: switchSymbol(false),
    // The blade lies on the contact when the switch is closed and rises when it is open.
    dynamic: (param) => switchSymbol(param('closed') === true),
  },
  model: contactModel('closed'),
};

/** Momentary push button, normally open: it conducts while `pressed` is true. */
export const pushbutton: ComponentPlugin = {
  id: 'core/pushbutton',
  label: 'Push button',
  category: 'control',
  pins: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  params: [{ id: 'pressed', label: 'Pressed', kind: 'boolean', default: false, live: true }],
  symbol: {
    width: 40,
    height: 30,
    pins: { a: { x: 0, y: 20 }, b: { x: 40, y: 20 } },
    svg: pushbuttonSymbol(false),
    // The bar drops onto the contacts while the button is pressed.
    dynamic: (param) => pushbuttonSymbol(param('pressed') === true),
  },
  model: contactModel('pressed'),
};

/** Model of a change-over contact: `c` joins `a`, or `b` when the parameter is true. */
export function changeoverModel(param: string): DeviceModel {
  return {
    nonlinear: false,
    stateSize: 0,
    stampMatrix(ctx) {
      const thrown = ctx.param(param) === true;
      ctx.addConductance('c', 'a', 1 / (thrown ? CONTACT_OFF : CONTACT_ON));
      ctx.addConductance('c', 'b', 1 / (thrown ? CONTACT_ON : CONTACT_OFF));
    },
    stampRhs() {
      // Only constant conductances: nothing changes between samples.
    },
  };
}

/** Symbol of the change-over switch: the blade rests on pin `a` (up) or on pin `b` (down). */
function changeoverSymbol(thrown: boolean): string {
  const blade = thrown ? 'M10 20L30 30' : 'M10 20L30 10';
  return (
    '<g fill="none" stroke="currentColor" stroke-width="2">' +
    `<path d="M0 20H10M30 10H40M30 30H40${blade}"/><circle cx="10" cy="20" r="2"/>` +
    '<circle cx="30" cy="10" r="2"/><circle cx="30" cy="30" r="2"/></g>'
  );
}

/**
 * Single-pole change-over switch (SPDT). The common pin `c` is joined to `a` or, when `thrown`
 * is true, to `b`. It is the switch of a true bypass: the signal goes through the pedal on one
 * side and straight to the output on the other. `thrown` can change while the circuit runs.
 */
export const changeoverSwitch: ComponentPlugin = {
  id: 'core/switch-spdt',
  label: 'Change-over switch',
  category: 'control',
  pins: [
    { id: 'c', label: 'C' },
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
  params: [{ id: 'thrown', label: 'Thrown', kind: 'boolean', default: false, live: true }],
  symbol: {
    width: 40,
    height: 40,
    pins: { c: { x: 0, y: 20 }, a: { x: 40, y: 10 }, b: { x: 40, y: 30 } },
    svg: changeoverSymbol(false),
    dynamic: (param) => changeoverSymbol(param('thrown') === true),
  },
  model: changeoverModel('thrown'),
};
