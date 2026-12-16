import {
  GROUND_NET,
  SUBCIRCUIT_TYPE_PREFIX,
  type CircuitDefinition,
  type ComponentInstance,
  type Net,
  type ParamTarget,
  type ParamValue,
  type PinRef,
  type SubcircuitDefinition,
} from '../format';
import { CircuitError } from './errors';

/** The subcircuit definitions of a file, by id. */
export type SubcircuitTable = Readonly<Record<string, SubcircuitDefinition>>;

/** How deep subcircuits can contain subcircuits (a guard that also stops a cycle early). */
export const MAX_SUBCIRCUIT_DEPTH = 16;

/** The character between the id of an instance and the id of a part inside it: `S1.R1`. */
export const SUBCIRCUIT_SEPARATOR = '.';

type Overrides = ReadonlyMap<string, Record<string, ParamValue>>;

/**
 * Replaces every subcircuit instance with the parts of its definition, so the solver sees a plain
 * circuit. A part inside an instance `S1` is named `S1.R1`, and a net inside it `S1.n1`; the ground
 * (`gnd`) is the same everywhere. A port of an instance joins the net that is connected to the pin
 * of the instance with the net of the definition that the port is bound to. The result has the
 * same nets as the input (a net keeps its id), plus the inner nets that no outer net joins.
 *
 * Throws a `CircuitError` for an unknown subcircuit (`unknown-subcircuit`), a subcircuit that
 * contains itself (`subcircuit-cycle`), a pin that is not a port (`unknown-pin`), a port bound to a
 * net that does not exist (`unknown-net`) and a parameter the definition does not expose
 * (`invalid-param`).
 */
export function flattenCircuit(
  circuit: CircuitDefinition,
  subcircuits: SubcircuitTable = {},
): CircuitDefinition {
  if (!circuit.components.some((c) => c.type.startsWith(SUBCIRCUIT_TYPE_PREFIX))) {
    return circuit; // nothing to do: the same object
  }
  const flat = new Flattener(subcircuits);
  flat.expand(circuit, '', new Map(), []);
  return flat.result();
}

class Flattener {
  private readonly components: ComponentInstance[] = [];
  /** Net keys in the order they were met, and their pins. */
  private readonly order: string[] = [];
  private readonly pins = new Map<string, PinRef[]>();
  private readonly parent = new Map<string, string>();
  private readonly rank = new Map<string, number>();
  /** How many instances deep each net is: an outer net is the name of the joined nets. */
  private readonly depth = new Map<string, number>();

  constructor(private readonly subcircuits: SubcircuitTable) {}

  private find(key: string): string {
    let root = key;
    for (let next = this.parent.get(root); next !== undefined && next !== root;) {
      root = next;
      next = this.parent.get(root);
    }
    // Path compression.
    for (let k = key; k !== root;) {
      const next = this.parent.get(k) ?? root;
      this.parent.set(k, root);
      k = next;
    }
    return root;
  }

  private add(key: string, depth: number): void {
    if (!this.parent.has(key)) {
      this.depth.set(key, key === GROUND_NET ? 0 : depth);
      this.parent.set(key, key);
      this.rank.set(key, this.order.length);
      this.order.push(key);
      this.pins.set(key, []);
    }
  }

  private union(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    // The ground is always the root; otherwise the key that was met first.
    const keep = this.outer(ra, rb);
    const drop = keep === ra ? rb : ra;
    this.parent.set(drop, keep);
  }

  /** Of two net keys, the one the joined net is named after: the ground, else the least deep. */
  private outer(a: string, b: string): string {
    if (a === GROUND_NET || b === GROUND_NET) return GROUND_NET;
    const da = this.depth.get(a) ?? 0;
    const db = this.depth.get(b) ?? 0;
    if (da !== db) return da < db ? a : b;
    return (this.rank.get(a) ?? 0) < (this.rank.get(b) ?? 0) ? a : b;
  }

  private netKey(prefix: string, net: string): string {
    return net === GROUND_NET ? GROUND_NET : prefix + net;
  }

  expand(
    def: CircuitDefinition,
    prefix: string,
    overrides: Overrides,
    stack: readonly string[],
  ): void {
    const byId = new Map(def.components.map((c) => [c.id, c] as const));
    for (const c of def.components) {
      if (c.type.startsWith(SUBCIRCUIT_TYPE_PREFIX)) {
        this.expandInstance(c, prefix, overrides, stack);
      } else {
        const extra = overrides.get(c.id);
        this.components.push({
          ...c,
          id: prefix + c.id,
          ...(c.params !== undefined || extra !== undefined
            ? { params: { ...c.params, ...extra } }
            : {}),
        });
      }
    }
    for (const net of def.nets) {
      const key = this.netKey(prefix, net.id);
      this.add(key, stack.length);
      for (const pin of net.pins) {
        const owner = byId.get(pin.component);
        if (owner === undefined) {
          throw new CircuitError(
            'unknown-component',
            `Net ${net.id} lists ${pin.component}, which is not a component`,
          );
        }
        if (owner.type.startsWith(SUBCIRCUIT_TYPE_PREFIX)) {
          const sub = this.definition(owner);
          const port = sub.ports.find((p) => p.id === pin.pin);
          if (port === undefined) {
            throw new CircuitError(
              'unknown-pin',
              `${owner.id} (${owner.type}) has no port "${pin.pin}"`,
            );
          }
          const inner = this.netKey(prefix + owner.id + SUBCIRCUIT_SEPARATOR, port.net);
          this.add(inner, stack.length + 1);
          this.union(key, inner);
        } else {
          this.pins.get(key)?.push({ component: prefix + pin.component, pin: pin.pin });
        }
      }
    }
  }

  private definition(instance: ComponentInstance): SubcircuitDefinition {
    const id = instance.type.slice(SUBCIRCUIT_TYPE_PREFIX.length);
    const def = this.subcircuits[id];
    if (def === undefined) {
      throw new CircuitError(
        'unknown-subcircuit',
        `Component ${instance.id}: unknown subcircuit "${id}"`,
      );
    }
    return def;
  }

  private expandInstance(
    instance: ComponentInstance,
    prefix: string,
    outer: Overrides,
    stack: readonly string[],
  ): void {
    const def = this.definition(instance);
    const id = instance.type.slice(SUBCIRCUIT_TYPE_PREFIX.length);
    if (stack.includes(id) || stack.length >= MAX_SUBCIRCUIT_DEPTH) {
      throw new CircuitError(
        'subcircuit-cycle',
        `Subcircuit "${id}" contains itself (${[...stack, id].join(' > ')})`,
      );
    }
    // The ports must be bound to nets that exist.
    const nets = new Set(def.nets.map((n) => n.id));
    for (const port of def.ports) {
      if (port.net !== GROUND_NET && !nets.has(port.net)) {
        throw new CircuitError(
          'unknown-net',
          `Subcircuit "${id}": port "${port.id}" is bound to the net "${port.net}", which does not exist`,
        );
      }
    }
    // The values the instance gives (in its own params, or from the instance that contains it).
    const given: Record<string, ParamValue> = {
      ...instance.params,
      ...outer.get(instance.id),
    };
    const inner = new Map<string, Record<string, ParamValue>>();
    const exposed = new Map((def.params ?? []).map((p) => [p.id, p] as const));
    for (const [name, value] of Object.entries(given)) {
      const target = exposed.get(name);
      if (target === undefined) {
        throw new CircuitError(
          'invalid-param',
          `${instance.id}: the subcircuit "${id}" has no parameter "${name}"`,
        );
      }
      if (!def.components.some((c) => c.id === target.component)) {
        throw new CircuitError(
          'unknown-component',
          `Subcircuit "${id}": the parameter "${name}" points to ${target.component}, which is not a component`,
        );
      }
      inner.set(target.component, { ...inner.get(target.component), [target.param]: value });
    }
    this.expand(def, prefix + instance.id + SUBCIRCUIT_SEPARATOR, inner, [...stack, id]);
  }

  result(): CircuitDefinition {
    const classes = new Map<string, PinRef[]>();
    for (const key of this.order) {
      const root = this.find(key);
      const list = classes.get(root) ?? [];
      list.push(...(this.pins.get(key) ?? []));
      classes.set(root, list);
    }
    const nets: Net[] = [...classes.entries()].map(([id, pins]) => ({ id, pins }));
    return { components: this.components, nets };
  }
}

/**
 * The component and parameter of the flat circuit that a target of the top-level circuit means.
 * A target on a subcircuit instance (`S1`, `gain`) is the exposed parameter it is bound to
 * (`S1.P1`, `position`), also through instances inside instances.
 */
export function resolveParamTarget(
  circuit: CircuitDefinition,
  subcircuits: SubcircuitTable,
  target: ParamTarget,
): ParamTarget {
  let defs: CircuitDefinition = circuit;
  let prefix = '';
  let current: ParamTarget = target;
  for (let depth = 0; depth <= MAX_SUBCIRCUIT_DEPTH; depth += 1) {
    const instance = defs.components.find((c) => c.id === current.component);
    if (instance === undefined || !instance.type.startsWith(SUBCIRCUIT_TYPE_PREFIX)) {
      return { component: prefix + current.component, param: current.param };
    }
    const id = instance.type.slice(SUBCIRCUIT_TYPE_PREFIX.length);
    const def = subcircuits[id];
    const exposed = def?.params?.find((p) => p.id === current.param);
    if (def === undefined || exposed === undefined) {
      throw new CircuitError(
        'invalid-param',
        `${instance.id}: the subcircuit "${id}" has no parameter "${current.param}"`,
      );
    }
    prefix += instance.id + SUBCIRCUIT_SEPARATOR;
    defs = def;
    current = { component: exposed.component, param: exposed.param };
  }
  throw new CircuitError('subcircuit-cycle', 'Subcircuits are nested too deeply');
}
