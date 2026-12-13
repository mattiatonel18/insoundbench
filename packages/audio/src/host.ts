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
/** Samples in a frame of probe data (about 21 ms at 48 kHz). */
export const SCOPE_FRAME = 1024;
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
  /** Components whose current lights an LED, with the sum of the readings since the last stats. */
  private lightIds: string[] = [];
  private lightSums: number[] = [];
  private lightReads = 0;
  private blocks = 0;
  /** Probe data collected for the frame being filled. */
  private frame: Float32Array[] = [];
  private frameFill = 0;
  private frameStart = 0;
  private scratch: Float32Array[] = [];

  constructor(
    private readonly sampleRate: number,
    private readonly reply: (message: FromWorklet, transfer?: Transferable[]) => void,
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
            ...(message.probes === undefined ? {} : { probes: message.probes }),
            output: message.output,
            ...(input === undefined ? {} : { input }),
            ...(message.inputScale === undefined ? {} : { inputScale: message.inputScale }),
            ...(message.outputScale === undefined ? {} : { outputScale: message.outputScale }),
          });
          for (const id of message.lights ?? []) engine.portCurrent(id); // throws if unknown
          this.engine = engine;
          this.lightIds = [...(message.lights ?? [])];
          this.lightSums = this.lightIds.map(() => 0);
          this.lightReads = 0;
          this.blocks = 0;
          this.resetFrame();
          this.reply({ type: 'ready', latencySamples: engine.latencySamples });
          break;
        }
        case 'param':
          this.engine?.setParam(message.component, message.param, message.value);
          break;
        case 'probes':
          this.engine?.setProbes(message.nets);
          this.resetFrame();
          break;
        case 'levels':
          this.engine?.setLevels({
            ...(message.inputScale === undefined ? {} : { inputScale: message.inputScale }),
            ...(message.outputScale === undefined ? {} : { outputScale: message.outputScale }),
          });
          break;
        case 'stop':
          this.engine = null;
          this.resetFrame();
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
    const probes = engine.probes;
    if (probes.length === 0) {
      engine.process(inputs[0]?.[0] ?? null, first);
    } else {
      if (this.scratch.length !== probes.length || this.scratch[0]!.length < first.length) {
        this.scratch = probes.map(() => new Float32Array(first.length));
      }
      engine.process(inputs[0]?.[0] ?? null, first, this.scratch);
      this.collect(probes, first.length);
    }
    for (let c = 1; c < channels.length; c++) channels[c]!.set(first);
    if (this.lightIds.length > 0) this.readLights(engine);
    if (++this.blocks >= this.blocksPerStats) {
      this.blocks = 0;
      this.reply({
        type: 'stats',
        failedSteps: engine.failedSteps,
        totalSteps: engine.totalSteps,
        ...(this.lightIds.length > 0 ? { lights: this.takeLights() } : {}),
      });
    }
    return true;
  }

  /** Adds the current of each light, once per block: the mean over a stats period is what is shown. */
  private readLights(engine: AudioEngine): void {
    for (let i = 0; i < this.lightIds.length; i++) {
      const amps = engine.portCurrent(this.lightIds[i]!);
      if (Number.isFinite(amps) && amps > 0) this.lightSums[i] = this.lightSums[i]! + amps;
    }
    this.lightReads++;
  }

  private takeLights(): Record<string, number> {
    const lights: Record<string, number> = {};
    const reads = Math.max(1, this.lightReads);
    this.lightIds.forEach((id, i) => {
      lights[id] = this.lightSums[i]! / reads;
      this.lightSums[i] = 0;
    });
    this.lightReads = 0;
    return lights;
  }

  private resetFrame(): void {
    const count = this.engine?.probes.length ?? 0;
    this.frame = Array.from({ length: count }, () => new Float32Array(SCOPE_FRAME));
    this.frameFill = 0;
    this.frameStart = 0;
  }

  /** Adds a block of probe data to the frame and sends the frame when it is full. */
  private collect(nets: readonly string[], length: number): void {
    let done = 0;
    while (done < length) {
      const take = Math.min(length - done, SCOPE_FRAME - this.frameFill);
      for (let p = 0; p < this.frame.length; p++) {
        this.frame[p]!.set(this.scratch[p]!.subarray(done, done + take), this.frameFill);
      }
      this.frameFill += take;
      done += take;
      if (this.frameFill === SCOPE_FRAME) {
        const data = this.frame;
        this.reply(
          { type: 'scope', nets: [...nets], startSample: this.frameStart, data },
          data.map((d) => d.buffer),
        );
        this.frameStart += SCOPE_FRAME;
        this.frame = nets.map(() => new Float32Array(SCOPE_FRAME));
        this.frameFill = 0;
      }
    }
  }
}
