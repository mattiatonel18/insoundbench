# Pedalboard (engine)

A board is a chain of pedals between a guitar and an output. There is no interface for it yet: this
page describes the engine in `packages/core/src/board.ts`.

## One circuit

`assembleBoard` builds **one flat circuit file**, not a set of separate simulations: the guitar, each
pedal and the output are in the same matrix, so a pedal loads the one before it exactly as it does on
a real board (the input impedance of a fuzz, the output impedance of a booster). Nothing is buffered
between pedals unless the pedal has a buffer in its schematic.

A pedal is an ordinary circuit file with exactly one `core/audio-input` and one `core/audio-output`.
`pedalOf(file, prefix)` turns it into a subcircuit with the ports `in` and `out` (the audio parts are
removed, and the input's negative pin must be on `gnd`). Its controls become parameters named
`<component>_<param>` (`P1_position`, `SW1_closed`, `FS1_engaged`, plus the exposed parameters of its
subcircuits), so each pedal on the board keeps its own knobs, also when the same file is used twice.

```
guitar --(LG)--(RG)--+-- P1 -- link1 -- P2 -- link2 -- P3 -- out
                     |
                    (CG) to ground
```

`assembleBoard(pedals, { name, guitarResistance, guitarInductance, guitarCapacitance })` returns the circuit file (instances `P1`, `P2`…,
input `IN1`, output `OUT1`, and the pickup: optional coil `LG`, series resistor `RG` and capacitor to ground `CG`, each left out when its value is zero or missing) or a list of issues: ids
that are reserved or repeated, a pedal without input or output, a circuit that does not flatten.

## Free cables

By default the pedals are chained in the order given. With `options.cables` the wiring is free: a
list of `{ from, to }`, where `from` is the guitar (`IN1`) or a pedal (its output jack) and `to` is the
output (`OUT1`) or a pedal (its input jack). `chainCables(ids)` gives the cables of a chain.

| Wiring                         | What the circuit gets                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------- |
| one cable into a jack          | the two jacks are one net (nets are named `<pedal>_out`)                              |
| one output into several inputs | a Y cable: the nets are joined, so the loads add up and load the source               |
| several cables into one input  | a passive mixer: each source through 10 k (`<id>_mix1`, `_mix2`…) into net `<id>_mix` |
| nothing plugged into an input  | 10 MΩ to ground (`<id>_open`), so the matrix stays solvable                           |

`signalPath(ids, cables)` tells which pedals can be reached from the guitar and which reach the
output (`heard` is false when the guitar cannot reach the output; `assembleBoard` then adds a
warning). A pedal that is not in the signal path is still in the circuit, with its knobs, but is not
heard. A cable from a pedal to itself, from the output, to the guitar, or two equal cables, are
refused. A loop of pedals (feedback) is allowed: it is electrically valid.

## Bypass: `core/footswitch`

The bypass is a part of the pedal's own schematic, so it works however the pedal is built. The
footswitch is a 3PDT true bypass:

| Pins          | Role                                                    |
| ------------- | ------------------------------------------------------- |
| `in`, `out`   | the pedal jacks                                         |
| `send`, `ret` | to the effect circuit input and from its output         |
| `lamp_a/b`    | a third pole, closed when engaged, to switch the LED on |

The symbol is a box with the name of every pin written in it and the state (`ON` or `BYPASS`) in the middle, and the dot is filled while it is engaged. To use it: the guitar side goes to `in`, the output to `out`, the circuit of the pedal sits between `send` (its input) and `ret` (its output), and for the LED the supply goes to `lamp_a` and `lamp_b` leads to the resistor and the LED. The pedals in `circuits/` (fuzz, JFET booster, MOSFET overdrive) are wired this way: open one to see it.

Engaged: `in`–`send` and `ret`–`out` closed, `in`–`out` open. Bypassed: `in`–`out` closed, the effect
is disconnected from both jacks (so it does not load the previous pedal). A closed contact is 10 mΩ,
an open one is an open circuit. `engaged` is a live parameter: it can change while playing.

A bypassed pedal costs almost nothing. The engine (`AudioEngine`, option `prune`, on by default) takes
out of the calculation what a bypassed footswitch cuts off: the circuit of the pedal, its battery and
its LED, which are joined to the audio only through the open contacts and through ground. When the
footswitch is engaged again they are put back, starting from their operating point, which is where a
real pedal sits while it is bypassed (it stays powered); the state of everything else (capacitors,
voltages) is kept, so the sound does not restart. Probes on a net inside a bypassed pedal read 0 V and
its LED carries no current. A part that the audio never reaches is left alone. Measured on three pedals
with a footswitch each, at 1x: all engaged 67 % of real time, two of them bypassed 11 %.

## Convergence

A chain of fuzz, booster and overdrive is a hard problem for Newton: it needed two changes to the
solver (`docs/solver.md`): source stepping for the DC point, and no step halving on junction models.
The tests check that a pedal has the same bias alone and on a board, and run three pedals in a row on
a signal without a single step that fails to converge.

## In the interface

**The pedalboard view.** _Open the board_ (in the **Pedalboard** section of the side panel) replaces the
schematic with the board as it is played: the guitar, then each pedal as a box with only its knobs,
switches (the bypass footswitch among them) and lights, in the order of the chain, and the output.
Turn the knobs while the sound plays. A pedal's LED lights with the current of the LED in its
circuit. The arrows in the title of a pedal move it along the chain, the cross removes it. The toolbar
button _Show schematic_ / _Show pedalboard_ switches to the circuit of the board and back.

**Building the chain.** In the side panel, pedals are added at the end of the chain from the example
circuits that have an audio input and an audio output, or from a circuit file on disk (a file that is
not a usable pedal is refused with the reason). Adding, moving or removing a pedal, or changing the
guitar, builds the board again and keeps the knobs and switches as they were left, for the pedals
that are still there; the sound stops while it is built.

The interface chains the pedals in a line for now (free cables are in the engine; see above). The state (`packages/ui/src/pedalboard.ts`) keeps each pedal as an
entry with its own id, so that free wiring between pedals can be added later.

### Saving the board

**Save the board** writes a `pedalboard.board.json` file: the guitar and, for each pedal in
order, its id, its knob and switch settings and its whole circuit file; and, when they were set, the
`cables` (a list of `{ from, to }`) and the `places` of the boxes (`{ "<id>": { x, y } }`, the guitar
is `IN1` and the output `OUT1`). Both are optional: a file without `cables` is a chain, and the
version of the format does not change. so the board does not depend on
the examples being the same later. **Load a board** reads it back into the list (a file that is not a
board, is of a newer version or holds a circuit that cannot be a pedal is refused with the reason).
This is a different file from the circuit that **Open the board** produces, which is an ordinary
circuit file that can also be saved from the toolbar.

**Starter board** replaces the list with a ready chain made from three of the examples: the wah, the
overdrive and the tremolo, in that order (`starterBoard` in `ui/src/pedalboard.ts`). It is a starting
point to hear how pedals follow each other; add, remove or rewire pedals as usual.

### The guitar

The guitar is a pickup model, not an ideal source: the coil (`LG`, henries) and its DC resistance (`RG`)
in series, and the capacitance of the pickup and the cable to ground (`CG`). With the coil the highs
fall as the pedal's input impedance goes down, which is what makes a fuzz sound different from a
guitar than from a signal generator. In the **Guitar** group of the side panel the coil and the cable
can each be switched off (their value is kept, to switch them on again), or edited, or set from a
preset: single coil (6 kΩ, 2.5 H), humbucker (8 kΩ, 4.5 H), both with 500 pF of cable, or an ideal
source. The values are typical, not measured on a pickup; the model has no resonance damping from eddy
currents or core losses. A board file saved before the coil existed is read as a resistance alone.

## Parts and assemblies

The model follows CAD: a **part** is a pedal, an **assembly** is a pedalboard.

- **Part file.** The circuit file (`insoundbench-circuit`) of a pedal: schematic, front panel and, later,
  its graphics (enclosure color, printed name, knob style) so that it looks the same on every board.
- **Assembly file.** The board file (`insoundbench-board`): the order of the pedals, their settings and
  the guitar. It holds a **copy** of each pedal (decided: one file that opens anywhere, also on the
  web, where there is no shared disk), as the format does today.
- **Updating** (done). If the part changes on disk, the assembly does not change by itself: the arrow
  ↻ in the title of a pedal asks for a circuit file and puts it in place of that pedal, keeping the
  settings of the controls that the new circuit still has.
- **Two modes.** _Pedal_ mode is the schematic editor. _Pedalboard_ mode is the board view. A switch at
  the top changes the mode, and _Edit pedal_ in the board opens the schematic of that pedal and
  brings back the changes to the board (as in-place editing of a part in an assembly).
- **Free wiring** (done). Cables between any jacks, with Y cables, a mixer and loops (see _Free cables_
  above and _The cables_ below); it is a step towards a possible Eurorack-style modular section. That idea is on hold for now (phase 9 of the
  roadmap, not scheduled).

### How the two modes work

The **Pedal | Pedalboard** switch in the toolbar changes the mode. Going to the pedalboard keeps the
pedal that is in the editor and puts it back when you return to _Pedal_. The pencil in the title of a
pedal on the board (_Edit_) opens that pedal's circuit in the editor, with a bar at the top:
_Apply and return to the pedalboard_ puts the changed circuit in place of the pedal (the settings of the controls that it
still has are kept, the others start from the circuit's own) or says why it cannot be a pedal;
_Discard changes_ goes back with the pedal as it was. Changes to a pedal are in the board's copy: the
file of the pedal is not changed (save it from the editor if you want that).

## Look of the pedals

This is part of the pedalboard work, not of phase 8 (which is the graphics of the whole page). What
the player can choose for each pedal, stored in the pedal's file so it looks the same on every board:

- the color of the case;
- the knobs (several types), and what is behind them: nothing, a black plastic plate, or other effects;
- the footswitch: a small push button or a large black one;
- the printed name.

On the board the pedals are drawn with this look, and the **cable** between pedals is drawn in the
order of the chain: guitar, pedal 1, pedal 2, ..., output.

The wah pedal (`circuits/wah-filter.json`, "Resonant wah") is an example of it: two NPN stages, the
second with an inductor (500 mH) in series with a resistor in its collector, in parallel with a
capacitor, so the stage has a gain peak. The **Wah** pot is drawn as a treadle (a rocker; drag it
down to raise the value) and changes how much of a 330 nF capacitor the tank sees, which moves the
peak from about 400 Hz (heel) to about 2.2 kHz (toe), 10 to 20 dB high. It is a model of the idea, not
a copy of a commercial pedal; the response was measured in the program (`ui/test/wah.test.ts`). The
inductor is ideal (no winding resistance), so the 470 Ω resistor in series with it sets both the bias
of the collector and the height of the peak.

The overdrive (`circuits/op-amp-overdrive.json`, "Op-amp overdrive") is a generic non-inverting op-amp
stage biased at half the supply, with two silicon diodes in antiparallel in the feedback loop: small
signals are amplified by the **Drive** pot (from about 8 to 19 dB at 1 kHz), big ones are clipped by
the diodes. **Tone** is a passive low-pass and **Level** sets the output. The schematic is wired
(labels only for ground, supply and the half-supply reference). It is a model of the idea, not a copy
of a commercial pedal (`ui/test/overdrive.test.ts`).

The tremolo (`circuits/jfet-tremolo.json`, "JFET tremolo") has a slow oscillator in the pedal: an
op-amp relaxation oscillator (about 2 to 20 Hz with **Rate**) is smoothed by an RC filter and drives
the gate of a JFET that shunts the signal, so the level swells and fades. **Depth** sets how much of
the oscillator reaches the gate (from none to about 30 dB of swing) and **Level** the output after a
recovery op-amp. The oscillator has its own half-supply reference, because sharing one with the audio
made the oscillation leak into the sound. A JFET shunt is quieter at rest than at the peaks of the
swing, so the level changes a little with Depth (`ui/test/tremolo.test.ts`).

Done: the front panel draws the look of the pedal (`appearance`, see `docs/file-format.md`) in the
editor and on the board: the color of the case, the knobs (bare metal, black plastic with a white
pointer, or a chicken-head pointer), a black plastic or brushed-metal plate behind the controls
(the names and scale marks change color to be read on it) and the footswitch (the `engaged` switch
of the pedal) as a small push button or a large black one with a ring that lights when the pedal is
on. The name printed in the title of the pedal on the board is the `label` of the look. The look is chosen in
the **Look of the pedal** group of the panel in _Pedal_ mode (color, knobs, plate, footswitch, printed
name; _Default_ leaves a field to the style of the panel, _Reset the look_ takes them all away) and
it is saved in the file of the pedal.

The **cable** is drawn on the board between the boxes in the order of the chain: from the output jack
of the guitar to the input of the first pedal, from its output to the next, up to the output. It is
a curve that hangs a little, with a plug at each end (`packages/ui/src/cable.ts`); when the boxes
wrap onto another row the cable follows them. The cable does not carry anything the circuit does not
have: the chain is the order of the boxes, and moving a pedal moves its cables.

### The cables, by hand

The boxes (guitar, pedals, output) have a round **jack** on their sides: an input on the left (not on the
guitar) and an output on the right (not on the output box). To plug a cable, drag from a jack to a jack
of the other kind (from an output to an input, or the other way round); the cable follows the pointer
and the board is built again when it is dropped. Several cables can leave an output (Y cable) or reach
an input (a passive mixer, see _Free cables_). **Click a cable** to select it and then its cross (or
the Delete key) to unplug it. A pedal that is not in the path of the signal is drawn faded.

**Drag a box by its title** to put it where you want: the first time, all the boxes are fixed where they
are, and the places are saved with the board. _Arrange automatically_ gives the boxes back to the
flow. Until a cable is drawn or unplugged the board is a chain, and the arrows in the titles (and
in the list of the side panel) change the order; once there are cables of your own they do not
(_Chain in order_ goes back to the chain, and removes the cables drawn). Removing a pedal takes its
cables with it, and a new pedal comes in with no cable (plug it where you want).
