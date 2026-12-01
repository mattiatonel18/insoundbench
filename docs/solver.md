# Solver

How the circuit is simulated, and what accuracy and speed to expect. The code is in
[`packages/core/src/solver/`](../packages/core/src/solver/). Figures are from Phase 1 (linear
circuits: resistors, capacitors, sources) and are measured, not estimated.

## Method

- **Modified nodal analysis (MNA).** The unknowns are the voltages of all nets except ground, then
  the currents of the voltage sources. The system is `A x = z`.
- **Dense LU factorization** with partial pivoting (`matrix.ts`). Circuits are small (tens of
  unknowns), so a dense matrix is enough. The matrix is factorized once, and again only when a
  parameter or the time step changes. Each sample is one forward and one back substitution that
  writes into a preallocated array (no memory allocation).
- **Trapezoidal integration** for capacitors (second order, no artificial damping).
- **DC analysis** (`solveDc`): time step `Infinity`, so capacitors are open circuits. It also
  resets time and component state, and sets the starting point of the transient analysis.
- **Transient analysis** (`step`): advances by one time step `dt` (default 1/48000 s).
- **gmin**: a conductance of 1 pS (`DEFAULT_GMIN`) from every net to ground keeps nets without a
  DC path to ground from making the matrix singular, as in SPICE. It shifts results by about
  `gmin * R`: for example 5 parts per billion in a 10 kΩ divider. It can be set to 0.

## Conventions

- The current of a voltage source flows from `plus` through the source to `minus`: a source that
  delivers power has a negative current.
- A current source pushes its current through the device from `plus` to `minus`.
- The circuit is checked when compiled: unknown types, pins or parameters, pins in no net or in
  two nets, a missing `gnd` net, unflattened subcircuits and nonlinear models raise a
  `CircuitError` with a code.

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
  `dt` option of the solver already allows it, and it will be evaluated in Phase 4.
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

The target for the MVP (provisional, to be confirmed): the solver uses at most 25 % of the
real-time budget for a circuit of 30 components, including nonlinear parts. Circuits with diodes
and op-amps need several Newton-Raphson iterations per sample, so Phase 2 will measure this again.

## Limits at this stage

- Only linear models are supported; diodes and op-amps arrive in Phase 2.
- Subcircuit instances must be flattened before compiling (Phase 6).
- There are no initial conditions for capacitors: the analysis starts from the DC solution
  (`solveDc`) or from zero volts everywhere.
