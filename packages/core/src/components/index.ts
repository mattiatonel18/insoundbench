import type { ComponentPlugin, PluginRegistry } from '../plugin';
import { capacitor } from './capacitor';
import { currentSource } from './current-source';
import { diode } from './diode';
import { opamp } from './opamp';
import { resistor } from './resistor';
import { sineSource } from './sine-source';
import { voltageSource } from './voltage-source';

export { capacitor, currentSource, diode, opamp, resistor, sineSource, voltageSource };
export { DIODE_MODELS, THERMAL_VOLTAGE, pnjlim } from './diode';

/** Built-in components of the `core/` namespace. */
export const corePlugins: readonly ComponentPlugin[] = [
  resistor,
  capacitor,
  diode,
  opamp,
  voltageSource,
  sineSource,
  currentSource,
];

export function registerCorePlugins(registry: PluginRegistry): void {
  for (const plugin of corePlugins) registry.register(plugin);
}
