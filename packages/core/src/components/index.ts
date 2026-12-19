import type { ComponentPlugin, PluginRegistry } from '../plugin';
import { audioInput, audioOutput } from './audio-ports';
import { npn, pnp } from './bjt';
import { capacitor } from './capacitor';
import { currentSource } from './current-source';
import { diode } from './diode';
import { footswitch } from './footswitch';
import { inductor } from './inductor';
import { njfet, pjfet } from './jfet';
import { nmos, pmos } from './mosfet';
import { opamp } from './opamp';
import { potentiometer } from './potentiometer';
import { resistor } from './resistor';
import { sineSource } from './sine-source';
import { changeoverSwitch, pushbutton, toggleSwitch } from './switch';
import { voltageSource } from './voltage-source';

export {
  audioInput,
  audioOutput,
  capacitor,
  changeoverSwitch,
  currentSource,
  diode,
  inductor,
  npn,
  opamp,
  pnp,
  potentiometer,
  pushbutton,
  resistor,
  sineSource,
  toggleSwitch,
  voltageSource,
};
export { wiperFraction } from './potentiometer';
export { CONTACT_OFF, CONTACT_ON } from './switch';
export { BJT_MODELS } from './bjt';
export { JFET_MODELS } from './jfet';
export { MOSFET_MODELS } from './mosfet';
export { DIODE_MODELS, THERMAL_VOLTAGE, pnjlim } from './diode';

/** Built-in components of the `core/` namespace. */
export const corePlugins: readonly ComponentPlugin[] = [
  resistor,
  capacitor,
  inductor,
  footswitch,
  diode,
  npn,
  pnp,
  njfet,
  pjfet,
  nmos,
  pmos,
  opamp,
  potentiometer,
  toggleSwitch,
  changeoverSwitch,
  pushbutton,
  voltageSource,
  sineSource,
  currentSource,
  audioInput,
  audioOutput,
];

export function registerCorePlugins(registry: PluginRegistry): void {
  for (const plugin of corePlugins) registry.register(plugin);
}
