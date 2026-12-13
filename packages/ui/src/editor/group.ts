/**
 * Turning, mirroring and copying several parts at once. The parts turn around one point (the
 * centre of the group, put on the grid, so every pin stays on the grid), and the wires and labels
 * in the group turn with the components. Wires that are not in the group stay where they are.
 */
import { GRID, snap } from './geometry';
import type { Point, Rotation } from './geometry';
import { componentBounds } from './hit';
import type { Bounds } from './hit';
import type { KindLookup } from './kinds';
import { nextComponentId } from './schematic';
import type { ItemRef, NetLabel, PlacedComponent, Schematic, Wire } from './schematic';

/** The parts of a drawing, kept to be pasted. */
export interface Snapshot {
  components: PlacedComponent[];
  wires: Wire[];
  labels: NetLabel[];
}

const pick = (items: readonly ItemRef[], kind: ItemRef['kind']) =>
  new Set(items.filter((i) => i.kind === kind).map((i) => i.id));

/** The rectangle around the given parts, or null if there are none. */
export function groupBounds(
  s: Schematic,
  kinds: KindLookup,
  items: readonly ItemRef[],
): Bounds | null {
  const components = pick(items, 'component');
  const wires = pick(items, 'wire');
  const labels = pick(items, 'label');
  const points: Point[] = [];
  for (const c of s.components) {
    const kind = components.has(c.id) ? kinds(c.type) : undefined;
    if (kind === undefined) continue;
    const b = componentBounds(kind, c);
    points.push({ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height });
  }
  for (const w of s.wires) if (wires.has(w.id)) points.push(w.a, w.b);
  for (const l of s.labels) if (labels.has(l.id)) points.push(l.at);
  if (points.length === 0) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The point a group turns around: the centre of its rectangle, on the grid. */
export function pivotOf(bounds: Bounds): Point {
  return {
    x: snap(bounds.x + bounds.width / 2, GRID),
    y: snap(bounds.y + bounds.height / 2, GRID),
  };
}

type Map2 = (p: Point) => Point;

/** Applies `map` to the position of every given part (`map` takes and gives a point). */
function mapItems(
  s: Schematic,
  kinds: KindLookup,
  items: readonly ItemRef[],
  map: Map2,
  turn: (c: PlacedComponent) => Pick<PlacedComponent, 'rotation' | 'mirrored'>,
): Schematic {
  const components = pick(items, 'component');
  const wires = pick(items, 'wire');
  const labels = pick(items, 'label');
  return {
    ...s,
    components: s.components.map((c) => {
      const kind = components.has(c.id) ? kinds(c.type) : undefined;
      if (kind === undefined) return c;
      const centre = map({ x: c.x + kind.width / 2, y: c.y + kind.height / 2 });
      return { ...c, ...turn(c), x: centre.x - kind.width / 2, y: centre.y - kind.height / 2 };
    }),
    wires: s.wires.map((w) => (wires.has(w.id) ? { ...w, a: map(w.a), b: map(w.b) } : w)),
    labels: s.labels.map((l) => (labels.has(l.id) ? { ...l, at: map(l.at) } : l)),
  };
}

/** Turns the given parts a quarter turn clockwise around the centre of the group. */
export function rotateItems(s: Schematic, kinds: KindLookup, items: readonly ItemRef[]): Schematic {
  const bounds = groupBounds(s, kinds, items);
  if (bounds === null) return s;
  const o = pivotOf(bounds);
  // Clockwise on the screen (y goes down): the offset (x, y) becomes (-y, x).
  const map: Map2 = (p) => ({ x: o.x - (p.y - o.y) + 0, y: o.y + (p.x - o.x) });
  return mapItems(s, kinds, items, map, (c) => ({
    rotation: ((c.rotation + 90) % 360) as Rotation,
    mirrored: c.mirrored,
  }));
}

/** Flips the given parts left to right around the centre of the group. */
export function mirrorItems(s: Schematic, kinds: KindLookup, items: readonly ItemRef[]): Schematic {
  const bounds = groupBounds(s, kinds, items);
  if (bounds === null) return s;
  const o = pivotOf(bounds);
  const map: Map2 = (p) => ({ x: 2 * o.x - p.x, y: p.y });
  // A flip of the world turns a symbol the other way and flips it.
  return mapItems(s, kinds, items, map, (c) => ({
    rotation: ((360 - c.rotation) % 360) as Rotation,
    mirrored: !c.mirrored,
  }));
}

/** A copy of the given parts, to be pasted. */
export function snapshotOf(s: Schematic, items: readonly ItemRef[]): Snapshot {
  const components = pick(items, 'component');
  const wires = pick(items, 'wire');
  const labels = pick(items, 'label');
  return {
    components: s.components
      .filter((c) => components.has(c.id))
      .map((c) => ({ ...c, params: { ...c.params } })),
    wires: s.wires
      .filter((w) => wires.has(w.id))
      .map((w) => ({ ...w, a: { ...w.a }, b: { ...w.b } })),
    labels: s.labels.filter((l) => labels.has(l.id)).map((l) => ({ ...l, at: { ...l.at } })),
  };
}

/**
 * Adds the copies of a snapshot, `dx`, `dy` away from where they were, with new ids (a component
 * takes the next free one of its type). Returns the new drawing and the new parts, to select.
 */
export function pasteSnapshot(
  s: Schematic,
  kinds: KindLookup,
  snapshot: Snapshot,
  dx: number,
  dy: number,
): { schematic: Schematic; items: ItemRef[] } {
  let next = s;
  const items: ItemRef[] = [];
  for (const c of snapshot.components) {
    const kind = kinds(c.type);
    if (kind === undefined) continue;
    const id = nextComponentId(next, kind);
    next = {
      ...next,
      components: [
        ...next.components,
        { ...c, id, x: c.x + dx, y: c.y + dy, params: { ...c.params } },
      ],
    };
    items.push({ kind: 'component', id });
  }
  let counter = next.nextId;
  const wires = snapshot.wires.map((w): Wire => {
    const id = `w${counter++}`;
    items.push({ kind: 'wire', id });
    return { id, a: { x: w.a.x + dx, y: w.a.y + dy }, b: { x: w.b.x + dx, y: w.b.y + dy } };
  });
  const labels = snapshot.labels.map((l): NetLabel => {
    const id = `l${counter++}`;
    items.push({ kind: 'label', id });
    return { id, name: l.name, at: { x: l.at.x + dx, y: l.at.y + dy } };
  });
  return {
    schematic: {
      ...next,
      wires: [...next.wires, ...wires],
      labels: [...next.labels, ...labels],
      nextId: counter,
    },
    items,
  };
}
