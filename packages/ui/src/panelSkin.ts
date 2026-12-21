import type { Backplate, FootswitchStyle, KnobStyle } from './core';
import type { TextStorage } from './themeStore';

/**
 * The style of the front panel. A skin is data: colors (as CSS custom properties that
 * `Panel.svelte` reads) and whether the box and the controls are drawn with the details of a real
 * pedal (screws, scale marks, metal knobs, a chrome footswitch). The skin is a way to look at the
 * panel, so it is chosen in this browser and is not part of the circuit file. The colors of the
 * Plain skin are the ones of the theme.
 */
export interface PanelSkin {
  /** The name in `i18n.ts` is `panel.skin.<id>`. */
  id: string;
  /** Screws, scale marks, metal knobs, a chrome footswitch and a bezel on the LEDs. */
  detailed: boolean;
  /** The knobs, what is behind them and the footswitch, when the look of a pedal asks for one. */
  knobStyle?: KnobStyle;
  backplate?: Backplate;
  footswitch?: FootswitchStyle;
  /** The CSS custom properties of the panel (all of them are set by every skin). */
  vars: Readonly<Record<SkinVar, string>>;
}

export const SKIN_VARS = [
  'box', // the enclosure
  'box-edge',
  'knob', // the body of a knob or a button
  'knob-high', // its highlight (the light on the metal)
  'pointer', // the line of a knob, the scale marks, the screws
  'text', // the names and the values
  'slot', // the slot of a switch when it is off
] as const;

export type SkinVar = (typeof SKIN_VARS)[number];

export const PLAIN: PanelSkin = {
  id: 'plain',
  detailed: false,
  vars: {
    box: 'color-mix(in srgb, var(--ink) 6%, var(--paper))',
    'box-edge': 'var(--grid)',
    knob: 'color-mix(in srgb, var(--ink) 14%, var(--paper))',
    'knob-high': 'color-mix(in srgb, var(--ink) 14%, var(--paper))',
    pointer: 'var(--ink)',
    text: 'var(--ink)',
    slot: 'var(--grid)',
  },
};

/** A dark enclosure with chrome and white lettering. */
export const STOMPBOX: PanelSkin = {
  id: 'stompbox',
  detailed: true,
  vars: {
    box: '#2b3138',
    'box-edge': '#10141a',
    knob: '#6d7782',
    'knob-high': '#d5dbe2',
    pointer: '#f2f5f8',
    text: '#eef2f6',
    slot: '#10141a',
  },
};

/** A cream enclosure with dark lettering, like an old amplifier. */
export const TWEED: PanelSkin = {
  id: 'tweed',
  detailed: true,
  vars: {
    box: '#e6d6ae',
    'box-edge': '#8a6a3a',
    knob: '#2a2420',
    'knob-high': '#6b5f55',
    pointer: '#f4ead2',
    text: '#3a2a16',
    slot: '#8a6a3a',
  },
};

export const SKINS: readonly PanelSkin[] = [PLAIN, STOMPBOX, TWEED];

/** The skin with this id (Plain if there is none). */
export function resolveSkin(id: string): PanelSkin {
  return SKINS.find((skin) => skin.id === id) ?? PLAIN;
}

/** The `style` of the panel for a skin. */
export function skinStyle(skin: PanelSkin): string {
  return SKIN_VARS.map((name) => `--p-${name}:${skin.vars[name]}`).join(';');
}

export const SKIN_KEY = 'insoundbench.panelSkin';

export function readSkin(storage: TextStorage | null = browserStorage()): string {
  try {
    return storage?.getItem(SKIN_KEY) ?? PLAIN.id;
  } catch {
    return PLAIN.id;
  }
}

export function storeSkin(id: string, storage: TextStorage | null = browserStorage()): void {
  try {
    storage?.setItem(SKIN_KEY, id);
  } catch {
    // Not saved: the skin is only the one of this visit.
  }
}

function browserStorage(): TextStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
