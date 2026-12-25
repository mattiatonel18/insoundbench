/**
 * Circuit compiler and modified nodal analysis (MNA) solver.
 *
 * Unknowns are ordered as [node voltages..., voltage-source branch currents...]. Ground is not an
 * unknown. A voltage source carries the current flowing from its `plus` pin through the source to
 * its `minus` pin (SPICE convention), so a battery that delivers power has a negative current.
 */
import { GROUND_NET, SUBCIRCUIT_TYPE_PREFIX } from '../format';
import type { CircuitDefinition, ParamValue } from '../format';
import type {
  ComponentPlugin,
  MatrixContext,
  NonlinearContext,
  ParamDefinition,
  PluginRegistry,
  RhsContext,
} from '../plugin';
import { CircuitError } from './errors';
import { luFactor, luSolve } from './matrix';
import type { LuFactorization } from './matrix';
import { DEFAULT_NEWTON, NonlinearNetwork } from './nonlinear';
import type { NewtonOptions, NonlinearDevice } from './nonlinear';

/** Default conductance from every node to ground, in siemens (1 pS). Keeps floating nodes at 0 V. */
export const DEFAULT_GMIN = 1e-12;

export interface SolverOptions {
  /**
   * Conductance added from every node to ground. A tiny value stops sub-networks without a path to
   * ground from making the matrix singular. Use 0 to disable it.
   */
  gmin?: number;
  /** Time step of the transient analysis in seconds. Default: 1 / 48000. */
  dt?: number;
  /** Newton-Raphson settings for circuits with nonlinear components. */
  newton?: Partial<NewtonOptions>;
  /**
   * How many times a time step whose Newton iteration does not converge may be halved (so up to
   * `2^maxSubdivisions` smaller steps), as SPICE does. A circuit that switches (a comparator, an
   * oscillator) has several solutions for a whole step; smaller steps find the right one and the
   * moment of the switch. Default 6. Use 0 to never subdivide.
   */
  maxSubdivisions?: number;
}

/** Newton iterations tried on a step that can still be divided, before dividing it. */
const SPLIT_ITERATIONS = 12;

/** Default for `SolverOptions.maxSubdivisions`. */
export const DEFAULT_MAX_SUBDIVISIONS = 6;

/** What is saved before a time step that may be repeated with smaller steps. */
interface Snapshot {
  states: Float64Array;
  x: Float64Array;
  xPrev: Float64Array;
  controls: Float64Array;
}

/** What a solver remembers from step to step: see `CircuitSolver.captureState`. */
export interface SolverState {
  /** Voltage at the last step and at the one before, by net id. */
  nets: Map<string, readonly [number, number]>;
  components: Map<string, { state: Float64Array; branches: number[] }>;
  /** Steps done, which is the time. */
  steps: number;
}

/** Default time step of the transient analysis: one sample at 48 kHz. */
export const DEFAULT_DT = 1 / 48000;

/** A component of the circuit, with its resolved parameters and its pins mapped to nodes. */
interface Instance {
  readonly id: string;
  readonly plugin: ComponentPlugin;
  readonly params: Map<string, ParamValue>;
  /** Node index by pin id. -1 is ground. */
  readonly nodes: Map<string, number>;
  readonly state: Float64Array;
  /** Index of its first voltage source among all voltage sources of the circuit. */
  vsBase: number;
  vsCount: number;
}

/** Arrays shared by the solver and the model contexts. Sized once the circuit is compiled. */
interface Workspace {
  /** Number of node unknowns (without ground). */
  n: number;
  /** Total number of unknowns: nodes plus voltage-source currents. */
  size: number;
  /** Time step of the current solve (`Infinity` in DC analysis). */
  dt: number;
  a: Float64Array;
  z: Float64Array;
  x: Float64Array;
  xPrev: Float64Array;
}

function pinNode(inst: Instance, pin: string): number {
  const node = inst.nodes.get(pin);
  if (node === undefined) {
    throw new Error(`Component ${inst.id} (${inst.plugin.id}) has no pin "${pin}"`);
  }
  return node;
}

function paramValue(inst: Instance, id: string): ParamValue {
  const value = inst.params.get(id);
  if (value === undefined) {
    throw new Error(`Component ${inst.id} (${inst.plugin.id}) has no parameter "${id}"`);
  }
  return value;
}

function numberParam(inst: Instance, id: string): number {
  const value = paramValue(inst, id);
  if (typeof value !== 'number') {
    throw new Error(`Parameter "${id}" of component ${inst.id} is not a number`);
  }
  return value;
}

function nodeVoltage(values: Float64Array, node: number): number {
  return node < 0 ? 0 : values[node]!;
}

class MatrixCtx implements MatrixContext {
  dt = Infinity;
  /** When true, only voltage sources are counted and nothing is written. */
  dry = false;
  /** Voltage sources added so far by the current instance. */
  localVs = 0;
  private current: Instance | undefined;
  private readonly ws: Workspace;

  constructor(ws: Workspace) {
    this.ws = ws;
  }

  use(inst: Instance): void {
    this.current = inst;
    this.localVs = 0;
  }

  private get inst(): Instance {
    if (this.current === undefined) throw new Error('No component selected');
    return this.current;
  }

  private add(row: number, col: number, value: number): void {
    if (row < 0 || col < 0) return;
    const k = row * this.ws.size + col;
    this.ws.a[k] = this.ws.a[k]! + value;
  }

  param(id: string): ParamValue {
    return paramValue(this.inst, id);
  }

  numberParam(id: string): number {
    return numberParam(this.inst, id);
  }

  voltage(pin: string): number {
    return nodeVoltage(this.ws.x, pinNode(this.inst, pin));
  }

  addConductance(pinA: string, pinB: string, siemens: number): void {
    if (this.dry) return;
    const a = pinNode(this.inst, pinA);
    const b = pinNode(this.inst, pinB);
    this.add(a, a, siemens);
    this.add(b, b, siemens);
    this.add(a, b, -siemens);
    this.add(b, a, -siemens);
  }

  addTransconductance(
    outPlus: string,
    outMinus: string,
    inPlus: string,
    inMinus: string,
    siemens: number,
  ): void {
    if (this.dry) return;
    const op = pinNode(this.inst, outPlus);
    const om = pinNode(this.inst, outMinus);
    const ip = pinNode(this.inst, inPlus);
    const im = pinNode(this.inst, inMinus);
    this.add(op, ip, siemens);
    this.add(op, im, -siemens);
    this.add(om, ip, -siemens);
    this.add(om, im, siemens);
  }

  addVoltageSource(plus: string, minus: string): number {
    const local = this.localVs++;
    if (this.dry) return local;
    const p = pinNode(this.inst, plus);
    const m = pinNode(this.inst, minus);
    const row = this.ws.n + this.inst.vsBase + local;
    this.add(row, p, 1);
    this.add(row, m, -1);
    this.add(p, row, 1);
    this.add(m, row, -1);
    return local;
  }
}

class RhsCtx implements RhsContext {
  dt = Infinity;
  time = 0;
  /** Factor applied to the independent sources: 1, except while source stepping finds the DC point. */
  sourceScale = 1;
  private current: Instance | undefined;
  private readonly ws: Workspace;

  constructor(ws: Workspace) {
    this.ws = ws;
  }

  use(inst: Instance): void {
    this.current = inst;
  }

  private get inst(): Instance {
    if (this.current === undefined) throw new Error('No component selected');
    return this.current;
  }

  get state(): Float64Array {
    return this.inst.state;
  }

  param(id: string): ParamValue {
    return paramValue(this.inst, id);
  }

  numberParam(id: string): number {
    return numberParam(this.inst, id);
  }

  voltage(pin: string): number {
    return nodeVoltage(this.ws.x, pinNode(this.inst, pin));
  }

  previousVoltage(pin: string): number {
    return nodeVoltage(this.ws.xPrev, pinNode(this.inst, pin));
  }

  addCurrent(fromPin: string, toPin: string, amps: number): void {
    const from = pinNode(this.inst, fromPin);
    const to = pinNode(this.inst, toPin);
    amps *= this.sourceScale;
    if (from >= 0) this.ws.z[from] = this.ws.z[from]! - amps;
    if (to >= 0) this.ws.z[to] = this.ws.z[to]! + amps;
  }

  setVoltage(index: number, volts: number): void {
    const inst = this.inst;
    if (!Number.isInteger(index) || index < 0 || index >= inst.vsCount) {
      throw new RangeError(`Component ${inst.id} has no voltage source with index ${index}`);
    }
    this.ws.z[this.ws.n + inst.vsBase + index] = volts * this.sourceScale;
  }
}

/** Context given to the nonlinear part of one component: its parameters, tied to that instance. */
class InstanceCtx implements NonlinearContext {
  private readonly inst: Instance;
  private readonly ws: Workspace;

  constructor(inst: Instance, ws: Workspace) {
    this.inst = inst;
    this.ws = ws;
  }

  get dt(): number {
    return this.ws.dt;
  }

  get state(): Float64Array {
    return this.inst.state;
  }

  param(id: string): ParamValue {
    return paramValue(this.inst, id);
  }

  numberParam(id: string): number {
    return numberParam(this.inst, id);
  }

  voltage(pin: string): number {
    return nodeVoltage(this.ws.x, pinNode(this.inst, pin));
  }
}

/** Throws `CircuitError('invalid-param')` if `value` is not valid for `def`. */
export function checkParam(owner: string, def: ParamDefinition, value: ParamValue): void {
  const fail = (why: string): never => {
    throw new CircuitError('invalid-param', `Parameter "${def.id}" of ${owner}: ${why}`);
  };
  if (def.kind === 'boolean') {
    if (typeof value !== 'boolean') fail('expected true or false');
  } else if (def.kind === 'choice') {
    if (typeof value !== 'string' || !(def.choices ?? []).includes(value)) {
      fail(`expected one of: ${(def.choices ?? []).join(', ')}`);
    }
  } else {
    if (typeof value !== 'number' || !Number.isFinite(value)) fail('expected a finite number');
    const v = value as number;
    if (def.min !== undefined && v < def.min) fail(`${v} is below the minimum ${def.min}`);
    if (def.max !== undefined && v > def.max) fail(`${v} is above the maximum ${def.max}`);
  }
}

/**
 * A compiled circuit that can be solved. The constructor checks the description and maps nets to
 * nodes; it throws `CircuitError` for any problem it finds. Changing a parameter with `setParam`
 * does not recompile: the matrix is rebuilt and factorized again at the next solve.
 */
/** Limits of the source stepping: solves, and the smallest step of the sources (a fraction of them). */
const SOURCE_STEPPING_SOLVES = 400;
const SOURCE_STEPPING_MIN_STEP = 1e-4;

export class CircuitSolver {
  private readonly instances = new Map<string, Instance>();
  private readonly netIndex = new Map<string, number>();
  private readonly gmin: number;
  private readonly dt: number;
  private readonly newton: NewtonOptions;
  private readonly maxSubdivisions: number;
  /** One snapshot per level of subdivision, made when the solver is compiled. */
  private snapshots: Snapshot[] = [];
  /**
   * Factorizations for the time steps used so far (the step and its halves), so that a divided
   * step does not factorize again every time. Cleared when a parameter changes.
   */
  private readonly factorCache = new Map<
    number,
    { factor: LuFactorization; prepared: { z: Float64Array; k: Float64Array } }
  >();
  private ok = true;
  private stepSolves = 0;
  private stepIterations = 0;
  /** All components as an array, to loop without creating iterators in the audio path. */
  private list: Instance[] = [];
  /** The nonlinear parts of the circuit, or null if every component is linear. */
  private network: NonlinearNetwork | null = null;
  private stepCount = 0;
  private readonly ws: Workspace = {
    n: 0,
    size: 0,
    dt: Infinity,
    a: new Float64Array(0),
    z: new Float64Array(0),
    x: new Float64Array(0),
    xPrev: new Float64Array(0),
  };
  private readonly matrixCtx = new MatrixCtx(this.ws);
  private readonly rhsCtx = new RhsCtx(this.ws);
  private factor: LuFactorization | null = null;
  private factoredDt = Number.NaN;
  private dirty = true;

  constructor(circuit: CircuitDefinition, registry: PluginRegistry, options: SolverOptions = {}) {
    const gmin = options.gmin ?? DEFAULT_GMIN;
    if (!Number.isFinite(gmin) || gmin < 0) {
      throw new RangeError(`gmin must be a finite number >= 0, got ${gmin}`);
    }
    this.gmin = gmin;
    const dt = options.dt ?? DEFAULT_DT;
    if (!Number.isFinite(dt) || dt <= 0) {
      throw new RangeError(`dt must be a finite number > 0, got ${dt}`);
    }
    this.dt = dt;
    this.newton = { ...DEFAULT_NEWTON, ...options.newton };
    if (!Number.isInteger(this.newton.maxIterations) || this.newton.maxIterations < 1) {
      throw new RangeError('newton.maxIterations must be an integer >= 1');
    }

    this.maxSubdivisions = options.maxSubdivisions ?? DEFAULT_MAX_SUBDIVISIONS;
    if (
      !Number.isInteger(this.maxSubdivisions) ||
      this.maxSubdivisions < 0 ||
      this.maxSubdivisions > 10
    ) {
      throw new RangeError('maxSubdivisions must be an integer from 0 to 10');
    }

    this.addComponents(circuit, registry);
    this.connectNets(circuit);
    this.allocate();
  }

  private addComponents(circuit: CircuitDefinition, registry: PluginRegistry): void {
    for (const c of circuit.components) {
      if (this.instances.has(c.id)) {
        throw new CircuitError('duplicate-component', `Duplicate component id "${c.id}"`);
      }
      if (c.type.startsWith(SUBCIRCUIT_TYPE_PREFIX)) {
        throw new CircuitError(
          'subcircuit-not-flattened',
          `Component ${c.id} is a subcircuit instance (${c.type}); flatten the circuit first`,
        );
      }
      const plugin = registry.get(c.type);
      if (plugin === undefined) {
        throw new CircuitError(
          'unknown-component-type',
          `Component ${c.id}: unknown type ${c.type}`,
        );
      }
      if (plugin.model.nonlinear && plugin.model.ports === undefined) {
        throw new CircuitError(
          'unsupported-model',
          `Component ${c.id} (${c.type}) is nonlinear but declares no \`ports\``,
        );
      }

      const params = new Map<string, ParamValue>();
      for (const def of plugin.params) params.set(def.id, def.default);
      for (const [id, value] of Object.entries(c.params ?? {})) {
        const def = plugin.params.find((p) => p.id === id);
        if (def === undefined) {
          throw new CircuitError('invalid-param', `Component ${c.id}: unknown parameter "${id}"`);
        }
        checkParam(`component ${c.id}`, def, value);
        params.set(id, value);
      }

      this.instances.set(c.id, {
        id: c.id,
        plugin,
        params,
        nodes: new Map(),
        state: new Float64Array(plugin.model.stateSize),
        vsBase: 0,
        vsCount: 0,
      });
    }
  }

  private connectNets(circuit: CircuitDefinition): void {
    let nodeCount = 0;
    let hasGround = false;

    for (const net of circuit.nets) {
      if (this.netIndex.has(net.id)) {
        throw new CircuitError('duplicate-net', `Duplicate net id "${net.id}"`);
      }
      let node: number;
      if (net.id === GROUND_NET) {
        node = -1;
        hasGround = true;
      } else {
        node = nodeCount++;
      }
      this.netIndex.set(net.id, node);

      for (const ref of net.pins) {
        const inst = this.instances.get(ref.component);
        if (inst === undefined) {
          throw new CircuitError(
            'unknown-component',
            `Net ${net.id} refers to unknown component "${ref.component}"`,
          );
        }
        if (!inst.plugin.pins.some((p) => p.id === ref.pin)) {
          throw new CircuitError(
            'unknown-pin',
            `Net ${net.id}: component ${ref.component} (${inst.plugin.id}) has no pin "${ref.pin}"`,
          );
        }
        if (inst.nodes.has(ref.pin)) {
          throw new CircuitError(
            'pin-in-multiple-nets',
            `Pin ${ref.component}.${ref.pin} appears more than once in the nets`,
          );
        }
        inst.nodes.set(ref.pin, node);
      }
    }

    if (!hasGround) {
      throw new CircuitError('no-ground', `The circuit has no ground net ("${GROUND_NET}")`);
    }
    for (const inst of this.instances.values()) {
      for (const pin of inst.plugin.pins) {
        if (!inst.nodes.has(pin.id)) {
          throw new CircuitError(
            'pin-not-connected',
            `Pin ${inst.id}.${pin.id} is not connected to any net`,
          );
        }
      }
    }
    if (nodeCount === 0) {
      throw new CircuitError('empty-circuit', 'The circuit has no node other than ground');
    }
    this.ws.n = nodeCount;
  }

  /** Counts the voltage sources, then sizes the arrays of the workspace. */
  private allocate(): void {
    const ctx = this.matrixCtx;
    this.list = [...this.instances.values()];
    ctx.dry = true;
    let total = 0;
    for (const inst of this.list) {
      ctx.use(inst);
      inst.plugin.model.stampMatrix(ctx);
      inst.vsBase = total;
      inst.vsCount = ctx.localVs;
      total += inst.vsCount;
    }
    ctx.dry = false;

    const ws = this.ws;
    ws.size = ws.n + total;
    ws.a = new Float64Array(ws.size * ws.size);
    ws.z = new Float64Array(ws.size);
    ws.x = new Float64Array(ws.size);
    ws.xPrev = new Float64Array(ws.size);

    const devices: NonlinearDevice[] = [];
    for (const inst of this.list) {
      const ports = inst.plugin.model.ports;
      if (ports === undefined) continue;
      devices.push({
        id: inst.id,
        ports,
        ctx: new InstanceCtx(inst, ws),
        controlPlus: ports.controls.map((c) => pinNode(inst, c.plus)),
        controlMinus: ports.controls.map((c) => pinNode(inst, c.minus)),
        outputFrom: ports.outputs.map((o) => pinNode(inst, o.from)),
        outputTo: ports.outputs.map((o) => pinNode(inst, o.to)),
      });
    }
    this.network = devices.length > 0 ? new NonlinearNetwork(devices, ws.size, this.newton) : null;

    this.snapshots = [];
    if (this.network !== null) {
      const stateTotal = this.list.reduce((sum, inst) => sum + inst.state.length, 0);
      for (let level = 0; level < this.maxSubdivisions; level++) {
        this.snapshots.push({
          states: new Float64Array(stateTotal),
          x: new Float64Array(ws.size),
          xPrev: new Float64Array(ws.size),
          controls: new Float64Array(this.network.controlCount),
        });
      }
    }
  }

  private save(level: number): void {
    const snapshot = this.snapshots[level]!;
    let at = 0;
    for (const inst of this.list) {
      snapshot.states.set(inst.state, at);
      at += inst.state.length;
    }
    snapshot.x.set(this.ws.x);
    snapshot.xPrev.set(this.ws.xPrev);
    this.network!.saveControls(snapshot.controls);
  }

  private restore(level: number): void {
    const snapshot = this.snapshots[level]!;
    let at = 0;
    for (const inst of this.list) {
      inst.state.set(snapshot.states.subarray(at, at + inst.state.length));
      at += inst.state.length;
    }
    this.ws.x.set(snapshot.x);
    this.ws.xPrev.set(snapshot.xPrev);
    this.network!.restoreControls(snapshot.controls);
  }

  /** Builds the matrix for time step `dt` and factorizes it. */
  private refactor(dt: number): LuFactorization {
    const ws = this.ws;
    const ctx = this.matrixCtx;
    ws.a.fill(0);
    ctx.dt = dt;
    for (const inst of this.list) {
      ctx.use(inst);
      inst.plugin.model.stampMatrix(ctx);
      if (ctx.localVs !== inst.vsCount) {
        throw new Error(`Component ${inst.id} changed its number of voltage sources`);
      }
    }
    for (let i = 0; i < ws.n; i++) {
      ws.a[i * ws.size + i] = ws.a[i * ws.size + i]! + this.gmin;
    }
    this.factor = luFactor(ws.a, ws.size);
    this.network?.prepare(this.factor);
    this.factoredDt = dt;
    this.dirty = false;
    if (this.network !== null && this.maxSubdivisions > 0) {
      this.factorCache.set(dt, { factor: this.factor, prepared: this.network.preparedCopy() });
    }
    return this.factor;
  }

  private solve(time: number, dt: number, iterationLimit = Infinity): void {
    let factor = this.factor;
    if (this.dirty || factor === null || this.factoredDt !== dt) {
      const cached = this.dirty ? undefined : this.factorCache.get(dt);
      if (cached !== undefined && this.network !== null) {
        factor = cached.factor;
        this.factor = factor;
        this.network.loadPrepared(cached.prepared);
        this.factoredDt = dt;
      } else {
        factor = this.refactor(dt);
      }
    }
    const ws = this.ws;
    const ctx = this.rhsCtx;
    ws.z.fill(0);
    ctx.time = time;
    ctx.dt = dt;
    ws.dt = dt;
    for (let i = 0; i < this.list.length; i++) {
      const inst = this.list[i]!;
      ctx.use(inst);
      inst.plugin.model.stampRhs(ctx);
    }
    luSolve(factor, ws.z, ws.x);
    this.network?.solve(ws.x, iterationLimit);
  }

  /**
   * Solves the DC operating point (capacitors open, time 0) and makes it the starting state of the
   * transient analysis: the time goes back to 0 and the state of every component is reset.
   */
  solveDc(): void {
    this.stepCount = 0;
    for (const inst of this.list) inst.state.fill(0);
    this.network?.reset();
    this.stepSolves = 1;
    this.stepIterations = 0;
    this.solve(0, Infinity);
    if (this.network !== null && !this.network.converged) this.sourceStepping();
    this.ok = this.network === null || this.network.converged;
    // Let components start their state from the operating point (dt is infinite here).
    this.commitAll();
    this.ws.xPrev.set(this.ws.x);
    if (this.network !== null && !this.network.converged) {
      throw new CircuitError(
        'no-convergence',
        `The nonlinear solver did not converge in ${this.newton.maxIterations} iterations`,
      );
    }
  }

  /**
   * Second try at the DC point when Newton's method does not converge from zero volts: the independent
   * sources are turned up from nothing to their value, and every solve starts from the one before.
   * With the sources at zero the circuit is dead (the solution is zero), and a small step of the
   * sources moves the solution a little, so each solve is an easy one. A step that does not converge
   * is made smaller. The result is a converged solution at full sources, or not converged at all.
   */
  private sourceStepping(): void {
    const network = this.network!;
    const ctx = this.rhsCtx;
    const saved = new Float64Array(network.controlCount);
    network.reset();
    let reached = 0;
    let step = 0.1;
    try {
      for (let attempt = 0; attempt < SOURCE_STEPPING_SOLVES && reached < 1; attempt++) {
        network.saveControls(saved);
        const target = Math.min(1, reached + step);
        ctx.sourceScale = target;
        this.solve(0, Infinity);
        if (network.converged) {
          reached = target;
          step = Math.min(0.25, step * 1.5);
        } else {
          network.restoreControls(saved);
          step /= 2;
          if (step < SOURCE_STEPPING_MIN_STEP) break;
        }
      }
    } finally {
      ctx.sourceScale = 1;
    }
    if (reached < 1) {
      // Not found: leave a plain failure at full sources, as if stepping had not been tried.
      this.solve(0, Infinity);
    }
  }

  /**
   * False if the last solve of a circuit with nonlinear components did not converge. `step()` never
   * throws in that case (it runs in the audio thread): it uses the best estimate and sets this.
   */
  get converged(): boolean {
    return this.ok;
  }

  /** Newton iterations used by the last step, all its smaller steps included (0 for a linear circuit). */
  get newtonIterations(): number {
    return this.stepIterations;
  }

  /** How many solves the last step took: 1, or more if it was divided into smaller steps. */
  get substeps(): number {
    return this.stepSolves;
  }

  /**
   * Advances the transient analysis by one time step (`dt`). Without a previous `solveDc` it starts
   * from zero volts everywhere (uncharged capacitors). Does not allocate memory, except the first
   * time a divided step needs a factorization it does not have yet.
   */
  step(): void {
    this.stepCount++;
    this.ok = true;
    this.stepSolves = 0;
    this.stepIterations = 0;
    this.advance((this.stepCount - 1) * this.dt, this.dt, 0);
  }

  /**
   * Advances from `t0` by `h`. If the nonlinear solve does not converge, the state from before is
   * put back and the interval is done again in two halves (at most `maxSubdivisions` times, and
   * with a limit on the solves of one step, so a hopeless circuit cannot take the audio thread).
   */
  private advance(t0: number, h: number, level: number): void {
    const network = this.network;
    const canSplit =
      network !== null &&
      level < this.maxSubdivisions &&
      this.stepSolves < 2 << this.maxSubdivisions;
    if (canSplit) this.save(level);
    // A step that can be divided gives up sooner: smaller steps converge in a few iterations.
    this.solve(t0 + h, h, canSplit ? SPLIT_ITERATIONS : Infinity);
    this.stepSolves++;
    if (network !== null) this.stepIterations += network.iterations;
    if (canSplit && !network!.converged) {
      this.restore(level);
      this.advance(t0, h / 2, level + 1);
      this.advance(t0 + h / 2, h / 2, level + 1);
      return;
    }
    if (network !== null && !network.converged) this.ok = false;
    this.commitAll();
    this.ws.xPrev.set(this.ws.x);
  }

  /** Calls `commit` of every component with the solution just found. */
  private commitAll(): void {
    const ctx = this.rhsCtx;
    for (let i = 0; i < this.list.length; i++) {
      const inst = this.list[i]!;
      ctx.use(inst);
      inst.plugin.model.commit?.(ctx);
    }
  }

  /** Time of the last solve in seconds (0 after `solveDc`). */
  get time(): number {
    return this.stepCount * this.dt;
  }

  /** Voltage of a net in volts, from the last solve. `gnd` is always 0. */
  netVoltage(netId: string): number {
    const node = this.netIndex.get(netId);
    if (node === undefined) throw new CircuitError('unknown-net', `Unknown net "${netId}"`);
    return nodeVoltage(this.ws.x, node);
  }

  /**
   * Current of a voltage source of a component, in amperes, from the last solve. It flows from the
   * `plus` pin through the source to the `minus` pin.
   */
  branchCurrent(componentId: string, index = 0): number {
    const inst = this.getInstance(componentId);
    if (!Number.isInteger(index) || index < 0 || index >= inst.vsCount) {
      throw new RangeError(`Component ${componentId} has no voltage source with index ${index}`);
    }
    return this.ws.x[this.ws.n + inst.vsBase + index]!;
  }

  /**
   * Current of an output of the nonlinear part of a component (such as a diode, from anode to
   * cathode), in amperes, from the last solve. It allocates memory: use it a few times per
   * second (to light an LED), not at every sample.
   */
  portCurrent(componentId: string, output = 0): number {
    const inst = this.getInstance(componentId);
    const ports = inst.plugin.model.ports;
    if (
      ports === undefined ||
      !Number.isInteger(output) ||
      output < 0 ||
      output >= ports.outputs.length
    ) {
      throw new RangeError(`Component ${componentId} has no nonlinear output with index ${output}`);
    }
    const ws = this.ws;
    const v = Float64Array.from(
      ports.controls,
      (c) => nodeVoltage(ws.x, pinNode(inst, c.plus)) - nodeVoltage(ws.x, pinNode(inst, c.minus)),
    );
    const i = new Float64Array(ports.outputs.length);
    ports.evaluate(new InstanceCtx(inst, ws), v, i, new Float64Array(i.length * v.length));
    return i[output]!;
  }

  /** True if the circuit has a net with this id. */
  hasNet(netId: string): boolean {
    return this.netIndex.has(netId);
  }

  /** True if the circuit has a component with this id. */
  hasComponent(componentId: string): boolean {
    return this.instances.has(componentId);
  }

  /** Number of components of the compiled circuit. */
  get componentCount(): number {
    return this.list.length;
  }

  /**
   * Copies what the solver remembers from step to step (the state of the components, the voltages
   * of the nets, the currents of the voltage sources, the time), by the ids of the nets and the
   * components, so a solver compiled from another circuit can take over: see `restoreState`.
   */
  captureState(): SolverState {
    const ws = this.ws;
    const nets: SolverState['nets'] = new Map();
    for (const [id, node] of this.netIndex) {
      if (node >= 0) nets.set(id, [ws.x[node]!, ws.xPrev[node]!]);
    }
    const components: SolverState['components'] = new Map();
    for (const inst of this.list) {
      const branches: number[] = [];
      for (let k = 0; k < inst.vsCount; k++) {
        branches.push(ws.x[ws.n + inst.vsBase + k]!, ws.xPrev[ws.n + inst.vsBase + k]!);
      }
      components.set(inst.id, { state: Float64Array.from(inst.state), branches });
    }
    return { nets, components, steps: this.stepCount };
  }

  /**
   * Puts back what `captureState` copied, for the nets and components that this circuit has too
   * (with the same size of state). The rest is left as it is, for example after `solveDc`.
   */
  restoreState(state: SolverState): void {
    const ws = this.ws;
    for (const [id, [x, xPrev]] of state.nets) {
      const node = this.netIndex.get(id);
      if (node === undefined || node < 0) continue;
      ws.x[node] = x;
      ws.xPrev[node] = xPrev;
    }
    for (const inst of this.list) {
      const saved = state.components.get(inst.id);
      if (saved === undefined) continue;
      if (saved.state.length === inst.state.length) inst.state.set(saved.state);
      if (saved.branches.length === inst.vsCount * 2) {
        for (let k = 0; k < inst.vsCount; k++) {
          ws.x[ws.n + inst.vsBase + k] = saved.branches[2 * k]!;
          ws.xPrev[ws.n + inst.vsBase + k] = saved.branches[2 * k + 1]!;
        }
      }
    }
    this.stepCount = state.steps;
  }

  /** Changes a parameter. The circuit is not recompiled; the matrix is rebuilt at the next solve. */
  setParam(componentId: string, paramId: string, value: ParamValue): void {
    const inst = this.getInstance(componentId);
    const def = inst.plugin.params.find((p) => p.id === paramId);
    if (def === undefined) {
      throw new CircuitError(
        'invalid-param',
        `Component ${componentId}: unknown parameter "${paramId}"`,
      );
    }
    checkParam(`component ${componentId}`, def, value);
    inst.params.set(paramId, value);
    this.dirty = true;
    this.factorCache.clear();
  }

  /**
   * Returns a function that sets a numeric parameter without rebuilding the matrix, to feed a
   * signal (such as the audio input) at every sample. Only use it for a parameter that the model
   * reads in `stampRhs` (the value of a source): a parameter that `stampMatrix` reads would not
   * take effect until the next `setParam`. The returned function does not allocate memory.
   */
  signalSetter(componentId: string, paramId: string): (value: number) => void {
    const inst = this.getInstance(componentId);
    const def = inst.plugin.params.find((p) => p.id === paramId);
    if (def === undefined) {
      throw new CircuitError(
        'invalid-param',
        `Component ${componentId}: unknown parameter "${paramId}"`,
      );
    }
    if (typeof def.default !== 'number') {
      throw new CircuitError(
        'invalid-param',
        `Component ${componentId}: parameter "${paramId}" is not a number`,
      );
    }
    const params = inst.params;
    return (value) => {
      params.set(paramId, value);
    };
  }

  private getInstance(componentId: string): Instance {
    const inst = this.instances.get(componentId);
    if (inst === undefined) {
      throw new CircuitError('unknown-component', `Unknown component "${componentId}"`);
    }
    return inst;
  }
}
