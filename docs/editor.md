# Schematic editor

The editor lives in `packages/ui`. It is split in two: a model without any browser code (`src/editor/`, tested on its own) and the Svelte view (`src/App.svelte`) that draws it.

## Drawing

- **Components** come from the plugins of `@insoundbench/core`. The top-left corner of a symbol is placed so that the first pin lies on the 10-unit grid; all core pins are a whole number of grid steps apart, so every pin is on the grid.
- **Wires** are horizontal or vertical segments. Two wires, or a wire and a pin, are connected when they share an end point or when an end point lies on the other segment (a T junction). Wires that only cross are not connected.
- **Labels** put a name on a point. Points with the same name are the same net. The label `gnd` is the ground (the ground symbol is drawn for it).
- Net ids come from the label names; unnamed nets are called `n1`, `n2`, ...

## Keyboard shortcuts

| Key                                         | Action                                                                         |
| ------------------------------------------- | ------------------------------------------------------------------------------ |
| `W`                                         | Wire tool                                                                      |
| `G`                                         | Ground (net label `gnd`)                                                       |
| `Shift` + `R` / `C` / `D` / `P` / `S` / `V` | Place a resistor / capacitor / diode / potentiometer / switch / voltage source |
| `R` / `M`                                   | Rotate / mirror the selected component                                         |
| `Ctrl` + `C`, `Ctrl` + `V`                  | Copy the selected component with its values, paste it under the pointer        |
| `Ctrl` + `Z`, `Ctrl` + `Y`                  | Undo, redo                                                                     |
| `Delete`                                    | Delete the selection                                                           |
| `Esc`                                       | Stop the tool, then clear the selection                                        |

On macOS, `Cmd` works like `Ctrl`. Shortcuts are ignored while you type in a field.

## Checks

The editor recomputes the connections after every change and lists problems: no components, unknown type, no ground, unconnected pin, a net with one pin (warning), a net with two names, a short-circuited source, a component with all pins on one net (warning). Errors block the calculation of the operating point.

## Files

- **Save** writes the circuit file (`docs/file-format.md`): the nets and the components in `circuit`, and the drawing in `layout["@main"]` (positions, wires and labels).
- **Open** reads a file. If the drawing is missing, or does not give the same connections as `circuit`, the parts are placed automatically in a grid and every pin gets a label with the name of its net. The connections of `circuit` are always the truth; the drawing only says how they look.
- What the editor does not edit (`subcircuits`, `panel`, the layouts of subcircuits, the description and author of `meta`) is kept and written back unchanged.
- A wire that touches no pin connects nothing and is not saved.

## Controls

Each potentiometer, switch and pushbutton gets a control in the **Controls** section: a slider for the knob, a toggle, a button you hold. They change the live parameter of the part, also while the sound plays, and they are not steps of the undo history (a drag would fill it); the values are saved with the circuit. Undo skips them.

## DC operating point

"Calculate DC operating point" solves the circuit with capacitors open and sources at their value at time 0, using the same solver as the audio engine. It shows the voltage of every net and the current of every voltage source. A circuit without a unique solution (a floating part, two sources in conflict) or that does not converge gives a message instead.

## Not yet

Wires do not follow a moved component, and there is no zoom or pan. The sound plays the net named `out` (see `docs/audio-engine.md`).
