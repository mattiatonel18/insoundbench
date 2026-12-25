/**
 * The components of `@insoundbench/core` as the editor needs them.
 *
 * TODO: import from `@insoundbench/core` once it is a dependency of this package (that needs a new
 * `pnpm-lock.yaml`, which has to be generated with `pnpm install`).
 */
import {
  CircuitError,
  CircuitSolver,
  FORMAT_ID,
  FORMAT_VERSION,
  BACKPLATES,
  FOOTSWITCH_STYLES,
  KNOB_STYLES,
  GROUND_NET,
  MAIN_LAYOUT_KEY,
  SingularMatrixError,
  SUBCIRCUIT_TYPE_PREFIX,
  corePlugins,
  createPluginRegistry,
  flattenCircuit,
  assembleBoard,
  chainCables as chainBoardCables,
  signalPath,
  BOARD_INPUT,
  BOARD_OUTPUT,
  importSpice,
  pedalOf,
  registerCorePlugins,
} from '../../core/src/index';
import type { ComponentPlugin } from '../../core/src/index';
import { lookupFromPlugins } from './editor';

export {
  BACKPLATES,
  FOOTSWITCH_STYLES,
  KNOB_STYLES,
  CircuitError,
  CircuitSolver,
  FORMAT_ID,
  FORMAT_VERSION,
  GROUND_NET,
  MAIN_LAYOUT_KEY,
  SingularMatrixError,
  SUBCIRCUIT_TYPE_PREFIX,
  corePlugins,
  createPluginRegistry,
  flattenCircuit,
  assembleBoard,
  chainBoardCables,
  signalPath,
  BOARD_INPUT,
  BOARD_OUTPUT,
  importSpice,
  pedalOf,
  registerCorePlugins,
};
export type {
  Backplate,
  BoardCable,
  BoardResult,
  FootswitchStyle,
  KnobDisplay,
  KnobStyle,
  PedalAppearance,
  CircuitDefinition,
  CircuitFile,
  CircuitMeta,
  ComponentPlugin,
  ParamDefinition,
  ParamValue,
  DefinitionLayout,
  PanelDefinition,
  PanelControl as FilePanelControl,
  SubcircuitDefinition,
  SubcircuitParam,
  SubcircuitPort,
} from '../../core/src/index';

/** What the editor knows about each core component (pins, symbol size, id prefix). */
export const coreKinds = lookupFromPlugins(corePlugins);

/** The SVG of a component: the one that depends on its parameters if the plugin has one. */
export function symbolMarkup(
  plugin: ComponentPlugin,
  params: Readonly<Record<string, number | string | boolean>>,
): string {
  const dynamic = plugin.symbol.dynamic;
  if (dynamic === undefined) return plugin.symbol.svg;
  return dynamic((id) => params[id] ?? plugin.params.find((p) => p.id === id)?.default ?? 0);
}
