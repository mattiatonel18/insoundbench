import type { ParamDefinition } from './core';
import { formatSi, parseSi } from './units';

export type ParamValue = number | string | boolean;

/** The value of a parameter of a component: the one set on it, or the default of its type. */
export function paramValue(
  def: ParamDefinition,
  params: Readonly<Record<string, ParamValue>>,
): ParamValue {
  return params[def.id] ?? def.default;
}

/** How the panel edits a parameter. */
export type ParamControl = 'toggle' | 'choice' | 'slider' | 'value';

export function controlFor(def: ParamDefinition): ParamControl {
  if (def.kind === 'boolean') return 'toggle';
  if (def.kind === 'choice') return 'choice';
  if (def.kind === 'ratio' && def.min === 0 && def.max === 1) return 'slider';
  return 'value';
}

/** A number as text, with its unit and SI prefix: `4.7 kΩ`. */
export function formatParam(def: ParamDefinition, value: ParamValue): string {
  if (typeof value === 'number') return formatSi(value, def.unit ?? '');
  return String(value);
}

export type ParseResult = { ok: true; value: number } | { ok: false };

/** Reads what the person typed for a numeric parameter, and keeps it within the allowed range. */
export function parseParam(def: ParamDefinition, text: string): ParseResult {
  const value = parseSi(text);
  if (value === null) return { ok: false };
  const min = def.min ?? -Infinity;
  const max = def.max ?? Infinity;
  return { ok: true, value: Math.min(max, Math.max(min, value)) };
}

/**
 * A short text to draw next to a component: its main value (`4.7 kΩ`, `silicon`). Empty if the
 * first parameter is not a value worth showing.
 */
export function summary(
  defs: readonly ParamDefinition[],
  params: Readonly<Record<string, ParamValue>>,
): string {
  const first = defs.find((def) => def.hidden !== true);
  if (first === undefined) return '';
  const value = paramValue(first, params);
  if (typeof value === 'number') return first.unit === undefined ? '' : formatParam(first, value);
  return typeof value === 'string' ? value : '';
}
