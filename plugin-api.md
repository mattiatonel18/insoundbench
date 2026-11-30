# Component plugin API

> **Provisional.** The types are in [`packages/core/src/plugin.ts`](../packages/core/src/plugin.ts).
> The solver contract (`DeviceModel`, `StampContext`) will be validated in Phase 1 and may change
> before 1.0.

Every component type (resistor, diode, op-amp, ...) is a **plugin**: a plain object that declares
what the editor and the solver need. Adding a new type, such as a transistor, means adding a new
plugin; the solver and the editor do not change.

## What a plugin declares

| Field      | Purpose                                                                         |
| ---------- | ------------------------------------------------------------------------------- |
| `id`       | Namespaced id, for example `core/resistor`. `core/` is reserved for built-ins.   |
| `label`    | Name shown in the interface.                                                    |
| `category` | `passive`, `semiconductor`, `active`, `control`, `source` or `port`.            |
| `pins`     | Connection points (`id`, `label`). Any number of pins is allowed.               |
| `params`   | Parameters: `kind`, `default`, limits, `series` (E12/E24/E96), `live` flag.     |
| `symbol`   | Size, pin positions and SVG markup of the schematic symbol.                     |
| `model`    | The mathematical model used by the solver.                                      |

Parameters are stored in SI units. Free values are always allowed; `series` only tells the
interface which preferred values to suggest. A parameter with `live: true` (potentiometer position,
switch state) can change while audio is running without recompiling the circuit.

## The model

The solver uses modified nodal analysis. On each iteration it calls `model.stamp(ctx)`; the model
writes its contribution to the circuit equations through the context:

- `addConductance(pinA, pinB, siemens)`
- `addCurrent(fromPin, toPin, amps)`: a current source; `amps` flows through the device from
  `fromPin` to `toPin`
- `addTransconductance(outPlus, outMinus, inPlus, inMinus, siemens)`: a voltage-controlled current
  source
- `addVoltageSource(plus, minus, volts)`: an ideal voltage source

and reads the circuit through `voltage(pin)`, `previousVoltage(pin)`, `param(id)`, `numberParam(id)`,
`dt` and its own `state` array.

- **Linear models** (`nonlinear: false`) such as resistors stamp the same values every time.
- **Reactive models** such as capacitors use a companion model: they stamp a conductance and a
  current that depend on `dt` and on the previous state, and update the state in `commit`.
- **Nonlinear models** (`nonlinear: true`) such as diodes and the rail-to-rail op-amp stamp the
  linearisation around the current voltages; the solver repeats the iteration (Newton-Raphson)
  until it converges, then calls `commit`.

## Planned built-in types

| Id                     | Pins                                | Main parameters                       |
| ---------------------- | ----------------------------------- | ------------------------------------- |
| `core/resistor`        | `a`, `b`                            | `resistance`                          |
| `core/capacitor`       | `a`, `b`                            | `capacitance`                         |
| `core/diode`           | `anode`, `cathode`                  | `model` (silicon, germanium, LED)     |
| `core/opamp`           | `inp`, `inn`, `out`, `vplus`, `vminus` | gain, bandwidth (rail-to-rail 0-9 V) |
| `core/potentiometer`   | `a`, `wiper`, `b`                   | `resistance`, `taper`, `position`     |
| `core/switch`          | `a`, `b`                            | `closed` (live)                       |
| `core/pushbutton`      | `a`, `b`                            | `pressed` (live)                      |
| `core/supply`          | `positive`                          | `voltage` (default 9 V)               |
| `core/input`           | `signal`                            | audio source                          |
| `core/output`          | `signal`                            | output probe                          |

Transistors (BJT, JFET) are not part of the MVP: they will be new plugins with three pins.
