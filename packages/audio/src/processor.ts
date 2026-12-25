/**
 * AudioWorklet entry point. It is bundled as a separate script and loaded with
 * `audioWorklet.addModule`; the work is done by `EngineHost`.
 */
import { GuitarSynth } from './guitar';
import { EngineHost } from './host';
import { GUITAR_WORKLET_NAME, WORKLET_NAME } from './protocol';
import type { PluckMessage, ToWorklet } from './protocol';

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
    this.host = new EngineHost(sampleRate, (message, transfer) =>
      this.port.postMessage(message, transfer ?? []),
    );
    this.port.onmessage = (event: MessageEvent<ToWorklet>) => this.host.handle(event.data);
  }

  override process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    return this.host.process(inputs, outputs);
  }
}

registerProcessor(WORKLET_NAME, EngineProcessor);

/** The virtual guitar: no input, one mono output, plucked with messages. */
class GuitarProcessor extends AudioWorkletProcessor {
  private readonly synth = new GuitarSynth(sampleRate);

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<PluckMessage>) => {
      const message = event.data;
      if (message.type === 'pluck')
        this.synth.pluck(message.string, message.velocity, message.fret ?? 0);
    };
  }

  override process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const first = outputs[0]?.[0];
    if (first !== undefined) this.synth.process(first);
    return true;
  }
}

registerProcessor(GUITAR_WORKLET_NAME, GuitarProcessor);
