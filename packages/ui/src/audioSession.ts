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

/** Value of the input device that is not a device: a 440 Hz sine, for trying a circuit without an instrument. */
export const TEST_TONE = '__tone__';
const TEST_TONE_HERTZ = 440;

export interface StartOptions {
  /** What the engine loads. */
  load: Omit<LoadMessage, 'type'>;
  /** Take the audio input from a device. Omit it for a circuit without an audio input. */
  microphone?: { deviceId: string };
  /** Play on a device (where the browser can choose it). Empty or omitted: the default one. */
  outputDeviceId?: string;
}

export interface AudioDevice {
  id: string;
  /** Empty until the person has allowed the use of the microphone. */
  label: string;
}

/** True if the browser can send the sound to a chosen device. */
export function canChooseOutput(): boolean {
  return typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;
}

/** The audio devices the browser shows. Labels are empty before the microphone is allowed. */
export async function listAudioDevices(): Promise<{
  inputs: AudioDevice[];
  outputs: AudioDevice[];
}> {
  const devices = (await navigator.mediaDevices?.enumerateDevices?.()) ?? [];
  const pick = (kind: MediaDeviceKind): AudioDevice[] =>
    devices
      .filter((d) => d.kind === kind && d.deviceId !== '' && d.deviceId !== 'default')
      .map((d) => ({ id: d.deviceId, label: d.label }));
  return { inputs: pick('audioinput'), outputs: pick('audiooutput') };
}

async function openMicrophone(deviceId: string): Promise<MediaStream> {
  if (navigator.mediaDevices?.getUserMedia === undefined) {
    throw new AudioStartError('mic-unavailable', 'This browser cannot use the microphone');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        // An instrument is not a voice: no processing that would change the signal.
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
        ...(deviceId === '' ? {} : { deviceId: { exact: deviceId } }),
      },
    });
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new AudioStartError('mic-denied', 'Access to the audio input was denied');
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      throw new AudioStartError('mic-missing', 'The audio input device was not found');
    }
    throw new AudioStartError('mic-error', error instanceof Error ? error.message : String(error));
  }
}

export class AudioSession {
  private constructor(
    private readonly context: AudioContext,
    private readonly node: AudioWorkletNode,
    private readonly stream: MediaStream | null,
    readonly latencySamples: number,
  ) {}

  /**
   * Starts the sound. Call it from a click: browsers only allow audio after a user action. Rejects
   * with `AudioStartError` if the circuit cannot be played, the input cannot be opened or the
   * browser has no AudioWorklet.
   */
  static async start(options: StartOptions, events: SessionEvents): Promise<AudioSession> {
    const context = new AudioContext({ latencyHint: 'interactive' });
    let stream: MediaStream | null = null;
    try {
      void context.resume();
      if (context.audioWorklet === undefined) {
        throw new AudioStartError('no-worklet', 'This browser has no AudioWorklet');
      }
      if (
        options.outputDeviceId !== undefined &&
        options.outputDeviceId !== '' &&
        canChooseOutput()
      ) {
        await (context as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(
          options.outputDeviceId,
        );
      }
      await context.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(context, WORKLET_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        channelCount: 1,
        channelCountMode: 'explicit',
        outputChannelCount: [2],
      });
      if (options.microphone?.deviceId === TEST_TONE) {
        const tone = new OscillatorNode(context, { frequency: TEST_TONE_HERTZ });
        tone.connect(node);
        tone.start();
      } else if (options.microphone !== undefined) {
        stream = await openMicrophone(options.microphone.deviceId);
        context.createMediaStreamSource(stream).connect(node);
      }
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
        const load: ToWorklet = { type: 'load', ...options.load };
        node.port.postMessage(load);
      });
      node.connect(context.destination);
      return new AudioSession(context, node, stream, latencySamples);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      void context.close();
      if (error instanceof AudioStartError) throw error;
      throw new AudioStartError('audio', error instanceof Error ? error.message : String(error));
    }
  }

  /** Sends the new value of a knob or a switch. */
  setParam(component: string, param: string, value: number | string | boolean): void {
    this.send({ type: 'param', component, param, value });
  }

  /** Changes the input gain (volts per full-scale sample) and the output volume. */
  setLevels(levels: { inputScale?: number; outputScale?: number }): void {
    this.send({ type: 'levels', ...levels });
  }

  async stop(): Promise<void> {
    this.send({ type: 'stop' });
    this.node.disconnect();
    this.stream?.getTracks().forEach((track) => track.stop());
    await this.context.close();
  }

  private send(message: ToWorklet): void {
    this.node.port.postMessage(message);
  }
}
