/**
 * The part of the worklet that does not depend on the browser: messages in, audio blocks out. The
 * processor (`processor.ts`) is only glue between this class and the Web Audio API.
 */
import {
  CircuitError,
  SingularMatrixError,
  createPluginRegistry,
  registerCorePlugins,
} from './core';
import type { PluginRegistry } from './core';
import { AudioEngine } from './engine';
import type { FromWorklet, ToWorklet } from './protocol';

/** Web Audio always processes 128 frames per call. */
const BLOCK = 128;
/** Stats are sent about four times per second. */
const STATS_PER_SECOND = 4;

function errorCode(error: unknown): string {
  if (error instanceof CircuitError) return error.code;
  if (error instanceof SingularMatrixError) return 'singular';
  return 'unknown';
}

export class EngineHost {
  private engine: AudioEngine | null = null;
  private readonly registry: PluginRegistry;
  private readonly blocksPerStats: number;
  private blocks = 0;

  constructor(
    private readonly sampleRate: number,
    private readonly reply: (message: FromWorklet) => void,
    registry?: PluginRegistry,
  ) {
    if (registry === undefined) {
      this.registry = createPluginRegistry();
      registerCorePlugins(this.registry);
    } else {
      this.registry = registry;
    }
    this.blocksPerStats = Math.max(1, Math.round(sampleRate / BLOCK / STATS_PER_SECOND));
  }

  /** True while a circuit is playing. */
  get playing(): boolean {
    return this.engine !== null;
  }

  handle(message: ToWorklet): void {
    try {
      switch (message.type) {
        case 'load': {
          this.engine = null; // a failed load leaves silence, not the old circuit
          const input = message.input;
          const engine = new AudioEngine(message.circuit, this.registry, {
            sampleRate: this.sampleRate,
            oversampling: message.oversampling,
            output: message.output,
            ...(input === undefined ? {} : { input }),
            ...(message.inputScale === undefined ? {} : { inputScale: message.inputScale }),
            ...(message.outputScale === undefined ? {} : { outputScale: message.outputScale }),
          });
          this.engine = engine;
          this.blocks = 0;
          this.reply({ type: 'ready', latencySamples: engine.latencySamples });
          break;
        }
        case 'param':
          this.engine?.setParam(message.component, message.param, message.value);
          break;
        case 'levels':
          this.engine?.setLevels({
            ...(message.inputScale === undefined ? {} : { inputScale: message.inputScale }),
            ...(message.outputScale === undefined ? {} : { outputScale: message.outputScale }),
          });
          break;
        case 'stop':
          this.engine = null;
          break;
      }
    } catch (error) {
      this.reply({
        type: 'error',
        during: message.type,
        code: errorCode(error),
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * Fills the output of one block (the engine is mono: the other channels copy the first) and
   * returns true to keep the processor alive. Never throws.
   */
  process(
    inputs: readonly (readonly Float32Array[])[],
    outputs: readonly Float32Array[][],
  ): boolean {
    const channels = outputs[0];
    const first = channels?.[0];
    if (channels === undefined || first === undefined) return true;
    const engine = this.engine;
    if (engine === null) {
      for (const channel of channels) channel.fill(0);
      return true;
    }
    engine.process(inputs[0]?.[0] ?? null, first);
    for (let c = 1; c < channels.length; c++) channels[c]!.set(first);
    if (++this.blocks >= this.blocksPerStats) {
      this.blocks = 0;
      this.reply({
        type: 'stats',
        failedSteps: engine.failedSteps,
        totalSteps: engine.totalSteps,
      });
    }
    return true;
  }
}
