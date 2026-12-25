import { componentBounds } from './hit';
import type { Bounds } from './hit';
import type { KindLookup } from './kinds';
import type { PlacedComponent, Schematic, TextKind } from './schematic';

/** The size of the text of a label, as the editor draws it (12 px). */
export const TEXT_HEIGHT = 14;
const CHAR_WIDTH = 6.6;

/** Width of `text` in schematic units (an estimate: the font is not measured). */
export function textWidth(text: string): number {
  return Math.ceil(text.length * CHAR_WIDTH) + 4;
}

export interface LabelSpot {
  /** Center of the text. */
  x: number;
  y: number;
  text: string;
  /** True if a person placed it; false if the editor chose the place. */
  manual: boolean;
}

export interface ComponentLabels {
  name: LabelSpot | null;
  value: LabelSpot | null;
}

const GAP = 5;

function overlaps(a: Bounds, b: Bounds): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function boxAt(x: number, y: number, text: string): Bounds {
  const width = textWidth(text);
  return { x: x - width / 2, y: y - TEXT_HEIGHT / 2, width, height: TEXT_HEIGHT };
}

/**
 * Where to write the name and the value of every component. A text that a person moved stays where
 * they put it. The others go to the free place nearest to the symbol (above or below, then to the
 * side, then farther away): one that no wire, no other symbol, no net label and no other text
 * touches. If every place is taken the one with the fewest collisions wins.
 *
 * `valueOf` gives the text of the value of a component (empty for none).
 */
export function layoutLabels(
  s: Schematic,
  kinds: KindLookup,
  valueOf: (c: PlacedComponent) => string,
): Map<string, ComponentLabels> {
  const result = new Map<string, ComponentLabels>();
  const bodies = new Map<string, Bounds>();
  for (const c of s.components) {
    const kind = kinds(c.type);
    if (kind !== undefined) bodies.set(c.id, componentBounds(kind, c));
  }
  // Things a text should not cover. Wires are thin, so their boxes are grown a little.
  const wires: Bounds[] = s.wires.map((w) => ({
    x: Math.min(w.a.x, w.b.x) - 1,
    y: Math.min(w.a.y, w.b.y) - 1,
    width: Math.abs(w.a.x - w.b.x) + 2,
    height: Math.abs(w.a.y - w.b.y) + 2,
  }));
  const fixed: Bounds[] = [...wires];
  for (const body of bodies.values()) fixed.push(body);
  for (const l of s.labels) {
    fixed.push({ x: l.at.x - 6, y: l.at.y - 18, width: textWidth(l.name) + 8, height: 22 });
  }
  const taken: Bounds[] = [];

  const wanted = (c: PlacedComponent, which: TextKind): string =>
    which === 'name' ? c.id : valueOf(c);
  const custom = (c: PlacedComponent, which: TextKind) =>
    which === 'name' ? c.nameLabel : c.valueLabel;

  // Texts that a person placed are obstacles for the automatic ones.
  for (const c of s.components) {
    const body = bodies.get(c.id);
    if (body === undefined) continue;
    const entry: ComponentLabels = { name: null, value: null };
    for (const which of ['name', 'value'] as const) {
      const text = wanted(c, which);
      const t = custom(c, which);
      if (text === '' || t?.hidden === true) continue;
      if (t?.dx !== undefined || t?.dy !== undefined) {
        const x = body.x + body.width / 2 + (t.dx ?? 0);
        const y = body.y + body.height / 2 + (t.dy ?? 0);
        entry[which] = { x, y, text, manual: true };
        taken.push(boxAt(x, y, text));
      }
    }
    result.set(c.id, entry);
  }

  for (const c of s.components) {
    const body = bodies.get(c.id);
    const entry = result.get(c.id);
    if (body === undefined || entry === undefined) continue;
    const cx = body.x + body.width / 2;
    const cy = body.y + body.height / 2;
    for (const which of ['name', 'value'] as const) {
      const text = wanted(c, which);
      if (text === '' || custom(c, which)?.hidden === true || entry[which] !== null) continue;
      const w = textWidth(text);
      const above = body.y - GAP - TEXT_HEIGHT / 2;
      const below = body.y + body.height + GAP + TEXT_HEIGHT / 2;
      const left = body.x - GAP - w / 2;
      const right = body.x + body.width + GAP + w / 2;
      const up = [cx, above] as const;
      const down = [cx, below] as const;
      const candidates: (readonly [number, number])[] =
        which === 'name'
          ? [
              up,
              down,
              [left, cy],
              [right, cy],
              [cx, above - TEXT_HEIGHT],
              [cx, below + TEXT_HEIGHT],
              [left, above],
              [right, above],
              [left, below],
              [right, below],
            ]
          : [
              down,
              up,
              [right, cy],
              [left, cy],
              [cx, below + TEXT_HEIGHT],
              [cx, above - TEXT_HEIGHT],
              [right, below],
              [left, below],
              [right, above],
              [left, above],
            ];
      let best = candidates[0]!;
      let bestScore = Infinity;
      for (let i = 0; i < candidates.length; i++) {
        const [x, y] = candidates[i]!;
        const box = boxAt(x, y, text);
        let score = i * 0.01;
        for (const f of fixed) if (overlaps(box, f)) score += 10;
        for (const t of taken) if (overlaps(box, t)) score += 10;
        if (score < bestScore) {
          best = candidates[i]!;
          bestScore = score;
          if (score < 0.5) break;
        }
      }
      entry[which] = { x: best[0], y: best[1], text, manual: false };
      taken.push(boxAt(best[0], best[1], text));
    }
  }
  return result;
}
