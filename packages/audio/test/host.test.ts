import { describe, expect, it } from 'vitest';
import type { CircuitDefinition } from '../src/core';
import { EngineHost } from '../src/host';
import type { FromWorklet, LoadMessage } from '../src/protocol';

const FS = 48000;

/** A 1 kHz, 1 V sine through a 1 kOhm / 159 nF low-pass. */
const circuit: CircuitDefinition = {
  components: [
    { id: 'V1', type: 'core/sine-source', params: { amplitude: 1, frequency: 1000 } },
    { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
    { id: 'C1', type: 'core/capacitor', params: { capacitance: 159.1549e-9 } },
  ],
  nets: [
    {
      id: 'in',
      pins: [
        { component: 'V1', pin: 'plus' },
        { component: 'R1', pin: 'a' },
      ],
    },
    {
      id: 'out',
      pins: [
        { component: 'R1', pin: 'b' },
        { component: 'C1', pin: 'a' },
      ],
    },
    {
      id: 'gnd',
      pins: [
        { component: 'V1', pin: 'minus' },
        { component: 'C1', pin: 'b' },
      ],
    },
  ],
};

const load = (extra: Partial<LoadMessage> = {}): LoadMessage => ({
  type: 'load',
  circuit,
  output: 'out',
  oversampling: 1,
  ...extra,
});

function setup(): { host: EngineHost; replies: FromWorklet[] } {
  const replies: FromWorklet[] = [];
  return { host: new EngineHost(FS, (m) => replies.push(m)), replies };
}

/** Runs `blocks` blocks of 128 frames in stereo and returns the left channel. */
function run(host: EngineHost, blocks: number): Float32Array {
  const all = new Float32Array(blocks * 128);
  for (let b = 0; b < blocks; b++) {
    const left = new Float32Array(128);
    const right = new Float32Array(128);
    host.process([[]], [[left, right]]);
    expect(Array.from(right)).toEqual(Array.from(left));
    all.set(left, b * 128);
  }
  return all;
}

function peak(x: Float32Array): number {
  return x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
}

describe('EngineHost', () => {
  it('is silent until a circuit is loaded', () => {
    const { host } = setup();
    expect(host.playing).toBe(false);
    expect(peak(run(host, 2))).toBe(0);
  });

  it('plays a loaded circuit and answers ready', () => {
    const { host, replies } = setup();
    host.handle(load());
    expect(replies[0]).toEqual({ type: 'ready', latencySamples: 0 });
    expect(host.playing).toBe(true);
    const out = run(host, 100);
    // Gain of the low-pass at 1 kHz is 1/sqrt(2).
    expect(peak(out.subarray(6400))).toBeCloseTo(Math.SQRT1_2, 1);
  });

  it('reports the latency of oversampling', () => {
    const { host, replies } = setup();
    host.handle(load({ oversampling: 4 }));
    expect(replies[0]).toEqual({ type: 'ready', latencySamples: 28 });
  });

  it('sends stats about four times per second', () => {
    const { host, replies } = setup();
    host.handle(load());
    run(host, 376); // a little more than one second
    const stats = replies.filter((r) => r.type === 'stats');
    expect(stats.length).toBe(4);
    expect(stats[3]).toEqual({ type: 'stats', failedSteps: 0, totalSteps: 376 * 128 });
  });

  describe('lights', () => {
    const ledCircuit: CircuitDefinition = {
      components: [
        { id: 'V1', type: 'core/voltage-source', params: { voltage: 9 } },
        { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
        { id: 'D1', type: 'core/diode', params: { model: 'led' } },
      ],
      nets: [
        {
          id: 'gnd',
          pins: [
            { component: 'V1', pin: 'minus' },
            { component: 'D1', pin: 'cathode' },
          ],
        },
        {
          id: 'out',
          pins: [
            { component: 'V1', pin: 'plus' },
            { component: 'R1', pin: 'a' },
          ],
        },
        {
          id: 'd',
          pins: [
            { component: 'R1', pin: 'b' },
            { component: 'D1', pin: 'anode' },
          ],
        },
      ],
    };

    it('sends the mean current of each light with the stats', () => {
      const { host, replies } = setup();
      host.handle(load({ circuit: ledCircuit, lights: ['D1'] }));
      run(host, 100);
      const stats = replies.filter((r) => r.type === 'stats');
      const lights = stats[0] !== undefined && stats[0].type === 'stats' ? stats[0].lights : null;
      expect(lights !== null && lights !== undefined).toBe(true);
      const amps = lights!['D1']!;
      expect(amps > 5e-3 && amps < 8.5e-3).toBe(true);
    });

    it('sends no lights when there are none', () => {
      const { host, replies } = setup();
      host.handle(load());
      run(host, 100);
      expect(replies.some((r) => r.type === 'stats' && r.lights !== undefined)).toBe(false);
    });

    it('refuses a light that is not a component', () => {
      const { host, replies } = setup();
      host.handle(load({ lights: ['D9'] }));
      expect(host.playing).toBe(false);
      const reply = replies[0];
      expect(reply?.type).toBe('error');
      expect(reply?.type === 'error' ? reply.code : '').toBe('unknown-component');
    });
  });

  it('changes a parameter while playing', () => {
    const { host } = setup();
    host.handle(load());
    run(host, 50);
    host.handle({ type: 'param', component: 'R1', param: 'resistance', value: 100000 });
    const out = run(host, 100);
    expect(peak(out.subarray(6400))).toBeLessThan(0.1);
  });

  it('changes the output level while playing', () => {
    const { host } = setup();
    host.handle(load());
    const loud = peak(run(host, 100).subarray(6400));
    host.handle({ type: 'levels', outputScale: 0.5 });
    const quiet = peak(run(host, 100).subarray(6400));
    expect(quiet).toBeCloseTo(loud / 2, 2);
  });

  it('takes the audio input through an audio-input component', () => {
    const { host } = setup();
    const through: CircuitDefinition = {
      components: [
        { id: 'IN1', type: 'core/audio-input' },
        { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
        { id: 'R2', type: 'core/resistor', params: { resistance: 1000 } },
      ],
      nets: [
        {
          id: 'in',
          pins: [
            { component: 'IN1', pin: 'plus' },
            { component: 'R1', pin: 'a' },
          ],
        },
        {
          id: 'out',
          pins: [
            { component: 'R1', pin: 'b' },
            { component: 'R2', pin: 'a' },
          ],
        },
        {
          id: 'gnd',
          pins: [
            { component: 'IN1', pin: 'minus' },
            { component: 'R2', pin: 'b' },
          ],
        },
      ],
    };
    host.handle(
      load({ circuit: through, input: { component: 'IN1', param: 'signal' }, outputScale: 1 }),
    );
    const input = new Float32Array(128).fill(0.8);
    let last = 0;
    for (let b = 0; b < 3; b++) {
      const out = new Float32Array(128);
      host.process([[input]], [[out]]);
      last = out[127]!;
    }
    expect(last).toBeCloseTo(0.4, 3); // a divider by 2
    host.handle({ type: 'levels', inputScale: 2 });
    const out = new Float32Array(128);
    host.process([[input]], [[out]]);
    expect(out[127]).toBeCloseTo(0.8, 3);
  });

  it('stops: silence again', () => {
    const { host } = setup();
    host.handle(load());
    run(host, 10);
    host.handle({ type: 'stop' });
    expect(host.playing).toBe(false);
    expect(peak(run(host, 2))).toBe(0);
  });

  it('answers an error and plays nothing when the load fails', () => {
    const { host, replies } = setup();
    host.handle(load());
    host.handle(load({ output: 'nope' }));
    const error = replies[replies.length - 1]!;
    expect(error.type).toBe('error');
    if (error.type === 'error') {
      expect(error.during).toBe('load');
      expect(error.code).toBe('unknown-net');
    }
    expect(host.playing).toBe(false);
  });

  it('answers an error for a bad parameter and keeps playing', () => {
    const { host, replies } = setup();
    host.handle(load());
    host.handle({ type: 'param', component: 'R1', param: 'nope', value: 1 });
    const error = replies[replies.length - 1]!;
    expect(error.type).toBe('error');
    expect(host.playing).toBe(true);
  });

  it('reports a circuit without a unique solution', () => {
    const { host, replies } = setup();
    const floating: CircuitDefinition = {
      components: [
        { id: 'V1', type: 'core/voltage-source' },
        { id: 'V2', type: 'core/voltage-source' },
      ],
      nets: [
        {
          id: 'out',
          pins: [
            { component: 'V1', pin: 'plus' },
            { component: 'V2', pin: 'plus' },
          ],
        },
        {
          id: 'gnd',
          pins: [
            { component: 'V1', pin: 'minus' },
            { component: 'V2', pin: 'minus' },
          ],
        },
      ],
    };
    host.handle(load({ circuit: floating }));
    const error = replies[replies.length - 1]!;
    expect(error.type).toBe('error');
    if (error.type === 'error') expect(error.code).toBe('singular');
  });

  it('sends frames of probe data, in order, with their start sample', () => {
    const { host, replies } = setup();
    host.handle(load({ probes: ['in', 'out'] }));
    run(host, 16); // 2048 samples: two frames of 1024
    const frames = replies.filter((r) => r.type === 'scope');
    expect(frames.length).toBe(2);
    const [first, second] = frames;
    if (first?.type !== 'scope' || second?.type !== 'scope') throw new Error('not a scope frame');
    expect(first.nets).toEqual(['in', 'out']);
    expect(first.startSample).toBe(0);
    expect(second.startSample).toBe(1024);
    expect(first.data.length).toBe(2);
    expect(first.data[0]!.length).toBe(1024);
    expect(Math.max(...Array.from(first.data[0]!))).toBeGreaterThan(0.9); // the 1 V sine of the source
  });

  it('changes the probes while playing, and says so when a net does not exist', () => {
    const { host, replies } = setup();
    host.handle(load());
    run(host, 8);
    expect(replies.some((r) => r.type === 'scope')).toBe(false);
    host.handle({ type: 'probes', nets: ['out'] });
    run(host, 8);
    expect(replies.filter((r) => r.type === 'scope').length).toBe(1);
    host.handle({ type: 'probes', nets: ['nope'] });
    const error = replies[replies.length - 1]!;
    expect(error.type).toBe('error');
    if (error.type === 'error') expect(error.code).toBe('unknown-net');
    host.handle({ type: 'probes', nets: [] });
    const before = replies.length;
    run(host, 16);
    expect(replies.slice(before).some((r) => r.type === 'scope')).toBe(false);
  });
});
