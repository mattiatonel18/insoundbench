/**
 * What the engine needs from `@insoundbench/core`.
 *
 * TODO: import from `@insoundbench/core` once it is a dependency of this package (that needs a new
 * `pnpm-lock.yaml`, which has to be generated with `pnpm install`).
 */
export {
  CircuitError,
  CircuitSolver,
  SingularMatrixError,
  createPluginRegistry,
  pruneBypassed,
  registerCorePlugins,
} from '../../core/src/index';
export type {
  CircuitDefinition,
  ParamValue,
  PluginRegistry,
  SolverOptions,
} from '../../core/src/index';
