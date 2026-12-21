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
  'core/footswitch': { kind: 'switch', param: 'engaged', fallback: true },
};

/** The control a component type has, and the parameter it drives (none for most types). */
export function panelSpec(
  type: string,
): { kind: PanelKind; param: string; fallback: ParamValue } | undefined {
  return PANEL_PARAMS[type];
}

/** A parameter that a subcircuit exposes, and that has a control on the panel. */
export interface ExposedControl {
  /** The name of the parameter on the instance. */
  param: string;
  label: string;
  kind: PanelKind;
  fallback: ParamValue;
}

/** The controls an instance of a subcircuit type has (none if it is not a subcircuit). */
export type ExposedLookup = (type: string) => readonly ExposedControl[];

export interface PanelControl {
  component: string;
  /**
   * What names the control in the settings of the panel. It is the component, except for a
   * parameter a subcircuit exposes: `X1.gain`, because an instance can have several.
   */
  key?: string;
  /** The name shown when the person has not given one. Default: the key. */
  name?: string;
  kind: PanelKind;
  param: string;
  /** Position 0 to 1 for a knob; on/off for a switch or a button. */
  value: number | boolean;
  /** The name shown under the control (see `panelFile.ts`). Default: the component. */
  label?: string;
  /** A knob can be drawn as a rocker pedal (see `panelFile.ts`). Default: a knob. */
  display?: 'treadle';
  /** Where the control is on the panel, if a person placed it. Default: automatic. */
  position?: { x: number; y: number };
}

/** The key of a control (see `PanelControl.key`). */
export function controlKey(control: Pick<PanelControl, 'component' | 'key'>): string {
  return control.key ?? control.component;
}

/** The components that have a light on the panel: their currents are what the engine reports. */
export function panelLights(controls: readonly PanelControl[]): string[] {
  return controls.filter((c) => c.kind === 'led').map((c) => c.component);
}

/** The controls of the schematic, in the order of the components. */
export function panelControls(
  schematic: Schematic,
  defaultOf: (type: string, param: string) => ParamValue | undefined = () => undefined,
  exposed: ExposedLookup = () => [],
): PanelControl[] {
  const controls: PanelControl[] = [];
  for (const c of schematic.components) {
    for (const e of exposed(c.type)) {
      const raw = c.params[e.param] ?? defaultOf(c.type, e.param) ?? e.fallback;
      controls.push({
        component: c.id,
        key: `${c.id}.${e.param}`,
        name: `${c.id} ${e.label}`,
        kind: e.kind,
        param: e.param,
        value: e.kind === 'knob' ? Number(raw) : raw === true,
      });
    }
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
