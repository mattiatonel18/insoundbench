# Insoundbench

[Italiano](README.it.md) · English

**[Insoundbench](https://mattiatonel18.github.io/insoundbench/)** is an open source, browser-based simulator for guitar and bass effect pedals. Draw a pedal schematic, play your instrument through it in real time, and hear the sound change as you turn the knobs.

> **Status:** pre-alpha, version `0.8.0`. You can draw a circuit (with subcircuits, a front panel and SPICE import), play a virtual guitar, a recording, a file or a live input through it in real time, and chain pedals on a pedalboard with patch cables you plug yourself. Examples include a fuzz, a JFET booster, a MOSFET overdrive and a wah with a treadle. Still pre-alpha: not ready for general use.

## Vision

1. Draw an electrical schematic by placing components and wires.
2. Group parts into reusable subcircuits.
3. See the circuit as an "outer" module: a panel with knobs and switches wired to the schematic's potentiometers and switches.
4. Play a real or virtual guitar through the simulator and hear the circuit.

Possibly later (on hold for now): a modular (Eurorack-style) section where the circuits you create become patchable modules.

## Principles

- Runs entirely in the browser, no backend. Desktop Chrome/Edge first.
- Real-time nodal analysis (MNA) solver running in an AudioWorklet.
- Every component type is a plugin (pins, parameters, symbol, mathematical model).
- Standard 9 V supply; you build the 4.5 V bias yourself, like on a real pedal.

## Roadmap

| Phase | Goal                                                                              |
| ----- | --------------------------------------------------------------------------------- |
| 0     | Repository structure, CI, empty page deployed, JSON format documentation          |
| 1     | MNA solver for resistors, capacitors, sources                                     |
| 2     | Diodes, rail-to-rail op-amps, potentiometers, switches                            |
| 3     | Schematic editor                                                                  |
| 4     | Real-time audio: sound card input, virtual guitar, audio file, limiter            |
| 5     | Automatically generated front panel                                               |
| 5.1   | Measurement bench: probes on any node, oscilloscope, spectrum, frequency response |
| 6     | Subcircuits and SPICE import                                                      |
| 7     | Transistors, pedalboard (assemblies of pedals), KiCad import (after MVP)          |
| 8     | Graphics improvements of the whole page (milestone on GitHub)                     |
| 9     | Eurorack-style modular section (idea on hold, to be defined)                      |

## Repository layout

```
packages/core   data model, netlist, solver
packages/audio  AudioWorklet, audio sources
packages/ui     schematic editor and panel
circuits/       example circuits
docs/           file format and plugin API
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Please read the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).

The guitar recordings in `packages/ui/public/samples/` are not part of the program: they are [DryGuitarSamples](https://github.com/mikeoliphant/DryGuitarSamples) by mikeoliphant, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Insoundbench does not use trademarked pedal names or copy graphics of commercial products. Circuits are described by their electrical behavior only.
