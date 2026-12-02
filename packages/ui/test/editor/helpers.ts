import { lookupFromPlugins } from '../../src/editor';
import type { KindLookup, PluginLike } from '../../src/editor';

const plugins: PluginLike[] = [
  {
    id: 'core/resistor',
    category: 'passive',
    pins: [{ id: 'a' }, { id: 'b' }],
    symbol: { width: 60, height: 20, pins: { a: { x: 0, y: 10 }, b: { x: 60, y: 10 } } },
  },
  {
    id: 'core/voltage-source',
    category: 'source',
    pins: [{ id: 'plus' }, { id: 'minus' }],
    symbol: { width: 40, height: 60, pins: { plus: { x: 20, y: 0 }, minus: { x: 20, y: 60 } } },
  },
  {
    id: 'core/capacitor',
    category: 'passive',
    pins: [{ id: 'a' }, { id: 'b' }],
    symbol: { width: 40, height: 30, pins: { a: { x: 0, y: 15 }, b: { x: 40, y: 15 } } },
  },
];

export const kinds: KindLookup = lookupFromPlugins(plugins);
