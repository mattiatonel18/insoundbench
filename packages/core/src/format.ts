/**
 * Circuit file format, version 1. See docs/file-format.md for the full description.
 *
 * Simulation data (`circuit`, `subcircuits`) is kept apart from drawing data (`layout`), so the
 * solver never depends on how a schematic is drawn.
 */

/** Current version of the circuit file format. Increase it on any breaking change. */
export const FORMAT_VERSION = 1;

/** Value of the `format` field, used to recognise Insoundbench circuit files. */
export const FORMAT_ID = 'insoundbench-circuit';

/** Reserved net id: the ground (0 V) reference. */
export const GROUND_NET = 'gnd';

/** Key of the top-level circuit in `CircuitFile.layout`. Subcircuits use their own id. */
export const MAIN_LAYOUT_KEY = '@main';

/** Prefix of the `type` of a component instance that is an instance of a subcircuit. */
export const SUBCIRCUIT_TYPE_PREFIX = 'sub:';

/** A point in the schematic or panel, in layout units. */
export interface Point {
  x: number;
  y: number;
}

/** Value of a component parameter. Electrical quantities are numbers in SI units (ohm, farad, volt). */
export type ParamValue = number | string | boolean;

export interface CircuitFile {
  format: typeof FORMAT_ID;
  formatVersion: typeof FORMAT_VERSION;
  meta: CircuitMeta;
  /** The top-level circuit. */
  circuit: CircuitDefinition;
  /** Reusable subcircuit definitions, by id. Instances use the type `sub:<id>`. */
  subcircuits?: Record<string, SubcircuitDefinition>;
  /** Front panel (knobs and switches). When missing, it is generated automatically. */
  panel?: PanelDefinition;
  /** Drawing data for the editor, by definition: `@main` or a subcircuit id. */
  layout?: Record<string, DefinitionLayout>;
  /** How the pedal looks (case, knobs, footswitch). It does not change the simulation. */
  appearance?: PedalAppearance;
}

/** The knobs of a pedal: bare metal, black plastic with a pointer, or a chicken-head pointer. */
export const KNOB_STYLES = ['metal', 'plastic', 'chickenhead'] as const;
export type KnobStyle = (typeof KNOB_STYLES)[number];

/** What is behind the knobs: nothing, a black plastic plate, or brushed metal. */
export const BACKPLATES = ['none', 'black-plastic', 'brushed-metal'] as const;
export type Backplate = (typeof BACKPLATES)[number];

/** The footswitch: a small push button, or a large black one. */
export const FOOTSWITCH_STYLES = ['push-small', 'stomp-large'] as const;
export type FootswitchStyle = (typeof FOOTSWITCH_STYLES)[number];

/** The look of a pedal. Every field is optional; what is missing is the default of the skin. */
export interface PedalAppearance {
  /** Color of the case, `#rrggbb`. */
  caseColor?: string;
  knobStyle?: KnobStyle;
  backplate?: Backplate;
  footswitch?: FootswitchStyle;
  /** The name printed on the case; the name of the circuit when missing. */
  label?: string;
}

export interface CircuitMeta {
  name: string;
  description?: string;
  author?: string;
  /** SPDX identifier of the license of this circuit, for example `CC-BY-SA-4.0`. */
  license?: string;
}

export interface CircuitDefinition {
  components: ComponentInstance[];
  nets: Net[];
}

export interface ComponentInstance {
  /** Unique within its definition, for example `R1`. */
  id: string;
  /** Plugin id such as `core/resistor`, or `sub:<id>` for a subcircuit instance. */
  type: string;
  /** Parameter values. Missing parameters use the defaults of the component type. */
  params?: Record<string, ParamValue>;
}

/** An electrical node: every pin listed in it is connected to the same voltage. */
export interface Net {
  /** Unique within its definition. `gnd` is reserved for ground. */
  id: string;
  pins: PinRef[];
}

export interface PinRef {
  component: string;
  /** Pin id of the component type, or port id of a subcircuit instance. */
  pin: string;
}

export interface SubcircuitDefinition extends CircuitDefinition {
  name: string;
  description?: string;
  /** Connections to the outside, each bound to a net of this definition. */
  ports: SubcircuitPort[];
  /** Parameters of inner components that instances can set. */
  params?: SubcircuitParam[];
}

export interface SubcircuitPort {
  id: string;
  label?: string;
  net: string;
}

export interface SubcircuitParam {
  /** The name an instance uses in its own `params`. */
  id: string;
  label?: string;
  /** Inner component and parameter this value is passed to. */
  component: string;
  param: string;
}

export interface PanelDefinition {
  controls: PanelControl[];
}

/** The component parameter driven by a panel control (in the top-level circuit). */
export interface ParamTarget {
  component: string;
  param: string;
}

interface PanelControlBase {
  id: string;
  label: string;
  target: ParamTarget;
  position?: Point;
}

/** How a knob control is drawn: as a knob, or as a rocker pedal (a treadle, as on a wah). */
export type KnobDisplay = 'treadle';

export interface KnobControl extends PanelControlBase {
  kind: 'knob';
  /** The default is a knob. */
  display?: KnobDisplay;
}

export interface SwitchControl extends PanelControlBase {
  kind: 'switch';
}

export interface ButtonControl extends PanelControlBase {
  kind: 'button';
}

/** A light that shows the current of an LED (the target is the `panel` parameter of the diode). */
export interface LedControl extends PanelControlBase {
  kind: 'led';
}

export type PanelControl = KnobControl | SwitchControl | ButtonControl | LedControl;

export interface DefinitionLayout {
  /** Placement by component id. */
  components: Record<string, ComponentPlacement>;
  wires?: WireLayout[];
  /** Net labels (a name on a point, such as the ground symbol). Points with the same name are one net. */
  labels?: LabelLayout[];
}

/** A name written on a point of the schematic. */
export interface LabelLayout extends Point {
  name: string;
}

export interface ComponentPlacement extends Point {
  rotation: 0 | 90 | 180 | 270;
  mirrored?: boolean;
  /** Where the name of the component is written. Without it the editor finds a free place. */
  nameLabel?: TextLabelLayout;
  /** Where the value of the component is written. */
  valueLabel?: TextLabelLayout;
}

/**
 * How the name or the value of a component is written: the distance from the center of the symbol
 * to the center of the text, or `hidden` to leave it out. Both are optional.
 */
export interface TextLabelLayout {
  dx?: number;
  dy?: number;
  hidden?: boolean;
}

/** How a net is drawn: a polyline. Connectivity always comes from `nets`, never from wires. */
export interface WireLayout {
  net: string;
  points: Point[];
}
