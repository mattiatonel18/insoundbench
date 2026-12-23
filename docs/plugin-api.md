# Component plugin API

> **Provisional.** The types are in [`packages/core/src/plugin.ts`](../packages/core/src/plugin.ts).
> The solver contract was validated in Phase 1 with resistors, capacitors and sources. It will be
> checked again in Phase 2 with nonlinear models (diodes, op-amps) and may still change before 1.0.

Every component type (resistor, diode, op-amp, ...) is a **plugin**: a plain object that declares
what the editor and the solver need. Adding a new type, such as a transistor, means adding a new
plugin; the solver and the editor do not change.

## What a plugin declares

| Field      | Purpose                                                                                                                                                                                              |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`       | Namespaced id, for example `core/resistor`. `core/` is reserved for built-ins.                                                                                                                       |
| `label`    | Name shown in the interface.                                                                                                                                                                         |
| `category` | `passive`, `semiconductor`, `active`, `control`, `source` or `port`.                                                                                                                                 |
| `pins`     | Connection points (`id`, `label`). Any number of pins is allowed.                                                                                                                                    |
| `params`   | Parameters: `kind`, `default`, limits, `series` (E12/E24/E96), `live` flag.                                                                                                                          |
| `symbol`   | Size, pin positions and SVG markup of the schematic symbol. `dynamic(param)` (optional) returns markup that depends on the parameters, for example the wiper of a potentiometer; pins must not move. |
| `model`    | The mathematical model used by the solver.                                                                                                                                                           |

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
- **Nonlinear models** (`nonlinear: true`) such as diodes and the op-amp declare `ports`: the
  control voltages their currents depend on, the currents they produce, and `evaluate`, which
  returns the currents and their derivatives. The solver keeps the linear network apart, factorizes
  it once and runs Newton-Raphson only on the control voltages (see `docs/solver.md`). A model can
  also use `stampMatrix` for its linear part (the op-amp stamps its output resistance there) and
  `commit` to update its state.

**`NonlinearPorts`**:

- `controls`: list of `{ plus, minus }` pins; each one is a voltage `V(plus) - V(minus)` (an unknown
  of the iteration).
- `outputs`: list of `{ from, to }` pins; each one is a current that flows through the device from
  `from` to `to`.
- `evaluate(ctx, v, i, jac)`: fills the currents `i` and the derivatives `jac[j * controls.length + c]`
  (output `j` with respect to control `c`) for the control voltages `v`. It must not allocate memory.
  `ctx` is a `NonlinearContext`: the parameters, `dt`, the pin voltages of the last linear solve and
  `state` (read it here, update it in `commit`).
- `damping` (optional, default true): set it to false if the model has junctions or a transistor (the built-in diode, BJT, JFET and MOSFET do), to leave its controls out of the check that halves a Newton step that makes the residual bigger.
- `limit(ctx, control, vNew, vOld)` (optional): limits a Newton step, for example `pnjlim` for
  diodes. Return `vNew` to leave it unchanged.

`commit` also runs once after the DC analysis (with `dt = Infinity`), so a model can start its state
from the operating point.

## Conventions

- Ground is the net `gnd` and is never an unknown. `voltage()` of a pin on ground is 0.
- A current source or a voltage source pushes current in the direction `plus` to `minus` through
  the device (SPICE convention). The current of a voltage source that delivers power is negative.
- A model must not keep state outside its `state` array, and must not allocate memory in
  `stampRhs` or `commit`, which run inside the audio thread.

## Built-in types

Available now (Phase 2):

| Id                         | Pins                                           | Parameters                                                                 |
| -------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------- |
| `core/resistor`            | `a`, `b`                                       | `resistance` (1 mΩ to 1 TΩ, E24)                                           |
| `core/capacitor`           | `a`, `b`                                       | `capacitance` (1 fF to 1 F, E12)                                           |
| `core/inductor`            | `a`, `b`                                       | `inductance` (1 nH to 100 H, E12)                                          |
| `core/diode`               | `anode`, `cathode`                             | `model` (silicon, germanium, led, custom), `is`, `n`, `panel`              |
| `core/npn`, `core/pnp`     | `c`, `b`, `e`                                  | `model` (silicon, germanium, custom), `is`, `bf`, `br`, `vaf`              |
| `core/nmos`, `core/pmos`   | `d`, `g`, `s`                                  | `model` (2n7000 or bs250, custom), `vto`, `kp`, `lambda`                   |
| `core/njfet`, `core/pjfet` | `d`, `g`, `s`                                  | `model` (j201, 2n5457, custom), `vto`, `beta`, `lambda`                    |
| `core/opamp`               | `inp`, `inn`, `out`, `vcc`, `vee`              | `gain` (1e5), `gbw` (1 MHz), `slew` (0.5 V/µs), `rout` (75 Ω)              |
| `core/potentiometer`       | `a`, `w`, `b`                                  | `resistance`, `position` (0-1, live), `taper` (linear, log, revlog)        |
| `core/switch`              | `a`, `b`                                       | `closed` (live)                                                            |
| `core/switch-spdt`         | `c`, `a`, `b`                                  | `thrown` (live): `c` joins `a`, or `b` when true                           |
| `core/pushbutton`          | `a`, `b`                                       | `pressed` (live)                                                           |
| `core/footswitch`          | `in`, `out`, `send`, `ret`, `lamp_a`, `lamp_b` | `engaged` (live, default true): 3PDT true bypass, see `docs/pedalboard.md` |
| `core/voltage-source`      | `plus`, `minus`                                | `voltage` (default 9 V)                                                    |
| `core/current-source`      | `plus`, `minus`                                | `current`                                                                  |
| `core/sine-source`         | `plus`, `minus`                                | `amplitude`, `frequency`, `offset` (for tests)                             |

The op-amp is rail-to-rail: the output moves between the `vee` and `vcc` pins, with a soft knee, a
dominant pole at `gbw / gain`, a slew rate (`slew`, in V/s: the parameter is shown as `500 kV/s` for
0.5 V/µs) and the output resistance `rout`. The defaults are those of a 741. For a small signal it
is the single pole; for a large one the input stage saturates and the output moves at the slew
rate, as in a real op-amp (see `docs/solver.md`). It has no offset, noise or quiescent current. At
position 0 the wiper of a potentiometer is at `a`; the `log` taper gives about 18 % of the track at
mid-travel. A closed contact is 10 mΩ, an open one is an open circuit.

Planned:

| Id            | Pins       | Main parameters |
| ------------- | ---------- | --------------- |
| `core/supply` | `positive` | `voltage` (9 V) |
| `core/input`  | `signal`   | audio source    |
| `core/output` | `signal`   | output probe    |

Transistors (BJT, JFET) are plugins with three pins and two control voltages (see `core/npn` and `core/njfet`).
