import { describe, expect, it } from 'vitest';
import bypassLed from '../../../circuits/clipper-bypass-led.json';
import relaxation from '../../../circuits/relaxation-oscillator.json';
import volumeTone from '../../../circuits/volume-tone.json';
import { createPluginRegistry, registerCorePlugins } from '../src/core';
import type { CircuitDefinition } from '../src/core';
import { AudioEngine } from '../src/engine';

const registry = createPluginRegistry();
registerCorePlugins(registry);
const FS = 48000;

/**
 * The ids of the components of a type, in the order of the file. The tests find the parts by
 * what they are, not by their names, so renaming a part of an example does not break them.
 */
function idsOf(circuit: unknown, type: string): string[] {
  const { components } = circuit as CircuitDefinition;
  return components.filter((c) => c.type === type).map((c) => c.id);
}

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
  // The first potentiometer of the file is the volume, the second the tone.
  const [VOL = '', TONE = ''] = idsOf(volumeTone.circuit, 'core/potentiometer');

  it('the volume knob sets the level', () => {
    const e = engine();
    e.setParam(TONE, 'position', 0); // tone open
    e.setParam(VOL, 'position', 1);
    const full = gain(e, 200);
    e.setParam(VOL, 'position', 0.5);
    const half = gain(e, 200);
    e.setParam(VOL, 'position', 0);
    const off = gain(e, 200);
    expect(full).toBeGreaterThan(0.9);
    expect(half).toBeLessThan(full * 0.6);
    expect(off).toBeLessThan(0.01);
  });

  it('the tone knob takes away the highs and leaves the lows', () => {
    const e = engine();
    e.setParam(VOL, 'position', 1);
    e.setParam(TONE, 'position', 0);
    const open = gain(e, 5000);
    const openLow = gain(e, 200);
    e.setParam(TONE, 'position', 1);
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

describe('clipper-bypass-led.json', () => {
  const [LEVEL = ''] = idsOf(bypassLed.circuit, 'core/potentiometer');
  // The first change-over switch is the bypass, the second one lights the LED.
  const [BYPASS = '', STATUS = ''] = idsOf(bypassLed.circuit, 'core/switch-spdt');
  const LED =
    bypassLed.circuit.components.find((c) => c.type === 'core/diode' && c.params?.model === 'led')
      ?.id ?? '';

  const make = (): AudioEngine =>
    new AudioEngine(bypassLed.circuit as unknown as CircuitDefinition, registry, {
      sampleRate: FS,
      input: { component: 'IN1', param: 'signal' },
      output: 'out',
      removeDc: false,
      limiter: false,
    });
  const loud = (e: AudioEngine): number => {
    // Same sine as `gain`, but a bigger one: 2 V peak drives the diodes hard.
    const input = new Float32Array(FS);
    for (let i = 0; i < input.length; i++) input[i] = 2 * Math.sin((2 * Math.PI * 440 * i) / FS);
    const out = new Float32Array(FS);
    e.process(input, out);
    let peak = 0;
    for (let i = FS / 2; i < FS; i++) peak = Math.max(peak, Math.abs(out[i]!));
    return peak;
  };

  it('clips the signal when it is engaged and lets it through when it is bypassed', () => {
    const on = make();
    on.setParam(LEVEL, 'position', 1);
    const clipped = loud(on);
    const off = make();
    off.setParam(BYPASS, 'thrown', false);
    const clean = loud(off);
    expect(clean).toBeGreaterThan(1.9);
    expect(clipped).toBeGreaterThan(0.4);
    expect(clipped).toBeLessThan(0.8);
    expect(on.failedSteps + off.failedSteps).toBe(0);
  });

  it('lights the LED only while the Status switch is thrown', () => {
    const e = make();
    e.process(null, new Float32Array(480));
    const lit = e.portCurrent(LED);
    expect(lit).toBeGreaterThan(1e-3);
    expect(lit).toBeLessThan(2e-3);
    e.setParam(STATUS, 'thrown', false);
    e.process(null, new Float32Array(480));
    expect(Math.abs(e.portCurrent(LED))).toBeLessThan(1e-9);
  });
});
