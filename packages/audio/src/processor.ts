/**
 * AudioWorklet entry point. It is bundled as a separate script and loaded with
 * `audioWorklet.addModule`; the work is done by `EngineHost`.
 */
import { EngineHost } from './host';
import { WORKLET_NAME } from './protocol';
import type { ToWorklet } from './protocol';

// The worklet global scope is not in TypeScript's DOM library.
declare const sampleRate: number;
declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
  abstract process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

class EngineProcessor extends AudioWorkletProcessor {
  private readonly host: EngineHost;

  constructor() {
    super();
    this.host = new EngineHost(sampleRate, (message) => this.port.postMessage(message));
    this.port.onmessage = (event: MessageEvent<ToWorklet>) => this.host.handle(event.data);
  }

  override process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    return this.host.process(inputs, outputs);
  }
}

registerProcessor(WORKLET_NAME, EngineProcessor);
