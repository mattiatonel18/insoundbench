import { describe, expect, it } from 'vitest';
import { FORMAT_ID, FORMAT_VERSION, GROUND_NET, MAIN_LAYOUT_KEY, type CircuitFile } from '../src/index';

const rcLowPass: CircuitFile = {
  format: FORMAT_ID,
  formatVersion: FORMAT_VERSION,
  meta: { name: 'RC low-pass filter', description: 'First-order low-pass, cutoff about 1 kHz.' },
  circuit: {
    components: [
      { id: 'IN', type: 'core/input' },
      { id: 'R1', type: 'core/resistor', params: { resistance: 10000 } },
      { id: 'C1', type: 'core/capacitor', params: { capacitance: 1.6e-8 } },
      { id: 'OUT', type: 'core/output' },
    ],
    nets: [
      {
        id: 'in',
        pins: [
          { component: 'IN', pin: 'signal' },
          { component: 'R1', pin: 'a' },
        ],
      },
      {
        id: 'out',
        pins: [
          { component: 'R1', pin: 'b' },
          { component: 'C1', pin: 'a' },
          { component: 'OUT', pin: 'signal' },
        ],
      },
      { id: GROUND_NET, pins: [{ component: 'C1', pin: 'b' }] },
    ],
  },
  layout: {
    [MAIN_LAYOUT_KEY]: {
      components: {
        IN: { x: 0, y: 0, rotation: 0 },
        R1: { x: 100, y: 0, rotation: 0 },
        C1: { x: 200, y: 60, rotation: 90 },
        OUT: { x: 300, y: 0, rotation: 0 },
      },
    },
  },
};

describe('circuit file format', () => {
  it('is version 1', () => {
    expect(FORMAT_VERSION).toBe(1);
    expect(rcLowPass.formatVersion).toBe(1);
  });

  it('only connects components that exist', () => {
    const ids = new Set(rcLowPass.circuit.components.map((component) => component.id));
    for (const net of rcLowPass.circuit.nets) {
      for (const pin of net.pins) {
        expect(ids.has(pin.component)).toBe(true);
      }
    }
  });

  it('survives a JSON round trip', () => {
    expect(JSON.parse(JSON.stringify(rcLowPass))).toEqual(rcLowPass);
  });
});
