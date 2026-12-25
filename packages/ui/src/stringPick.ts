/**
 * Picking the strings of the virtual guitar with the pointer: which strings a movement crosses, which
 * one is under the pointer, and how hard a movement plucks. Pure functions, no screen.
 */

/** The strings that the pointer crosses going from `y0` to `y1`, in the order it reaches them. */
export function stringsCrossed(y0: number, y1: number, ys: readonly number[]): number[] {
  const hit: number[] = [];
  if (y1 > y0) {
    ys.forEach((y, i) => {
      if (y > y0 && y <= y1) hit.push(i);
    });
    return hit.sort((a, b) => ys[a]! - ys[b]!);
  }
  if (y1 < y0) {
    ys.forEach((y, i) => {
      if (y >= y1 && y < y0) hit.push(i);
    });
    return hit.sort((a, b) => ys[b]! - ys[a]!);
  }
  return hit;
}

/** The string nearest to `y` if it is within `reach`, otherwise -1. */
export function stringAt(y: number, ys: readonly number[], reach: number): number {
  let best = -1;
  let distance = Infinity;
  ys.forEach((position, i) => {
    const d = Math.abs(position - y);
    if (d <= reach && d < distance) {
      best = i;
      distance = d;
    }
  });
  return best;
}

/** Velocity (0.3 to 1) of a pluck from the speed of the pointer, in screen units per millisecond. */
export function pluckVelocity(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) return 0.3;
  return Math.min(1, 0.3 + speed * 0.6);
}

/** The highest fret of the virtual guitar. */
export const MAX_FRET = 12;

/** The keys that choose the fret, as `event.key` values: the bottom row, from the open string. */
export const FRET_KEYS: readonly string[] = ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '/'];

/** The fret a key chooses, or -1. */
export function fretOfKey(key: string): number {
  return FRET_KEYS.indexOf(key.toLowerCase());
}

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/** The note of a string pressed at a fret: `noteAt('E2', 5)` is `A2`. Empty if `open` is not a note name. */
export function noteAt(open: string, fret: number): string {
  const match = /^([A-G])([♯#]?)(-?\d+)$/.exec(open);
  if (match === null) return '';
  const base = NOTES.indexOf(`${match[1]}${match[2] === '' ? '' : '♯'}`);
  if (base < 0) return '';
  const index = base + fret;
  return `${NOTES[((index % 12) + 12) % 12]}${Number(match[3]) + Math.floor(index / 12)}`;
}
