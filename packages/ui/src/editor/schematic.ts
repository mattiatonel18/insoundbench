import { EPSILON, GRID, samePoint, snap, transformOffset } from './geometry';
import type { Point, Rotation } from './geometry';
import type { KindInfo, KindLookup } from './kinds';

export type ParamValue = number | string | boolean;

/**
 * Where the name or the value of a component is written, when a person chose it. `dx` and `dy` are
 * the distance from the center of the symbol to the center of the text; without them the editor
 * finds a free place. `hidden` takes the text off the drawing.
 */
export interface TextPlacement {
  dx?: number;
  dy?: number;
  hidden?: boolean;
}

export type TextKind = 'name' | 'value';

export interface PlacedComponent {
  id: string;
  type: string;
  /** Top-left corner of the unrotated symbol. The symbol turns around its center. */
  x: number;
  y: number;
  rotation: Rotation;
  mirrored: boolean;
  params: Readonly<Record<string, ParamValue>>;
  /** How the name (the id) is written. */
  nameLabel?: TextPlacement;
  /** How the value (`4.7 kΩ`) is written. */
  valueLabel?: TextPlacement;
}

/** A horizontal or vertical straight wire. A longer path is made of several wires. */
export interface Wire {
  id: string;
  a: Point;
  b: Point;
}

/** A name on a point of the schematic. All points with the same name are connected. */
export interface NetLabel {
  id: string;
  at: Point;
  name: string;
}

/** The drawing, as an immutable value: every operation returns a new one. */
export interface Schematic {
  readonly components: readonly PlacedComponent[];
  readonly wires: readonly Wire[];
  readonly labels: readonly NetLabel[];
  /** Counter for the ids of wires and labels. */
  readonly nextId: number;
}

export const emptySchematic: Schematic = { components: [], wires: [], labels: [], nextId: 1 };

export type EditorErrorCode =
  | 'unknown-type'
  | 'unknown-component'
  | 'duplicate-id'
  | 'invalid-id'
  | 'unknown-wire'
  | 'unknown-label'
  | 'invalid-wire'
  | 'invalid-label'
  | 'invalid-point';

export class EditorError extends Error {
  readonly code: EditorErrorCode;
  constructor(code: EditorErrorCode, message: string) {
    super(message);
    this.name = 'EditorError';
    this.code = code;
  }
}

/** Names allowed for nets: letters, digits and underscore, not starting with a digit. */
const NET_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** True if `name` can be the name of a net (see `addLabel`). */
export function isValidNetName(name: string): boolean {
  return NET_NAME.test(name);
}

/** Ids allowed for components: like net names, letters, digits and underscore, not starting with a digit. */
export function isValidComponentId(id: string): boolean {
  return NET_NAME.test(id);
}

function checkPoint(p: Point): void {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) {
    throw new EditorError('invalid-point', `Not a valid point: (${p.x}, ${p.y})`);
  }
}

function getComponent(s: Schematic, id: string): PlacedComponent {
  const c = s.components.find((x) => x.id === id);
  if (c === undefined) throw new EditorError('unknown-component', `Unknown component "${id}"`);
  return c;
}

function replaceComponent(
  s: Schematic,
  next: PlacedComponent,
  previousId: string = next.id,
): Schematic {
  return { ...s, components: s.components.map((c) => (c.id === previousId ? next : c)) };
}

/** The first free id of the kind: R1, R2, ... (an id freed by a deletion is used again). */
export function nextComponentId(s: Schematic, kind: KindInfo): string {
  const used = new Set(s.components.map((c) => c.id));
  for (let n = 1; ; n++) {
    const id = `${kind.prefix}${n}`;
    if (!used.has(id)) return id;
  }
}

export interface AddComponentOptions {
  id?: string;
  rotation?: Rotation;
  mirrored?: boolean;
  params?: Readonly<Record<string, ParamValue>>;
  nameLabel?: TextPlacement;
  valueLabel?: TextPlacement;
}

function isCustom(t: TextPlacement | undefined): t is TextPlacement {
  return t !== undefined && (t.hidden === true || t.dx !== undefined || t.dy !== undefined);
}

/**
 * Sets how the name or the value of a component is written. `null`, or a placement with nothing
 * in it, gives the text back to the automatic placement.
 */
export function setTextPlacement(
  s: Schematic,
  id: string,
  which: TextKind,
  placement: TextPlacement | null,
): Schematic {
  const c = getComponent(s, id);
  if (placement !== null) {
    for (const v of [placement.dx, placement.dy]) if (v !== undefined) checkPoint({ x: v, y: 0 });
  }
  const { nameLabel, valueLabel, ...rest } = c;
  void nameLabel;
  void valueLabel;
  const current = which === 'name' ? c.nameLabel : c.valueLabel;
  const next = isCustom(placement ?? undefined) ? placement! : undefined;
  if (current === next || JSON.stringify(current) === JSON.stringify(next)) return s;
  const keep = (k: TextKind, old: TextPlacement | undefined) => (k === which ? next : old);
  const name = keep('name', c.nameLabel);
  const value = keep('value', c.valueLabel);
  return replaceComponent(s, {
    ...rest,
    ...(name !== undefined ? { nameLabel: name } : {}),
    ...(value !== undefined ? { valueLabel: value } : {}),
  });
}

/** Places a component whose symbol has its top-left corner at `at`. */
export function addComponent(
  s: Schematic,
  kinds: KindLookup,
  type: string,
  at: Point,
  options: AddComponentOptions = {},
): Schematic {
  const kind = kinds(type);
  if (kind === undefined) throw new EditorError('unknown-type', `Unknown component type "${type}"`);
  checkPoint(at);
  const id = options.id ?? nextComponentId(s, kind);
  if (s.components.some((c) => c.id === id)) {
    throw new EditorError('duplicate-id', `Component id "${id}" is already used`);
  }
  const placed: PlacedComponent = {
    id,
    type,
    x: at.x,
    y: at.y,
    rotation: options.rotation ?? 0,
    mirrored: options.mirrored ?? false,
    params: { ...options.params },
    ...(isCustom(options.nameLabel) ? { nameLabel: options.nameLabel } : {}),
    ...(isCustom(options.valueLabel) ? { valueLabel: options.valueLabel } : {}),
  };
  return { ...s, components: [...s.components, placed] };
}

/**
 * Gives a component another id (`Drive` instead of `P1`). The id is the name that the schematic,
 * the results and the front panel show. Throws if the new id is not valid or is already used.
 */
export function renameComponent(s: Schematic, id: string, newId: string): Schematic {
  const c = getComponent(s, id);
  if (newId === id) return s;
  if (!isValidComponentId(newId)) {
    throw new EditorError(
      'invalid-id',
      `"${newId}" is not a valid name: use letters, digits and _, not starting with a digit`,
    );
  }
  if (s.components.some((x) => x.id === newId)) {
    throw new EditorError('duplicate-id', `Component id "${newId}" is already used`);
  }
  return replaceComponent(s, { ...c, id: newId }, id);
}

export function moveComponent(s: Schematic, id: string, at: Point): Schematic {
  const c = getComponent(s, id);
  checkPoint(at);
  if (c.x === at.x && c.y === at.y) return s;
  return replaceComponent(s, { ...c, x: at.x, y: at.y });
}

/** Turns a component clockwise by a multiple of 90 degrees. */
export function rotateComponent(s: Schematic, id: string, degrees: 90 | 180 | 270 = 90): Schematic {
  const c = getComponent(s, id);
  const rotation = ((c.rotation + degrees) % 360) as Rotation;
  return replaceComponent(s, { ...c, rotation });
}

export function mirrorComponent(s: Schematic, id: string): Schematic {
  const c = getComponent(s, id);
  return replaceComponent(s, { ...c, mirrored: !c.mirrored });
}

export function setParam(s: Schematic, id: string, param: string, value: ParamValue): Schematic {
  const c = getComponent(s, id);
  if (c.params[param] === value) return s;
  return replaceComponent(s, { ...c, params: { ...c.params, [param]: value } });
}

export function removeComponent(s: Schematic, id: string): Schematic {
  getComponent(s, id);
  return { ...s, components: s.components.filter((c) => c.id !== id) };
}

/**
 * Adds a horizontal or vertical wire. A wire that is already there is not added twice (the same
 * schematic is returned).
 */
export function addWire(s: Schematic, a: Point, b: Point): Schematic {
  checkPoint(a);
  checkPoint(b);
  if (samePoint(a, b)) throw new EditorError('invalid-wire', 'A wire needs two different points');
  if (Math.abs(a.x - b.x) > EPSILON && Math.abs(a.y - b.y) > EPSILON) {
    throw new EditorError('invalid-wire', 'A wire must be horizontal or vertical');
  }
  const exists = s.wires.some(
    (w) => (samePoint(w.a, a) && samePoint(w.b, b)) || (samePoint(w.a, b) && samePoint(w.b, a)),
  );
  if (exists) return s;
  const wire: Wire = { id: `w${s.nextId}`, a: { ...a }, b: { ...b } };
  return { ...s, wires: [...s.wires, wire], nextId: s.nextId + 1 };
}

export function removeWire(s: Schematic, id: string): Schematic {
  if (!s.wires.some((w) => w.id === id)) {
    throw new EditorError('unknown-wire', `Unknown wire "${id}"`);
  }
  return { ...s, wires: s.wires.filter((w) => w.id !== id) };
}

/** Adds a net label. The name `gnd` marks ground. */
export function addLabel(s: Schematic, at: Point, name: string): Schematic {
  checkPoint(at);
  if (!isValidNetName(name)) {
    throw new EditorError('invalid-label', `"${name}" is not a valid net name`);
  }
  const label: NetLabel = { id: `l${s.nextId}`, at: { ...at }, name };
  return { ...s, labels: [...s.labels, label], nextId: s.nextId + 1 };
}

export function renameLabel(s: Schematic, id: string, name: string): Schematic {
  if (!isValidNetName(name)) {
    throw new EditorError('invalid-label', `"${name}" is not a valid net name`);
  }
  if (!s.labels.some((l) => l.id === id)) {
    throw new EditorError('unknown-label', `Unknown label "${id}"`);
  }
  return { ...s, labels: s.labels.map((l) => (l.id === id ? { ...l, name } : l)) };
}

export function removeLabel(s: Schematic, id: string): Schematic {
  if (!s.labels.some((l) => l.id === id)) {
    throw new EditorError('unknown-label', `Unknown label "${id}"`);
  }
  return { ...s, labels: s.labels.filter((l) => l.id !== id) };
}

/** Where and how a symbol is placed. */
export type Placement = Pick<PlacedComponent, 'x' | 'y' | 'rotation' | 'mirrored'>;

/**
 * The top-left corner closest to `placed` that puts the first pin of the component on the grid.
 * The pins of the components are a whole number of grid steps apart, so all of them are then on
 * the grid, whatever the size of the symbol (a capacitor and a resistor line up).
 */
export function alignToGrid(kind: KindInfo, placed: Placement, grid = GRID): Point {
  const first = kind.pins[0];
  if (first === undefined) return { x: snap(placed.x, grid), y: snap(placed.y, grid) };
  const offset = pinPosition(kind, { ...placed, x: 0, y: 0 }, first.id);
  return {
    x: snap(placed.x + offset.x, grid) - offset.x,
    y: snap(placed.y + offset.y, grid) - offset.y,
  };
}

/** Position of a pin of a placed component in the schematic. */
export function pinPosition(kind: KindInfo, c: Placement, pinId: string): Point {
  const pin = kind.pins.find((p) => p.id === pinId);
  if (pin === undefined) {
    throw new EditorError('unknown-component', `${kind.type} has no pin "${pinId}"`);
  }
  const cx = kind.width / 2;
  const cy = kind.height / 2;
  const t = transformOffset(pin.x - cx, pin.y - cy, c.rotation, c.mirrored);
  return { x: c.x + cx + t.x, y: c.y + cy + t.y };
}

/** A part of the drawing: a component, a wire or a net label. */
export interface ItemRef {
  kind: 'component' | 'wire' | 'label';
  id: string;
}

/** Moves the given parts by `dx`, `dy`, all in one edit. Parts that are not there are ignored. */
export function moveItems(
  s: Schematic,
  items: readonly ItemRef[],
  dx: number,
  dy: number,
): Schematic {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
    throw new EditorError('invalid-point', `Not a valid offset: (${dx}, ${dy})`);
  }
  if (dx === 0 && dy === 0) return s;
  const ids = (kind: ItemRef['kind']) =>
    new Set(items.filter((i) => i.kind === kind).map((i) => i.id));
  const components = ids('component');
  const wires = ids('wire');
  const labels = ids('label');
  const shift = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
  // A list with nothing to move stays the same one.
  return {
    ...s,
    components:
      components.size === 0
        ? s.components
        : s.components.map((c) => (components.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy } : c)),
    wires:
      wires.size === 0
        ? s.wires
        : s.wires.map((w) => (wires.has(w.id) ? { ...w, a: shift(w.a), b: shift(w.b) } : w)),
    labels:
      labels.size === 0
        ? s.labels
        : s.labels.map((l) => (labels.has(l.id) ? { ...l, at: shift(l.at) } : l)),
  };
}

/** Removes the given parts, all in one edit. Parts that are not there are ignored. */
export function removeItems(s: Schematic, items: readonly ItemRef[]): Schematic {
  const has = (kind: ItemRef['kind'], id: string) =>
    items.some((i) => i.kind === kind && i.id === id);
  return {
    ...s,
    components: s.components.filter((c) => !has('component', c.id)),
    wires: s.wires.filter((w) => !has('wire', w.id)),
    labels: s.labels.filter((l) => !has('label', l.id)),
  };
}
