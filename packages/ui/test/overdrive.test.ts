import { describe, expect, it } from 'vitest';
import example from '../../../circuits/op-amp-overdrive.json';
import type { CircuitDefinition } from '../src/core';
import { coreKinds } from '../src/core';
import { fromFile, parseFile } from '../src/file';
import { measureResponsePoint } from '../src/measure';
import { pedalIssues } from '../src/pedalboard';
import { solveOperatingPoint } from '../src/simulate';

/**
 * `circuits/op-amp-overdrive.json`: a non-inverting op-amp stage with antiparallel silicon diodes in
 * the feedback loop. The tests check the bias, that Drive raises the gain of small signals, that big
 * signals are clipped by the diodes, and that Tone and Level do their jobs.
 */
const file = parseFile(JSON.stringify(example));

function with_(params: Record<string, number>): CircuitDefinition {
  const copy = JSON.parse(JSON.stringify(file.circuit)) as CircuitDefinition;
  for (const [id, position] of Object.entries(params)) {
    const part = copy.components.find((c) => c.id === id)!;
    part.params = { ...part.params, position };
  }
  return copy;
}

function gain(circuit: CircuitDefinition, frequency: number, amplitude: number): number {
  const r = measureResponsePoint(circuit, frequency, amplitude, 1);
  if (!r.ok) throw new Error(`could not measure: ${r.reason}`);
  return r.point.gainDb;
}

describe('op-amp-overdrive.json', () => {
  it('opens as a drawing and can be a pedal', () => {
    expect(fromFile(file, coreKinds).redrawn).toBe(false);
    expect(pedalIssues(file)).toEqual([]);
  });

  it('has Drive, Tone and Level on the panel', () => {
    const targets = file.panel?.controls?.map((c) => c.target.component);
    expect(targets).toEqual(['Drive', 'Tone', 'Level']);
  });

  it('biases the output at half the supply', () => {
    const op = solveOperatingPoint(file.circuit);
    if (!op.ok) throw new Error(op.message);
    const out = file.circuit.nets.find((n) => n.pins.some((p) => p.component === 'U1' && p.pin === 'out'))!;
    expect(Math.abs(op.voltages.find((x) => x.net === out.id)!.volts - 4.5)).toBeLessThan(0.2);
  });

  it('raises the gain of small signals with Drive', () => {
    const g = [0, 0.3, 0.6, 1].map((d) => gain(with_({ Drive: d }), 1000, 0.01));
    for (let i = 1; i < g.length; i++) expect(g[i]!).toBeGreaterThan(g[i - 1]! + 2);
    expect(g[3]! - g[0]!).toBeGreaterThan(8);
  });

  it('clips big signals: the gain falls a lot when the input grows', () => {
    const c = with_({ Drive: 1 });
    expect(gain(c, 1000, 0.01) - gain(c, 1000, 0.3)).toBeGreaterThan(12);
  });

  it('Tone darkens the highs and Level sets the output', () => {
    const dark = gain(with_({ Tone: 0 }), 8000, 0.01);
    const bright = gain(with_({ Tone: 1 }), 8000, 0.01);
    expect(bright - dark).toBeGreaterThan(5);
    const quiet = gain(with_({ Level: 0.2 }), 1000, 0.01);
    const loud = gain(with_({ Level: 0.9 }), 1000, 0.01);
    expect(loud - quiet).toBeGreaterThan(3);
  }, 30_000);
});
