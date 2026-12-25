# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- `core/footswitch`: 3PDT true-bypass block (`engaged`, live) with a lamp pole, for building the bypass inside a pedal's own schematic.
- Pedalboard engine in core (`pedalOf`, `assembleBoard`): pedals chained in one circuit with the guitar and the output, each with its own controls (`docs/pedalboard.md`).
- Pedalboard section in the side panel: chain pedals (from the examples or a circuit file), reorder them, set the guitar resistance, and open the board as one circuit with every pedal's controls in the front panel.
- Save and load the pedalboard as a file (`*.board.json`): chain, controls and guitar resistance, with each pedal's circuit included.
- Pickup model for the board's guitar: coil inductance, series resistance and cable capacitance, each of which can be switched off or edited, with single coil, humbucker and ideal-source presets.
- White noise as an audio input source, to hear and measure how a circuit treats every frequency at once.
- Seven dry guitar recordings as an audio input source, from DryGuitarSamples by Mike Oliphant (CC BY 4.0).
- Pedal | Pedalboard mode switch: the pedal you are drawing is kept while you look at the board.
- Edit a pedal from the pedalboard, then apply the changes to the board or discard them.
- Update a pedal of the pedalboard from a circuit file, keeping the settings of the controls it still has.
- Optional `appearance` block in the circuit file (case color, knob style, backplate, footswitch style, printed name) for the look of a pedal; read with validation and written back when saving.
- The front panel draws the look of a pedal: case color, knob style (metal, black plastic, chicken-head), a black plastic or brushed-metal plate behind the controls, and a small or large footswitch; also on the pedalboard.
- "Look of the pedal" group in the panel (Pedal mode) to choose the case color, knob style, plate behind the knobs, footswitch and printed name, saved in the pedal's file.
- Patch cables drawn between the pedals of the pedalboard view, in chain order, from the guitar to the output.
- Potentiometer controls on the front panel can be drawn as a rocker pedal (treadle) instead of a knob, chosen in the panel editor and saved in the pedal file. The pedalboard shows it, and the labels chosen in the pedal file, on each pedal.
- `pruneBypassed` in the core, and `captureState` / `restoreState` in the solver: a circuit can leave out the parts that a bypassed footswitch cuts off and take over the state of the solver it replaces.
- Component names and values are placed automatically in a free spot (away from wires, symbols and other text), can be dragged by hand (double-click to place them again) and can be hidden from the properties panel. The layout of a file may carry `nameLabel` / `valueLabel` for each component.
- The op-amp slew rate is shown and typed in V/µs and accepts V/µs, V/ms, V/s and SI prefixes (`0.5 V/us`, `500 kV/s`).
- Virtual guitar: a fret (0 to 12) can be pressed on every string, with buttons or with the keys Z X C V B N M , . / (frets 0 to 9), so the same string plays other notes; the string names show the note.
- The strings shake and their key number flashes when plucked from the keyboard or the Strum button, and the Strum button animates.
- Pedalboard engine: free wiring between the jacks (`cables`), with Y cables, a passive mixer when several cables meet at an input, open jacks and `signalPath`.
- Pedalboard view: boxes can be dragged anywhere, and patch cables are plugged by dragging from jack to jack (Y cables, mixer, loops); click a cable to unplug it. Cables and places are saved in the board file. Pedals that are not in the signal path are faded.
- Example circuit: a wah filter ("Resonant wah") with an inductor, two NPN stages, a bypass footswitch and LED, and the Wah pot drawn as a treadle; the gain peak moves from about 400 Hz to 2.2 kHz.

### Changed
- DC solve falls back to source stepping when the first Newton solve does not converge.
- Junction models (diode, BJT) keep their full Newton step when the residual check halves a step.
- Pedals on the board are named after their circuit (`Fuzz1`, `Booster1`, …) and keep their knob and switch settings when the board is built again.
- A new pedalboard starts with a single-coil pickup and cable instead of a 10 kΩ resistor.
- The virtual guitar is played on its strings: click a string to pluck it, or drag across several to strum, harder when faster.
- Opening the pedalboard now shows the pedalboard view: the guitar, each pedal as a box with its own knobs, bypass footswitch and LED, and the output, in chain order, with the order changed by moving pedals; the schematic is one button away.
- Applying an edited pedal to the board keeps the settings of the controls that still exist.
- Faster Newton iterations: the Jacobian only combines the outputs of each device with its own controls.
- The footswitch symbol is a box with every pin named and the state (ON / BYPASS) written in it.
- The fuzz, JFET booster and MOSFET overdrive examples have a bypass footswitch and a status LED, and are drawn with wires instead of net labels (only ground and supply keep their symbols).
- The audio engine no longer calculates a pedal that is bypassed, and puts it back, from its operating point, when the footswitch is engaged again, keeping the state of the rest. Option `prune` (default on).
- The footswitch symbol is a box with every pin named and the state (ON / BYPASS) written in it.
- The fuzz, JFET booster and MOSFET overdrive examples have a bypass footswitch and a status LED.
- The automatic volts per division of the oscilloscope changes more slowly: it widens after 0.6 s and narrows after 2.5 s, so the trace is steadier.

### Fixed
- Two or more pedals in a row no longer make the audio stutter: the solver stopped halving the Newton step of diodes, JFETs and MOSFETs, which made it divide time steps and need up to 36 iterations per sample. A JFET after a fuzz now converges in about 4.

## [0.7.1] - 2026-12-19
### Added
- Early effect for the bipolar transistors (`vaf`, custom model only; 0 = none). The SPICE import reads `VAF`.
- MOSFET transistors (`core/nmos`, `core/pmos`): enhancement, bulk on the source, square-law model (SPICE level 1), 2N7000 and BS250 presets or custom `vto`/`kp`/`lambda`. Accepted by the SPICE import (`M` with `.model NMOS/PMOS`, `K = KP W / L`).
- Example circuit `mosfet-overdrive.json` (2N7000 gain stage with clipping diodes, Drive and Level), with tests of its bias point and distortion.

### Changed
- The SPICE import no longer ignores `VAF` on a transistor model; the remaining unsupported elements are the controlled sources (`E`, `F`, `G`, `H`).

### Known limitations
- MOSFETs have three pins (bulk on the source), no body diode, no gate current, no capacitances and no temperature; the 2N7000 and BS250 presets are rounded data sheet values, not measured ones. The SPICE import refuses a bulk that is not on the source, depletion parts and models other than level 1.
- The transistor presets (`silicon`, `germanium`) have no Early effect; it is available with the custom model only.

## [0.7.0] - 2026-12-19
### Added
- Inductor (`core/inductor`, 1 nH to 100 H): short circuit in DC, trapezoidal integration. Shortcut Shift+L. Accepted by the SPICE import (`L`).
- Bipolar transistors (`core/npn`, `core/pnp`): Ebers-Moll model, silicon and germanium presets or custom `is`/`bf`/`br`. Accepted by the SPICE import (`Q` with `.model NPN/PNP`).
- JFET transistors (`core/njfet`, `core/pjfet`): square-law model, J201 and 2N5457 presets or custom `vto`/`beta`/`lambda`. Accepted by the SPICE import (`J` with `.model NJF/PJF`).
- Example circuits `fuzz-two-transistor.json` (two germanium PNP transistors, Fuzz and Volume) and `jfet-booster.json` (J201 common-source booster, Gain and Volume), with tests of their bias point and distortion.

### Changed
- Nonlinear models can opt out of the damping of Newton steps (`damping: false`); junction models use it so a transistor driven into saturation converges.
- The DC note in the editor says that inductors are shorted.

### Known limitations
- Transistors have no Early effect, no capacitances and no temperature; the germanium and JFET presets are typical values, not measured ones.
- JFETs have no gate current.
- In a circuit that mixes an op-amp and a transistor, the damping of Newton steps applies only to the op-amp.
- SPICE import has no MOSFETs or controlled sources yet; its messages are English only.

## [0.6.0] - 2026-12-19
### Added
- Subcircuits: a group of parts can be turned into a reusable block ("Make subcircuit" on the selection), placed from the palette, opened to edit its inside, and saved inside the circuit file.
- Subcircuit ports and exposed parameters: chosen inner parameters appear on the properties and on the front panel of each instance.
- Flattening of subcircuits in the core, so the solver simulates them exactly like the same circuit drawn flat.
- SPICE reader and import ("Import SPICE…" in the toolbar): R, C, D with `.model`, V (DC and `SIN`), I, and `X`/`.subckt`. Anything unsupported is refused, listing the lines. See `docs/spice.md`.
- Example circuit with a subcircuit (`clipper-subcircuit.json`).

### Changed
- File format: new optional `subcircuits` section and `layout` keyed per subcircuit (see `docs/file-format.md`).

### Known limitations
- Undo history restarts when a subcircuit is opened or closed.
- The front panel is hidden while editing the inside of a subcircuit.
- Instances nested in other definitions are not refitted after a port change.
- SPICE import has no inductors, transistors or controlled sources yet; its messages are English only.

## [0.5.1] - 2026-12-16

Graphics: a new look and a more realistic front panel. No change to the circuits or to the file format.

### Added
- Themes: a Theme list in the header (Automatic, Dark, Light, Blueprint), theme files to load and a template to save (`docs/themes.md`).
- A logo and a favicon for Insoundbench.
- Front panel styles (Plain, Stompbox, Tweed): chrome knobs with scale marks, screws, LED bezel, footswitch and buttons. The style is chosen in the browser.
- Example `clipper-thd-test.json` to check the Spectrum and distortion measurement.

### Changed
- New look of the page: side panel, controls under the properties, instruments below the schematic, help and shortcuts folded away.
- The palette and the toolbar use icons, with the name as a tooltip ("Diode, LED" for the diode).
- Oscilloscope: Freeze/Resume, and Single (waits for the trigger, then freezes).

### Fixed
- Oscilloscope Single needs the trigger to be on.


## [0.5.0] 2026-12-14
Closes Phase 5 (front panel).

### Added
- Rename components (`Drive` instead of `P1`) from the Name field; the name is shown in the schematic, the results and the front panel.
- Graphical front panel: knobs, switches and buttons drawn in a box, placed automatically, with the name and the value under each control.
- Change-over switch (core/switch-spdt) for true bypass: its live thrown parameter appears on the front panel as a switch.
- LED lights on the front panel: an LED glows with its current, and its new "Show on panel" property (on by default) can hide it.
- Example circuit clipper-bypass-led.json: a diode clipper with a bypass switch and a status LED.
- Front panel editing: drag the controls and type the name under each one; the layout and the labels are saved in the file (panel.controls[], new led kind).
- Rotate, mirror and copy/paste now work on a group of selected parts, around the centre of the group.

## [0.4.10.1] - 2026-12-13

Completes Phase 4.10 (Movement, selection in editor)

### Added
- Rename components (`Drive` instead of `P1`) from the Name field; the name is shown in the schematic, the results and the front panel.
- Graphical front panel: knobs, switches and buttons drawn in a box, placed automatically, with the name and the value under each control.
- Zoom and pan of the editor: buttons, `+` / `-` / `0`, Ctrl+wheel or pinch at the pointer, Space+drag or middle button to move the view, and Fit.
- Multiple selection in the editor: Shift+click, rubber band, Ctrl+A. Moving a selection together (components, wires, grounds and net labels), with the mouse or the arrow keys, and deleting it in one undo step. Left-to-right drags select fully enclosed parts; right-to-left drags select every part touched.
- Grounds, net labels and wires can now be moved.

## [0.4.10] - 2026-12-13
Phase 5.1 (measurement bench)

### Changed
- The op-amp model has an input stage that saturates and an integrator: the closed-loop gain and bandwidth do not change, but large signals are now slew-limited.

### Fixed
- Open switches and pushbuttons no longer let half of the signal through (an open contact is now a true open circuit).

### Added

- Measurement probes: the audio engine can measure the voltage of up to 8 nets, and the worklet sends them in frames (`scope`).
- `renderOffline`: runs a circuit on a signal without the sound card, faster than real time (base of the measurement tools).
- Oscilloscope: watch the voltage of up to 8 nets while the sound plays, with time and voltage scales, AC/DC coupling, a trigger and a table of peak to peak, DC and RMS.
- Op-amp slew rate (`slew`, default 0.5 V/µs): a comparator or an oscillator now switches at the speed of the real part.
- The solver divides a time step that does not converge into smaller steps (`maxSubdivisions`, default 6), as SPICE does.
- Example circuit `relaxation-oscillator.json` and `docs/validation.md` with the checks against formulas.
- Spectrum and distortion measurement: a sine through the audio input, run offline, with the spectrum, THD, THD+N and the level of each harmonic.
- Frequency response (Bode): gain and phase of the output against frequency, with the -3 dB points.
- `renderOffline` option `signal` (and `AudioEngine.setSignal`) to drive the audio input from an exact function of time, used by the measurement tools.

## [0.4.1] - 2026-12-09

Completes Phase 4 (real-time audio).

### Added

- Input sources: virtual guitar (six plucked strings), audio file loop. The input choice now also lists the test tone.
- Soft output limiter (on by default).
- Switch and push button symbols change when opened/closed or pressed.
- Keyboard shortcuts: W wire, G ground, Shift+R/C/D/P/S/V to place parts, Ctrl+C / Ctrl+V to copy and paste a component.

## [0.4.0] - 2026-12-09

Closes Phase 4 (real-time audio).

### Added

- Audio engine (`@insoundbench/audio`) in an AudioWorklet: 1x/2x/4x oversampling, DC removal, fallback on non-converging steps.
- Play button in the editor; audio input and output parts (`core/audio-input`, `core/audio-output`); microphone or sound card input with device choice, a 440 Hz test tone, input level and volume.
- Controls section: knobs, switches and buttons generated from the circuit, live while playing.
- `CircuitSolver.signalSetter`; parameters can be `hidden` from the editor.
- Examples: `rc-lowpass.json`, `volume-tone.json`.
- Input sources: virtual guitar (six plucked strings), audio file loop, microphone/sound card and test tone.
- Soft output limiter (on by default).

## [0.3.0] - 2026-12-04

Closes Phase 3 (schematic editor).

### Added
- Schematic editor model (`packages/ui/src/editor`): placement, wires and net labels, connectivity with T-junctions, conversion to a circuit for the solver, checks (missing ground, unconnected pins, shorted sources, label conflicts) and undo/redo.
- Schematic drawing area: palette of core components, select/move/rotate/mirror/delete, wires with automatic connection to pins, ground and net labels, junction dots, live checks and undo/redo, in Italian and English.
- Parameter panel: values with SI prefixes (4.7k, 100n), steps along the E12/E24/E96 series, potentiometer position and taper, switches, diode type. The main value is drawn next to each component.
- Op-amp symbol: inputs marked correctly (+ on the non-inverting pin) and supply pins reach the body; the potentiometer wiper reaches the track.
- Potentiometer symbol: the wiper arrow moves with the knob position and taper (plugins can now draw their symbol from parameters: `symbol.dynamic`).

### Fixed
- Pins of different components line up on the grid (a capacitor now meets the pin of a resistor).

## [0.2.0] - 2026-12-02

Closes Phase 2 (nonlinear components and controls).

### Added

- Nonlinear solver (DK method): Newton-Raphson on the control voltages only, with step limiting and damping. `solveDc()` reports `no-convergence`; `step()` sets `converged`.
- `core/diode` (silicon, germanium, LED, custom), `core/opamp` (rail-to-rail, dominant pole, soft saturation), `core/potentiometer` (linear and log tapers), `core/switch` and `core/pushbutton`. Parameters marked `live` change while running without recompiling.
- Components can read their state in the nonlinear part (`NonlinearContext`); component state starts from the DC operating point.

### Changed

- `docs/plugin-api.md` and `docs/solver.md` describe nonlinear models, the new components, accuracy limits and measured performance.

## [0.1.0] - 2026-12-01

Closes Phase 1 (linear solver).

### Added

- Dense LU linear solver with partial pivoting (`packages/core/src/solver/matrix.ts`).
- Circuit compiler and DC solver (modified nodal analysis) with resistor, voltage source and current source components.
- Transient analysis (`step()`) with trapezoidal integration, a capacitor and a sine source. RC filters match the formulas within 1 % up to fs/20.
- `docs/solver.md`: method, declared accuracy and measured performance.

### Changed

- Plugin API: separate `stampMatrix` / `stampRhs` phases and simulation time in the model context (still provisional). `docs/plugin-api.md` describes the new contract.

## [0.0.2] - 2026-11-30

Closes Phase 0 (repository, CI, deploy and format documentation).

### Added

- pnpm monorepo skeleton with the `core`, `audio` and `ui` packages, TypeScript, ESLint, Prettier and Vitest.
- `circuits/` folder for example circuits.
- `ui` package: Vite and Svelte 5 web app with an Italian/English language selector, and the app version and license shown in the footer.
- GitHub Actions CI (lint, typecheck, tests and build) on pull requests and on pushes to `main`.
- Automatic deployment of the static site to GitHub Pages from `main`.
- Circuit file format, version 1 (`docs/file-format.md`, types in `packages/core/src/format.ts`).
- Component plugin API, provisional until Phase 1 (`docs/plugin-api.md`, types in `packages/core/src/plugin.ts`).
- Labels, milestones (Phases 0-7) and one issue per phase on GitHub.

### Changed

- Branch protection on `main`: changes go through pull requests with the `check` job passing.

## [0.0.1] - 2026-11-30

### Added

- Initial repository files: license (GPL-3.0-or-later), README (English and Italian), contribution guide, code of conduct.