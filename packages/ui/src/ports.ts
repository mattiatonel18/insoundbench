/** Where the audio enters and leaves a circuit, found in its components. */
import type { CircuitDefinition } from './core';

export const AUDIO_INPUT_TYPE = 'core/audio-input';
export const AUDIO_OUTPUT_TYPE = 'core/audio-output';
/** Net heard when the circuit has no audio output component. */
export const FALLBACK_OUTPUT_NET = 'out';

export interface AudioPorts {
  /** The source driven by the audio input, or null if the circuit has no audio input. */
  input: { component: string; param: string } | null;
  /** The net that is heard, or null if there is none. */
  output: string | null;
}

/**
 * The first audio input and the first audio output of the circuit. Without an audio output, the
 * net named `out` is heard (the circuit's own sources are then the signal).
 */
export function findPorts(circuit: CircuitDefinition): AudioPorts {
  const input = circuit.components.find((c) => c.type === AUDIO_INPUT_TYPE);
  const port = circuit.components.find((c) => c.type === AUDIO_OUTPUT_TYPE);
  let output: string | null = null;
  if (port !== undefined) {
    output =
      circuit.nets.find((net) =>
        net.pins.some((pin) => pin.component === port.id && pin.pin === 'signal'),
      )?.id ?? null;
  } else if (circuit.nets.some((net) => net.id === FALLBACK_OUTPUT_NET)) {
    output = FALLBACK_OUTPUT_NET;
  }
  return { input: input === undefined ? null : { component: input.id, param: 'signal' }, output };
}
