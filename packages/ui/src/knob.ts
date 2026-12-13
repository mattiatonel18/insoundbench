/**
 * The geometry and the input of the knobs of the front panel. Pure functions: the knob is drawn
 * by the panel, and these say where its pointer is and how a drag, a key or the wheel moves it.
 */

/** Angle of the pointer at the lowest value, degrees from straight up (negative is to the left). */
export const KNOB_MIN_ANGLE = -135;
/** Angle of the pointer at the highest value. */
export const KNOB_MAX_ANGLE = 135;
/** Pixels of vertical drag that take the knob through its whole range. */
export const DRAG_RANGE = 200;

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Angle of the pointer for a value from 0 to 1. */
export function knobAngle(value: number): number {
  return KNOB_MIN_ANGLE + clamp01(value) * (KNOB_MAX_ANGLE - KNOB_MIN_ANGLE);
}

/** The point at `angle` degrees from straight up, at distance `radius` from the centre. */
export function polar(
  cx: number,
  cy: number,
  radius: number,
  angle: number,
): { x: number; y: number } {
  const a = (angle * Math.PI) / 180;
  return { x: cx + radius * Math.sin(a), y: cy - radius * Math.cos(a) };
}

/** SVG path of the arc of a circle from one angle to another, clockwise. */
export function arcPath(cx: number, cy: number, radius: number, from: number, to: number): string {
  const start = polar(cx, cy, radius, from);
  const end = polar(cx, cy, radius, to);
  const large = Math.abs(to - from) > 180 ? 1 : 0;
  const f = (n: number) => Number(n.toFixed(3));
  return `M${f(start.x)} ${f(start.y)}A${radius} ${radius} 0 ${large} 1 ${f(end.x)} ${f(end.y)}`;
}

/** The value after dragging up (negative `dy`, in pixels) or down from `start`. */
export function dragValue(start: number, dy: number): number {
  return clamp01(start - dy / DRAG_RANGE);
}

/** The value after a key, or null if the key does nothing to a knob. Shift makes the step ten times larger. */
export function keyValue(value: number, key: string, shift = false): number | null {
  const step = shift ? 0.1 : 0.01;
  switch (key) {
    case 'ArrowUp':
    case 'ArrowRight':
      return clamp01(value + step);
    case 'ArrowDown':
    case 'ArrowLeft':
      return clamp01(value - step);
    case 'PageUp':
      return clamp01(value + 0.1);
    case 'PageDown':
      return clamp01(value - 0.1);
    case 'Home':
      return 0;
    case 'End':
      return 1;
    default:
      return null;
  }
}

/** A value from 0 to 1 as a percentage ("37 %"). */
export function percent(value: number): string {
  return `${Math.round(clamp01(value) * 100)} %`;
}
