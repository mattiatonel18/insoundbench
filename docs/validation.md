# Validation

What has been checked against something that is not the code itself, and how far the simulation
is from it. Nothing here shows that a circuit sounds like the real one: the model of each part is
the limit (see "What is not checked"). The tests that follow these checks are in `packages/core/test`
and `packages/audio/test`.

## Checked against formulas

| Circuit               | Formula                                                                       | Result                                                     |
| --------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Op-amp, closed loop   | one pole at `gbw / gain`                                                      | within 2 % at 10, 100, 300 kHz                             |
| Op-amp, DC            | scalar equation of the feedback loop                                          | within 1 µV (10 cases)                                     |
| Op-amp, follower step | slope equal to `slew`                                                         | within 3 %                                                 |
| Op-amp, comparator    | switching time set by the swing and `slew`, not by the overdrive              | within 10 % (0.2 V and 5 V)                                |
| Relaxation oscillator | `T = 2 R C ln((1 + b) / (1 - b))`                                             | see below                                                  |
| Inductor, high-pass   | `\|H\| = (f / fc) / sqrt(1 + (f / fc)^2)`, `fc = R / (2 pi L)`                | within 1 % (fc / 10, fc, 1.5 fc)                           |
| Transistor, bias      | base current by bisection, transport equations                                | 0.1 mV base, 5 mV collector (NPN, PNP, silicon, germanium) |
| Transistor, Early     | bias with the factor `1 - vbc / vaf`; stage gain `-(gm - 1/Rf) / (go + 1/Rf)` | 2 mV; within 3 %                                           |
| MOSFET, bias          | scalar equation of the saturation current; triode equation                    | within 0.1 mV (N, P)                                       |
| Pedalboard, bypass    | the pedal alone, and the same chain without the bypassed pedal                | within 1e-6 V (bias), 1e-7 (resistors)                     |
| MOSFET, amplifier     | small-signal gain `-gm Rd / (1 + gm Rs)`                                      | within 3 %                                                 |
| JFET, bias            | scalar equation of the saturation current; triode equation                    | within 0.2 mV (N, P, two presets)                          |
| JFET, amplifier       | small-signal gain `-gm Rd / (1 + gm Rs)`                                      | within 3 %                                                 |
| Transistor, amplifier | small-signal gain `-gm Rc`, `gm = Ic / Vt`                                    | within 3 %                                                 |

## Relaxation oscillator

`R = 10 kΩ`, `C = 10 nF`, divider 1:1 (`b = 1/2`), ±9 V supply. With an ideal comparator the period
is 219.7 µs (4551 Hz). A real op-amp is slower, because its output cannot move faster than the slew
rate: the model has to give a period longer than the ideal one, and the same period for a smaller
time step. Period of the steady oscillation, in µs (`opamp.test.ts` checks these ranges):

| Time step                    | 20.8 µs (48 kHz, 1x) | 5.2 µs (4x) | 2.6 µs | 1 µs  | 0.5 µs | 0.25 µs |
| ---------------------------- | -------------------- | ----------- | ------ | ----- | ------ | ------- |
| TL072 (`gbw` 3 MHz, 13 V/µs) | 233.2                | 229.2       | 228.8  | 227.3 | 226.4  | 225.4   |
| 741 (defaults, 0.5 V/µs)     | 291.7                | 291.7       | 291.9  | 287.5 | 284.6  | 281.8   |

From the audio rate to 0.25 µs the period changes by 3.4 % for both. A time step much longer than
the switch (the 741 switches in 36 µs) rounds the moment of the switch to the step, and the period
only starts to change when `dt` is shorter than 2.6 µs; the TL072, whose switch lasts 1.4 µs,
needs smaller steps to converge, which the solver does by itself (see "Smaller steps" in
`docs/solver.md`). If the frequency of such a circuit matters, use `oversampling` 4x or a smaller
`dt`. `circuits/relaxation-oscillator.json` is the same oscillator with the values of an OP07
(`gain` 4e5, `gbw` 600 kHz, `slew` 0.3 V/µs): period 333 µs (3000 Hz) at the audio rate and 323.5
µs (3091 Hz) at 0.5 µs, every step converged.

Before the model had a slew rate, the same oscillator gave 1333 Hz with the default op-amp (the
filter of the dominant pole was before the saturation, so a comparator took a time that grew with
the gain), and the result changed with the oversampling.

## Distortion measurement

The analysis of the Spectrum and distortion section is checked on synthetic signals with known content (`packages/ui/test/spectrum.test.ts`): a pure sine reads its own level with a THD below 0.001%; two added harmonics (1% and 0.5%) read back to 5 digits; a cubic nonlinearity `y = x + k x^3` gives the fundamental `A + 3kA^3/4` and the third harmonic `kA^3/4` of the formula; a non-harmonic tone counts as noise and not as distortion; a DC offset is ignored. On a circuit, a resistive divider gives a THD below 0.01%, and a symmetric diode clipper gives only odd harmonics (the second is more than 120 dB below the third) with the same THD at oversampling 1, 2 and 4 within 0.1%.

The example `circuits/clipper-thd-test.json` is made for this section: a 1 kΩ resistor into a silicon diode to ground, and a second diode the other way round that a switch adds or takes away. The circuit has no memory, so the output at each instant is the solution of one equation, which `packages/ui/test/clipperThd.test.ts` solves apart from the simulator (by bisection, with the diode of `core/diode`) and measures with the same analysis. With 1 V peak at 1 kHz the two agree: symmetric (switch closed), fundamental 0.63824 V and THD 17.788% by both, the third harmonic at −15.18 dB and the fifth at −29.17 dB relative to the fundamental by both, and the even ones more than 115 dB below; asymmetric (switch open), fundamental 0.81912 V and THD 16.488% by both, with the second harmonic at −16.55 dB, the third at −23.37 dB and the fourth at −40.20 dB by both. The test requires the fundamental within 0.2%, the THD within 1% and the harmonics within 0.1 dB.

## Frequency response

An RC low-pass of 1 kHz (`packages/ui/test/response.test.ts`) is measured against `-10 log10(1 + (f/fc)²)` and `-atan(f/fc)`. The plot is measured at 96 kHz. Phase and gain are exact at low frequency, and at 4x they are within 0.15 dB and 0.25° up to 10 kHz. The error at high frequency comes from the integration step and shrinks with the oversampling:

| Frequency | Formula   | 1x     | 2x     | 4x     |
| --------- | --------- | ------ | ------ | ------ |
| 1 kHz     | -3.01 dB  | -3.01  | -3.01  | -3.01  |
| 10 kHz    | -20.04 dB | -20.36 | -20.12 | -20.06 |
| 20 kHz    | -26.03 dB | -27.41 | -26.35 | -26.11 |
| 30 kHz    | -29.55 dB | -33.21 | -30.29 | -29.72 |
| 40 kHz    | -32.04 dB | -41.14 | -33.58 | -32.51 |

The 1x column is what trapezoidal integration does to a pole at 96 kHz: the circuit behaves as if its frequencies were warped by `tan(ω dt / 2) / (ω dt / 2)`. An inverting amplifier with gain -10 and 1.6 nF across the feedback (a low-pass at 1 kHz) reads 18.5 dB and 147.4° at 632 Hz, against 18.5 dB and 147.7° from the formula.

This measurement also found that the audio input of the engine, joined by straight lines between the samples, took 1.3 dB off 10 kHz. The measurement tools now drive the circuit with an exact function of time (`renderOffline`'s `signal`); the sound still uses the interpolated input, which is documented in `docs/audio-engine.md`.

## How to compare with another simulator

Build the same circuit (same values, same op-amp parameters: for a SPICE macro-model use its
gain-bandwidth product and slew rate, not the model of another op-amp), run a transient of 30 ms,
and measure the period from the rising zero crossings after the first 6 ms. A 1 mV push (here a
source through 10 MΩ) starts the oscillation as the offset of a real op-amp does; without it the
ideal circuit stays at the unstable balance. The startup lasts some periods and is not
comparable. If the values differ by more than the ranges above, the cause is more likely in the
parameters of the op-amp than in the solver: the output swing, the gain-bandwidth product and the
slew rate set the period.

## What is not checked

- Models of real components: diode (series resistance, capacitance, temperature), op-amp offset,
  noise and input currents, capacitor ESR. Transistors are checked against their own equations
  (Ebers-Moll, see above), not against the real part: there is no Early effect, no capacitance, no
  temperature, and the germanium preset is typical, not measured. `circuits/fuzz-two-transistor.json`,
  `circuits/jfet-booster.json` and `circuits/mosfet-overdrive.json` are tests of those models, not
  copies of particular pedals.
- Tolerances: a real pedal differs from the nominal values by 5 to 20 % of each part.
- Comparison with measurements of a real circuit (a frequency response or a distortion
  measurement with an audio interface). Planned with the measurement bench (Phase 5.1).
