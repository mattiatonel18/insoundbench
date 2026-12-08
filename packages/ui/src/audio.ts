/**
 * What the editor needs from `@insoundbench/audio`.
 *
 * TODO: import from `@insoundbench/audio` once it is a dependency of this package (that needs a new
 * `pnpm-lock.yaml`, which has to be generated with `pnpm install`).
 */
export { WORKLET_NAME } from '../../audio/src/protocol';
export type { FromWorklet, LoadMessage, ParamMessage, ToWorklet } from '../../audio/src/protocol';
export type { Oversampling } from '../../audio/src/engine';
