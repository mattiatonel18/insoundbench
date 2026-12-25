/**
 * Real-time engine: runs a circuit sample by sample on blocks of audio. It knows nothing about the
 * browser, so it is tested with synthetic signals and used by the AudioWorklet processor.
 */
import type { CircuitDefinition, ParamValue, PluginRegistry, SolverOptions } from './core';
import { CircuitSolver, pruneBypassed } from './core';

export type Oversampling = 1 | 2 | 4;

export interface EngineOptions {
  /** Sample rate of the audio, in hertz. */
  sampleRate: number;
  /** Simulation steps per audio sample. Default 1. The output is filtered and decimated. */
  oversampling?: Oversampling;
  /** Source driven by the audio input: a component and its numeric parameter (such as `voltage`). */
  input?: { component: string; param: string };
  /** Net whose voltage is the output. */
  output: string;
  /** Volts per unit of input sample. Default 1. */
  inputScale?: number;
  /** Units of output sample per volt. Default 1. */
  outputScale?: number;
  /** Nets to measure while playing (see `AudioEngine.setProbes`). Default none. */
  probes?: readonly string[];
  /** Subtract the DC voltage of the output at the operating point. Default true. */
  removeDc?: boolean;
  /** Soft limiter on the output, so it never goes past +-1 (and never hurts). Default true. */
  limiter?: boolean;
  /** Extra options for the solver (`dt` is set by the engine). */
  solver?: Omit<SolverOptions, 'dt'>;
  /**
   * Leave out of the calculation the parts that a bypassed footswitch cuts off, and put them back
   * when it is engaged again (the sound goes on, with the state of the rest kept). Default true.
   */
  prune?: boolean;
}

/** Below this level the limiter does nothing; above it the output bends smoothly toward 1. */
export const LIMITER_KNEE = 0.8;

/**
 * Soft limiter: the identity up to `LIMITER_KNEE`, then a smooth curve (tanh) that tends to 1 and
 * never reaches it. The value and the slope are continuous at the knee.
 */
export function limit(x: number): number {
  const a = Math.abs(x);
  if (a <= LIMITER_KNEE) return x;
  const room = 1 - LIMITER_KNEE;
  const y = LIMITER_KNEE + room * Math.tanh((a - LIMITER_KNEE) / room);
  return x < 0 ? -y : y;
}

/** Taps of the decimation filter per unit of oversampling (Blackman window). */
const TAPS_PER_FACTOR = 56;

/** Low-pass FIR for decimation by `factor`: flat up to 0.45 of the output rate, DC gain 1. */
export function decimationFilter(factor: number): Float64Array {
  const count = TAPS_PER_FACTOR * factor + 1;
  const taps = new Float64Array(count);
  const cutoff = 0.45 / factor; // in cycles per oversampled sample
  const mid = (count - 1) / 2;
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const x = i - mid;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const w =
      0.42 -
      0.5 * Math.cos((2 * Math.PI * i) / (count - 1)) +
      0.08 * Math.cos((4 * Math.PI * i) / (count - 1));
    taps[i] = sinc * w;
    sum += taps[i]!;
  }
  for (let i = 0; i < count; i++) taps[i] = taps[i]! / sum;
  return taps;
}

/** Most nets that can be probed at once. */
export const MAX_PROBES = 8;

export class AudioEngine {
  private solver: CircuitSolver;
  private readonly factor: Oversampling;
  private setInput: ((volts: number) => void) | null;
  private readonly circuit: CircuitDefinition;
  private readonly registry: PluginRegistry;
  private readonly options: EngineOptions;
  private readonly netIds: ReadonlySet<string>;
  /** The parameters set while running, to build the solver again. */
  private readonly changed = new Map<string, ParamValue>();
  private readonly footswitches = new Set<string>();
  private readonly prune: boolean;
  private activeKey = '';
  /** For each probe, if its net is in the solver (a cut off part has no nets: 0 volts). */
  private probeLive: boolean[] = [];
  private readonly output: string;
  private inputScale: number;
  private outputScale: number;
  private readonly dcOffset: number;
  private readonly limiter: boolean;
  private readonly taps: Float64Array | null;
  /** Ring buffer of the last oversampled output values (only when oversampling). */
  private readonly history: Float64Array;
  private position = 0;
  private previousInput = 0;
  private signal: ((seconds: number) => number) | null = null;
  private readonly stepRate: number;
  private lastGood = 0;
  private failed = 0;
  private samples = 0;
  private probeNets: string[] = [];

  constructor(circuit: CircuitDefinition, registry: PluginRegistry, options: EngineOptions) {
    const { sampleRate } = options;
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      throw new RangeError(`sampleRate must be a finite number > 0, got ${sampleRate}`);
    }
    const factor = options.oversampling ?? 1;
    if (factor !== 1 && factor !== 2 && factor !== 4) {
      throw new RangeError(`oversampling must be 1, 2 or 4, got ${String(factor)}`);
    }
    this.factor = factor;
    this.stepRate = sampleRate * factor;
    this.inputScale = options.inputScale ?? 1;
    this.outputScale = options.outputScale ?? 1;
    this.output = options.output;
    this.limiter = options.limiter ?? true;
    this.circuit = circuit;
    this.registry = registry;
    this.options = options;
    this.prune = options.prune ?? true;
    this.netIds = new Set(circuit.nets.map((n) => n.id));
    for (const c of circuit.components)
      if (c.type === 'core/footswitch') this.footswitches.add(c.id);
    const active = this.prune ? pruneBypassed(circuit) : circuit;
    this.activeKey = this.keyOf(active);
    this.solver = this.build(active);
    this.setInput =
      options.input === undefined
        ? null
        : this.solver.signalSetter(options.input.component, options.input.param);
    this.setInput?.(0);
    this.solver.solveDc(); // throws CircuitError('no-convergence') or SingularMatrixError
    this.dcOffset = options.removeDc === false ? 0 : this.solver.netVoltage(this.output);
    this.taps = factor === 1 ? null : decimationFilter(factor);
    this.history = new Float64Array(this.taps?.length ?? 1);
    if (options.probes !== undefined) this.setProbes(options.probes);
  }

  /**
   * Current of an output of the nonlinear part of a component (the current of a diode, from
   * anode to cathode), in amperes, at the last step. It is for indicators, a few times a second.
   */
  portCurrent(component: string, output = 0): number {
    // A part that a bypassed footswitch cuts off carries no current.
    if (
      !this.solver.hasComponent(component) &&
      this.circuit.components.some((c) => c.id === component)
    ) {
      return 0;
    }
    return this.solver.portCurrent(component, output);
  }

  /** Components in the calculation now: fewer than the circuit has while a footswitch cuts a part off. */
  get activeComponents(): number {
    return this.solver.componentCount;
  }

  private keyOf(circuit: CircuitDefinition): string {
    return circuit.components.length === this.circuit.components.length
      ? ''
      : circuit.components.map((c) => c.id).join('|');
  }

  private build(circuit: CircuitDefinition): CircuitSolver {
    return new CircuitSolver(circuit, this.registry, {
      ...this.options.solver,
      dt: 1 / this.stepRate,
    });
  }

  /**
   * Drives the audio input from a function of time (seconds) instead of from the blocks of
   * `process`, evaluated at every simulation step: the circuit then gets the exact signal, without
   * the straight line that joins the audio samples (which lowers the highs of the input a little:
   * 1.3 dB at 10 kHz). It is for measurements; `null` goes back to the input of `process`. The
   * value is in volts, times the input scale.
   */
  setSignal(signal: ((seconds: number) => number) | null): void {
    this.signal = signal;
  }

  /** Delay added by the decimation filter, in output samples (0 without oversampling). */
  get latencySamples(): number {
    return this.taps === null ? 0 : (this.taps.length - 1) / 2 / this.factor;
  }

  /** Simulation steps that did not converge (or gave a non-finite value) since the start. */
  get failedSteps(): number {
    return this.failed;
  }

  /** Simulation steps done since the start. */
  get totalSteps(): number {
    return this.samples;
  }

  /** The nets measured now, in the order of the buffers that `process` fills. */
  get probes(): readonly string[] {
    return this.probeNets;
  }

  /**
   * Chooses the nets to measure (at most `MAX_PROBES`). Throws, and changes nothing, if a net does
   * not exist. Each probe is the raw voltage of the net in volts, taken once per audio sample after
   * its last simulation step: it has no DC removal, level, limiter or filter, so it is not delayed
   * like the output is.
   */
  setProbes(nets: readonly string[]): void {
    if (nets.length > MAX_PROBES) {
      throw new RangeError(`At most ${MAX_PROBES} probes, got ${nets.length}`);
    }
    for (const net of nets) {
      if (!this.netIds.has(net)) this.solver.netVoltage(net); // throws CircuitError for an unknown net
    }
    this.probeNets = [...nets];
    this.probeLive = nets.map((net) => this.solver.hasNet(net));
  }

  private finish(y: number): number {
    const scaled = y * this.outputScale;
    return this.limiter ? limit(scaled) : scaled;
  }

  /** Changes the levels while running: volts per unit of input sample, units of output per volt. */
  setLevels(levels: { inputScale?: number; outputScale?: number }): void {
    const { inputScale, outputScale } = levels;
    if (inputScale !== undefined) {
      if (!Number.isFinite(inputScale) || inputScale < 0) {
        throw new RangeError(`inputScale must be a finite number >= 0, got ${inputScale}`);
      }
      this.inputScale = inputScale;
    }
    if (outputScale !== undefined) {
      if (!Number.isFinite(outputScale) || outputScale < 0) {
        throw new RangeError(`outputScale must be a finite number >= 0, got ${outputScale}`);
      }
      this.outputScale = outputScale;
    }
  }

  /** Changes a parameter of a component (a knob or a switch). The change is heard at the next block. */
  setParam(component: string, param: string, value: ParamValue): void {
    if (this.solver.hasComponent(component)) this.solver.setParam(component, param, value);
    else if (!this.circuit.components.some((c) => c.id === component)) {
      this.solver.setParam(component, param, value); // throws CircuitError for an unknown component
    }
    this.changed.set(`${component}\u0000${param}`, value);
    if (this.prune && this.footswitches.has(component) && param === 'engaged') this.reprune();
  }

  /**
   * Builds the solver again for the parts that count now. The state of the parts that stay is
   * kept; the parts that come back start from their operating point. If that fails, the solver
   * that was running goes on.
   */
  private reprune(): void {
    const active = pruneBypassed(this.compileCircuit());
    const key = this.keyOf(active);
    if (key === this.activeKey) return;
    try {
      const solver = this.build(active);
      const setInput =
        this.options.input === undefined
          ? null
          : solver.signalSetter(this.options.input.component, this.options.input.param);
      setInput?.(0);
      solver.solveDc();
      solver.restoreState(this.solver.captureState());
      this.solver = solver;
      this.setInput = setInput;
      this.activeKey = key;
      this.probeLive = this.probeNets.map((net) => solver.hasNet(net));
    } catch {
      // Keep the solver that is running: it has every part, so the sound is right, only slower.
    }
  }

  /** The circuit with the parameters that were set while running. */
  private compileCircuit(): CircuitDefinition {
    const components = this.circuit.components.map((c) => {
      let params: Record<string, ParamValue> | undefined;
      for (const [key, value] of this.changed) {
        const at = key.indexOf('\u0000');
        if (key.slice(0, at) !== c.id) continue;
        params ??= { ...c.params };
        params[key.slice(at + 1)] = value;
      }
      return params === undefined ? c : { ...c, params };
    });
    return { ...this.circuit, components };
  }

  /**
   * Processes a block: reads `input` (or silence if it is null) and writes `output`. They may be
   * different lengths only if the caller wants that; the output length sets the number of samples.
   * `probes`, if given, receives the voltage of each probed net (one buffer per net, the length of
   * `output` or more). Never throws and does not allocate memory.
   */
  process(
    input: Float32Array | null,
    output: Float32Array,
    probes?: readonly Float32Array[],
  ): void {
    const factor = this.factor;
    const taps = this.taps;
    const solver = this.solver;
    const history = this.history;
    for (let n = 0; n < output.length; n++) {
      const x = input === null ? 0 : (input[n] ?? 0) * this.inputScale;
      const safeX = Number.isFinite(x) ? x : 0;
      for (let k = 1; k <= factor; k++) {
        if (this.signal !== null) {
          const v = this.signal((this.samples + 1) / this.stepRate) * this.inputScale;
          this.setInput?.(Number.isFinite(v) ? v : 0);
        } else {
          this.setInput?.(this.previousInput + ((safeX - this.previousInput) * k) / factor);
        }
        solver.step();
        this.samples++;
        const v = solver.netVoltage(this.output) - this.dcOffset;
        let y = this.lastGood;
        if (solver.converged && Number.isFinite(v)) {
          y = v;
          this.lastGood = v;
        } else {
          this.failed++;
        }
        if (taps !== null) {
          history[this.position] = y;
          this.position = (this.position + 1) % history.length;
        } else {
          output[n] = this.finish(y);
        }
      }
      this.previousInput = safeX;
      if (probes !== undefined) {
        const count = Math.min(probes.length, this.probeNets.length);
        for (let p = 0; p < count; p++) {
          const v = this.probeLive[p] ? solver.netVoltage(this.probeNets[p]!) : 0;
          probes[p]![n] = Number.isFinite(v) ? v : 0;
        }
      }
      if (taps !== null) {
        // Newest value is at position - 1; tap 0 multiplies the oldest.
        let sum = 0;
        let index = this.position;
        for (let i = 0; i < taps.length; i++) {
          sum += taps[i]! * history[index]!;
          index = index + 1 === history.length ? 0 : index + 1;
        }
        output[n] = this.finish(sum);
      }
    }
  }
}
