/**
 * The components of `@insoundbench/core` as the editor needs them.
 *
 * TODO: import from `@insoundbench/core` once it is a dependency of this package (that needs a new
 * `pnpm-lock.yaml`, which has to be generated with `pnpm install`).
 */
import { corePlugins } from '../../core/src/index';
import { lookupFromPlugins } from './editor';

export { corePlugins };
export type { ComponentPlugin, ParamDefinition } from '../../core/src/index';

/** What the editor knows about each core component (pins, symbol size, id prefix). */
export const coreKinds = lookupFromPlugins(corePlugins);
