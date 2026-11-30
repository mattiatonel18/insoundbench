/**
 * Component plugin API. See docs/plugin-api.md.
 *
 * PROVISIONAL: the solver contract (`DeviceModel`, `StampContext`) will be validated in Phase 1 and
 * may change before 1.0.
 */
import type { ParamValue, Point } from './format';

export type ComponentCategory =
  | 'passive'
  | 'semiconductor'
  | 'active'
  | 'control'
  | 'source'
  | 'port';

/** Standard series of preferred values. */
export type ESeries = 'E12' | 'E24' | 'E96';

export interface PinDefinition {
  id: string;
  label: string;
}

export type ParamKind =
  | 'resistance'
  | 'capacitance'
  | 'voltage'
  | 'ratio'
  | 'number'
  | 'boolean'
  | 'choice';

export interface ParamDefinition {
  id: string;
  label: string;
  kind: ParamKind;
  /** Display unit, for example `Ω`. Values are always stored in SI units. */
  unit?: string;
  default: ParamValue;
  min?: number;
  max?: number;
  /** Preferred-values series offered by the UI. Free values stay allowed. */
  series?: ESeries;
  /** Allowed values of a `choice` parameter. */
  choices?: readonly string[];
  /** True if the value can change while audio is running, without recompiling the circuit. */
  live?: boolean;
}

export interface SymbolDefinition {
  width: number;
  height: number;
  /** Pin positions inside the symbol, by pin id. */
  pins: Readonly<Record<string, Point>>;
  /** SVG markup of the schematic symbol. */
  svg: string;
}

/**
 * What a model sees and does during one solver iteration. Pins are referred to by pin id; the
 * solver maps them to circuit nodes. Voltages are relative to ground.
 */
export interface StampContext {
  /** Time step in seconds. */
  readonly dt: number;
  /** Per-instance state (for example the previous capacitor current). Read and write. */
  readonly state: Float64Array;
  param(id: string): ParamValue;
  numberParam(id: string): number;
  /** Voltage of a pin at the current iteration. */
  voltage(pin: string): number;
  /** Voltage of a pin at the previous time step. */
  previousVoltage(pin: string): number;
  /** Adds a conductance between two pins. */
  addConductance(pinA: string, pinB: string, siemens: number): void;
  /** Adds a current source: `amps` flows through the device from `fromPin` to `toPin`. */
  addCurrent(fromPin: string, toPin: string, amps: number): void;
  /** Adds a voltage-controlled current source (current out of `outPlus` into `outMinus`). */
  addTransconductance(
    outPlus: string,
    outMinus: string,
    inPlus: string,
    inMinus: string,
    siemens: number,
  ): void;
  /** Adds an ideal voltage source between two pins. */
  addVoltageSource(plus: string, minus: string, volts: number): void;
}

export interface DeviceModel {
  /** True if the model needs Newton-Raphson iterations (diodes, op-amps in saturation). */
  readonly nonlinear: boolean;
  /** Number of state values the model keeps per instance. */
  readonly stateSize: number;
  /** Writes the model into the circuit equations for the current iteration. */
  stamp(ctx: StampContext): void;
  /** Called once the time step has converged, to update the state. */
  commit?(ctx: StampContext): void;
}

export interface ComponentPlugin {
  /** Namespaced id such as `core/resistor`. The `core/` namespace is reserved for built-ins. */
  id: string;
  label: string;
  category: ComponentCategory;
  pins: readonly PinDefinition[];
  params: readonly ParamDefinition[];
  symbol: SymbolDefinition;
  model: DeviceModel;
}

export interface PluginRegistry {
  register(plugin: ComponentPlugin): void;
  get(id: string): ComponentPlugin | undefined;
  list(): readonly ComponentPlugin[];
}
