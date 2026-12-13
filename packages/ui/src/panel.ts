/**
 * The front panel generated from the circuit: a knob for each potentiometer, a toggle for each
 * switch and a button for each pushbutton, and a light for each LED that is shown. The values of
 * the controls are the live parameters of the parts; a light shows the current of its LED.
 */
import type { ParamValue } from './core';
import type { Schematic } from './editor';

export type PanelKind = 'knob' | 'switch' | 'button' | 'led';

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
  /** The name shown under the control (see `panelFile.ts`). Default: the component. */
  label?: string;
  /** Where the control is on the panel, if a person placed it. Default: automatic. */
  position?: { x: number; y: number };
}

/** The components that have a light on the panel: their currents are what the engine reports. */
export function panelLights(controls: readonly PanelControl[]): string[] {
  return controls.filter((c) => c.kind === 'led').map((c) => c.component);
}

/** The controls of the schematic, in the order of the components. */
export function panelControls(
  schematic: Schematic,
  defaultOf: (type: string, param: string) => ParamValue | undefined = () => undefined,
): PanelControl[] {
  const controls: PanelControl[] = [];
  for (const c of schematic.components) {
    if (c.type === 'core/diode') {
      // An LED has a light on the panel unless its "Show on panel" property is off.
      const model = c.params['model'] ?? defaultOf(c.type, 'model');
      const shown = c.params['panel'] ?? defaultOf(c.type, 'panel') ?? true;
      if (model === 'led' && shown !== false) {
        controls.push({ component: c.id, kind: 'led', param: 'panel', value: false });
      }
      continue;
    }
    const spec = PANEL_PARAMS[c.type];
    if (spec === undefined) continue;
    const raw = c.params[spec.param] ?? defaultOf(c.type, spec.param) ?? spec.fallback;
    const value = spec.kind === 'knob' ? Number(raw) : raw === true;
    controls.push({ component: c.id, kind: spec.kind, param: spec.param, value });
  }
  return controls;
}
