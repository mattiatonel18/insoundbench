import type { Point } from './geometry';

/**
 * What the editor needs to know about a type of component: its pins and the size of its symbol.
 * The pin positions are those of the unrotated symbol, from its top-left corner.
 */
export interface KindInfo {
  type: string;
  /** Prefix of the automatic ids (`R` gives R1, R2, ...). */
  prefix: string;
  width: number;
  height: number;
  pins: readonly { id: string; x: number; y: number }[];
  /** Category of the plugin (`source`, `passive`, ...). Used by the checks. */
  category?: string;
}

export type KindLookup = (type: string) => KindInfo | undefined;

/** The part of a component plugin the editor reads. `ComponentPlugin` fits this shape. */
export interface PluginLike {
  id: string;
  category?: string;
  pins: readonly { id: string }[];
  symbol: { width: number; height: number; pins: Readonly<Record<string, Point>> };
}

const PREFIXES: Readonly<Record<string, string>> = {
  resistor: 'R',
  capacitor: 'C',
  inductor: 'L',
  npn: 'Q',
  pnp: 'Q',
  njfet: 'J',
  pjfet: 'J',
  nmos: 'M',
  pmos: 'M',
  diode: 'D',
  opamp: 'U',
  potentiometer: 'RV',
  switch: 'SW',
  'switch-spdt': 'SW',
  pushbutton: 'SW',
  footswitch: 'FS',
  'voltage-source': 'V',
  'sine-source': 'V',
  'current-source': 'I',
  'audio-input': 'IN',
  'audio-output': 'OUT',
};

/** Builds the `KindInfo` of a plugin. Throws if its symbol misses the position of a pin. */
export function kindFromPlugin(plugin: PluginLike): KindInfo {
  const name = plugin.id.slice(plugin.id.lastIndexOf('/') + 1);
  const pins = plugin.pins.map((pin) => {
    const at = plugin.symbol.pins[pin.id];
    if (at === undefined) {
      throw new Error(`Plugin ${plugin.id}: the symbol has no position for pin "${pin.id}"`);
    }
    return { id: pin.id, x: at.x, y: at.y };
  });
  return {
    type: plugin.id,
    prefix: PREFIXES[name] ?? (name.charAt(0).toUpperCase() || 'X'),
    width: plugin.symbol.width,
    height: plugin.symbol.height,
    pins,
    ...(plugin.category !== undefined ? { category: plugin.category } : {}),
  };
}

/** A lookup function over a list of plugins. */
export function lookupFromPlugins(plugins: readonly PluginLike[]): KindLookup {
  const map = new Map(plugins.map((p) => [p.id, kindFromPlugin(p)] as const));
  return (type) => map.get(type);
}
