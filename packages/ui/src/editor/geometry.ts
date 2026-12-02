/** A point of the schematic, in layout units (y grows downwards). */
export interface Point {
  x: number;
  y: number;
}

/** Clockwise rotation of a component, in degrees. */
export type Rotation = 0 | 90 | 180 | 270;

/** Default snapping step of the editor, in layout units. */
export const GRID = 10;

/** Two coordinates closer than this are the same point (layout units). */
export const EPSILON = 1e-6;

/** Rounds `value` to the nearest multiple of `grid`. */
export function snap(value: number, grid = GRID): number {
  return Math.round(value / grid) * grid + 0;
}

export function snapPoint(p: Point, grid = GRID): Point {
  return { x: snap(p.x, grid), y: snap(p.y, grid) };
}

export function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < EPSILON && Math.abs(a.y - b.y) < EPSILON;
}

/** A string that is the same for points that are the same (to 1/1000 of a unit). */
export function pointKey(p: Point): string {
  return `${Math.round(p.x * 1000) + 0},${Math.round(p.y * 1000) + 0}`;
}

/** True if `p` lies on the horizontal or vertical segment from `a` to `b` (ends included). */
export function onSegment(p: Point, a: Point, b: Point): boolean {
  if (Math.abs(a.x - b.x) < EPSILON) {
    return (
      Math.abs(p.x - a.x) < EPSILON &&
      p.y >= Math.min(a.y, b.y) - EPSILON &&
      p.y <= Math.max(a.y, b.y) + EPSILON
    );
  }
  if (Math.abs(a.y - b.y) < EPSILON) {
    return (
      Math.abs(p.y - a.y) < EPSILON &&
      p.x >= Math.min(a.x, b.x) - EPSILON &&
      p.x <= Math.max(a.x, b.x) + EPSILON
    );
  }
  return false;
}

/**
 * Applies the mirror (left-right flip) and then the clockwise rotation to an offset from the
 * center of a symbol.
 */
export function transformOffset(
  dx: number,
  dy: number,
  rotation: Rotation,
  mirrored: boolean,
): Point {
  const x = mirrored ? -dx : dx;
  const y = dy;
  switch (rotation) {
    case 90:
      return { x: -y + 0, y: x };
    case 180:
      return { x: -x + 0, y: -y + 0 };
    case 270:
      return { x: y, y: -x + 0 };
    default:
      return { x, y };
  }
}
