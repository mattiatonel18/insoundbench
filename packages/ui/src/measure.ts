/**
 * Distortion measurement of a circuit: a sine goes into its audio input, the circuit runs faster
 * than real time (the same engine as the sound), and the output is analyzed.
 */
import {
  CircuitError,
  SingularMatrixError,
  createPluginRegistry,
  registerCorePlugins,
  type CircuitDefinition,
} from './core';
import type { Oversampling } from './audio';
import { renderOffline } from '../../audio/src/offline';
import { findPorts } from './ports';
import {
  analyzeTone,
  coherentFrequency,
  sineWave,
  spectrum,
  type SpectrumPoint,
  type ToneAnalysis,
} from './spectrum';

/** Sample rate of the measurement. It does not depend on the sound card: nothing is played. */
export const MEASURE_RATE = 48000;
/** Samples analyzed (a power of two): 0.34 s, bins of about 3 Hz. */
export const MEASURE_LENGTH = 16384;
/** Samples run before the analysis, for the capacitors to settle. */
export const SETTLE_SAMPLES = 16384;

export interface MeasureSettings {
  /** Wanted frequency of the tone, Hz. The one measured is the closest that fits the record. */
  frequency: number;
  /** Peak amplitude at the audio input, volts. */
  amplitude: number;
  oversampling: Oversampling;
}

export type MeasureResult =
  | {
      ok: true;
      analysis: ToneAnalysis;
      spectrum: SpectrumPoint[];
      failedSteps: number;
      totalSteps: number;
    }
  | { ok: false; reason: 'no-input' | 'no-output' | 'singular' | 'no-convergence' | 'invalid' };

export function measureTone(circuit: CircuitDefinition, settings: MeasureSettings): MeasureResult {
  const ports = findPorts(circuit);
  if (ports.input === null) return { ok: false, reason: 'no-input' };
  if (ports.output === null) return { ok: false, reason: 'no-output' };
  const { frequency } = coherentFrequency(settings.frequency, MEASURE_RATE, MEASURE_LENGTH);
  const input = sineWave(
    frequency,
    settings.amplitude,
    MEASURE_RATE,
    SETTLE_SAMPLES + MEASURE_LENGTH,
  );
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  try {
    const run = renderOffline(
      circuit,
      registry,
      {
        sampleRate: MEASURE_RATE,
        oversampling: settings.oversampling,
        input: ports.input,
        output: ports.output,
        // The measurement is of the circuit: no limiter.
        limiter: false,
      },
      input,
    );
    const output = run.output.subarray(SETTLE_SAMPLES);
    return {
      ok: true,
      analysis: analyzeTone(output, MEASURE_RATE, frequency),
      spectrum: spectrum(output, MEASURE_RATE),
      failedSteps: run.failedSteps,
      totalSteps: run.totalSteps,
    };
  } catch (error) {
    if (error instanceof SingularMatrixError) return { ok: false, reason: 'singular' };
    if (error instanceof CircuitError) {
      return { ok: false, reason: error.code === 'no-convergence' ? 'no-convergence' : 'invalid' };
    }
    return { ok: false, reason: 'invalid' };
  }
}
