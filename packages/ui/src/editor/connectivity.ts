import { onSegment, pointKey } from './geometry';
import type { Point } from './geometry';
import type { KindLookup } from './kinds';
import { pinPosition } from './schematic';
import type { ParamValue, Schematic } from './schematic';

/** Same shape as `CircuitDefinition` of `@insoundbench/core`, so it can be passed to the solver. */
export interface CircuitOutput {
  components: { id: string; type: string; params?: Record<string, ParamValue> }[];
  nets: { id: string; pins: { component: string; pin: string }[] }[];
}

export type IssueSeverity = 'error' | 'warning';

/**
 * Codes are stable: the interface translates them. `message` is in English, for logs and tests.
 *  - `empty-circuit`: no component.
 *  - `unknown-type`: a component of a type the editor does not know.
 *  - `no-ground`: no net named `gnd`.
 *  - `pin-unconnected`: a pin touches nothing.
 *  - `net-dangling` (warning): a net with a single pin.
 *  - `label-conflict`: two different names on the same net.
 *  - `source-shorted`: both pins of a source are on the same net.
 *  - `component-shorted` (warning): all pins of a component are on the same net.
 */
export type IssueCode =
  | 'empty-circuit'
  | 'unknown-type'
  | 'no-ground'
  | 'pin-unconnected'
  | 'net-dangling'
  | 'label-conflict'
  | 'source-shorted'
  | 'component-shorted';

export interface Issue {
  code: IssueCode;
  severity: IssueSeverity;
  message: string;
  component?: string;
  pin?: string;
  net?: string;
}

export interface Analysis {
  circuit: CircuitOutput;
  issues: Issue[];
  /** Net of every wire, by wire id (wires that touch no pin are not in the circuit). */
  wireNet: ReadonlyMap<string, string>;
  /** Net of every pin, by `component.pin`. */
  pinNet: ReadonlyMap<string, string>;
}

export function hasErrors(issues: readonly Issue[]): boolean {
  return issues.some((i) => i.severity === 'error');
}

class UnionFind {
  private readonly parent: number[] = [];
  add(): number {
    this.parent.push(this.parent.length);
    return this.parent.length - 1;
  }
  find(i: number): number {
    let root = i;
    while (this.parent[root] !== root) root = this.parent[root]!;
    let node = i;
    while (this.parent[node] !== root) {
      const next = this.parent[node]!;
      this.parent[node] = root;
      node = next;
    }
    return root;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[Math.max(ra, rb)] = Math.min(ra, rb);
  }
}

interface Group {
  pins: { component: string; pin: string }[];
  wires: string[];
  names: Set<string>;
}

/**
 * Finds the nets of a schematic. Things are connected when:
 *  - two wires share an end point, or an end point (or a pin, or a label) lies on a wire, which
 *    makes a T-junction (two wires that only cross are not connected);
 *  - a pin or a label is at the end of a wire, or at the same point as another pin;
 *  - two labels have the same name.
 */
export function analyze(s: Schematic, kinds: KindLookup): Analysis {
  const issues: Issue[] = [];
  const uf = new UnionFind();
  const index = new Map<string, number>();
  const points: Point[] = [];
  const at = (p: Point): number => {
    const key = pointKey(p);
    let i = index.get(key);
    if (i === undefined) {
      i = uf.add();
      index.set(key, i);
      points.push(p);
    }
    return i;
  };

  if (s.components.length === 0) {
    issues.push({
      code: 'empty-circuit',
      severity: 'error',
      message: 'The circuit has no component',
    });
  }

  const pinPoints: { component: string; pin: string; at: number }[] = [];
  for (const c of s.components) {
    const kind = kinds(c.type);
    if (kind === undefined) {
      issues.push({
        code: 'unknown-type',
        severity: 'error',
        message: `Component ${c.id} has an unknown type (${c.type})`,
        component: c.id,
      });
      continue;
    }
    for (const pin of kind.pins) {
      pinPoints.push({ component: c.id, pin: pin.id, at: at(pinPosition(kind, c, pin.id)) });
    }
  }

  const wireEnds = s.wires.map((w) => ({ id: w.id, a: at(w.a), b: at(w.b) }));
  const labelPoints = s.labels.map((l) => ({ name: l.name, at: at(l.at) }));

  for (const w of wireEnds) uf.union(w.a, w.b);
  // T-junctions: any point that lies on a wire is connected to it.
  for (let i = 0; i < points.length; i++) {
    for (let k = 0; k < s.wires.length; k++) {
      const w = s.wires[k]!;
      if (onSegment(points[i]!, w.a, w.b)) uf.union(i, wireEnds[k]!.a);
    }
  }
  // Labels with the same name are the same net.
  const firstWithName = new Map<string, number>();
  for (const l of labelPoints) {
    const first = firstWithName.get(l.name);
    if (first === undefined) firstWithName.set(l.name, l.at);
    else uf.union(first, l.at);
  }

  const groups = new Map<number, Group>();
  const group = (point: number): Group => {
    const root = uf.find(point);
    let g = groups.get(root);
    if (g === undefined) {
      g = { pins: [], wires: [], names: new Set() };
      groups.set(root, g);
    }
    return g;
  };
  for (const p of pinPoints) group(p.at).pins.push({ component: p.component, pin: p.pin });
  for (const w of wireEnds) group(w.a).wires.push(w.id);
  for (const l of labelPoints) group(l.at).names.add(l.name);

  // Net ids: the name of the label, or n1, n2, ... in order of the first pin.
  const reserved = new Set(s.labels.map((l) => l.name));
  let counter = 0;
  const generated = (): string => {
    for (;;) {
      const id = `n${++counter}`;
      if (!reserved.has(id)) return id;
    }
  };

  const nets: CircuitOutput['nets'] = [];
  const wireNet = new Map<string, string>();
  const pinNet = new Map<string, string>();
  const used = new Set<string>();
  const ordered = [...groups.values()]
    .filter((g) => g.pins.length > 0)
    .sort((a, b) => firstPinOrder(s, a) - firstPinOrder(s, b));

  for (const g of ordered) {
    const names = [...g.names].sort();
    let id: string;
    if (names.length === 0) id = generated();
    else id = names.includes('gnd') ? 'gnd' : names[0]!;
    if (names.length > 1) {
      issues.push({
        code: 'label-conflict',
        severity: 'error',
        message: `The same net has different names: ${names.join(', ')}`,
        net: id,
      });
    }
    if (used.has(id)) id = generated(); // two groups with the same name cannot happen; just in case
    used.add(id);
    nets.push({ id, pins: g.pins });
    for (const w of g.wires) wireNet.set(w, id);
    for (const p of g.pins) pinNet.set(`${p.component}.${p.pin}`, id);

    if (g.pins.length === 1) {
      const p = g.pins[0]!;
      if (g.wires.length === 0 && g.names.size === 0) {
        issues.push({
          code: 'pin-unconnected',
          severity: 'error',
          message: `Pin ${p.component}.${p.pin} is not connected`,
          component: p.component,
          pin: p.pin,
        });
      } else if (id !== 'gnd') {
        issues.push({
          code: 'net-dangling',
          severity: 'warning',
          message: `Net ${id} has a single pin (${p.component}.${p.pin})`,
          component: p.component,
          pin: p.pin,
          net: id,
        });
      }
    }
  }

  if (s.components.length > 0 && !nets.some((n) => n.id === 'gnd')) {
    issues.push({
      code: 'no-ground',
      severity: 'error',
      message: 'The circuit has no ground (net gnd)',
    });
  }

  for (const c of s.components) {
    const kind = kinds(c.type);
    if (kind === undefined || kind.pins.length < 2) continue;
    const ids = new Set(kind.pins.map((p) => pinNet.get(`${c.id}.${p.id}`)));
    if (ids.size !== 1) continue;
    const isSource = kind.category === 'source';
    issues.push({
      code: isSource ? 'source-shorted' : 'component-shorted',
      severity: isSource ? 'error' : 'warning',
      message: isSource
        ? `Source ${c.id} is short-circuited`
        : `All pins of ${c.id} are on the same net`,
      component: c.id,
    });
  }

  const components: CircuitOutput['components'] = s.components
    .filter((c) => kinds(c.type) !== undefined)
    .map((c) => {
      const out: CircuitOutput['components'][number] = { id: c.id, type: c.type };
      if (Object.keys(c.params).length > 0) out.params = { ...c.params };
      return out;
    });

  return { circuit: { components, nets }, issues, wireNet, pinNet };
}

/** Position of the first pin of a group in the list of components, to order the nets. */
function firstPinOrder(s: Schematic, g: Group): number {
  let best = Infinity;
  for (const pin of g.pins) {
    const ci = s.components.findIndex((c) => c.id === pin.component);
    best = Math.min(best, ci * 1000 + pinSlot(pin.pin));
  }
  return best;
}

function pinSlot(pin: string): number {
  let h = 0;
  for (let i = 0; i < pin.length; i++) h = (h * 31 + pin.charCodeAt(i)) % 997;
  return h;
}
