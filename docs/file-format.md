# Circuit file format (version 1)

A circuit file is a UTF-8 JSON document that describes one pedal: its circuit, reusable
subcircuits, front panel and drawing. The TypeScript types in
[`packages/core/src/format.ts`](../packages/core/src/format.ts) are the reference; this document
explains them.

## Principles

- **Simulation and drawing are separate.** `circuit` and `subcircuits` hold what the solver needs;
  `layout` holds what only the editor needs. A circuit imported from SPICE can have no layout.
- **Values are SI numbers.** Resistance in ohm, capacitance in farad, voltage in volt
  (`10000`, `1.6e-8`). Notations such as `10k` or `16n` belong to the user interface only.
- **Component types are namespaced.** `core/resistor` is built in; third-party types use their own
  namespace (for example `acme/fuzz`).
- **Readers are tolerant.** They ignore unknown fields and reject files whose `formatVersion` is
  higher than the one they support.

## Top-level structure

| Field           | Required | Description                                                           |
| --------------- | -------- | --------------------------------------------------------------------- |
| `format`        | yes      | Always `"insoundbench-circuit"`.                                      |
| `formatVersion` | yes      | Integer, currently `1`.                                               |
| `meta`          | yes      | `name`, optional `description`, `author`, `license` (SPDX id).        |
| `circuit`       | yes      | The top-level circuit: `components` and `nets`.                       |
| `subcircuits`   | no       | Reusable definitions by id (see below).                               |
| `panel`         | no       | Front panel controls. If missing, a panel is generated automatically. |
| `layout`        | no       | Drawing data by definition: `@main` or a subcircuit id.               |
| `appearance`    | no       | How the pedal looks (see below). It does not change the simulation.   |

## Components

```json
{ "id": "R1", "type": "core/resistor", "params": { "resistance": 10000 } }
```

- `id` is unique inside its definition.
- `type` is a plugin id, or `sub:<id>` for an instance of a subcircuit.
- `params` are optional; missing values use the defaults declared by the component type
  (see [plugin-api.md](plugin-api.md)).

## Nets and ground

A net is an electrical node. Every pin listed in a net is at the same voltage:

```json
{
  "id": "out",
  "pins": [
    { "component": "R1", "pin": "b" },
    { "component": "C1", "pin": "a" }
  ]
}
```

The net id `gnd` is reserved for the ground (0 V) reference and needs no component. Connectivity
always comes from `nets`; the wires in `layout` are only a drawing.

## Subcircuits

A subcircuit is a circuit with **ports** (connections to the outside, each bound to an inner net)
and optional **exposed parameters** (inner component parameters that instances can set):

```json
"subcircuits": {
  "gain-stage": {
    "name": "Gain stage",
    "components": [],
    "nets": [],
    "ports": [{ "id": "in", "net": "n_in" }, { "id": "out", "net": "n_out" }],
    "params": [{ "id": "gain", "component": "P1", "param": "position" }]
  }
}
```

An instance is a normal component: `{ "id": "S1", "type": "sub:gain-stage", "params": { "gain": 0.5 } }`.
Its pins are the ports of the definition. Subcircuits can contain other subcircuit instances; the
hierarchy is flattened before simulation, by `flattenCircuit(circuit, subcircuits)` in
`@insoundbench/core` (the solver refuses a circuit that still has instances).

How the flattening names things:

- A part inside the instance `S1` is `S1.R1`, and an inner net is `S1.n1` (inside `S1` inside `S2`:
  `S2.S1.R1`). `gnd` is the same ground everywhere.
- A port joins the net that is connected to the pin of the instance with the net the port is bound
  to. A joined net keeps the name of the outermost net (or `gnd`). A port can be bound to `gnd`: the
  net that is connected to it becomes the ground.
- An instance sets only the parameters that the definition exposes (`params`); another name is an
  error (`invalid-param`). An exposed parameter can point to another instance, and goes down to the
  part. `resolveParamTarget` gives the part and parameter of the flat circuit for a target of the
  panel, such as `D1` / `top` → `D1.R1` / `resistance`.
- In the editor (so far) a file with subcircuits opens, plays and measures: an instance is drawn as a
  box with its ports, and the circuit is flattened (`simulationCircuit`) before every simulation.
  The properties of an instance are the parameters its subcircuit exposes, and the front panel has
  a knob, a switch or a button for each exposed parameter of a potentiometer, a switch or a
  pushbutton (named `X1 Level`; in the settings of the panel its key is `X1.level`, and the `id` of
  its entry in the file is the same). The editor cannot yet create a subcircuit or draw its inside. See `circuits/clipper-subcircuit.json`.
- Errors: `unknown-subcircuit`, `subcircuit-cycle` (a definition that contains itself, or nesting
  deeper than 16), `unknown-pin` (not a port), `unknown-net` (a port bound to a net that does not
  exist), `unknown-component`, `invalid-param`.

## Front panel

Each control drives one parameter of a component of the top-level circuit (for a subcircuit
instance, one of its exposed parameters):

```json
"panel": {
  "controls": [
    { "id": "drive", "kind": "knob", "label": "Drive", "target": { "component": "P1", "param": "position" } },
    { "id": "boost", "kind": "switch", "label": "Boost", "target": { "component": "SW1", "param": "closed" } }
  ]
}
```

`kind` is `knob`, `switch`, `button` or `led` (a light that shows the current of an LED; its target is the `panel` parameter of the diode). `label` is the name shown under the control. `position` (optional) is the centre of the control on the panel, in panel units (a control is 96 by 112 units; the editor snaps to 8).

`display` (optional, `knob` controls only) is `"treadle"` to draw the potentiometer as a rocker pedal (a wah-style treadle: drag it down, or use the arrow keys, to raise the value). The control still drives the same potentiometer, so any circuit can be played with a treadle, and the board shows it the same way.

The editor draws a control for each potentiometer, switch, pushbutton and LED of the circuit, whether the file lists it or not. An entry only gives the label and the position of its control; a control with no entry is named after its component and placed automatically. The editor keeps the entries it does not draw.

## Appearance

`appearance` is the look of a pedal, so that it is the same on every pedalboard. Every field is
optional, and one that is missing or not valid is ignored (the look of the panel skin is used).

| Field        | Values                                   | Meaning                                   |
| ------------ | ---------------------------------------- | ----------------------------------------- |
| `caseColor`  | `#rrggbb`                                | Color of the case                         |
| `knobStyle`  | `metal`, `plastic`, `chickenhead`        | The knobs                                 |
| `backplate`  | `none`, `black-plastic`, `brushed-metal` | What is behind the knobs                  |
| `footswitch` | `push-small`, `stomp-large`              | A small push button, or a large black one |
| `label`      | text, at most 32 characters              | The name printed on the case              |

## Layout

`layout` maps a definition (`@main` for the top-level circuit, or a subcircuit id) to the placement
of each component (`x`, `y`, `rotation` 0/90/180/270, optional `mirrored`, and optional `nameLabel` / `valueLabel` for the text written next to it: `dx`, `dy` is the distance from the center of the symbol to the center of the text, `hidden: true` leaves it out; without them the editor finds a free place) and to the polylines of
the wires (`net` plus `points`).
layout["@main"].labels (optional): net labels, { "name": "gnd", "x": 120, "y": 80 }. Points with the same name are the same net. Wires that touch no pin connect nothing and are not saved.

## Versioning

`formatVersion` increases on every breaking change, together with a migration note in the
changelog. Adding an optional field is not a breaking change.

## Example: RC low-pass filter

```json
{
  "format": "insoundbench-circuit",
  "formatVersion": 1,
  "meta": {
    "name": "RC low-pass filter",
    "description": "First-order low-pass, cutoff about 1 kHz."
  },
  "circuit": {
    "components": [
      { "id": "IN", "type": "core/input" },
      { "id": "R1", "type": "core/resistor", "params": { "resistance": 10000 } },
      { "id": "C1", "type": "core/capacitor", "params": { "capacitance": 1.6e-8 } },
      { "id": "OUT", "type": "core/output" }
    ],
    "nets": [
      {
        "id": "in",
        "pins": [
          { "component": "IN", "pin": "signal" },
          { "component": "R1", "pin": "a" }
        ]
      },
      {
        "id": "out",
        "pins": [
          { "component": "R1", "pin": "b" },
          { "component": "C1", "pin": "a" },
          { "component": "OUT", "pin": "signal" }
        ]
      },
      { "id": "gnd", "pins": [{ "component": "C1", "pin": "b" }] }
    ]
  },
  "layout": {
    "@main": {
      "components": {
        "IN": { "x": 0, "y": 0, "rotation": 0 },
        "R1": { "x": 100, "y": 0, "rotation": 0 },
        "C1": { "x": 200, "y": 60, "rotation": 90 },
        "OUT": { "x": 300, "y": 0, "rotation": 0 }
      }
    }
  }
}
```
