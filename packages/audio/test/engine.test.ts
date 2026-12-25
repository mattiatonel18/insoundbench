import { describe, expect, it } from 'vitest';
import type { CircuitDefinition } from '../src/core';
import { createPluginRegistry, registerCorePlugins } from '../src/core';
import { AudioEngine, decimationFilter, limit } from '../src/engine';
import type { EngineOptions } from '../src/engine';

const registry = createPluginRegistry();
registerCorePlugins(registry);

const SAMPLE_RATE = 48000;

function circuit(
  components: { id: string; type: string; params?: Record<string, number | string | boolean> }[],
  nets: Record<string, string[]>,
): CircuitDefinition {
  return {
    components,
    nets: Object.entries(nets).map(([id, pins]) => ({
      id,
      pins: pins.map((p) => ({ component: p.split('.')[0]!, pin: p.split('.')[1]! })),
    })),
  };
}

/** V (input) - R - out - C - gnd: a low-pass with the corner at 1 kHz. */
const lowPass = circuit(
  [
    { id: 'VIN', type: 'core/voltage-source', params: { voltage: 0 } },
    { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
    { id: 'C1', type: 'core/capacitor', params: { capacitance: 159.1549e-9 } },
  ],
  { in: ['VIN.plus', 'R1.a'], out: ['R1.b', 'C1.a'], gnd: ['VIN.minus', 'C1.b'] },
);

const base: EngineOptions = {
  sampleRate: SAMPLE_RATE,
  input: { component: 'VIN', param: 'voltage' },
  output: 'out',
};

function sine(frequency: number, amplitude: number, count: number): Float32Array {
  const x = new Float32Array(count);
  for (let i = 0; i < count; i++)
    x[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE);
  return x;
}

function run(engine: AudioEngine, input: Float32Array, block = input.length): Float32Array {
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i += block) {
    engine.process(input.subarray(i, i + block), out.subarray(i, i + block));
  }
  return out;
}

/** Amplitude of the component at `frequency` (Goertzel-like projection), over whole periods. */
function amplitudeAt(x: Float32Array, frequency: number, from: number): number {
  let re = 0;
  let im = 0;
  let n = 0;
  for (let i = from; i < x.length; i++, n++) {
    const phase = (2 * Math.PI * frequency * i) / SAMPLE_RATE;
    re += x[i]! * Math.cos(phase);
    im += x[i]! * Math.sin(phase);
  }
  return (2 * Math.hypot(re, im)) / n;
}

describe('AudioEngine', () => {
  it('passes the signal through the circuit: low-pass gain at the corner', () => {
    const engine = new AudioEngine(lowPass, registry, base);
    const out = run(engine, sine(1000, 1, 48000));
    expect(amplitudeAt(out, 1000, 24000)).toBeCloseTo(Math.SQRT1_2, 2);
    expect(engine.failedSteps).toBe(0);
  });

  it('gives the same result whatever the block size', () => {
    const input = sine(700, 0.5, 4800);
    const whole = run(new AudioEngine(lowPass, registry, { ...base, oversampling: 2 }), input);
    const small = run(new AudioEngine(lowPass, registry, { ...base, oversampling: 2 }), input, 37);
    const single = run(new AudioEngine(lowPass, registry, { ...base, oversampling: 2 }), input, 1);
    for (let i = 0; i < input.length; i++) {
      expect(small[i]).toBe(whole[i]);
      expect(single[i]).toBe(whole[i]);
    }
  });

  it('removes the DC voltage of the output', () => {
    const biased = circuit(
      [
        { id: 'VCC', type: 'core/voltage-source', params: { voltage: 9 } },
        { id: 'R1', type: 'core/resistor', params: { resistance: 10000 } },
        { id: 'R2', type: 'core/resistor', params: { resistance: 10000 } },
      ],
      { vcc: ['VCC.plus', 'R1.a'], out: ['R1.b', 'R2.a'], gnd: ['VCC.minus', 'R2.b'] },
    );
    const out = run(
      new AudioEngine(biased, registry, { sampleRate: SAMPLE_RATE, output: 'out' }),
      new Float32Array(100),
    );
    expect(Math.abs(out[99]!)).toBeLessThan(1e-9);
    const raw = run(
      new AudioEngine(biased, registry, {
        sampleRate: SAMPLE_RATE,
        output: 'out',
        removeDc: false,
        limiter: false,
      }),
      new Float32Array(100),
    );
    expect(raw[99]).toBeCloseTo(4.5, 6);
  });

  it('applies the input and output scales', () => {
    const engine = new AudioEngine(lowPass, registry, {
      ...base,
      inputScale: 2,
      outputScale: 0.5,
      limiter: false,
    });
    const out = run(engine, sine(100, 1, 48000));
    // At 100 Hz the gain is ~1: 1 * 2 V in, 0.5 units out per volt.
    expect(amplitudeAt(out, 100, 24000)).toBeCloseTo(0.995, 2);
  });

  it('changes the levels while running', () => {
    const engine = new AudioEngine(lowPass, registry, { ...base, limiter: false });
    const loud = run(engine, sine(100, 1, 24000));
    engine.setLevels({ outputScale: 0.5 });
    const quiet = run(engine, sine(100, 1, 24000));
    expect(amplitudeAt(quiet, 100, 12000)).toBeCloseTo(amplitudeAt(loud, 100, 12000) / 2, 2);
    expect(() => engine.setLevels({ inputScale: -1 })).toThrow(RangeError);
    expect(() => engine.setLevels({ outputScale: Number.NaN })).toThrow(RangeError);
  });

  it('changes a parameter while running', () => {
    const engine = new AudioEngine(lowPass, registry, base);
    const before = run(engine, sine(1000, 1, 24000));
    engine.setParam('R1', 'resistance', 10000);
    const after = run(engine, sine(1000, 1, 24000));
    expect(amplitudeAt(after, 1000, 12000)).toBeLessThan(amplitudeAt(before, 1000, 12000) / 5);
  });

  it('writes silence without input and is not fooled by non-finite samples', () => {
    const engine = new AudioEngine(lowPass, registry, base);
    const out = new Float32Array(64);
    engine.process(null, out);
    expect(out.every((v) => v === 0)).toBe(true);
    const bad = new Float32Array(64).fill(Number.NaN);
    engine.process(bad, out);
    expect(out.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('keeps the last good value and counts the steps that do not converge', () => {
    const clipper = circuit(
      [
        { id: 'VIN', type: 'core/voltage-source', params: { voltage: 0 } },
        { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
        { id: 'D1', type: 'core/diode' },
        { id: 'D2', type: 'core/diode' },
      ],
      {
        in: ['VIN.plus', 'R1.a'],
        out: ['R1.b', 'D1.anode', 'D2.cathode'],
        gnd: ['VIN.minus', 'D1.cathode', 'D2.anode'],
      },
    );
    const engine = new AudioEngine(clipper, registry, {
      ...base,
      solver: { newton: { maxIterations: 1 } },
    });
    const out = run(engine, sine(1000, 20, 4800));
    expect(engine.failedSteps).toBeGreaterThan(0);
    expect(out.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('rejects bad options', () => {
    expect(() => new AudioEngine(lowPass, registry, { ...base, sampleRate: 0 })).toThrow(
      RangeError,
    );
    expect(() => new AudioEngine(lowPass, registry, { ...base, oversampling: 3 as 2 })).toThrow(
      RangeError,
    );
    expect(() => new AudioEngine(lowPass, registry, { ...base, output: 'nope' })).toThrow();
    expect(
      () =>
        new AudioEngine(lowPass, registry, {
          ...base,
          input: { component: 'X', param: 'voltage' },
        }),
    ).toThrow();
  });
});

describe('oversampling', () => {
  const clipper = circuit(
    [
      { id: 'VIN', type: 'core/voltage-source', params: { voltage: 0 } },
      { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
      { id: 'D1', type: 'core/diode' },
      { id: 'D2', type: 'core/diode' },
    ],
    {
      in: ['VIN.plus', 'R1.a'],
      out: ['R1.b', 'D1.anode', 'D2.cathode'],
      gnd: ['VIN.minus', 'D1.cathode', 'D2.anode'],
    },
  );

  it('has a filter with DC gain 1 and a known delay', () => {
    const taps = decimationFilter(4);
    expect(taps.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    const engine = new AudioEngine(lowPass, registry, { ...base, oversampling: 4 });
    expect(engine.latencySamples).toBe(28);
    expect(new AudioEngine(lowPass, registry, base).latencySamples).toBe(0);
  });

  it('keeps the response of a linear circuit', () => {
    for (const factor of [2, 4] as const) {
      const engine = new AudioEngine(lowPass, registry, { ...base, oversampling: factor });
      const out = run(engine, sine(1000, 1, 48000));
      expect(amplitudeAt(out, 1000, 24000)).toBeCloseTo(Math.SQRT1_2, 2);
    }
  });

  it('reduces the aliasing of a clipper', () => {
    // 9 kHz: the 3rd harmonic (27 kHz) folds to 21 kHz at 48 kHz.
    const input = sine(9000, 5, 48000);
    const alias = (factor: 1 | 2 | 4): number =>
      amplitudeAt(
        run(new AudioEngine(clipper, registry, { ...base, oversampling: factor }), input),
        21000,
        24000,
      );
    const a1 = alias(1);
    const a4 = alias(4);
    expect(a1).toBeGreaterThan(1e-3);
    expect(a4).toBeLessThan(a1 / 4);
  });
});

describe('limiter', () => {
  it('does not touch what is below the knee and bends what is above', () => {
    expect(limit(0.5)).toBe(0.5);
    expect(limit(-0.8)).toBe(-0.8);
    expect(limit(0.9)).toBeLessThan(0.9);
    expect(limit(100)).toBeLessThanOrEqual(1);
    expect(limit(-100)).toBeGreaterThanOrEqual(-1);
    // Continuous, and increasing, around the knee.
    expect(Math.abs(limit(0.8 + 1e-9) - 0.8)).toBeLessThan(1e-8);
    expect(limit(1.5)).toBeGreaterThan(limit(1.2));
  });

  it('keeps the output of the engine inside +-1, unless it is turned off', () => {
    const loud = { ...base, inputScale: 20 };
    const out = run(new AudioEngine(lowPass, registry, loud), sine(100, 1, 4800));
    expect(out.every((v) => Math.abs(v) <= 1)).toBe(true);
    const raw = run(
      new AudioEngine(lowPass, registry, { ...loud, limiter: false }),
      sine(100, 1, 4800),
    );
    expect(raw.some((v) => Math.abs(v) > 1)).toBe(true);
  });
});

describe('switches', () => {
  const p = (component: string, pin: string) => ({ component, pin });
  const throughSwitch = (closed: boolean): CircuitDefinition => ({
    components: [
      { id: 'IN1', type: 'core/audio-input' },
      { id: 'S1', type: 'core/switch', params: { closed } },
      { id: 'OUT1', type: 'core/audio-output' },
    ],
    nets: [
      { id: 'in', pins: [p('IN1', 'plus'), p('S1', 'a')] },
      { id: 'out', pins: [p('S1', 'b'), p('OUT1', 'signal')] },
      { id: 'gnd', pins: [p('IN1', 'minus')] },
    ],
  });
  const options: EngineOptions = {
    ...base,
    input: { component: 'IN1', param: 'signal' },
    limiter: false,
  };

  it('an open switch between the input and the output is silent', () => {
    const out = run(new AudioEngine(throughSwitch(false), registry, options), sine(440, 1, 4800));
    expect(out.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThan(1e-6);
  });

  it('closing it while playing lets the sound through, and opening it cuts it off', () => {
    const engine = new AudioEngine(throughSwitch(false), registry, options);
    const peak = (x: Float32Array): number =>
      x.subarray(2400).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak(run(engine, sine(440, 1, 4800)))).toBeLessThan(1e-6);
    engine.setParam('S1', 'closed', true);
    expect(peak(run(engine, sine(440, 1, 4800)))).toBeCloseTo(1, 2);
    engine.setParam('S1', 'closed', false);
    expect(peak(run(engine, sine(440, 1, 4800)))).toBeLessThan(1e-6);
  });
});

describe('probes', () => {
  it('measure the raw voltage of nets, once per audio sample', () => {
    const engine = new AudioEngine(lowPass, registry, { ...base, probes: ['in', 'out'] });
    expect(engine.probes).toEqual(['in', 'out']);
    const input = sine(1000, 1, 4800);
    const output = new Float32Array(4800);
    const probes = [new Float32Array(4800), new Float32Array(4800)];
    engine.process(input, output, probes);
    expect(probes[0]![100]).toBeCloseTo(input[100]!, 5); // the source is the input
    // The low-pass gain at the corner is 0.707, so the probe of `out` agrees with the output.
    expect(amplitudeAt(probes[1]!, 1000, 2400)).toBeCloseTo(Math.SQRT1_2, 2);
    expect(probes[1]![200]).toBeCloseTo(output[200]!, 5);
  });

  it('see the voltage as it is: no DC removal', () => {
    const biased = circuit(
      [
        { id: 'VCC', type: 'core/voltage-source', params: { voltage: 9 } },
        { id: 'R1', type: 'core/resistor', params: { resistance: 10000 } },
        { id: 'R2', type: 'core/resistor', params: { resistance: 10000 } },
      ],
      { vcc: ['VCC.plus', 'R1.a'], out: ['R1.b', 'R2.a'], gnd: ['VCC.minus', 'R2.b'] },
    );
    const engine = new AudioEngine(biased, registry, {
      sampleRate: SAMPLE_RATE,
      output: 'out',
      probes: ['vcc', 'out'],
    });
    const probes = [new Float32Array(10), new Float32Array(10)];
    engine.process(null, new Float32Array(10), probes);
    expect(probes[0]![9]).toBeCloseTo(9, 5);
    expect(probes[1]![9]).toBeCloseTo(4.5, 5);
  });

  it('can be changed while running, and refuse a net that does not exist', () => {
    const engine = new AudioEngine(lowPass, registry, base);
    expect(engine.probes).toEqual([]);
    engine.setProbes(['in']);
    expect(() => engine.setProbes(['in', 'nope'])).toThrow();
    expect(engine.probes).toEqual(['in']); // unchanged
    expect(() => engine.setProbes(Array.from({ length: 9 }, () => 'in'))).toThrow(RangeError);
  });

  it('follow the oversampling: the same values at 1x, 2x and 4x for a linear circuit', () => {
    const input = sine(300, 1, 2400);
    const peak = (factor: 1 | 2 | 4): number => {
      const e = new AudioEngine(lowPass, registry, {
        ...base,
        oversampling: factor,
        probes: ['out'],
      });
      const probes = [new Float32Array(2400)];
      e.process(input, new Float32Array(2400), probes);
      return amplitudeAt(probes[0]!, 300, 1200);
    };
    expect(peak(2)).toBeCloseTo(peak(1), 2);
    expect(peak(4)).toBeCloseTo(peak(1), 2);
  });
});

describe('a bypassed footswitch', () => {
  /** The guitar, a footswitch with a diode clipper between send and ret, a load and the output. */
  const clipper = (engaged: boolean) =>
    circuit(
      [
        { id: 'IN1', type: 'core/audio-input' },
        { id: 'FS1', type: 'core/footswitch', params: { engaged } },
        { id: 'R1', type: 'core/resistor', params: { resistance: 4700 } },
        { id: 'D1', type: 'core/diode' },
        { id: 'D2', type: 'core/diode' },
        { id: 'C1', type: 'core/capacitor', params: { capacitance: 1e-7 } },
        { id: 'V1', type: 'core/voltage-source', params: { voltage: 9 } },
        { id: 'R3', type: 'core/resistor', params: { resistance: 1000 } },
        { id: 'D3', type: 'core/diode' },
        { id: 'R9', type: 'core/resistor', params: { resistance: 100000 } },
        { id: 'OUT1', type: 'core/audio-output' },
      ],
      {
        gnd: ['IN1.minus', 'D1.cathode', 'D2.anode', 'C1.b', 'V1.minus', 'D3.cathode', 'R9.b'],
        in: ['IN1.plus', 'FS1.in'],
        send: ['FS1.send', 'R1.a'],
        mid: ['R1.b', 'D1.anode', 'D2.cathode', 'C1.a', 'FS1.ret'],
        bat: ['V1.plus', 'R3.a'],
        la: ['R3.b', 'FS1.lamp_a'],
        lb: ['FS1.lamp_b', 'D3.anode'],
        out: ['FS1.out', 'R9.a', 'OUT1.signal'],
      },
    );

  const options: EngineOptions = {
    sampleRate: SAMPLE_RATE,
    input: { component: 'IN1', param: 'signal' },
    output: 'out',
    limiter: false,
    removeDc: false,
  };

  /** Runs blocks of a sine, calling `between` after each; gives all the output. */
  function play(engine: AudioEngine, blocks: number, between: (block: number) => void): number[] {
    const all: number[] = [];
    const input = new Float32Array(128);
    const output = new Float32Array(128);
    let k = 0;
    for (let b = 0; b < blocks; b++) {
      for (let i = 0; i < 128; i++)
        input[i] = 0.6 * Math.sin((2 * Math.PI * 220 * k++) / SAMPLE_RATE);
      engine.process(input, output);
      all.push(...output);
      between(b);
    }
    return all;
  }

  it('is left out of the calculation, and comes back when it is engaged again', () => {
    const engine = new AudioEngine(clipper(true), registry, options);
    expect(engine.activeComponents).toBe(11);
    engine.setParam('FS1', 'engaged', false);
    expect(engine.activeComponents).toBe(4);
    engine.setParam('FS1', 'engaged', true);
    expect(engine.activeComponents).toBe(11);
  });

  it('starts cut off if the footswitch is bypassed from the start', () => {
    const engine = new AudioEngine(clipper(false), registry, options);
    expect(engine.activeComponents).toBe(4);
  });

  it('sounds the same as when nothing is left out, switching on and off while playing', () => {
    const toggle = (b: number): boolean => Math.floor(b / 6) % 2 === 0;
    const run = (prune: boolean): number[] => {
      const engine = new AudioEngine(clipper(true), registry, { ...options, prune });
      const out = play(engine, 36, (b) => engine.setParam('FS1', 'engaged', toggle(b + 1)));
      expect(engine.failedSteps).toBe(0);
      return out;
    };
    const pruned = run(true);
    const full = run(false);
    // After a switch the parts that were cut off start from rest (a real pedal stays biased while
    // it is bypassed, and so does this), so look at the last blocks of each stretch, once settled.
    let worst = 0;
    for (let n = 0; n < full.length; n++) {
      if (Math.floor(n / 128) % 6 < 3) continue;
      worst = Math.max(worst, Math.abs(pruned[n]! - full[n]!));
    }
    expect(worst).toBeLessThan(1e-3);
    // The clipper clips: engaged the output is lower than the 0.6 of the input.
    const engagedPeak = Math.max(...pruned.slice(0, 6 * 128).map(Math.abs));
    expect(engagedPeak).toBeLessThan(0.55);
  });

  it('keeps the LED, the probes and the parameters of a part that is cut off', () => {
    const engine = new AudioEngine(clipper(true), registry, { ...options, probes: ['mid', 'out'] });
    const probes = [new Float32Array(128), new Float32Array(128)];
    const input = new Float32Array(128).fill(0.3);
    const output = new Float32Array(128);
    engine.process(input, output, probes);
    expect(Math.abs(engine.portCurrent('D3'))).toBeGreaterThan(1e-4);
    engine.setParam('FS1', 'engaged', false);
    engine.setParam('R1', 'resistance', 10000); // R1 is cut off: it is remembered, no error
    engine.process(input, output, probes);
    expect(engine.portCurrent('D3')).toBe(0);
    expect(probes[0]![127]).toBe(0);
    expect(probes[1]![127]).toBeCloseTo(0.3, 2);
    expect(() => engine.setParam('NOPE', 'resistance', 1)).toThrow();
    engine.setParam('FS1', 'engaged', true);
    engine.process(input, output, probes);
    expect(Math.abs(engine.portCurrent('D3'))).toBeGreaterThan(1e-4);
  });
});
