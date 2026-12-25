/** Plays a circuit through the browser's audio, using the engine in an AudioWorklet. */
import { GUITAR_WORKLET_NAME, WORKLET_NAME } from './audio';
import type { FromWorklet, LoadMessage, PluckMessage, ToWorklet } from './audio';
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
  onStats(failedSteps: number, totalSteps: number, lights?: Record<string, number>): void;
  /** An error after the start (for example a parameter the engine refused). */
  onError(code: string, message: string): void;
  /** A frame of the probed nets (see `setProbes`): the samples follow the previous frame. */
  onScope?(nets: string[], startSample: number, data: Float32Array[]): void;
}

/** Values of the input choice that are not devices. */
export const TEST_TONE = '__tone__';
export const VIRTUAL_GUITAR = '__guitar__';
export const AUDIO_FILE = '__file__';
export const WHITE_NOISE = '__noise__';
const TEST_TONE_HERTZ = 440;

/** What feeds the circuit's audio input. */
export type InputSource =
  | { kind: 'mic'; deviceId: string }
  /** A 440 Hz sine, to try a circuit without an instrument. */
  | { kind: 'tone' }
  /** White noise, to measure how a circuit treats every frequency at once. */
  | { kind: 'noise' }
  /** Six plucked strings, played from the screen. */
  | { kind: 'guitar' }
  /** An audio file (the bytes of it), played in a loop. */
  | { kind: 'file'; data: ArrayBuffer };

export interface StartOptions {
  /** What the engine loads. */
  load: Omit<LoadMessage, 'type'>;
  /** The audio input. Omit it for a circuit without an audio input. */
  source?: InputSource;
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
    private readonly guitar: AudioWorkletNode | null,
    readonly latencySamples: number,
    /** Samples per second: the time scale of the probes. */
    readonly sampleRate: number,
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
      let guitar: AudioWorkletNode | null = null;
      const source = options.source;
      if (source?.kind === 'tone') {
        const tone = new OscillatorNode(context, { frequency: TEST_TONE_HERTZ });
        tone.connect(node);
        tone.start();
      } else if (source?.kind === 'noise') {
        // Two seconds of uniform white noise in a loop: flat spectrum, full scale at +-1.
        const buffer = context.createBuffer(1, 2 * context.sampleRate, context.sampleRate);
        const samples = buffer.getChannelData(0);
        for (let k = 0; k < samples.length; k++) samples[k] = 2 * Math.random() - 1;
        const noise = new AudioBufferSourceNode(context, { buffer, loop: true });
        noise.connect(node);
        noise.start();
      } else if (source?.kind === 'guitar') {
        guitar = new AudioWorkletNode(context, GUITAR_WORKLET_NAME, {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        });
        guitar.connect(node);
      } else if (source?.kind === 'file') {
        let buffer: AudioBuffer;
        try {
          buffer = await context.decodeAudioData(source.data);
        } catch {
          throw new AudioStartError('file-error', 'The audio file could not be decoded');
        }
        const player = new AudioBufferSourceNode(context, { buffer, loop: true });
        player.connect(node);
        player.start();
      } else if (source?.kind === 'mic') {
        stream = await openMicrophone(source.deviceId);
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
            events.onStats(message.failedSteps, message.totalSteps, message.lights);
          else if (message.type === 'scope')
            events.onScope?.(message.nets, message.startSample, message.data);
        };
        const load: ToWorklet = { type: 'load', ...options.load };
        node.port.postMessage(load);
      });
      node.connect(context.destination);
      return new AudioSession(context, node, stream, guitar, latencySamples, context.sampleRate);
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

  /**
   * Chooses the nets to measure (up to 8). The frames arrive in `onScope`. An empty list stops
   * them.
   */
  setProbes(nets: string[]): void {
    this.send({ type: 'probes', nets });
  }

  /**
   * Plucks a string of the virtual guitar (0 is the lowest), pressed at `fret` (0 is open). Does
   * nothing without the guitar.
   */
  pluck(string: number, velocity = 0.8, fret = 0): void {
    const message: PluckMessage = { type: 'pluck', string, velocity, fret };
    this.guitar?.port.postMessage(message);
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
