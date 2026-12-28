import { describe, expect, it } from 'vitest';
import example from '../../../circuits/jfet-tremolo.json';
import { renderOffline } from '../../audio/src/offline';
import type { CircuitDefinition } from '../src/core';
import { coreKinds, createPluginRegistry, registerCorePlugins } from '../src/core';
import { fromFile, parseFile } from '../src/file';
import { pedalIssues } from '../src/pedalboard';
import { findPorts } from '../src/ports';

/**
 * `circuits/jfet-tremolo.json`: an op-amp oscillator drives the gate of a JFET that shunts the
 * signal. The tests check that the level really swells and fades, that Depth sets how much, and that
 * Rate sets the speed of the oscillator.
 */
const file = parseFile(JSON.stringify(example));
const registry = createPluginRegistry();
registerCorePlugins(registry);
const FS = 48000;

function with_(params: Record<string, number>): CircuitDefinition {
  const copy = JSON.parse(JSON.stringify(file.circuit)) as CircuitDefinition;
  for (const [id, position] of Object.entries(params)) {
    const part = copy.components.find((c) => c.id === id)!;
    part.params = { ...part.params, position };
  }
  return copy;
}

function netOf(circuit: CircuitDefinition, component: string, pin: string): string {
  return circuit.nets.find((n) => n.pins.some((p) => p.component === component && p.pin === pin))!.id;
}

function run(circuit: CircuitDefinition, seconds: number) {
  const ports = findPorts(circuit);
  if (ports.input === null || ports.output === null) throw new Error('no audio ports');
  return renderOffline(
    circuit,
    registry,
    {
      sampleRate: FS,
      oversampling: 1,
      input: ports.input,
      output: ports.output,
      probes: [netOf(circuit, 'U2', 'out')],
      limiter: false,
    },
    null,
    { length: Math.round(seconds * FS), signal: (t) => 0.05 * Math.sin(2 * Math.PI * 440 * t) },
  );
}

/** Swing in dB of the level of the output, in blocks of 40 ms, after the first 1.5 seconds. */
function swingDb(output: Float32Array): number {
  const block = Math.round(0.04 * FS);
  const levels: number[] = [];
  for (let start = Math.round(1.5 * FS); start + block <= output.length; start += block) {
    let peak = 0;
    for (let i = start; i < start + block; i++) peak = Math.max(peak, Math.abs(output[i]!));
    levels.push(peak);
  }
  return 20 * Math.log10(Math.max(...levels) / Math.max(Math.min(...levels), 1e-9));
}

/** Frequency of the oscillator, from the rising crossings of its middle value. */
function oscillatorHertz(probe: Float32Array): number {
  const edges: number[] = [];
  for (let i = Math.round(1.5 * FS) + 1; i < probe.length; i++) {
    if (probe[i - 1]! < 4.5 && probe[i]! >= 4.5) edges.push(i);
  }
  if (edges.length < 3) return 0;
  return ((edges.length - 1) * FS) / (edges[edges.length - 1]! - edges[0]!);
}

describe('jfet-tremolo.json', () => {
  it('opens as a drawing and can be a pedal', () => {
    expect(fromFile(file, coreKinds).redrawn).toBe(false);
    expect(pedalIssues(file)).toEqual([]);
  });

  it('has Rate, Depth and Level on the panel', () => {
    expect(file.panel?.controls?.map((c) => c.target.component)).toEqual(['Rate', 'Depth', 'Level']);
  });

  it('swells and fades the level, as much as Depth says', () => {
    const none = run(with_({ Depth: 0 }), 3);
    expect(none.failedSteps).toBe(0);
    expect(swingDb(none.output)).toBeLessThan(3);
    const some = run(with_({ Depth: 0.7 }), 3);
    expect(some.failedSteps).toBe(0);
    expect(swingDb(some.output)).toBeGreaterThan(20);
  }, 30_000);

  it('runs the oscillator at a few hertz, faster with Rate', () => {
    const slow = oscillatorHertz(run(with_({ Rate: 0.2 }), 4).probes[0]!);
    const middle = oscillatorHertz(run(with_({ Rate: 0.5 }), 4).probes[0]!);
    expect(slow).toBeGreaterThan(1.5);
    expect(slow).toBeLessThan(3);
    expect(middle).toBeGreaterThan(2.5);
    expect(middle).toBeLessThan(4);
    expect(middle).toBeGreaterThan(slow);
  }, 30_000);
});
