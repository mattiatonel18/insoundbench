/**
 * Moving parts of the drawing with their wires: the wires that end on a part that moves stretch
 * to follow it, as they do in a schematic editor.
 *
 * Wires are horizontal or vertical, so a wire that has to follow a part in the other direction
 * gets a short extra wire (a jog) to stay straight. A wire end that is shared with something that
 * stays (a pin, a label, a junction on another wire) is left where it is, and a new wire joins it
 * to the place the part went to, so nothing is disconnected.
 */
import { EPSILON, pointKey, samePoint } from './geometry';
import type { Point } from './geometry';
import type { KindLookup } from './kinds';
import { moveItems, pinPosition } from './schematic';
import type { ItemRef, Schematic, Wire } from './schematic';

const horizontal = (w: Wire): boolean => Math.abs(w.a.y - w.b.y) <= EPSILON;

function strictlyInside(p: Point, w: Wire): boolean {
  if (samePoint(p, w.a) || samePoint(p, w.b)) return false;
  if (horizontal(w)) {
    return (
      Math.abs(p.y - w.a.y) <= EPSILON &&
      p.x > Math.min(w.a.x, w.b.x) + EPSILON &&
      p.x < Math.max(w.a.x, w.b.x) - EPSILON
    );
  }
  return (
    Math.abs(p.x - w.a.x) <= EPSILON &&
    p.y > Math.min(w.a.y, w.b.y) + EPSILON &&
    p.y < Math.max(w.a.y, w.b.y) - EPSILON
  );
}

/**
 * Moves `items` by `dx`, `dy` and stretches the wires that end on them. The result is the new
 * schematic, in one piece, so it is one step of the undo history.
 */
export function moveWithWires(
  s: Schematic,
  kinds: KindLookup,
  items: readonly ItemRef[],
  dx: number,
  dy: number,
): Schematic {
  const moved = moveItems(s, items, dx, dy);
  if (moved === s) return s;
  const has = (kind: ItemRef['kind'], id: string) =>
    items.some((i) => i.kind === kind && i.id === id);

  // Where things that move are now (before the move), by point.
  const anchors = new Set<string>();
  const stays: Point[] = []; // pins and labels that do not move
  for (const c of s.components) {
    const kind = kinds(c.type);
    if (kind === undefined) continue;
    for (const pin of kind.pins) {
      const at = pinPosition(kind, c, pin.id);
      if (has('component', c.id)) anchors.add(pointKey(at));
      else stays.push(at);
    }
  }
  for (const l of s.labels) {
    if (has('label', l.id)) anchors.add(pointKey(l.at));
    else stays.push(l.at);
  }
  for (const w of s.wires) {
    if (has('wire', w.id)) {
      anchors.add(pointKey(w.a));
      anchors.add(pointKey(w.b));
    }
  }
  if (anchors.size === 0) return moved;

  const fixedAt = (p: Point): boolean =>
    stays.some((q) => samePoint(p, q)) ||
    s.wires.some((w) => !has('wire', w.id) && strictlyInside(p, w));

  let nextId = moved.nextId;
  const created: Wire[] = [];
  const addPiece = (a: Point, b: Point): void => {
    if (samePoint(a, b)) return;
    const same = (w: { a: Point; b: Point }): boolean =>
      (samePoint(w.a, a) && samePoint(w.b, b)) || (samePoint(w.a, b) && samePoint(w.b, a));
    if (created.some(same) || moved.wires.some(same)) return;
    created.push({ id: `w${nextId++}`, a: { ...a }, b: { ...b } });
  };
  /** A straight path from where a wire end was to where it went, in at most two pieces. */
  const tail = (from: Point, horizontalFirst: boolean): void => {
    const to = { x: from.x + dx, y: from.y + dy };
    const corner = horizontalFirst ? { x: to.x, y: from.y } : { x: from.x, y: to.y };
    addPiece(from, corner);
    addPiece(corner, to);
  };

  const wires: Wire[] = [];
  for (const w of s.wires) {
    if (has('wire', w.id)) {
      wires.push(moved.wires.find((x) => x.id === w.id)!);
      continue;
    }
    const aMoves = anchors.has(pointKey(w.a));
    const bMoves = anchors.has(pointKey(w.b));
    if (!aMoves && !bMoves) {
      wires.push(w);
      continue;
    }
    const isH = horizontal(w);
    const ends: [Point, Point, boolean][] = [
      [w.a, w.b, aMoves],
      [w.b, w.a, bMoves],
    ];
    if (aMoves && bMoves) {
      // Both ends follow: the wire moves as a whole; an end that is shared stays joined by a tail.
      wires.push({
        ...w,
        a: { x: w.a.x + dx, y: w.a.y + dy },
        b: { x: w.b.x + dx, y: w.b.y + dy },
      });
      for (const [end] of ends) if (fixedAt(end)) tail(end, isH);
      continue;
    }
    const [end, other] = ends.find((e) => e[2])!;
    if (fixedAt(end)) {
      wires.push(w);
      tail(end, isH);
      continue;
    }
    // A free end: the wire stretches along itself, and a jog takes it the rest of the way.
    const along = isH ? { x: end.x + dx, y: end.y } : { x: end.x, y: end.y + dy };
    const stretched: Wire = samePoint(end, w.a) ? { ...w, a: along } : { ...w, b: along };
    if (!samePoint(along, other)) wires.push(stretched);
    addPiece(along, { x: end.x + dx, y: end.y + dy });
  }
  return { ...moved, wires: [...wires, ...created], nextId };
}
