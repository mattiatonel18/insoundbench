import type { ComponentPlugin, PluginRegistry } from '../plugin';

/** Creates an empty plugin registry. */
export function createPluginRegistry(): PluginRegistry {
  const plugins = new Map<string, ComponentPlugin>();
  return {
    register(plugin) {
      if (plugins.has(plugin.id)) {
        throw new Error(`Plugin already registered: ${plugin.id}`);
      }
      plugins.set(plugin.id, plugin);
    },
    get: (id) => plugins.get(id),
    list: () => [...plugins.values()],
  };
}
