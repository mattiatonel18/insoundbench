/**
 * Making a subcircuit out of a selection of the drawing: the selected parts go into a definition,
 * and one instance takes their place, connected by net labels to what was outside.
 */
import { GROUND_NET } from './core';
import type { DefinitionLayout, SubcircuitDefinition } from './core';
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
import { toFile } from './file';
import { kindsWithSubcircuits, subcircuitKind } from './subcircuit';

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
