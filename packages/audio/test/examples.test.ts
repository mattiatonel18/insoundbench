import { describe, expect, it } from 'vitest';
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
