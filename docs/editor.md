# Schematic editor

The editor lives in `packages/ui`. It is split in two: a model without any browser code (`src/editor/`, tested on its own) and the Svelte view (`src/App.svelte`) that draws it.

## Drawing

- **Components** come from the plugins of `@insoundbench/core`. The top-left corner of a symbol is placed so that the first pin lies on the 10-unit grid; all core pins are a whole number of grid steps apart, so every pin is on the grid.
- **Wires** are horizontal or vertical segments. Two wires, or a wire and a pin, are connected when they share an end point or when an end point lies on the other segment (a T junction). Wires that only cross are not connected.
- **Labels** put a name on a point. Points with the same name are the same net. The label `gnd` is the ground (the ground symbol is drawn for it).
- Net ids come from the label names; unnamed nets are called `n1`, `n2`, ...

## Keyboard shortcuts

| Key                                               | Action                                                                                    |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `W`                                               | Wire tool                                                                                 |
| `G`                                               | Ground (net label `gnd`)                                                                  |
| `Shift` + `R` / `C` / `L` / `D` / `P` / `S` / `V` | Place a resistor / capacitor / inductor / diode / potentiometer / switch / voltage source |
| `R` / `M`                                         | Rotate / mirror the selected component                                                    |
| `Ctrl` + `C`, `Ctrl` + `V`                        | Copy the selection (a component with its values, or a group), paste it under the pointer  |
| `Ctrl` + `Z`, `Ctrl` + `Y`                        | Undo, redo                                                                                |
| `Delete`                                          | Delete the selection                                                                      |
| `Ctrl` + `A`                                      | Select everything                                                                         |
| Arrows                                            | Move the selection one grid step                                                          |
| `Esc`                                             | Stop the tool, then clear the selection                                                   |
| `+` / `-` / `0`                                   | Zoom in / zoom out / back to 100 %                                                        |
| `Space` + drag, or the middle button              | Move the view                                                                             |
| `Ctrl` + wheel, or a pinch                        | Zoom at the pointer                                                                       |

On macOS, `Cmd` works like `Ctrl`. Shortcuts are ignored while you type in a field.

## Naming components

The **Name** field above the parameters of the selected component renames it: `Drive` instead of `P1`, `Tone` instead of `R3`. The name is what the schematic, the results and the front panel show, so it is the label of the knob. A name has letters, digits and `_`, does not start with a digit and is not used by another component; otherwise the old one is put back with a message. A rename is one step of the undo history and does not change the circuit. The old name is free for the next component of that kind. If the file has a front panel, its controls follow the rename; a control whose component no longer exists (deleted, or renamed and then undone) is left out of the saved file.

## Selecting and moving

A click selects one part (a component, a wire, a ground or a net label). `Shift` (or `Ctrl`) and a click adds a part to the selection or takes it off. Dragging on empty space draws a rubber band, and what it takes depends on the direction, as in a CAD program: **from left to right** (blue, dashed) it takes only the parts that are entirely inside it; **from right to left** (green, solid) it takes every part that it touches, even a little. Labels and grounds are points, so they are taken when they are inside in both ways. With `Shift` the band adds to the selection. A block that is selected with a left to right band takes its own wires and leaves the ones that go elsewhere; a right to left band takes the wires that cross it too. Dragging any selected part moves them all together, snapped to the grid, as one step of the undo history; `Esc` in the middle of a drag cancels it. The arrow keys move the selection one grid step. `Delete` removes everything selected, again in one step.

The parameter panel works on one component at a time. **Rotate** (`R`), **mirror** (`M`) and **copy / paste** (`Ctrl`+`C`, `Ctrl`+`V`) also work on a group: the parts turn (or flip) around the centre of the group, put on the grid so that every pin stays on it, and a pasted group lands centred on the pointer, with new names for its components. Wires that are not in the group do not follow a rotation or a mirror (select them too, or draw them again); a copied net label keeps its name, so a copy of `out` joins the original net.

## Zoom and pan

The drawing has no edges. The buttons above the canvas zoom out and in (25 % to 800 %), go back to 100 % or **Fit** the whole drawing in the view (a small drawing is shown at 100 %, not blown up). `Ctrl` and the wheel, or a pinch on a trackpad, zoom at the pointer, so the point under it stays where it is. `Space` and a drag, or the middle button and a drag, move the view. Placing, wiring and selecting work at any zoom, and still snap to the 10-unit grid. The view is not saved in the file.

## Checks

The editor recomputes the connections after every change and lists problems: no components, unknown type, no ground, unconnected pin, a net with one pin (warning), a net with two names, a short-circuited source, a component with all pins on one net (warning). Errors block the calculation of the operating point.

## Files

- **Save** writes the circuit file (`docs/file-format.md`): the nets and the components in `circuit`, and the drawing in `layout["@main"]` (positions, wires and labels).
- **Open** reads a file. If the drawing is missing, or does not give the same connections as `circuit`, the parts are placed automatically in a grid and every pin gets a label with the name of its net. The connections of `circuit` are always the truth; the drawing only says how they look.
- What the editor does not edit (`subcircuits`, `panel`, the layouts of subcircuits, the description and author of `meta`) is kept and written back unchanged.
- A wire that touches no pin connects nothing and is not saved.

## Front panel

The **Controls** section is the front panel of the circuit, drawn as a box: a **knob** for each potentiometer, a **switch** for each switch (or change-over switch) and a **button** for each pushbutton, each with its name under it (the name of the component: rename it to `Drive` or `Tone`, see below) and its value (the position in %, On/Off). They are placed automatically, three in a row: the knobs first, then the switches and the buttons.

**Edit panel** changes how the panel looks, and the file keeps it. In this mode a control is moved instead of used: drag it (it snaps to a grid), or focus it and use the arrow keys (`Shift` for bigger steps). A text box for each control sets the name shown under it (blank: the name of the component). **Automatic placement** puts every control back in its slot. The panel grows to hold what you place outside it. A control you do not touch stays automatic, so adding a part later still finds its place. Renaming a component keeps its label and place; a label that was the old name follows the new one.

- **Knob**: drag it up or down (200 pixels are the whole range), or focus it and use the arrow keys (1 %, with `Shift` 10 %), `PageUp` / `PageDown` (10 %), `Home` and `End`.
- **Switch**: click it, or `Space` / `Enter` when it has the focus.
- **Button**: held while pressed with the mouse, or with `Space` / `Enter`.

The controls change the live parameter of the part, also while the sound plays, and they are not steps of the undo history (a drag would fill it); the values are saved with the circuit. Undo skips them.

## DC operating point

"Calculate DC operating point" solves the circuit with capacitors open, inductors shorted and sources at their value at time 0, using the same solver as the audio engine. It shows the voltage of every net and the current of every voltage source. A circuit without a unique solution (a floating part, two sources in conflict) or that does not converge gives a message instead.

## Oscilloscope

The **Oscilloscope** section shows the voltage of up to 8 nets, over time, while the sound plays. Choose the nets from the list (ground is not in it), or select a wire in the schematic and press **Add the selected wire**. Each trace has the color of its swatch, and a table under the screen gives, for the part of the signal on screen, the peak to peak, the DC part and the RMS of the AC part.

- **Time per division** goes from 0.1 ms to 20 ms (the screen has 10 divisions across, 8 up).
- **Volts per division** goes from 1 mV to 10 V, or **Auto** to fit the largest trace. Zero volts is the middle line.
- **Coupling** AC takes the DC part of each trace away, to see a small signal on a biased node (an op-amp output at 4.5 V, say).
- **Trigger** starts the screen at the latest rising or falling crossing of a level, measured on the first net, so a steady tone stands still. With nothing to cross, the latest samples are shown and a note says so. Turn it off to see them always.
- **Freeze** keeps the screen as it is, and the other settings (time and volts per division, coupling, trigger level) still apply to the capture: the last half second of signal is kept, so it can be looked at again at another scale. **Resume** follows the signals again.
- **Single** needs the trigger on (a rising or falling edge; with the trigger off the button is disabled, and turning it off ends a wait). It waits for the first crossing of the level that leaves a whole screen after it, and freezes the screen there. If the signal never crosses the level, it keeps waiting and the screen does not change. It is what to press to catch a one-off event, such as the start of an oscillation or a pluck. Press it again to rearm.

Choosing other nets to watch ends a freeze or a wait for the trigger. If you ask for a longer time per division than the capture holds, the screen is blank until you resume.

The probes read the raw voltage of the net inside the engine: they do not go through the output limiter or the oversampling filter, and they have no latency. They can be changed while the sound plays; a net or a circuit change that stops the sound clears the screen.

## Spectrum and distortion

The **Spectrum and distortion** section measures the circuit with a sine, without playing anything. The circuit needs an **audio input** component; its output is the audio output (or the net `out`). Set the **frequency** and the **input level** (volts, peak) and press **Measure**.

The circuit runs faster than real time with the same engine as the sound, at 48 kHz and with the oversampling chosen for playback, and no output limiter. The first 0.34 s lets the capacitors settle; the next 0.34 s (16384 samples) is analyzed. The frequency is moved to the nearest one that fits a whole, odd number of cycles in the record (1000 Hz becomes 999 Hz, say), and a 4-term Blackman-Harris window keeps the leakage below -92 dB, so harmonics down to about -90 dB are read correctly.

- The plot shows the level in dBV (peak) from 20 Hz to 20 kHz; yellow ticks mark the harmonics.
- **Fundamental** is the peak level of the tone at the output.
- **Distortion (THD)** is the rms of harmonics 2 to 10 (up to 0.45 of the sample rate) over the fundamental.
- **Distortion and noise (THD+N)** is everything but DC and the fundamental, over the fundamental: it also counts aliasing, non-harmonic tones and the noise of the calculation.
- The table lists each harmonic, in volts and relative to the fundamental.

Pedals with a very slow response (a coupling capacitor with a large resistor, a slow envelope) need more than 0.34 s to settle; the result then still contains the start-up and the THD+N shows it. The input level matters as much as the frequency: a drive pedal measured at 10 mV and at 1 V gives two different circuits.

## Frequency response

The **Frequency response** section plots the gain and the phase of the output against the input (a Bode plot). It needs an **audio input** component, like the distortion measurement. Choose the range (1 Hz to 40 kHz; it starts at 10 Hz and ends at 40 kHz, a little past the audio band, and a grey line marks 20 kHz), the points per decade and a **small input level** (10 mV by default, to measure the circuit as a linear one), and press **Measure**. The plot grows as each frequency is done.

Each point is a sine run through the circuit for at least 50 ms (and at least 4 cycles) to settle, then for the same time again, measured over a whole number of cycles. The gain is the output over the input amplitude, in dB; the phase is the output against the input in degrees (negative is a delay), with the delay of the output filter taken out. Under the plot are the highest gain and the frequencies where it falls 3 dB under it, if it does.

The plot is measured at 96 kHz, twice the rate of the sound, so it can go past 20 kHz and the steps are shorter. The simulation step is still the limit of the accuracy at high frequency (trapezoidal integration): for a 1 kHz low-pass the gain at 20 kHz is 1.4 dB too low with no oversampling, 0.3 dB with 2x and 0.08 dB with 4x; at 40 kHz, 9 dB, 1.5 dB and 0.5 dB. Use 4x for a plot of the highs. See `docs/validation.md`.

## Not yet

The wires that end on a part that moves follow it: they stretch along themselves, and a short extra wire (a jog) keeps them horizontal or vertical when the part goes sideways. The drawing shows the result while you drag. A wire end that is shared with something that stays (a pin, a label, a junction on another wire) is left where it is, and a new wire joins it to the part, so no connection is lost. The sound plays the net named `out` (see `docs/audio-engine.md`).

## LED lights

A diode of type **led** has a light on the front panel, under the name of the part. It glows with the current of the LED, averaged four times a second while the sound plays (dark at about 20 µA, full at about 10 mA, on a log scale), so an LED driven by the signal shows its mean level, not its flicker. The **Show on panel (LED only)** property of the diode is on by default; turn it off for an LED you do not want on the panel. Changing it while the sound plays restarts the sound, like any other property that is not a knob or a switch. The light is dark when the sound is not playing.

## True bypass

The **Change-over switch** (`core/switch-spdt`, `SW`) joins its common pin `C` to `A`, or to `B` when thrown. Put it after the input to send the signal through the pedal or straight to the output, and use a second one (moved together with the first by hand, or one per pole) at the output. Its **Thrown** parameter is live and appears on the front panel as a switch.

## Page layout

The schematic is in the middle, with the components on the left and, on the right, the properties of the selected part and the **Controls** (the front panel). The **Side panel** button (first in the toolbar) shows or hides a panel on the left with the sound settings, the checks and the DC operating point; the choice is remembered in the browser. The measuring instruments (oscilloscope, spectrum, frequency response) are below, side by side when the window is wide enough. The help for the tool in use and the list of shortcuts are folded under the schematic: click **Help and shortcuts** to open them.

## Look

The colors, the corner radius and the font come from a theme: see [themes](themes.md).

## Icons

The tools and actions of the toolbar and the parts of the palette are icons. Each has its name as a tooltip (and for screen readers); a part can have a longer tooltip than its name, such as "Diode, LED" (`component.tip.<type>` in `i18n.ts`).

## Subcircuits

Select some parts and press **Make a subcircuit of the selection** (the box icon in the toolbar).
The editor asks for a name, moves the selected parts into a definition and puts one instance
(`X1`) where they were. Every net that goes from the selection to a part outside it becomes a
**port** named like the net (the ground stays the ground), and the instance is connected to the
outside by net labels with those names. The circuit sounds and measures as before. One undo gives
the parts back.

The subcircuits of the file are in the palette, under **Subcircuits**: pick one to place another
instance. The file keeps only the definitions that the circuit uses.

### Opening a subcircuit

Select an instance and press **Open the subcircuit** (the arrow icon). The inside is drawn like a
circuit, with a bar at the top and **Back to the circuit** to leave it (subcircuits can be opened
inside subcircuits). While it is open:

- **Ports** (in the properties): the nets that go out. Name a net with a label, then add it from
  the list; remove a port with ×. When you go back, every instance of the subcircuit keeps the
  nets its ports were on (labels at the new pins); the nets of a port that was removed are left
  unconnected. Instances inside other subcircuits are not refitted.
- **Expose on the instance** (under each parameter of a part): the parameter becomes a property of
  the instance and, for a potentiometer, a switch or a pushbutton, a control on the front panel.
  When it stops being exposed, the instances lose the value they had for it.
- The circuit plays, measures and updates as if the subcircuit was already closed. The undo
  history of a drawing starts again when a subcircuit is opened or closed. Saving closes all.
  The panel of the circuit is hidden while a subcircuit is open.
