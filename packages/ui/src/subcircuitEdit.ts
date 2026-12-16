/**
 * Making a subcircuit out of a selection of the drawing: the selected parts go into a definition,
 * and one instance takes their place, connected by net labels to what was outside.
 */
import { FORMAT_ID, FORMAT_VERSION, GROUND_NET, MAIN_LAYOUT_KEY } from './core';
import type {
  DefinitionLayout,
  SubcircuitDefinition,
  SubcircuitParam,
  SubcircuitPort,
} from './core';
import {
  addComponent,
  addLabel,
  alignToGrid,
  analyze,
  groupBounds,
  nextComponentId,
  pinPosition,
  removeItems,
} from './editor';
import type { ItemRef, KindLookup, Point, Schematic } from './editor';
import { fromFile, toFile } from './file';
import { kindsWithSubcircuits, subcircuitId, subcircuitKind } from './subcircuit';

export interface CreatedSubcircuit {
  /** The drawing with the instance in place of the selection. */
  schematic: Schematic;
  /** The id of the instance in the drawing. */
  instance: string;
  /** The definition to add to the file under `id`, and how its inside is drawn. */
  definition: SubcircuitDefinition;
  layout: DefinitionLayout;
}

export interface CreateOptions {
  /** The id of the definition: the type of the instance is `sub:<id>`. */
  id: string;
  name: string;
}

/** The ids a subcircuit can have: letters, digits, `-` and `_`. */
export function isValidSubcircuitId(id: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(id);
}

/**
 * Makes a subcircuit of the selected components (and of the wires and labels of the selection).
 * A net that goes to parts outside the selection becomes a port with the name of the net; the
 * ground stays the ground. Returns null if no component is selected.
 */
export function createSubcircuit(
  s: Schematic,
  kinds: KindLookup,
  items: readonly ItemRef[],
  options: CreateOptions,
): CreatedSubcircuit | null {
  const selected = new Set(items.filter((i) => i.kind === 'component').map((i) => i.id));
  const inside = s.components.filter((c) => selected.has(c.id));
  if (inside.length === 0) return null;

  // Which nets leave the selection.
  const analysis = analyze(s, kinds);
  const ports: { net: string; inner: { component: string; pin: string }[]; outer: Point | null }[] =
    [];
  const groups: { net: string; pins: { component: string; pin: string }[] }[] = [];
  for (const net of analysis.circuit.nets) {
    const mine = net.pins.filter((p) => selected.has(p.component));
    if (mine.length === 0) continue;
    groups.push({ net: net.id, pins: mine });
    const outside = net.pins.find((p) => !selected.has(p.component));
    if (outside !== undefined && net.id !== GROUND_NET) {
      const comp = s.components.find((c) => c.id === outside.component);
      const kind = comp === undefined ? undefined : kinds(comp.type);
      ports.push({
        net: net.id,
        inner: mine,
        outer:
          comp === undefined || kind === undefined ? null : pinPosition(kind, comp, outside.pin),
      });
    }
  }

  // The inside: the selected parts, with labels where the drawing does not already say which pins
  // are on the same net, and what the ports are called.
  const pickIds = (kind: ItemRef['kind']) =>
    new Set(items.filter((i) => i.kind === kind).map((i) => i.id));
  const wires = pickIds('wire');
  const labels = pickIds('label');
  let inner: Schematic = {
    components: inside.map((c) => ({ ...c, params: { ...c.params } })),
    wires: s.wires.filter((w) => wires.has(w.id)),
    labels: s.labels.filter((l) => labels.has(l.id)),
    nextId: s.nextId,
  };
  const pointOf = (pin: { component: string; pin: string }): Point | null => {
    const comp = inner.components.find((c) => c.id === pin.component);
    const kind = comp === undefined ? undefined : kinds(comp.type);
    return comp === undefined || kind === undefined ? null : pinPosition(kind, comp, pin.pin);
  };
  const nameThem = (net: string, pins: { component: string; pin: string }[]) => {
    for (const pin of pins) {
      const at = pointOf(pin);
      if (at !== null) inner = addLabel(inner, at, net);
    }
  };
  const draft = analyze(inner, kinds);
  for (const group of groups) {
    const nets = new Set(group.pins.map((p) => draft.pinNet.get(`${p.component}.${p.pin}`)));
    const isPort = ports.some((p) => p.net === group.net);
    const together = nets.size === 1 && !nets.has(undefined);
    if (!together) nameThem(group.net, group.pins);
    else if (isPort || group.net === GROUND_NET) {
      if ([...nets][0] !== group.net) nameThem(group.net, group.pins.slice(0, 1));
    }
  }
  const finalInner = analyze(inner, kinds);
  const definition: SubcircuitDefinition = {
    name: options.name,
    components: finalInner.circuit.components,
    nets: finalInner.circuit.nets,
    ports: ports.map((p) => ({ id: p.net, net: p.net })),
  };
  const layout = toFile(inner, kinds).layout?.['main'] ?? { components: {} };

  // The outside: the instance where the selection was, and a label on each port, and the same label
  // on the part outside that the net goes to.
  const known = kindsWithSubcircuits(kinds, () => ({ [options.id]: definition }));
  const type = `sub:${options.id}`;
  const kind = subcircuitKind(type, definition);
  const bounds = groupBounds(s, kinds, items);
  const at = alignToGrid(kind, {
    x: bounds?.x ?? 0,
    y: bounds?.y ?? 0,
    rotation: 0,
    mirrored: false,
  });
  let outer = removeItems(s, items);
  const instance = nextComponentId(outer, kind);
  outer = addComponent(outer, known, type, at, { id: instance });
  const placed = outer.components.find((c) => c.id === instance);
  if (placed === undefined) return null;
  for (const port of ports) {
    // A label of that name that is still in the drawing is outside: the net is already named.
    const nameKept = outer.labels.some((l) => l.name === port.net);
    outer = addLabel(outer, pinPosition(kind, placed, port.net), port.net);
    if (port.outer !== null && !nameKept) outer = addLabel(outer, port.outer, port.net);
  }
  return { schematic: outer, instance, definition, layout };
}

/** An id for a new subcircuit from the name a person gave it; it is not one that is used. */
export function freshSubcircuitId(name: string, used: Readonly<Record<string, unknown>>): string {
  let base = name
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^[^A-Za-z]+/, '')
    .replace(/-+$/, '')
    .slice(0, 28);
  if (base === '') base = 'sub';
  let id = base;
  for (let n = 2; id in used; n += 1) id = `${base}-${n}`;
  return id;
}

/**
 * The drawing of the inside of a definition, to edit. Each port is a net that has its name written
 * on it, so the port is still there when the drawing is turned into a definition again.
 */
export function openDefinition(
  def: SubcircuitDefinition,
  layout: DefinitionLayout | undefined,
  kinds: KindLookup,
): Schematic {
  const opened = fromFile(
    {
      format: FORMAT_ID,
      formatVersion: FORMAT_VERSION,
      meta: { name: def.name },
      circuit: { components: def.components, nets: def.nets },
      ...(layout === undefined ? {} : { layout: { [MAIN_LAYOUT_KEY]: layout } }),
    },
    kinds,
  );
  let inner = opened.schematic;
  for (const port of def.ports) {
    if (port.net === GROUND_NET) continue;
    const net = def.nets.find((n) => n.id === port.net);
    const pin = net?.pins[0];
    if (pin === undefined) continue;
    const analysis = analyze(inner, kinds);
    if (analysis.pinNet.get(`${pin.component}.${pin.pin}`) === port.net) continue;
    const comp = inner.components.find((c) => c.id === pin.component);
    const kind = comp === undefined ? undefined : kinds(comp.type);
    if (comp !== undefined && kind !== undefined) {
      inner = addLabel(inner, pinPosition(kind, comp, pin.pin), port.net);
    }
  }
  return inner;
}

/** What is edited of a definition while its inside is open. */
export interface DefinitionEdit {
  name: string;
  description?: string;
  ports: SubcircuitPort[];
  params: SubcircuitParam[];
}

export function editOf(def: SubcircuitDefinition): DefinitionEdit {
  return {
    name: def.name,
    ...(def.description === undefined ? {} : { description: def.description }),
    ports: def.ports.map((p) => ({ ...p })),
    params: (def.params ?? []).map((p) => ({ ...p })),
  };
}

/**
 * The definition and the layout for a drawing of the inside. A port or an exposed parameter whose
 * net or component is gone is dropped.
 */
export function closeDefinition(
  inner: Schematic,
  kinds: KindLookup,
  edit: DefinitionEdit,
): { definition: SubcircuitDefinition; layout: DefinitionLayout } {
  const analysis = analyze(inner, kinds);
  const nets = new Set(analysis.circuit.nets.map((n) => n.id));
  const parts = new Set(analysis.circuit.components.map((c) => c.id));
  const ports = edit.ports.filter((p) => nets.has(p.net) || p.net === GROUND_NET);
  const params = edit.params.filter((p) => parts.has(p.component));
  const definition: SubcircuitDefinition = {
    name: edit.name,
    ...(edit.description === undefined ? {} : { description: edit.description }),
    components: analysis.circuit.components,
    nets: analysis.circuit.nets,
    ports,
    ...(params.length === 0 ? {} : { params }),
  };
  const layout = toFile(inner, kinds).layout?.[MAIN_LAYOUT_KEY] ?? { components: {} };
  return { definition, layout };
}

/** The names of the nets of a drawing that can become ports: named, not the ground, not ports yet. */
export function portCandidates(
  inner: Schematic,
  kinds: KindLookup,
  ports: readonly SubcircuitPort[],
): string[] {
  const named = new Set(inner.labels.map((l) => l.name));
  const taken = new Set(ports.map((p) => p.net));
  const nets = new Set(analyze(inner, kinds).circuit.nets.map((n) => n.id));
  return [...named].filter((n) => n !== GROUND_NET && nets.has(n) && !taken.has(n)).sort();
}

/** Exposes a parameter of a part, or stops exposing it. */
export function setExposed(
  params: readonly SubcircuitParam[],
  component: string,
  param: string,
  on: boolean,
  label?: string,
): SubcircuitParam[] {
  const rest = params.filter((p) => !(p.component === component && p.param === param));
  if (!on) return rest;
  return [
    ...rest,
    { id: `${component}_${param}`, ...(label === undefined ? {} : { label }), component, param },
  ];
}

/**
 * Makes the instances of a definition in a drawing fit the definition after its ports or exposed
 * parameters changed: an instance keeps the nets that its ports were on (labels at the new pins),
 * and loses the values of parameters that are not exposed any more.
 */
export function refitInstances(
  s: Schematic,
  kinds: KindLookup,
  id: string,
  before: SubcircuitDefinition,
  after: SubcircuitDefinition,
): Schematic {
  const type = `sub:${id}`;
  const exposed = new Set((after.params ?? []).map((p) => p.id));
  const oldKind = subcircuitKind(type, before);
  const portsChanged =
    before.ports.length !== after.ports.length ||
    before.ports.some((p, i) => p.id !== after.ports[i]?.id);
  const analysis = analyze(s, kinds);
  let out = s;
  // The nets at the old pins, found in the drawing as it was.
  const attached: { instance: string; port: string; net: string; outer: Point | null }[] = [];
  if (portsChanged) {
    for (const c of s.components.filter((k) => k.type === type)) {
      for (const pin of oldKind.pins) {
        const net = analysis.pinNet.get(`${c.id}.${pin.id}`);
        if (net === undefined) continue;
        const group = analysis.circuit.nets.find((n) => n.id === net);
        const other = group?.pins.find((p) => p.component !== c.id);
        const comp =
          other === undefined ? undefined : s.components.find((k) => k.id === other.component);
        const kind = comp === undefined ? undefined : kinds(comp.type);
        attached.push({
          instance: c.id,
          port: pin.id,
          net,
          outer:
            other === undefined || comp === undefined || kind === undefined
              ? null
              : pinPosition(kind, comp, other.pin),
        });
      }
    }
  }
  const newKind = subcircuitKind(type, after);
  if (portsChanged) {
    // What was at the old pins goes: a label there, or a wire that would now touch another port.
    const key = (p: Point) => `${p.x},${p.y}`;
    const dropLabels = new Set<string>();
    const dropWires = new Set<string>();
    for (const c of s.components.filter((k) => k.type === type)) {
      const now = new Map(newKind.pins.map((p) => [key(pinPosition(newKind, c, p.id)), p.id]));
      for (const pin of oldKind.pins) {
        const point = pinPosition(oldKind, c, pin.id);
        const owner = now.get(key(point));
        if (owner === pin.id) continue; // the same port is still there
        for (const l of s.labels) if (key(l.at) === key(point)) dropLabels.add(l.id);
        if (owner !== undefined) {
          for (const w of s.wires)
            if (key(w.a) === key(point) || key(w.b) === key(point)) dropWires.add(w.id);
        }
      }
    }
    out = {
      ...out,
      labels: out.labels.filter((l) => !dropLabels.has(l.id)),
      wires: out.wires.filter((w) => !dropWires.has(w.id)),
    };
  }
  for (const a of attached) {
    if (!after.ports.some((p) => p.id === a.port)) continue;
    const comp = out.components.find((c) => c.id === a.instance);
    if (comp === undefined) continue;
    const nameKept = out.labels.some((l) => l.name === a.net);
    out = addLabel(out, pinPosition(newKind, comp, a.port), a.net);
    if (a.outer !== null && !nameKept) out = addLabel(out, a.outer, a.net);
  }
  return {
    ...out,
    components: out.components.map((c) =>
      c.type === type && Object.keys(c.params).some((k) => !exposed.has(k))
        ? {
            ...c,
            params: Object.fromEntries(Object.entries(c.params).filter(([k]) => exposed.has(k))),
          }
        : c,
    ),
  };
}

/** The id of the definition an instance type refers to (re-exported for the editor). */
export const definitionIdOf = subcircuitId;
