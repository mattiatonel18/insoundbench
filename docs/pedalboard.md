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

## Bypass: `core/footswitch`

The bypass is a part of the pedal's own schematic, so it works however the pedal is built. The
footswitch is a 3PDT true bypass:

| Pins          | Role                                                    |
| ------------- | ------------------------------------------------------- |
| `in`, `out`   | the pedal jacks                                         |
| `send`, `ret` | to the effect circuit input and from its output         |
| `lamp_a/b`    | a third pole, closed when engaged, to switch the LED on |

Engaged: `in`–`send` and `ret`–`out` closed, `in`–`out` open. Bypassed: `in`–`out` closed, the effect
is disconnected from both jacks (so it does not load the previous pedal). A closed contact is 10 mΩ,
an open one is an open circuit. `engaged` is a live parameter: it can change while playing.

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

The chain is linear for now. The state (`packages/ui/src/pedalboard.ts`) keeps each pedal as an
entry with its own id, so that free wiring between pedals can be added later.

### Saving the board

**Save the board** writes a `pedalboard.board.json` file: the guitar resistance and, for each pedal in
order, its id, its knob and switch settings and its whole circuit file, so the board does not depend on
the examples being the same later. **Load a board** reads it back into the list (a file that is not a
board, is of a newer version or holds a circuit that cannot be a pedal is refused with the reason).
This is a different file from the circuit that **Open the board** produces, which is an ordinary
circuit file that can also be saved from the toolbar.

### The guitar

The guitar is a pickup model, not an ideal source: the coil (`LG`, henries) and its DC resistance (`RG`)
in series, and the capacitance of the pickup and the cable to ground (`CG`). With the coil the highs
fall as the pedal's input impedance goes down, which is what makes a fuzz sound different from a
guitar than from a signal generator. In the **Guitar** group of the side panel the coil and the cable
can each be switched off (their value is kept, to switch them on again), or edited, or set from a
preset: single coil (6 kΩ, 2.5 H), humbucker (8 kΩ, 4.5 H), both with 500 pF of cable, or an ideal
source. The values are typical, not measured on a pickup; the model has no resonance damping from eddy
currents or core losses. A board file saved before the coil existed is read as a resistance alone.
