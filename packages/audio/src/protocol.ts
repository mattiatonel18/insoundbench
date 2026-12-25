/** Messages between the main thread and the audio worklet. */
import type { CircuitDefinition, ParamValue } from './core';
import type { Oversampling } from './engine';

/** Name the processor is registered with (`registerProcessor`). */
export const WORKLET_NAME = 'insoundbench-engine';

/** Compiles a circuit and starts playing it. Replaces the circuit that was playing. */
export interface LoadMessage {
  type: 'load';
  circuit: CircuitDefinition;
  /** Net heard as the output. */
  output: string;
  /** Source driven by the audio input, if the circuit has one. */
  input?: { component: string; param: string };
  oversampling: Oversampling;
  /** Nets to measure from the start (see `ProbesMessage`). */
  probes?: string[];
  inputScale?: number;
  outputScale?: number;
  /**
   * Components (diodes) whose forward current is averaged and sent with the `stats`, to light the
   * LEDs of the panel.
   */
  lights?: string[];
}

/** Changes a parameter (a knob or a switch) of the circuit that is playing. */
export interface ParamMessage {
  type: 'param';
  component: string;
  param: string;
  value: ParamValue;
}

/** Chooses the nets to measure; the worklet answers with `scope` frames. An empty list stops them. */
export interface ProbesMessage {
  type: 'probes';
  nets: string[];
}

/** Changes the input and output levels of the circuit that is playing. */
export interface LevelsMessage {
  type: 'levels';
  inputScale?: number;
  outputScale?: number;
}

/** Drops the circuit: the worklet outputs silence until the next `load`. */
export interface StopMessage {
  type: 'stop';
}

export type ToWorklet = LoadMessage | ParamMessage | ProbesMessage | LevelsMessage | StopMessage;

/** The circuit is compiled and playing. */
export interface ReadyReply {
  type: 'ready';
  latencySamples: number;
}

/** Something failed. `code` is a `CircuitError` code, `singular` or `unknown`. */
export interface ErrorReply {
  type: 'error';
  /** The message that failed. A failed `load` leaves no circuit playing. */
  during: ToWorklet['type'];
  code: string;
  message: string;
}

/** Sent about four times per second while a circuit plays. */
export interface StatsReply {
  type: 'stats';
  failedSteps: number;
  totalSteps: number;
  /**
   * Mean forward current in amperes of each component of `LoadMessage.lights` since the last
   * `stats` (a current that flows backwards counts as 0). Absent if there are none.
   */
  lights?: Record<string, number>;
}

/**
 * A piece of the voltage of each probed net, in volts, one sample per audio sample. Frames follow
 * each other: `startSample` is the number of samples since the probes were chosen, so a missing
 * frame can be seen. The arrays are transferred, not copied.
 */
export interface ScopeReply {
  type: 'scope';
  nets: string[];
  startSample: number;
  data: Float32Array[];
}

export type FromWorklet = ReadyReply | ErrorReply | StatsReply | ScopeReply;

/** Name the virtual guitar processor is registered with. */
export const GUITAR_WORKLET_NAME = 'insoundbench-guitar';

/** Plucks a string of the virtual guitar. */
export interface PluckMessage {
  type: 'pluck';
  /** 0 is the lowest string, 5 the highest. */
  string: number;
  /** 0 to 1. */
  velocity?: number;
  /** Fret the string is pressed at: 0 (open, the default) to 12. */
  fret?: number;
}
