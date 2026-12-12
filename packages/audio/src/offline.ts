/**
 * Runs a circuit on a signal without the sound card, faster than real time. The same engine as the
 * AudioWorklet, so the result is what you would hear. It is the base of the measurement tools
 * (frequency response, distortion, tolerances).
 */
import type { CircuitDefinition, PluginRegistry } from './core';
import { AudioEngine } from './engine';
import type { EngineOptions } from './engine';

export interface OfflineResult {
  /** The output, as the engine plays it (with the options' levels and limiter). */
  output: Float32Array;
  /** The voltage of each probed net, in the order of `EngineOptions.probes`. */
  probes: Float32Array[];
  /** Simulation steps that did not converge. */
  failedSteps: number;
  totalSteps: number;
  /** Delay of the output filter, in samples (0 without oversampling). */
  latencySamples: number;
}

/** Samples per call of `process`, like the 128 of the AudioWorklet. */
const BLOCK = 128;

export interface OfflineOptions {
  /** Number of samples. Required when `input` is null; otherwise the length of `input`. */
  length?: number;
  /**
   * The audio input as a function of time in seconds, evaluated at every simulation step (see
   * `AudioEngine.setSignal`). It replaces `input`, so pass `null` there and give `length`.
   */
  signal?: (seconds: number) => number;
  /** Called after each block with the fraction done (0 to 1), e.g. to show a progress bar. */
  onProgress?(done: number): void;
  /** Changes made while it runs: at sample `at`, set a parameter (a sweep, a knob turned). */
  events?: readonly {
    at: number;
    component: string;
    param: string;
    value: number | string | boolean;
  }[];
}

export function renderOffline(
  circuit: CircuitDefinition,
  registry: PluginRegistry,
  engineOptions: EngineOptions,
  input: Float32Array | null,
  options: OfflineOptions = {},
): OfflineResult {
  const length = input === null ? options.length : input.length;
  if (length === undefined || !Number.isInteger(length) || length < 0) {
    throw new RangeError('length must be a whole number >= 0 when there is no input');
  }
  const engine = new AudioEngine(circuit, registry, engineOptions);
  if (options.signal !== undefined) engine.setSignal(options.signal);
  const output = new Float32Array(length);
  const probes = engine.probes.map(() => new Float32Array(length));
  const events = [...(options.events ?? [])].sort((a, b) => a.at - b.at);
  let next = 0;
  for (let start = 0; start < length; start += BLOCK) {
    const end = Math.min(start + BLOCK, length);
    // Events land on the start of the block that contains them.
    while (next < events.length && events[next]!.at < end) {
      const e = events[next++]!;
      engine.setParam(e.component, e.param, e.value);
    }
    engine.process(
      input === null ? null : input.subarray(start, end),
      output.subarray(start, end),
      probes.map((p) => p.subarray(start, end)),
    );
    options.onProgress?.(end / length);
  }
  return {
    output,
    probes,
    failedSteps: engine.failedSteps,
    totalSteps: engine.totalSteps,
    latencySamples: engine.latencySamples,
  };
}
