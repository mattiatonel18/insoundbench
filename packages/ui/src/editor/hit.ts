import { onSegment, pointKey } from './geometry';
import type { Point } from './geometry';
import type { KindInfo, KindLookup } from './kinds';
import { pinPosition } from './schematic';
import type { PlacedComponent, Schematic } from './schematic';

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Hit {
  kind: 'component' | 'wire' | 'label';
  id: string;
}

/** The rectangle around a placed symbol, after rotation (a turn of 90 degrees swaps the sides). */
export function componentBounds(kind: KindInfo, c: PlacedComponent): Bounds {
  const turned = c.rotation === 90 || c.rotation === 270;
  const width = turned ? kind.height : kind.width;
  const height = turned ? kind.width : kind.height;
  const cx = c.x + kind.width / 2;
  const cy = c.y + kind.height / 2;
  return { x: cx - width / 2, y: cy - height / 2, width, height };
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Distance within which a click touches a wire or a label. */
export const HIT_RADIUS = 6;

/** What is under `p`. Labels come first, then components, then wires. */
export function hitTest(s: Schematic, kinds: KindLookup, p: Point): Hit | null {
  for (let i = s.labels.length - 1; i >= 0; i--) {
    const l = s.labels[i]!;
    if (Math.hypot(p.x - l.at.x, p.y - l.at.y) <= HIT_RADIUS + 4)
      return { kind: 'label', id: l.id };
  }
  for (let i = s.components.length - 1; i >= 0; i--) {
    const c = s.components[i]!;
    const kind = kinds(c.type);
    if (kind === undefined) continue;
    const b = componentBounds(kind, c);
    if (p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height) {
      return { kind: 'component', id: c.id };
    }
  }
  for (let i = s.wires.length - 1; i >= 0; i--) {
    const w = s.wires[i]!;
    if (distanceToSegment(p, w.a, w.b) <= HIT_RADIUS) return { kind: 'wire', id: w.id };
  }
  return null;
}

/** Positions of all pins of the schematic. */
export function pinPositions(s: Schematic, kinds: KindLookup): Point[] {
  const out: Point[] = [];
  for (const c of s.components) {
    const kind = kinds(c.type);
    if (kind === undefined) continue;
    for (const pin of kind.pins) out.push(pinPosition(kind, c, pin.id));
  }
  return out;
}

/** The point of a pin, wire end or label closest to `p`, if one is within `radius`. */
export function nearestConnectionPoint(
  s: Schematic,
  kinds: KindLookup,
  p: Point,
  radius: number,
): Point | null {
  let best: Point | null = null;
  let bestDistance = radius;
  const consider = (q: Point): void => {
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d <= bestDistance) {
      best = q;
      bestDistance = d;
    }
  };
  for (const q of pinPositions(s, kinds)) consider(q);
  for (const w of s.wires) {
    consider(w.a);
    consider(w.b);
  }
  for (const l of s.labels) consider(l.at);
  return best;
}

/** True if a wire ending at `p` would be connected to something already there. */
export function isConnectionPoint(s: Schematic, kinds: KindLookup, p: Point): boolean {
  const key = pointKey(p);
  if (pinPositions(s, kinds).some((q) => pointKey(q) === key)) return true;
  if (s.labels.some((l) => pointKey(l.at) === key)) return true;
  return s.wires.some((w) => onSegment(p, w.a, w.b));
}

/**
 * Points where three or more connections meet (to draw a dot there): wire ends and pins count one
 * each, and a wire that passes through the point counts two.
 */
export function junctionPoints(s: Schematic, kinds: KindLookup): Point[] {
  const counts = new Map<string, { at: Point; n: number }>();
  const add = (at: Point, n: number): void => {
    const key = pointKey(at);
    const entry = counts.get(key);
    if (entry === undefined) counts.set(key, { at, n });
    else entry.n += n;
  };
  for (const w of s.wires) {
    add(w.a, 1);
    add(w.b, 1);
  }
  for (const q of pinPositions(s, kinds)) add(q, 1);
  // A wire that passes through a point where something else ends counts twice there.
  for (const entry of [...counts.values()]) {
    for (const w of s.wires) {
      const atEnd = pointKey(w.a) === pointKey(entry.at) || pointKey(w.b) === pointKey(entry.at);
      if (!atEnd && onSegment(entry.at, w.a, w.b)) entry.n += 2;
    }
  }
  return [...counts.values()].filter((e) => e.n >= 3).map((e) => e.at);
}

/** The area of a rubber band selection, from the point where it started to where it is now. */
export function normalizedRect(a: Point, b: Point): Bounds {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

function inside(p: Point, r: Bounds): boolean {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

function overlap(a: Bounds, b: Bounds): boolean {
  return (
    a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
  );
}

function contains(outer: Bounds, inner: Bounds): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/**
 * What a rubber band takes. Like in a CAD program, it depends on the direction it was drawn: from
 * left to right (a window) it takes only the parts that are entirely inside it; from right to left
 * (`crossing`) it takes every part that it touches, even a little. Labels and grounds count as
 * points, so they are taken when they are inside in both ways.
 */
export function itemsInRect(
  s: Schematic,
  kinds: KindLookup,
  rect: Bounds,
  crossing = false,
): Hit[] {
  const out: Hit[] = [];
  const takes = (b: Bounds): boolean => (crossing ? overlap(b, rect) : contains(rect, b));
  for (const c of s.components) {
    const kind = kinds(c.type);
    if (kind !== undefined && takes(componentBounds(kind, c))) {
      out.push({ kind: 'component', id: c.id });
    }
  }
  for (const w of s.wires) {
    // A wire is horizontal or vertical, so its box is the wire itself.
    if (takes(normalizedRect(w.a, w.b))) out.push({ kind: 'wire', id: w.id });
  }
  for (const l of s.labels) {
    if (inside(l.at, rect)) out.push({ kind: 'label', id: l.id });
  }
  return out;
}

/** Every part of the drawing. */
export function allItems(s: Schematic): Hit[] {
  return [
    ...s.components.map((c): Hit => ({ kind: 'component', id: c.id })),
    ...s.wires.map((w): Hit => ({ kind: 'wire', id: w.id })),
    ...s.labels.map((l): Hit => ({ kind: 'label', id: l.id })),
  ];
}

export function sameItem(a: Hit, b: Hit): boolean {
  return a.kind === b.kind && a.id === b.id;
}
