/**
 * The look of a pedal (`PedalAppearance` in the circuit file) turned into what the panel draws: a
 * skin with the colors of the case and the style of the knobs. The file is read with care, since the
 * look can come from anyone: a field that is not valid is left out and the skin's own is used.
 */
import { BACKPLATES, FOOTSWITCH_STYLES, KNOB_STYLES } from './core';
import type { PedalAppearance } from './core';
import type { PanelSkin } from './panelSkin';

const COLOR = /^#[0-9a-fA-F]{6}$/;
const LABEL_LENGTH = 32;

function oneOf<T extends string>(list: readonly T[], value: unknown): T | undefined {
  return typeof value === 'string' && (list as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}

/** The look from a file, keeping only what is valid. An empty look is `undefined`. */
export function sanitizeAppearance(value: unknown): PedalAppearance | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const out: PedalAppearance = {};
  if (typeof raw['caseColor'] === 'string' && COLOR.test(raw['caseColor'])) {
    out.caseColor = raw['caseColor'].toLowerCase();
  }
  const knobStyle = oneOf(KNOB_STYLES, raw['knobStyle']);
  if (knobStyle !== undefined) out.knobStyle = knobStyle;
  const backplate = oneOf(BACKPLATES, raw['backplate']);
  if (backplate !== undefined) out.backplate = backplate;
  const footswitch = oneOf(FOOTSWITCH_STYLES, raw['footswitch']);
  if (footswitch !== undefined) out.footswitch = footswitch;
  if (typeof raw['label'] === 'string') {
    const label = raw['label'].trim().slice(0, LABEL_LENGTH);
    if (label !== '') out.label = label;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/** Relative luminance (0 dark, 1 light) of a `#rrggbb` color. */
export function luminance(color: string): number {
  const channel = (offset: number) => {
    const c = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** `color` mixed with black by `amount` (0 to 1). */
export function darken(color: string, amount: number): string {
  const part = (offset: number) =>
    Math.round(parseInt(color.slice(offset, offset + 2), 16) * (1 - amount))
      .toString(16)
      .padStart(2, '0');
  return `#${part(1)}${part(3)}${part(5)}`;
}

const DARK_TEXT = '#1b1b1b';
const LIGHT_TEXT = '#f2f5f8';

/** The colors of a knob and of its highlight, by style. */
export const KNOB_COLORS = {
  metal: { knob: '#6d7782', high: '#d5dbe2' },
  plastic: { knob: '#1d1f22', high: '#50555c' },
  chickenhead: { knob: '#e9e4d8', high: '#ffffff' },
} as const;

/** The skin with the look of a pedal on it. Without a look it is the skin itself. */
export function skinFor(base: PanelSkin, appearance: PedalAppearance | undefined): PanelSkin {
  if (appearance === undefined) return base;
  const vars = { ...base.vars };
  if (appearance.caseColor !== undefined) {
    const text = luminance(appearance.caseColor) > 0.4 ? DARK_TEXT : LIGHT_TEXT;
    const edge = darken(appearance.caseColor, 0.45);
    vars.box = appearance.caseColor;
    vars['box-edge'] = edge;
    vars.text = text;
    vars.pointer = text;
    vars.slot = edge;
  }
  if (appearance.knobStyle !== undefined) {
    vars.knob = KNOB_COLORS[appearance.knobStyle].knob;
    vars['knob-high'] = KNOB_COLORS[appearance.knobStyle].high;
  }
  return {
    ...base,
    // A pedal that has a look is drawn with the details of a real one.
    detailed: true,
    ...(appearance.knobStyle === undefined ? {} : { knobStyle: appearance.knobStyle }),
    ...(appearance.backplate === undefined ? {} : { backplate: appearance.backplate }),
    ...(appearance.footswitch === undefined ? {} : { footswitch: appearance.footswitch }),
    vars,
  };
}

/** The name printed on the pedal: its look's own, or the name of the circuit. */
export function printedName(appearance: PedalAppearance | undefined, circuitName: string): string {
  return appearance?.label ?? circuitName;
}

/** The look with one field changed. `undefined` takes the field away; a look with nothing is `undefined`. */
export function withLook(
  appearance: PedalAppearance | undefined,
  change: { [K in keyof PedalAppearance]?: PedalAppearance[K] | undefined },
): PedalAppearance | undefined {
  const next: Record<string, unknown> = { ...appearance };
  for (const [key, value] of Object.entries(change)) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return sanitizeAppearance(next);
}
