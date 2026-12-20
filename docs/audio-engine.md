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
- **Oversampling.** The solver runs `oversampling` steps per audio sample (`dt = 1 / (sampleRate × oversampling)`); the input is linearly interpolated between the audio samples (this lowers the highs of the input a little: 0.6 dB at 5 kHz and 1.3 dB at 10 kHz, from the straight line, which is a sinc² filter), and the output goes through a 56 × factor + 1 tap low-pass FIR (Blackman window, flat up to 0.45 of the output rate) and is decimated. It adds `latencySamples` of delay (28 samples with 2x or 4x, 0 with 1x). Diodes in hard clipping alias at 1x; the clipper test shows the aliasing falling by more than 4 times at 4x.
- **Limiter.** The output goes through a soft limiter (`limiter`, on by default): it does nothing up to 0.8 and bends smoothly toward 1 above, so a loud circuit never clips the sound card or hurts the ears. Turn it off in the options to measure the raw signal.
- **Convergence.** If a step does not converge (or gives a value that is not finite), the engine repeats the last good output for that step and counts it in `failedSteps`. `process` never throws and does not allocate memory.
- **Cost** (diode clipper, 128-sample blocks, measured in Node on the development machine): 1x about 9% of real time, 2x 16%, 4x 25%. Circuits with several op-amp stages cost more (see `docs/solver.md`).
- **Parameters.** `setParam` rebuilds and refactors the matrix, so it is meant for knobs and switches (once per block at most), not for audio-rate signals. The audio input uses `CircuitSolver.signalSetter`, which writes a source value without touching the matrix.

## In the browser

- `processor.ts` is the AudioWorklet entry point (registered as `insoundbench-engine`). It is bundled apart from the app (`import url from '.../processor.ts?worker&url'` in Vite) and loaded with `audioWorklet.addModule`. All the logic is in `EngineHost` (`host.ts`), which is tested without a browser.
- The main thread talks to it with the messages of `protocol.ts`: `load` (circuit, output net, oversampling), `param` (a knob or a switch), `stop`. The `load` message may list `lights` (components whose forward current lights an LED of the panel); the worklet then adds `lights` to each `stats`: the mean current of each one since the previous `stats`. The worklet answers `ready` (with the latency), `error` (code and message) and, four times per second, `stats` (failed steps out of the total). A failed `load` leaves silence, not the old circuit.
- In the editor, **Play** sends the circuit to the worklet. The input is the **Audio input** part (`core/audio-input`: a voltage source whose `signal`, hidden from the editor, the engine sets at every sample); what is heard is the net of the **Audio output** part (`core/audio-output`, one pin, it does not load the circuit). Without an Audio output, the net named `out` is heard and the circuit's own sources are the signal.
- If the circuit has an Audio input, the browser asks for the microphone or sound card (echo cancellation, noise suppression and automatic gain are off: an instrument is not a voice). The input device list also has **Test tone** (a 440 Hz sine), to try a circuit without an instrument or a microphone. You can choose the input device and, where the browser allows it (`setSinkId`), the output device. **Input level** is the volts that a full-scale sample gives (a guitar is about 0.1 to 1 V), **Volume** scales the output. Both change while playing (`levels` message). Use headphones: with speakers the input picks up the sound.
- While it plays, a change of a `live` parameter (a knob, a switch) is sent as `param`; any other change (a part added, a wire, a value that is not live) stops the sound, because the engine would have to be rebuilt, and a new engine would click.
- **Input sources.** The input of the circuit can be a microphone or sound card, a 440 Hz test tone, **white noise** (uniform, flat spectrum, two seconds in a loop; with the Spectrum tab of the circuit it shows how every frequency is treated at once), one of seven **guitar recordings** that come with the page (dry guitar from DryGuitarSamples, CC BY 4.0, in `packages/ui/public/samples/`, played in a loop), an audio file (played in a loop) or the **virtual guitar**: six plucked strings (Karplus-Strong, standard tuning E2 to E4, `guitar.ts`) played on the screen: the six strings are drawn, and you click one to pluck it or drag the mouse (or a finger) across several to strum them, the faster the harder (`GuitarStrings.svelte`, `stringPick.ts`). The keys 1 to 6 and a Strum button do the same without the pointer. A full-velocity pluck peaks at about 0.7 V before the input level.

## Measuring (probes and offline rendering)

- **Probes.** `EngineOptions.probes` (or `setProbes` while running, at most 8 nets) makes `process(input, output, probes)` also fill one buffer per probed net with the raw voltage in volts, once per audio sample, taken after the last simulation step. There is no DC removal, level, limiter or filter, so a probe is not delayed like the output (`latencySamples`).
- **In the worklet.** The `load` message can carry `probes`, and the `probes` message changes them. The worklet sends `scope` frames of 1024 samples per probed net (about 21 ms at 48 kHz); `startSample` counts the samples since the probes were chosen, so a missing frame can be seen. The arrays are transferred, not copied. An empty list stops the frames.
- **Offline.** `renderOffline(circuit, registry, options, input, { length, events, onProgress })` runs the same engine on a signal without the sound card, faster than real time, and returns the output, the probes, the failed steps and the latency. `events` changes parameters at a given sample (a sweep or a knob turned). `signal`, a function of time in seconds, replaces the input and is evaluated at every simulation step (`AudioEngine.setSignal`): the circuit gets an exact sine, without the loss of the straight line. The measurement tools use it, so their results are those of the circuit and not of the input path. The measurement tools (frequency response, distortion, tolerances) are built on it.
