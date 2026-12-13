/**
 * The front panel generated from the circuit: a knob for each potentiometer, a toggle for each
 * switch and a button for each pushbutton. Their values are the live parameters of the parts.
 */
import type { ParamValue } from './core';
import type { Schematic } from './editor';

export type PanelKind = 'knob' | 'switch' | 'button';

/** The component types that have a control, and the parameter it drives. */
const PANEL_PARAMS: Readonly<
  Record<string, { kind: PanelKind; param: string; fallback: ParamValue }>
> = {
  'core/potentiometer': { kind: 'knob', param: 'position', fallback: 0.5 },
  'core/switch': { kind: 'switch', param: 'closed', fallback: false },
  'core/switch-spdt': { kind: 'switch', param: 'thrown', fallback: false },
  'core/pushbutton': { kind: 'button', param: 'pressed', fallback: false },
};

export interface PanelControl {
  component: string;
  kind: PanelKind;
  param: string;
  /** Position 0 to 1 for a knob; on/off for a switch or a button. */
  value: number | boolean;
}

/** The controls of the schematic, in the order of the components. */
export function panelControls(
  schematic: Schematic,
  defaultOf: (type: string, param: string) => ParamValue | undefined = () => undefined,
): PanelControl[] {
  const controls: PanelControl[] = [];
  for (const c of schematic.components) {
    const spec = PANEL_PARAMS[c.type];
    if (spec === undefined) continue;
    const raw = c.params[spec.param] ?? defaultOf(c.type, spec.param) ?? spec.fallback;
    const value = spec.kind === 'knob' ? Number(raw) : raw === true;
    controls.push({ component: c.id, kind: spec.kind, param: spec.param, value });
  }
  return controls;
}
