import type { ComponentPlugin, PluginRegistry } from '../plugin';
import { currentSource } from './current-source';
import { resistor } from './resistor';
import { voltageSource } from './voltage-source';

export { currentSource, resistor, voltageSource };

/** Built-in components of the `core/` namespace. */
export const corePlugins: readonly ComponentPlugin[] = [resistor, voltageSource, currentSource];

export function registerCorePlugins(registry: PluginRegistry): void {
  for (const plugin of corePlugins) registry.register(plugin);
}
