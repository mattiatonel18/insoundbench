/**
 * What changed between the circuit that is playing and the one in the editor: nothing, only values
 * of live parameters (knobs and switches: they can be sent to the engine), or something else (the
 * sound has to be restarted).
 */
import type { CircuitDefinition, ParamValue } from './core';

export interface ParamChange {
  component: string;
  param: string;
  value: ParamValue;
}

export type CircuitChange =
  | { kind: 'same' }
  | { kind: 'params'; changes: ParamChange[] }
  | { kind: 'structure' };

/** What is known about a parameter of a component type: if it is live, and its default value. */
export type ParamInfo = (
  type: string,
  param: string,
) => { live: boolean; default: ParamValue } | undefined;

function netsKey(circuit: CircuitDefinition): string {
  return JSON.stringify(
    circuit.nets
      .map((net) => [net.id, net.pins.map((p) => `${p.component}.${p.pin}`).sort()] as const)
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
  );
}

export function diffCircuits(
  previous: CircuitDefinition,
  next: CircuitDefinition,
  info: ParamInfo,
): CircuitChange {
  if (previous.components.length !== next.components.length) return { kind: 'structure' };
  if (netsKey(previous) !== netsKey(next)) return { kind: 'structure' };
  const before = new Map(previous.components.map((c) => [c.id, c]));
  const changes: ParamChange[] = [];
  for (const c of next.components) {
    const old = before.get(c.id);
    if (old === undefined || old.type !== c.type) return { kind: 'structure' };
    const names = new Set([...Object.keys(old.params ?? {}), ...Object.keys(c.params ?? {})]);
    for (const name of names) {
      const known = info(c.type, name);
      if (known === undefined) return { kind: 'structure' };
      const a = old.params?.[name] ?? known.default;
      const b = c.params?.[name] ?? known.default;
      if (a === b) continue;
      if (!known.live) return { kind: 'structure' };
      changes.push({ component: c.id, param: name, value: b });
    }
  }
  return changes.length === 0 ? { kind: 'same' } : { kind: 'params', changes };
}
