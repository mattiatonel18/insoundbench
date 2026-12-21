/**
 * The patch cable between two pedals of the board, drawn as a curve that hangs a little: from the
 * output jack of one box to the input jack of the next. Pure geometry; the owner measures the boxes.
 */
export interface Point {
  x: number;
  y: number;
}

/** A cubic Bézier path from `from` (an output jack) to `to` (the next input jack). */
export function cablePath(from: Point, to: Point): string {
  const dx = Math.abs(to.x - from.x);
  // The cable leaves to the right and arrives from the left; the farther, the wider the bend.
  const reach = Math.min(Math.max(dx * 0.4, 28), 120);
  const sag = 14 + Math.min(Math.hypot(dx, to.y - from.y), 320) * 0.1;
  const c1 = { x: from.x + reach, y: from.y + sag };
  const c2 = { x: to.x - reach, y: to.y + sag };
  const n = (v: number) => Math.round(v * 10) / 10;
  return `M${n(from.x)} ${n(from.y)} C${n(c1.x)} ${n(c1.y)} ${n(c2.x)} ${n(c2.y)} ${n(to.x)} ${n(to.y)}`;
}

export interface Box {
  left: number;
  right: number;
  top: number;
  height: number;
}

/** The cables of a chain of boxes in order: the output jack of each to the input jack of the next. */
export function chainCables(boxes: readonly Box[]): { from: Point; to: Point; d: string }[] {
  const cables: { from: Point; to: Point; d: string }[] = [];
  for (let i = 0; i + 1 < boxes.length; i++) {
    const a = boxes[i]!;
    const b = boxes[i + 1]!;
    const from = { x: a.right, y: a.top + a.height / 2 };
    const to = { x: b.left, y: b.top + b.height / 2 };
    cables.push({ from, to, d: cablePath(from, to) });
  }
  return cables;
}
