import type { ComponentPlugin, PluginRegistry } from '../plugin';
import { capacitor } from './capacitor';
import { currentSource } from './current-source';
import { resistor } from './resistor';
import { sineSource } from './sine-source';
import { voltageSource } from './voltage-source';

export { capacitor, currentSource, resistor, sineSource, voltageSource };

/** Built-in components of the `core/` namespace. */
export const corePlugins: readonly ComponentPlugin[] = [
  resistor,
  capacitor,
  voltageSource,
  sineSource,
  currentSource,
];

export function registerCorePlugins(registry: PluginRegistry): void {
  for (const plugin of corePlugins) registry.register(plugin);
}
