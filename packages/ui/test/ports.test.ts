import { describe, expect, it } from 'vitest';
import type { CircuitDefinition } from '../src/core';
import { findPorts } from '../src/ports';

const net = (id: string, ...pins: string[]) => ({
  id,
  pins: pins.map((p) => ({ component: p.split('.')[0]!, pin: p.split('.')[1]! })),
});

describe('findPorts', () => {
  it('finds the audio input and the net of the audio output', () => {
    const circuit: CircuitDefinition = {
      components: [
        { id: 'IN1', type: 'core/audio-input' },
        { id: 'R1', type: 'core/resistor' },
        { id: 'OUT1', type: 'core/audio-output' },
      ],
      nets: [
        net('n1', 'IN1.plus', 'R1.a'),
        net('n2', 'R1.b', 'OUT1.signal'),
        net('gnd', 'IN1.minus'),
      ],
    };
    expect(findPorts(circuit)).toEqual({
      input: { component: 'IN1', param: 'signal' },
      output: 'n2',
    });
  });

  it('hears the net named out when there is no audio output', () => {
    const circuit: CircuitDefinition = {
      components: [{ id: 'R1', type: 'core/resistor' }],
      nets: [net('out', 'R1.a'), net('gnd', 'R1.b')],
    };
    expect(findPorts(circuit)).toEqual({ input: null, output: 'out' });
  });

  it('prefers the audio output over the net named out', () => {
    const circuit: CircuitDefinition = {
      components: [
        { id: 'R1', type: 'core/resistor' },
        { id: 'OUT1', type: 'core/audio-output' },
      ],
      nets: [net('out', 'R1.a'), net('x', 'R1.b', 'OUT1.signal')],
    };
    expect(findPorts(circuit).output).toBe('x');
  });

  it('finds nothing to hear in a circuit without an output', () => {
    const circuit: CircuitDefinition = {
      components: [{ id: 'R1', type: 'core/resistor' }],
      nets: [net('a', 'R1.a'), net('gnd', 'R1.b')],
    };
    expect(findPorts(circuit)).toEqual({ input: null, output: null });
  });
});
