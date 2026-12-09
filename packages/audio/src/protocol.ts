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
  inputScale?: number;
  outputScale?: number;
}

/** Changes a parameter (a knob or a switch) of the circuit that is playing. */
export interface ParamMessage {
  type: 'param';
  component: string;
  param: string;
  value: ParamValue;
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

export type ToWorklet = LoadMessage | ParamMessage | LevelsMessage | StopMessage;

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
}

export type FromWorklet = ReadyReply | ErrorReply | StatsReply;

/** Name the virtual guitar processor is registered with. */
export const GUITAR_WORKLET_NAME = 'insoundbench-guitar';

/** Plucks a string of the virtual guitar. */
export interface PluckMessage {
  type: 'pluck';
  /** 0 is the lowest string, 5 the highest. */
  string: number;
  /** 0 to 1. */
  velocity?: number;
}
