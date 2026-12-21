/**
 * What a person can change on the front panel and the file keeps: the label of a control (the
 * name under it) and where it is. The controls themselves always come from the circuit; the file
 * only says how they are named and placed. A control without a setting is named after its
 * component and placed automatically.
 */
import type { FilePanelControl as FileControl, PanelDefinition } from './core';
import type { Point } from './editor';
import { controlKey, type PanelControl } from './panel';

export interface PanelSetting {
  label?: string;
  position?: Point;
  /** Draw a knob as a rocker pedal. */
  display?: 'treadle';
}

/** The settings by component id. */
export type PanelSettings = Readonly<Record<string, PanelSetting>>;

const isPoint = (value: unknown): value is Point =>
  typeof value === 'object' &&
  value !== null &&
  Number.isFinite((value as Point).x) &&
  Number.isFinite((value as Point).y);

/** Reads the settings of the panel of a file. What is malformed is ignored. */
export function settingsFromPanel(panel: PanelDefinition | undefined): PanelSettings {
  const settings: Record<string, PanelSetting> = {};
  for (const control of panel?.controls ?? []) {
    const target = control?.target;
    if (typeof target?.component !== 'string') continue;
    // A parameter a subcircuit exposes is kept under `X1.gain`; any other control, under its component.
    const component =
      control.id === `${target.component}.${String(target.param)}` ? control.id : target.component;
    const setting: PanelSetting = {};
    if (typeof control.label === 'string' && control.label.trim() !== '') {
      setting.label = control.label;
    }
    if (isPoint(control.position))
      setting.position = { x: control.position.x, y: control.position.y };
    if (control.kind === 'knob' && control.display === 'treadle') setting.display = 'treadle';
    if (
      setting.label !== undefined ||
      setting.position !== undefined ||
      setting.display !== undefined
    )
      settings[component] = setting;
  }
  return settings;
}

/** The controls with their label and position, ready to draw. */
export function applySettings(
  controls: readonly PanelControl[],
  settings: PanelSettings,
): PanelControl[] {
  return controls.map((control) => {
    const setting = settings[controlKey(control)];
    return {
      ...control,
      label: setting?.label ?? control.name ?? controlKey(control),
      ...(setting?.position === undefined ? {} : { position: setting.position }),
      ...(setting?.display === undefined || control.kind !== 'knob'
        ? {}
        : { display: setting.display }),
    };
  });
}

/**
 * The panel to save: an entry for each control that has a setting, plus the entries of the file
 * that this editor does not draw (they are kept as they are). `undefined` if there is nothing to
 * save and the file had no panel.
 */
export function panelForFile(
  controls: readonly PanelControl[],
  settings: PanelSettings,
  previous?: PanelDefinition,
): PanelDefinition | undefined {
  const drawn = new Set(controls.map((c) => controlKey(c)));
  const entryKey = (c: FileControl) =>
    c.id === `${c.target.component}.${c.target.param}` ? c.id : c.target.component;
  const kept = (previous?.controls ?? []).filter((c) => !drawn.has(entryKey(c)));
  const own: FileControl[] = controls.flatMap((control) => {
    const key = controlKey(control);
    const setting = settings[key];
    if (setting === undefined) return [];
    return [
      {
        id: key,
        kind: control.kind,
        label: setting.label ?? control.name ?? key,
        target: { component: control.component, param: control.param },
        ...(setting.position === undefined ? {} : { position: { ...setting.position } }),
        ...(setting.display === undefined || control.kind !== 'knob'
          ? {}
          : { display: setting.display }),
      } as FileControl,
    ];
  });
  if (kept.length === 0 && own.length === 0 && previous === undefined) return undefined;
  return { ...previous, controls: [...kept, ...own] };
}

/** The settings without the one of `component`. */
function without(settings: PanelSettings, component: string): PanelSettings {
  return Object.fromEntries(Object.entries(settings).filter(([key]) => key !== component));
}

function withSetting(
  settings: PanelSettings,
  component: string,
  setting: PanelSetting,
): PanelSettings {
  const rest = without(settings, component);
  return setting.label === undefined &&
    setting.position === undefined &&
    setting.display === undefined
    ? rest
    : { ...rest, [component]: setting };
}

/** Names a control. A blank label goes back to the name of the component. */
export function setLabel(settings: PanelSettings, component: string, label: string): PanelSettings {
  const { position, display } = settings[component] ?? {};
  const text = label.trim();
  return withSetting(settings, component, {
    ...(text === '' ? {} : { label }),
    ...(position === undefined ? {} : { position }),
    ...(display === undefined ? {} : { display }),
  });
}

/** Places a control; `null` puts it back where the automatic layout has it. */
export function setPosition(
  settings: PanelSettings,
  component: string,
  position: Point | null,
): PanelSettings {
  const { label, display } = settings[component] ?? {};
  return withSetting(settings, component, {
    ...(label === undefined ? {} : { label }),
    ...(position === null ? {} : { position }),
    ...(display === undefined ? {} : { display }),
  });
}

/** Draws a knob as a rocker pedal (`'treadle'`), or as a knob again (`undefined`). */
export function setDisplay(
  settings: PanelSettings,
  component: string,
  display: 'treadle' | undefined,
): PanelSettings {
  const { label, position } = settings[component] ?? {};
  return withSetting(settings, component, {
    ...(label === undefined ? {} : { label }),
    ...(position === undefined ? {} : { position }),
    ...(display === undefined ? {} : { display }),
  });
}

/** Forgets every position: the controls go back to the automatic layout. The labels stay. */
export function resetPositions(settings: PanelSettings): PanelSettings {
  let next = settings;
  for (const component of Object.keys(settings)) next = setPosition(next, component, null);
  return next;
}

/** A component was renamed: its setting follows. A label that was its old name is dropped. */
export function renameSetting(settings: PanelSettings, from: string, to: string): PanelSettings {
  if (from === to) return settings;
  // The parameters a subcircuit exposes (`X1.gain`) follow their instance.
  let next = settings;
  for (const key of Object.keys(settings)) {
    if (key.startsWith(`${from}.`)) {
      next = renameKey(next, key, `${to}${key.slice(from.length)}`);
    }
  }
  return renameKey(next, from, to);
}

function renameKey(settings: PanelSettings, from: string, to: string): PanelSettings {
  const setting = settings[from];
  if (setting === undefined || from === to) return settings;
  const rest = without(settings, from);
  const { label, position, display } = setting;
  return withSetting(rest, to, {
    ...(label === undefined || label === from ? {} : { label }),
    ...(position === undefined ? {} : { position }),
    ...(display === undefined ? {} : { display }),
  });
}
