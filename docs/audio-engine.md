# Audio engine

`packages/audio` runs a circuit on blocks of audio. `AudioEngine` has no browser code; the AudioWorklet processor (next PR) only calls it.

```ts
const engine = new AudioEngine(circuit, registry, {
  sampleRate: 48000,
  oversampling: 2, // 1 (default), 2 or 4
  input: { component: 'VIN', param: 'voltage' }, // a source driven by the audio input
  output: 'out', // the net that is the output
});
engine.process(inputBlock, outputBlock); // Float32Array in, Float32Array out; never throws
engine.setParam('RV1', 'position', 0.7); // a knob; heard from the next block
```

- **Input and output.** Each input sample sets the parameter named in `input` (volts = sample × `inputScale`). The output is the voltage of the net `output` × `outputScale`. By default the DC voltage of the output at the operating point is subtracted (`removeDc`), so a circuit biased at 4.5 V does not send a DC offset to the speakers.
- **Oversampling.** The solver runs `oversampling` steps per audio sample (`dt = 1 / (sampleRate × oversampling)`); the input is linearly interpolated, and the output goes through a 56 × factor + 1 tap low-pass FIR (Blackman window, flat up to 0.45 of the output rate) and is decimated. It adds `latencySamples` of delay (28 samples with 2x or 4x, 0 with 1x). Diodes in hard clipping alias at 1x; the clipper test shows the aliasing falling by more than 4 times at 4x.
- **Convergence.** If a step does not converge (or gives a value that is not finite), the engine repeats the last good output for that step and counts it in `failedSteps`. `process` never throws and does not allocate memory.
- **Cost** (diode clipper, 128-sample blocks, measured in Node on the development machine): 1x about 9% of real time, 2x 16%, 4x 25%. Circuits with several op-amp stages cost more (see `docs/solver.md`).
- **Parameters.** `setParam` rebuilds and refactors the matrix, so it is meant for knobs and switches (once per block at most), not for audio-rate signals. The audio input uses `CircuitSolver.signalSetter`, which writes a source value without touching the matrix.
