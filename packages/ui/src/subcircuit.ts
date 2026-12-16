/**
 * Subcircuits in the editor: a subcircuit instance (`sub:<id>`) is drawn as a box with its ports on
 * the left and the right, and is flattened before a circuit is simulated.
 */
import { SUBCIRCUIT_TYPE_PREFIX, flattenCircuit } from './core';
import type { CircuitDefinition, ParamDefinition, ParamValue, SubcircuitDefinition } from './core';
import { analyze } from './editor';
import type { KindInfo, KindLookup, Schematic } from './editor';
import { panelSpec, type ExposedControl } from './panel';

export type SubcircuitTable = Readonly<Record<string, SubcircuitDefinition>>;

const WIDTH = 80;
const PIN_STEP = 20;

/** The id of the definition for a component type, or null if the type is not a subcircuit. */
export function subcircuitId(type: string): string | null {
  return type.startsWith(SUBCIRCUIT_TYPE_PREFIX) ? type.slice(SUBCIRCUIT_TYPE_PREFIX.length) : null;
}

/** Where each port is: the first half on the left side, the rest on the right, top to bottom. */
function portPlaces(def: SubcircuitDefinition): { id: string; x: number; y: number }[] {
  const left = Math.ceil(def.ports.length / 2);
  return def.ports.map((port, index) => {
    const onLeft = index < left;
    const row = onLeft ? index : index - left;
    return { id: port.id, x: onLeft ? 0 : WIDTH, y: PIN_STEP * (row + 1) };
  });
}

/** What the editor needs to know about an instance of a subcircuit. */
export function subcircuitKind(type: string, def: SubcircuitDefinition): KindInfo {
  const left = Math.ceil(def.ports.length / 2);
  const rows = Math.max(left, def.ports.length - left, 1);
  return {
    type,
    prefix: 'X',
    width: WIDTH,
    height: PIN_STEP * (rows + 1),
    pins: portPlaces(def),
  };
}

/** The lookup of the core components, and of the subcircuits in `table()` (read at each call). */
export function kindsWithSubcircuits(base: KindLookup, table: () => SubcircuitTable): KindLookup {
  return (type) => {
    const id = subcircuitId(type);
    if (id === null) return base(type);
    const def = table()[id];
    return def === undefined ? undefined : subcircuitKind(type, def);
  };
}

function escapeText(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

/** The SVG of the symbol: a box, a short lead at each port, and the names of the ports inside. */
export function subcircuitSymbol(def: SubcircuitDefinition): string {
  const kind = subcircuitKind('', def);
  const places = portPlaces(def);
  const leads = places
    .map((p) => (p.x === 0 ? `M0 ${p.y}H10` : `M${WIDTH - 10} ${p.y}H${WIDTH}`))
    .join('');
  const names = places
    .map((p) => {
      const left = p.x === 0;
      return `<text x="${left ? 14 : WIDTH - 14}" y="${p.y + 3}" text-anchor="${left ? 'start' : 'end'}">${escapeText(p.id.slice(0, 6))}</text>`;
    })
    .join('');
  return (
    `<g fill="none" stroke="currentColor" stroke-width="2"><path d="${leads}"/>` +
    `<rect x="10" y="4" width="${WIDTH - 20}" height="${kind.height - 8}" rx="3"/></g>` +
    `<g fill="currentColor" stroke="none" font-size="9" font-family="sans-serif">${names}</g>`
  );
}

/**
 * The circuit to simulate for a schematic: the one of `analyze`, with the subcircuits flattened.
 * If they cannot be flattened (a definition is missing, or it contains itself) the circuit is
 * returned as it is, and the solver then refuses it with its own error.
 */
export function simulationCircuit(
  schematic: Schematic,
  kinds: KindLookup,
  table: SubcircuitTable,
): CircuitDefinition {
  const circuit = analyze(schematic, kinds).circuit;
  try {
    return flattenCircuit(circuit, table);
  } catch {
    return circuit;
  }
}

/** The parameters of a plugin type, or nothing for a type that is not known. */
export type ParamsOf = (type: string) => readonly ParamDefinition[] | undefined;

/**
 * The parameters an instance of the subcircuit has (the ones it exposes), as the definitions of
 * the parts they go to, with the name the subcircuit gives them. The properties panel shows these.
 */
export function instanceParams(def: SubcircuitDefinition, paramsOf: ParamsOf): ParamDefinition[] {
  const out: ParamDefinition[] = [];
  for (const exposed of def.params ?? []) {
    const inner = def.components.find((c) => c.id === exposed.component);
    const base =
      inner === undefined ? undefined : paramsOf(inner.type)?.find((p) => p.id === exposed.param);
    if (base === undefined) continue;
    const value = inner?.params?.[exposed.param];
    out.push({
      ...base,
      id: exposed.id,
      label: exposed.label ?? base.label,
      // What the definition sets for the part is the starting value of the instance.
      default: value ?? base.default,
    });
  }
  return out;
}

/** The controls of the front panel for an instance of the subcircuit: its knobs, switches, buttons. */
export function exposedControls(def: SubcircuitDefinition): ExposedControl[] {
  const out: ExposedControl[] = [];
  for (const exposed of def.params ?? []) {
    const inner = def.components.find((c) => c.id === exposed.component);
    const spec = inner === undefined ? undefined : panelSpec(inner.type);
    if (inner === undefined || spec === undefined || spec.param !== exposed.param) continue;
    out.push({
      param: exposed.id,
      label: exposed.label ?? exposed.id,
      kind: spec.kind,
      fallback: inner.params?.[exposed.param] ?? spec.fallback,
    });
  }
  return out;
}

export type { ParamValue };

/**
 * The definitions that a circuit uses, directly or through other definitions. A file keeps only
 * these: a definition that nothing uses (after an undo, say) is not saved.
 */
export function usedSubcircuits(
  components: readonly { type: string }[],
  table: SubcircuitTable,
): Record<string, SubcircuitDefinition> {
  const used: Record<string, SubcircuitDefinition> = {};
  const visit = (list: readonly { type: string }[]) => {
    for (const c of list) {
      const id = subcircuitId(c.type);
      const def = id === null ? undefined : table[id];
      if (id === null || def === undefined || id in used) continue;
      used[id] = def;
      visit(def.components);
    }
  };
  visit(components);
  return used;
}
