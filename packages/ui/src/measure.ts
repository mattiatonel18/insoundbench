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
import { coherentTone, responseAt, type ResponsePoint } from './response';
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

/**
 * A sine for the audio input as a function of time, for `renderOffline`'s `signal`. Sample n of
 * `sineWave` is the one that the engine's output sample n answers to, one audio sample after the
 * step that applies it, so the function is that much behind the clock of the circuit.
 */
function toneSignal(
  frequency: number,
  amplitude: number,
  rate: number,
): (seconds: number) => number {
  const w = 2 * Math.PI * frequency;
  return (seconds) => amplitude * Math.sin(w * (seconds - 1 / rate));
}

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
      null,
      {
        length: SETTLE_SAMPLES + MEASURE_LENGTH,
        signal: toneSignal(frequency, settings.amplitude, MEASURE_RATE),
      },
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

/**
 * Sample rate of the frequency response. It is twice the one of the sound so the plot can go past
 * the audio band (the output filter is flat up to 0.45 of the rate: 43 kHz), and the steps are
 * half as long, which also halves the error of the integration at high frequency.
 */
export const RESPONSE_RATE = 96000;
/** Highest frequency of a frequency response, Hz. */
export const RESPONSE_MAX_FREQUENCY = 40000;

/** Seconds of the settling and of the analysis of each point of a frequency response, at least. */
const POINT_SECONDS = 0.05;
/** Whole cycles of each, at least, so a low tone is not judged on a fraction of a cycle. */
const POINT_CYCLES = 4;

export type ResponseFailure = Extract<MeasureResult, { ok: false }>['reason'];

/**
 * One point of the frequency response: a sine of `amplitude` volts at about `frequency` goes in,
 * and the gain and phase come out. Keep the amplitude small to measure the circuit as a linear one.
 */
export function measureResponsePoint(
  circuit: CircuitDefinition,
  frequency: number,
  amplitude: number,
  oversampling: Oversampling,
):
  { ok: true; point: ResponsePoint; failedSteps: number } | { ok: false; reason: ResponseFailure } {
  const ports = findPorts(circuit);
  if (ports.input === null) return { ok: false, reason: 'no-input' };
  if (ports.output === null) return { ok: false, reason: 'no-output' };
  const minSamples = Math.max(
    POINT_SECONDS * RESPONSE_RATE,
    (POINT_CYCLES * RESPONSE_RATE) / frequency,
  );
  const tone = coherentTone(frequency, RESPONSE_RATE, minSamples);
  const settle = tone.length * Math.ceil((POINT_SECONDS * RESPONSE_RATE) / tone.length);
  const input = sineWave(tone.frequency, amplitude, RESPONSE_RATE, settle + tone.length);
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  try {
    const run = renderOffline(
      circuit,
      registry,
      {
        sampleRate: RESPONSE_RATE,
        oversampling,
        input: ports.input,
        output: ports.output,
        limiter: false,
      },
      null,
      { length: input.length, signal: toneSignal(tone.frequency, amplitude, RESPONSE_RATE) },
    );
    return {
      ok: true,
      point: responseAt(input, run.output, settle, tone, run.latencySamples),
      failedSteps: run.failedSteps,
    };
  } catch (error) {
    if (error instanceof SingularMatrixError) return { ok: false, reason: 'singular' };
    if (error instanceof CircuitError) {
      return { ok: false, reason: error.code === 'no-convergence' ? 'no-convergence' : 'invalid' };
    }
    return { ok: false, reason: 'invalid' };
  }
}
