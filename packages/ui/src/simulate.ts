import type { CircuitDefinition } from './core';
import {
  CircuitError,
  CircuitSolver,
  SingularMatrixError,
  createPluginRegistry,
  registerCorePlugins,
} from './core';

export type OperatingPointFailure = 'singular' | 'no-convergence' | 'invalid';

export type OperatingPoint =
  | {
      ok: true;
      /** Voltage of every net, in volts (ground is 0). */
      voltages: { net: string; volts: number }[];
      /** Current delivered by each voltage source, in amperes (positive when it gives power). */
      currents: { component: string; amps: number }[];
    }
  | { ok: false; reason: OperatingPointFailure; message: string };

const SOURCE_TYPES = new Set(['core/voltage-source', 'core/sine-source']);

/**
 * DC solution of a circuit: capacitors are open, sources have their value at time 0. Never
 * throws: a circuit without a unique solution (a floating node, two sources in parallel) or that
 * does not converge gives `ok: false`.
 */
export function solveOperatingPoint(circuit: CircuitDefinition): OperatingPoint {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  try {
    const solver = new CircuitSolver(circuit, registry);
    solver.solveDc();
    const voltages = circuit.nets.map((net) => ({
      net: net.id,
      volts: net.id === 'gnd' ? 0 : solver.netVoltage(net.id),
    }));
    const currents = circuit.components
      .filter((c) => SOURCE_TYPES.has(c.type))
      .map((c) => ({ component: c.id, amps: -solver.branchCurrent(c.id) + 0 }));
    return { ok: true, voltages, currents };
  } catch (error) {
    if (error instanceof SingularMatrixError) {
      return { ok: false, reason: 'singular', message: error.message };
    }
    if (error instanceof CircuitError) {
      return {
        ok: false,
        reason: error.code === 'no-convergence' ? 'no-convergence' : 'invalid',
        message: error.message,
      };
    }
    throw error;
  }
}
