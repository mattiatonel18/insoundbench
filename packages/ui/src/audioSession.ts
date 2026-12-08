/** Plays a circuit through the browser's audio, using the engine in an AudioWorklet. */
import { WORKLET_NAME } from './audio';
import type { FromWorklet, LoadMessage, ToWorklet } from './audio';
import workletUrl from '../../audio/src/processor.ts?worker&url';

export class AudioStartError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'AudioStartError';
    this.code = code;
  }
}

export interface SessionEvents {
  /** Steps that did not converge, out of the total, while playing. */
  onStats(failedSteps: number, totalSteps: number): void;
  /** An error after the start (for example a parameter the engine refused). */
  onError(code: string, message: string): void;
}

export type StartOptions = Omit<LoadMessage, 'type'>;

export class AudioSession {
  private constructor(
    private readonly context: AudioContext,
    private readonly node: AudioWorkletNode,
    readonly latencySamples: number,
  ) {}

  /**
   * Starts the sound. Call it from a click: browsers only allow audio after a user action. Rejects
   * with `AudioStartError` if the circuit cannot be played or the browser has no AudioWorklet.
   */
  static async start(options: StartOptions, events: SessionEvents): Promise<AudioSession> {
    const context = new AudioContext({ latencyHint: 'interactive' });
    try {
      void context.resume();
      if (context.audioWorklet === undefined) {
        throw new AudioStartError('no-worklet', 'This browser has no AudioWorklet');
      }
      await context.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(context, WORKLET_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      const latencySamples = await new Promise<number>((resolve, reject) => {
        node.port.onmessage = (event: MessageEvent<FromWorklet>) => {
          const message = event.data;
          if (message.type === 'ready') resolve(message.latencySamples);
          else if (message.type === 'error' && message.during === 'load') {
            reject(new AudioStartError(message.code, message.message));
          } else if (message.type === 'error') events.onError(message.code, message.message);
          else if (message.type === 'stats')
            events.onStats(message.failedSteps, message.totalSteps);
        };
        const load: ToWorklet = { type: 'load', ...options };
        node.port.postMessage(load);
      });
      node.connect(context.destination);
      return new AudioSession(context, node, latencySamples);
    } catch (error) {
      void context.close();
      if (error instanceof AudioStartError) throw error;
      throw new AudioStartError('audio', error instanceof Error ? error.message : String(error));
    }
  }

  /** Sends the new value of a knob or a switch. */
  setParam(component: string, param: string, value: number | string | boolean): void {
    const message: ToWorklet = { type: 'param', component, param, value };
    this.node.port.postMessage(message);
  }

  async stop(): Promise<void> {
    const message: ToWorklet = { type: 'stop' };
    this.node.port.postMessage(message);
    this.node.disconnect();
    await this.context.close();
  }
}
