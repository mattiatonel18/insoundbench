# Component plugin API

> **Provisional.** The types are in [`packages/core/src/plugin.ts`](../packages/core/src/plugin.ts).
> The solver contract was validated in Phase 1 with resistors, capacitors and sources. It will be
> checked again in Phase 2 with nonlinear models (diodes, op-amps) and may still change before 1.0.

Every component type (resistor, diode, op-amp, ...) is a **plugin**: a plain object that declares
what the editor and the solver need. Adding a new type, such as a transistor, means adding a new
plugin; the solver and the editor do not change.

## What a plugin declares

| Field      | Purpose                                                                        |
| ---------- | ------------------------------------------------------------------------------ |
| `id`       | Namespaced id, for example `core/resistor`. `core/` is reserved for built-ins. |
| `label`    | Name shown in the interface.                                                   |
| `category` | `passive`, `semiconductor`, `active`, `control`, `source` or `port`.           |
| `pins`     | Connection points (`id`, `label`). Any number of pins is allowed.              |
| `params`   | Parameters: `kind`, `default`, limits, `series` (E12/E24/E96), `live` flag.    |
| `symbol`   | Size, pin positions and SVG markup of the schematic symbol.                    |
| `model`    | The mathematical model used by the solver.                                     |

Parameters are stored in SI units. Free values are always allowed; `series` only tells the
interface which preferred values to suggest. A parameter with `live: true` (potentiometer position,
switch state) can change while audio is running without recompiling the circuit: the solver only
rebuilds and factorizes the matrix at the next step (see [solver.md](solver.md)).

## The model

The solver uses modified nodal analysis. A model writes its contribution to the circuit equations
in **two phases**, so that the expensive part is done once and every audio sample only needs a
cheap solve:

| Method             | When the solver calls it                                                    | What it may write                                                         |
| ------------------ | --------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `stampMatrix(ctx)` | When the circuit is compiled, and when a parameter or the time step changes | The constant part: conductances, transconductances, voltage sources       |
| `stampRhs(ctx)`    | At every sample                                                             | The changing part: currents, values of sources, history of reactive parts |
| `commit(ctx)`      | Once per sample, after the solution (optional)                              | Updates the model state                                                   |

Both contexts give access to `dt`, `param(id)`, `numberParam(id)` and `voltage(pin)`. Pins are
referred to by pin id.

**`MatrixContext`** (for `stampMatrix`):

- `addConductance(pinA, pinB, siemens)`
- `addTransconductance(outPlus, outMinus, inPlus, inMinus, siemens)`: the current
  `siemens * (V(inPlus) - V(inMinus))` flows through the device from `outPlus` to `outMinus`
- `addVoltageSource(plus, minus)`: an ideal voltage source. It returns the local index of the
  source (0, 1, ... in call order). A model must always add the same number of sources.

**`RhsContext`** (for `stampRhs` and `commit`):

- `time`: simulation time in seconds
- `state`: the per-instance `Float64Array` (its size is `stateSize`), readable and writable
- `previousVoltage(pin)`: voltage of a pin at the previous time step
- `addCurrent(fromPin, toPin, amps)`: a current source; `amps` flows through the device from
  `fromPin` to `toPin`
- `setVoltage(index, volts)`: sets the voltage of a source added in `stampMatrix`, by local index

Kinds of model:

- **Linear models** (`nonlinear: false`) such as resistors stamp the same values every time. For a
  circuit made only of linear models the matrix is factorized once and each sample costs a single
  forward and back substitution.
- **Reactive models** such as capacitors use a companion model: a conductance that depends on
  `dt` (in `stampMatrix`) and a current that depends on the previous state (in `stampRhs`). They
  update the state in `commit`. `dt` is `Infinity` in DC analysis, so a capacitor then has a
  conductance of 0 and is an open circuit.
- **Nonlinear models** (`nonlinear: true`) such as diodes and the rail-to-rail op-amp stamp the
  linearisation around the current voltages; the solver repeats the iteration (Newton-Raphson)
  until it converges, then calls `commit`. Not supported yet: the solver rejects them with the
  error `unsupported-model` until Phase 2.

## Conventions

- Ground is the net `gnd` and is never an unknown. `voltage()` of a pin on ground is 0.
- A current source or a voltage source pushes current in the direction `plus` to `minus` through
  the device (SPICE convention). The current of a voltage source that delivers power is negative.
- A model must not keep state outside its `state` array, and must not allocate memory in
  `stampRhs` or `commit`, which run inside the audio thread.

## Built-in types

Available now (Phase 1):

| Id                    | Pins            | Parameters                                     |
| --------------------- | --------------- | ---------------------------------------------- |
| `core/resistor`       | `a`, `b`        | `resistance` (1 mΩ to 1 TΩ, E24)               |
| `core/capacitor`      | `a`, `b`        | `capacitance` (1 fF to 1 F, E12)               |
| `core/voltage-source` | `plus`, `minus` | `voltage` (default 9 V)                        |
| `core/current-source` | `plus`, `minus` | `current`                                      |
| `core/sine-source`    | `plus`, `minus` | `amplitude`, `frequency`, `offset` (for tests) |

Planned:

| Id                   | Pins                                   | Main parameters                      |
| -------------------- | -------------------------------------- | ------------------------------------ |
| `core/diode`         | `anode`, `cathode`                     | `model` (silicon, germanium, LED)    |
| `core/opamp`         | `inp`, `inn`, `out`, `vplus`, `vminus` | gain, bandwidth (rail-to-rail 0-9 V) |
| `core/potentiometer` | `a`, `wiper`, `b`                      | `resistance`, `taper`, `position`    |
| `core/switch`        | `a`, `b`                               | `closed` (live)                      |
| `core/pushbutton`    | `a`, `b`                               | `pressed` (live)                     |
| `core/supply`        | `positive`                             | `voltage` (default 9 V)              |
| `core/input`         | `signal`                               | audio source                         |
| `core/output`        | `signal`                               | output probe                         |

Transistors (BJT, JFET) are not part of the MVP: they will be new plugins with three pins.
