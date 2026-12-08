import { describe, expect, it } from 'vitest';
import { registerCorePlugins } from '../../src/components';
import type { CircuitDefinition } from '../../src/format';
import { CircuitSolver, createPluginRegistry } from '../../src/solver';

const registry = createPluginRegistry();
registerCorePlugins(registry);

/** IN1 - R1 - out - R2 - gnd, with an audio output probe on `out`. */
const circuit: CircuitDefinition = {
  components: [
    { id: 'IN1', type: 'core/audio-input' },
    { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
    { id: 'R2', type: 'core/resistor', params: { resistance: 3000 } },
    { id: 'OUT1', type: 'core/audio-output' },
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
        { component: 'OUT1', pin: 'signal' },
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

describe('audio ports', () => {
  it('the input sets the voltage of its source and the output does not load the circuit', () => {
    const solver = new CircuitSolver(circuit, registry);
    const set = solver.signalSetter('IN1', 'signal');
    solver.solveDc();
    expect(solver.netVoltage('out')).toBeCloseTo(0, 12);
    set(1);
    solver.step();
    expect(solver.netVoltage('in')).toBeCloseTo(1, 6);
    expect(solver.netVoltage('out')).toBeCloseTo(0.75, 6); // divider 3k / 4k
  });

  it('the signal parameter is hidden from the editor', () => {
    const params = registry.get('core/audio-input')!.params;
    expect(params.find((p) => p.id === 'signal')?.hidden).toBe(true);
    expect(registry.get('core/audio-output')!.pins.length).toBe(1);
  });
});
