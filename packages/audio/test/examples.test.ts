import { describe, expect, it } from 'vitest';
import relaxation from '../../../circuits/relaxation-oscillator.json';
import volumeTone from '../../../circuits/volume-tone.json';
import { createPluginRegistry, registerCorePlugins } from '../src/core';
import type { CircuitDefinition } from '../src/core';
import { AudioEngine } from '../src/engine';

const registry = createPluginRegistry();
registerCorePlugins(registry);
const FS = 48000;

/** Plays a sine through the example and returns the amplitude of the last half second. */
function gain(engine: AudioEngine, frequency: number): number {
  const input = new Float32Array(FS);
  for (let i = 0; i < input.length; i++) input[i] = Math.sin((2 * Math.PI * frequency * i) / FS);
  const out = new Float32Array(FS);
  engine.process(input, out);
  let peak = 0;
  for (let i = FS / 2; i < FS; i++) peak = Math.max(peak, Math.abs(out[i]!));
  return peak;
}

function engine(): AudioEngine {
  return new AudioEngine(volumeTone.circuit as unknown as CircuitDefinition, registry, {
    sampleRate: FS,
    input: { component: 'IN1', param: 'signal' },
    output: 'out',
    removeDc: false,
  });
}

describe('volume-tone.json', () => {
  it('the volume knob sets the level', () => {
    const e = engine();
    e.setParam('RV2', 'position', 0); // tone open
    e.setParam('RV1', 'position', 1);
    const full = gain(e, 200);
    e.setParam('RV1', 'position', 0.5);
    const half = gain(e, 200);
    e.setParam('RV1', 'position', 0);
    const off = gain(e, 200);
    expect(full).toBeGreaterThan(0.9);
    expect(half).toBeLessThan(full * 0.6);
    expect(off).toBeLessThan(0.01);
  });

  it('the tone knob takes away the highs and leaves the lows', () => {
    const e = engine();
    e.setParam('RV1', 'position', 1);
    e.setParam('RV2', 'position', 0);
    const open = gain(e, 5000);
    const openLow = gain(e, 200);
    e.setParam('RV2', 'position', 1);
    const closed = gain(e, 5000);
    const closedLow = gain(e, 200);
    expect(closed).toBeLessThan(open * 0.6);
    expect(closedLow).toBeGreaterThan(openLow * 0.9);
  });
});

describe('relaxation-oscillator.json', () => {
  it('oscillates at the frequency of the formula slowed down by the slew rate of the op-amp', () => {
    const e = new AudioEngine(relaxation.circuit as unknown as CircuitDefinition, registry, {
      sampleRate: FS,
      oversampling: 2,
      output: 'out',
      probes: ['out'],
      limiter: false,
    });
    const out = new Float32Array(FS);
    const probe = new Float32Array(FS);
    e.process(null, out, [probe]);
    expect(e.failedSteps).toBe(0);
    // Rising zero crossings after the first half second.
    const edges: number[] = [];
    for (let i = FS / 2; i < FS; i++) {
      const a = probe[i - 1]!;
      const b = probe[i]!;
      if (a < 0 && b >= 0) edges.push(i - 1 - a / (b - a));
    }
    const frequency = ((edges.length - 1) * FS) / (edges[edges.length - 1]! - edges[0]!);
    // The ideal comparator gives 4551 Hz; an OP07 (0.3 V/us) is slower: about 3 kHz.
    expect(frequency).toBeGreaterThan(2900);
    expect(frequency).toBeLessThan(3150);
    expect(Math.max(...probe.subarray(FS / 2))).toBeGreaterThan(8);
    expect(Math.min(...probe.subarray(FS / 2))).toBeLessThan(-8);
  });
});
