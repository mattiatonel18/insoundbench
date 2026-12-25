# Solver

How the circuit is simulated, and what accuracy and speed to expect. The code is in
[`packages/core/src/solver/`](../packages/core/src/solver/). Figures are measured, not estimated.

## Method

- **Modified nodal analysis (MNA).** The unknowns are the voltages of all nets except ground, then
  the currents of the voltage sources. The system is `A x = z`.
- **Dense LU factorization** with partial pivoting (`matrix.ts`). Circuits are small (tens of
  unknowns), so a dense matrix is enough. The matrix is factorized once, and again only when a
  parameter or the time step changes. Each sample is one forward and one back substitution that
  writes into a preallocated array (no memory allocation).
- **Trapezoidal integration** for capacitors and inductors (second order, no artificial damping).
- **DC analysis** (`solveDc`): time step `Infinity`, so capacitors are open circuits. It also
  resets time and component state, and sets the starting point of the transient analysis.
- **Transient analysis** (`step`): advances by one time step `dt` (default 1/48000 s).
- **gmin**: a conductance of 1 pS (`DEFAULT_GMIN`) from every net to ground keeps nets without a
  DC path to ground from making the matrix singular, as in SPICE. It shifts results by about
  `gmin * R`: for example 5 parts per billion in a 10 kΩ divider. It can be set to 0.

## Nonlinear components

Diodes and op-amps follow the **DK method** (Yeh; Holters and Zölzer). The linear network is kept
apart and factorized once, as before. With `A x = z + B i` (`i` are the currents of the nonlinear
parts), the solution is `x = xLin + Z i` with `Z = A⁻¹ B`, and the control voltages are
`v = vLin + K i` with `K = C Z`. `Z` and `K` are computed when the matrix is factorized. At every
sample, Newton-Raphson solves only `v - vLin - K f(v) = 0`: one unknown per control voltage (one for
a diode, two for an op-amp or a bipolar transistor), however big the circuit is.

- The starting guess is the solution of the previous sample, so 2 to 4 iterations are usual.
- Diodes limit the steps with `pnjlim` (SPICE). The op-amp limits the input step in the knee and
  stops at its center when a step would cross it.
- A step that makes the residual bigger is halved (up to 8 times in a row). Junction and transistor models (diode, BJT, JFET, MOSFET) switch this off for their controls (`damping: false`): an exponential is overshot on purpose, and halving the step brings the iteration to a crawl, so a transistor driven into saturation did not converge. The check also compares the residual of controls that other devices move at the same time, so on a board it halved the steps of a transistor for the wrong reason: a JFET after a fuzz needed about 36 iterations per sample and divided the step in 3 or 4, and was too slow for real time. Only the op-amp keeps the damping.
- **Bipolar transistors** (`core/npn`, `core/pnp`) use the Ebers-Moll model in transport form: two junction voltages, three currents (base-emitter, base-collector and the transport current). The Early effect is optional (`vaf`, custom model only; the presets have none), no capacitances, no temperature; `silicon` and `germanium` presets, or `custom` with `is`, `bf`, `br`, `vaf`.
- **MOSFETs** (`core/nmos`, `core/pmos`): the same square law as the JFET (SPICE level 1) for an enhancement part with the bulk tied to the source (three pins). `vto` is a positive magnitude for both polarities, `kp` is `KP W / L` of the whole device. No gate current, no capacitances, no temperature and no body diode: with the drain below the source the channel simply swaps its ends. `2n7000` (N) and `bs250` (P) presets (rounded data sheet values, real parts vary a lot) or `custom`.
- **JFETs** (`core/njfet`, `core/pjfet`) use the square-law model (Shichman-Hodges): cut-off, triode and saturation with channel length modulation, symmetric in drain and source. The gate junction is assumed reverse biased (no gate current), no capacitances, no temperature. `j201` and `2n5457` presets (typical values, real parts vary 2:1 or more), or `custom` with `vto`, `beta`, `lambda`.
- **Smaller steps.** With positive feedback (a comparator, an oscillator) the equations of one time
  step have several solutions, and Newton-Raphson may go round them or take the wrong one. If the
  iterations do not converge (after 12), the step is put back and done again in two halves, as
  SPICE does with its adaptive step; a half can be divided again, up to `maxSubdivisions` times
  (default 6, so up to 64 steps of `dt / 64`), with a limit of `2 << maxSubdivisions` solves per
  step. This finds a solution of the switch and its moment with the precision of the small step.
  Only the steps that fail pay for it, and the factorizations of the smaller steps are kept.
  `substeps` tells how many solves the last step took, and `newtonIterations` all its iterations.
  With `maxSubdivisions: 0` a step is never divided. A switch that converges at once (a slow
  op-amp) is not divided: its time is rounded to the step, so the period of such an oscillator
  changes with `dt` (`docs/validation.md`).
- **Source stepping.** If the first Newton solve of `solveDc()` does not converge (a long chain of high-gain stages, for example three pedals on a board), the independent sources are ramped from 0 to their value with an adaptive step (start 0.1, up to 0.25, halved on failure, at least 1e-4, at most 400 solves), each point starting from the previous one. If the ramp cannot reach 1 the plain solve is repeated to report the failure as before.
- Defaults: 50 iterations at most, tolerance 1 nV + 1e-9 of the value.
- `solveDc()` throws `CircuitError('no-convergence')`. `step()` never throws (it runs in the audio
  thread): it uses the best estimate and sets `converged` to false.
- The Holters-Zölzer decomposition into small groups is not used: the gain is small and it needs an
  exponential search.

## Conventions

- The current of a voltage source flows from `plus` through the source to `minus`: a source that
  delivers power has a negative current.
- A current source pushes its current through the device from `plus` to `minus`.
- The circuit is checked when compiled: unknown types, pins or parameters, pins in no net or in
  two nets, a missing `gnd` net and unflattened subcircuits raise a `CircuitError` with a code.
- Parameters marked `live` (potentiometer position, switches, source values) can change while the
  circuit runs with `setParam`: the matrix is rebuilt and factorized at the next sample, without
  recompiling.

## Accuracy

Because of the trapezoidal rule, the frequency axis is warped like in a bilinear transform: the
gain of a low-pass filter drops too fast near the Nyquist frequency.

**Declared tolerance: the gain of an RC filter is within 1 % of the formula for frequencies up to
fs / 20 (2.4 kHz at 48 kHz).**

Measured with a 1 kΩ and 99.47 nF filter (cutoff 1600 Hz) at 48 kHz, by lock-in measurement of the
steady state (tests in `packages/core/test/solver/circuit-transient.test.ts`):

| Frequency         | Low-pass gain error | Low-pass phase error | High-pass gain error |
| ----------------- | ------------------- | -------------------- | -------------------- |
| 160 Hz            | 0.00 %              | 0.0°                 | 0.00 %               |
| 800 Hz            | 0.02 %              | 0.0°                 | 0.07 %               |
| 1600 Hz (cutoff)  | 0.18 %              | 0.1°                 | 0.18 %               |
| 2400 Hz (fs / 20) | 0.57 %              | 0.2°                 | 0.25 %               |
| 4800 Hz (fs / 10) | 3.0 %               | 0.6°                 | 0.33 %               |
| 8000 Hz           | 9.0 %               | 1.0°                 | 0.34 %               |
| 16000 Hz (fs / 3) | 39 %                | 2.3°                 | 0.32 %               |

Consequences:

- Tone controls with corner frequencies above about 3 kHz will show visible errors at the
  sample rate of the sound card. The usual remedy is to simulate at 2x or 4x oversampling; the
  `dt` option of the solver already allows it, and the audio engine offers 1x, 2x and 4x (Phase 4, see `docs/audio-engine.md`).
- **Step response:** the error is second order: halving the time step divides it by about 4
  (3.7 and 3.9 measured). A jump between two samples is read as a ramp, which acts like a step
  placed half a sample later.

## Performance

Measured with Node 22 on one core (not inside an AudioWorklet), after a warm-up, over 480,000
steps of a linear circuit:

| Circuit                                                 | Time per sample | Share of the budget at 48 kHz (20.8 µs) |
| ------------------------------------------------------- | --------------- | --------------------------------------- |
| 31 components: 15 RC sections (30 parts) and one source | 1.65 µs         | 7.9 %                                   |

For comparison, refactorizing a matrix of 40 unknowns at every sample costs about 50 µs, which
does not fit in the budget. This is why the model stamps are split in two phases (see
[plugin-api.md](plugin-api.md)).

With nonlinear parts (same method; time per sample in one core of Node, budget 20.8 µs):

| Circuit                                   | Time per sample | Newton iterations | Share of the budget |
| ----------------------------------------- | --------------- | ----------------- | ------------------- |
| 15 RC sections + 2 diodes (33 components) | 3.0 µs          | 2.5               | 14 %                |
| 15 RC sections + 4 diodes (36 components) | 4.5-5.9 µs      | 2.9-3.0           | 21-28 %             |
| 1 op-amp stage with RC coupling (8 comp.) | 1.1 µs          | 2.3               | 5 %                 |
| 2 op-amp stages (13 components)           | 2.5-2.8 µs      | 2.6-3.0           | 12-13 %             |
| 3 op-amp stages (18 components)           | 4.5-6.2 µs      | 2.6-2.8           | 22-30 %             |
| 4 op-amp stages (23 components)           | 8.3-8.9 µs      | 2.8-3.9           | 40-43 %             |

The cost grows faster than the number of nonlinear parts (the Newton system has one row per control
voltage). A typical pedal has one or two op-amps, so it fits; larger circuits may need
optimizations (not planned yet).

Two things matter more than the raw speed. A step that does not converge in 12 iterations is divided in
halves, so a device that is held back needlessly costs several solves per sample: the diode, BJT, JFET
and MOSFET models switch the damping off for that reason (see above), and a fuzz followed by a JFET
booster went from 36 iterations and 3.5 solves per sample to 4 and 1. And the Jacobian is built only
from the outputs of each device with its own controls. `pruneBypassed` and `captureState` /
`restoreState` (used by the audio engine, see [pedalboard.md](pedalboard.md)) let a circuit leave
out what a bypassed footswitch cuts off and take over the state of the solver it replaces.

The target for the MVP (provisional, to be confirmed): the solver uses at most 25 % of the
real-time budget for a circuit of 30 components, including nonlinear parts.

## Limits at this stage

- Cascades of three or more high-gain op-amp stages in hard clipping (for example a total gain of
  600 on a 9 V supply) may not converge on 1-2 % of the samples. `step()` then sets `converged` to
  false. One or two clipping stages always converged in the measurements.
- The op-amp has no offset, noise or quiescent current. A circuit that switches (a comparator or an
  oscillator with an op-amp) at an audio frequency costs several times more than a linear one: each
  switch takes a dozen solves. A relaxation oscillator at 3 kHz runs about 2.7 times faster than
  real time in Node at 1x oversampling (`docs/validation.md`).
- Subcircuit instances must be flattened before compiling (Phase 6).
- There are no initial conditions for capacitors: the analysis starts from the DC solution
  (`solveDc`) or from zero volts everywhere.
