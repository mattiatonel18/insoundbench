/**
 * Component plugin API. See docs/plugin-api.md.
 *
 * PROVISIONAL: the solver contract (`DeviceModel`, `MatrixContext`, `RhsContext`) is being
 * validated in Phase 1 and may still change before 1.0.
 */
import type { ParamValue, Point } from './format';

export type ComponentCategory =
  'passive' | 'semiconductor' | 'active' | 'control' | 'source' | 'port';

/** Standard series of preferred values. */
export type ESeries = 'E12' | 'E24' | 'E96';

export interface PinDefinition {
  id: string;
  label: string;
}

export type ParamKind =
  | 'resistance'
  | 'capacitance'
  | 'inductance'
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
  /** True if the editor does not show it: the engine sets it (such as the audio input signal). */
  hidden?: boolean;
}

export interface SymbolDefinition {
  width: number;
  height: number;
  /** Pin positions inside the symbol, by pin id. */
  pins: Readonly<Record<string, Point>>;
  /** SVG markup of the schematic symbol. */
  svg: string;
  /**
   * Optional. SVG markup that depends on the parameters (for example the wiper of a
   * potentiometer), in the same coordinates as `svg`. The pins must not move. `param` returns the
   * value of a parameter of the component, or its default.
   */
  dynamic?(param: (id: string) => ParamValue): string;
}

/** What both phases of a model can see. Pins are referred to by pin id; voltages are relative to ground. */
export interface ModelContext {
  /** Time step in seconds. It is `Infinity` during DC analysis (capacitors then act as open circuits). */
  readonly dt: number;
  param(id: string): ParamValue;
  numberParam(id: string): number;
  /** Voltage of a pin at the current iteration (the last solution; 0 before the first solve). */
  voltage(pin: string): number;
}

/**
 * Context of `stampMatrix`: the part of the equations that stays the same from one sample to the
 * next. Only structure and conductances are written here, never values that change over time.
 */
export interface MatrixContext extends ModelContext {
  /** Adds a conductance between two pins. */
  addConductance(pinA: string, pinB: string, siemens: number): void;
  /**
   * Adds a voltage-controlled current source: the current `siemens * (V(inPlus) - V(inMinus))`
   * flows through the device from `outPlus` to `outMinus`.
   */
  addTransconductance(
    outPlus: string,
    outMinus: string,
    inPlus: string,
    inMinus: string,
    siemens: number,
  ): void;
  /**
   * Adds an ideal voltage source (`V(plus) - V(minus)` is set by `setVoltage`). Returns its local
   * index, counting from 0 in call order. A model must always add the same number of sources.
   */
  addVoltageSource(plus: string, minus: string): number;
}

/**
 * Context of `stampRhs`: the part that can change at every sample (sources, the history of
 * reactive components). It never changes the matrix.
 */
export interface RhsContext extends ModelContext {
  /** Time in seconds since the start of the simulation. */
  readonly time: number;
  /** Per-instance state (for example the previous capacitor current). Read and write. */
  readonly state: Float64Array;
  /** Voltage of a pin at the previous time step. */
  previousVoltage(pin: string): number;
  /** Adds a current source: `amps` flows through the device from `fromPin` to `toPin`. */
  addCurrent(fromPin: string, toPin: string, amps: number): void;
  /** Sets the voltage of a source added by `addVoltageSource`, by its local index. */
  setVoltage(index: number, volts: number): void;
}

/** What the nonlinear part of a model can read: parameters and its own state. */
export interface NonlinearContext extends ModelContext {
  /** Per-instance state, as in `RhsContext`. Read it here; update it in `commit`. */
  readonly state: Float64Array;
}

/**
 * The nonlinear part of a model: currents that depend on voltages through an arbitrary function.
 *
 * The solver keeps the linear network apart. It factorizes it once and, at every sample, runs
 * Newton-Raphson iterations only on the control voltages of the nonlinear parts (one unknown per
 * control voltage), so the cost does not grow with the size of the circuit. This is the idea of
 * the DK method (Yeh et al.) and of Holters and Zölzer.
 */
export interface NonlinearPorts {
  /** Voltages the currents depend on: each one is `V(plus) - V(minus)` between two pins. */
  readonly controls: readonly { readonly plus: string; readonly minus: string }[];
  /** Currents the device produces: `amps` flows through the device from `from` to `to`. */
  readonly outputs: readonly { readonly from: string; readonly to: string }[];
  /**
   * Computes the output currents `i` and their derivatives at the control voltages `v`.
   * `jac[j * controls.length + c]` is the derivative of output `j` with respect to control `c`.
   * Must not allocate memory.
   */
  evaluate(ctx: NonlinearContext, v: Float64Array, i: Float64Array, jac: Float64Array): void;
  /**
   * Optional. Limits a new value of control `control` (a candidate of the Newton step) given its
   * previous value, to keep exponential devices from overshooting. Return `vNew` to leave it as is.
   */
  limit?(ctx: NonlinearContext, control: number, vNew: number, vOld: number): number;
  /**
   * Optional, true by default. The solver halves a Newton step that makes the residual bigger. That
   * helps a steep curve that was overshot (an op-amp leaving saturation), but it ruins a junction:
   * the exponential is overshot on purpose, and the next steps come back from above. A model with
   * junctions sets this to false, and its controls are left out of that check.
   */
  readonly damping?: boolean;
}

/**
 * The model of a component, in two phases. For linear models the solver calls `stampMatrix` only
 * when the circuit is compiled or when a parameter or the time step changes, and factorizes the
 * matrix then. After that, each sample only needs `stampRhs` and a cheap solve.
 */
export interface DeviceModel {
  /** True if the model has a nonlinear part (diodes, op-amps in saturation): `ports` is required. */
  readonly nonlinear: boolean;
  /** The nonlinear part. Required when `nonlinear` is true. The linear stamps may still be used. */
  readonly ports?: NonlinearPorts;
  /** Number of state values the model keeps per instance. */
  readonly stateSize: number;
  /** Writes the constant part of the model (see `MatrixContext`). */
  stampMatrix(ctx: MatrixContext): void;
  /** Writes the part that changes at every sample (see `RhsContext`). */
  stampRhs(ctx: RhsContext): void;
  /** Called once the time step has converged, to update the state. */
  commit?(ctx: RhsContext): void;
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
