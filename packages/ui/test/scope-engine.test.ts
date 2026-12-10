import { describe, expect, it } from 'vitest';
import type { CircuitDefinition } from '../src/core';
import { EngineHost } from '../../audio/src/host';
import type { FromWorklet } from '../../audio/src/protocol';
import { ScopeBuffer, computeScopeView } from '../src/scope';

const FS = 48000;

/** A 1 kHz, 1 V sine through a 1 kOhm / 159 nF low-pass: the output is 0.707 V, 45° behind. */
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

describe('engine frames on the oscilloscope', () => {
  it('fills the buffer without gaps and measures both nets', () => {
    const buffer = new ScopeBuffer(FS / 2);
    const host = new EngineHost(FS, (m: FromWorklet) => {
      if (m.type === 'scope') buffer.push(m.nets, m.startSample, m.data);
    });
    host.handle({
      type: 'load',
      circuit,
      output: 'out',
      oversampling: 1,
      probes: ['in', 'out'],
    });
    for (let b = 0; b < 400; b++) {
      host.process([[]], [[new Float32Array(128), new Float32Array(128)]]);
    }
    // 400 blocks of 128 samples: 50 frames of 1024, all contiguous.
    expect(buffer.length).toBe(400 * 128 > buffer.capacity ? buffer.capacity : 400 * 128);
    const view = computeScopeView(
      buffer,
      {
        timePerDiv: 0.0005,
        voltsPerDiv: 'auto',
        coupling: 'dc',
        trigger: { edge: 'rising', level: 0 },
      },
      FS,
      500,
    )!;
    expect(view.triggered).toBe(true);
    const [input, output] = view.traces;
    expect(input!.net).toBe('in');
    expect(input!.measurement.peakToPeak).toBeCloseTo(2, 1);
    expect(output!.measurement.peakToPeak).toBeCloseTo(1.414, 1);
    expect(view.voltsPerDiv).toBe(0.5);
  });
});
