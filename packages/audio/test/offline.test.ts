import { describe, expect, it } from 'vitest';
import type { CircuitDefinition } from '../src/core';
import { createPluginRegistry, registerCorePlugins } from '../src/core';
import { AudioEngine } from '../src/engine';
import { renderOffline } from '../src/offline';

const registry = createPluginRegistry();
registerCorePlugins(registry);
const FS = 48000;

const p = (component: string, pin: string) => ({ component, pin });
const lowPass: CircuitDefinition = {
  components: [
    { id: 'IN1', type: 'core/audio-input' },
    { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
    { id: 'C1', type: 'core/capacitor', params: { capacitance: 159.1549e-9 } },
  ],
  nets: [
    { id: 'in', pins: [p('IN1', 'plus'), p('R1', 'a')] },
    { id: 'out', pins: [p('R1', 'b'), p('C1', 'a')] },
    { id: 'gnd', pins: [p('IN1', 'minus'), p('C1', 'b')] },
  ],
};
const options = {
  sampleRate: FS,
  input: { component: 'IN1', param: 'signal' },
  output: 'out',
  limiter: false,
  probes: ['in', 'out'],
};

function sine(frequency: number, count: number): Float32Array {
  const x = new Float32Array(count);
  for (let i = 0; i < count; i++) x[i] = Math.sin((2 * Math.PI * frequency * i) / FS);
  return x;
}

describe('renderOffline', () => {
  it('gives the same output as the engine does block by block', () => {
    const input = sine(700, 3000); // not a multiple of the block size
    const offline = renderOffline(lowPass, registry, options, input);
    const engine = new AudioEngine(lowPass, registry, options);
    const live = new Float32Array(3000);
    for (let i = 0; i < 3000; i += 128)
      engine.process(input.subarray(i, i + 128), live.subarray(i, i + 128));
    expect(Array.from(offline.output)).toEqual(Array.from(live));
    expect(offline.probes.length).toBe(2);
    expect(offline.probes[0]![500]).toBeCloseTo(input[500]!, 5);
    expect(offline.failedSteps).toBe(0);
    expect(offline.totalSteps).toBe(3000);
  });

  it('runs without an input for a given length', () => {
    const r = renderOffline(lowPass, registry, options, null, { length: 500 });
    expect(r.output.length).toBe(500);
    expect(Math.abs(r.output[499]!)).toBeLessThan(1e-9);
    expect(() => renderOffline(lowPass, registry, options, null)).toThrow(RangeError);
  });

  it('applies parameter changes at the sample they are given for, and reports progress', () => {
    const input = sine(1000, 9600);
    const progress: number[] = [];
    const r = renderOffline(lowPass, registry, options, input, {
      events: [{ at: 4800, component: 'R1', param: 'resistance', value: 100000 }],
      onProgress: (done) => progress.push(done),
    });
    const peak = (from: number, to: number): number =>
      r.output.subarray(from, to).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak(3000, 4700)).toBeGreaterThan(0.6);
    expect(peak(8000, 9600)).toBeLessThan(0.1);
    expect(progress[progress.length - 1]).toBe(1);
    expect(progress.every((v, i) => i === 0 || v > progress[i - 1]!)).toBe(true);
  });
});
