import { describe, expect, it } from 'vitest';
import type { CircuitDefinition } from '../src/core';
import { diffCircuits } from '../src/live';
import type { ParamInfo } from '../src/live';

const info: ParamInfo = (type, param) => {
  if (type === 'core/resistor' && param === 'resistance') return { live: true, default: 1000 };
  if (type === 'core/diode' && param === 'model') return { live: false, default: 'silicon' };
  return undefined;
};

const base = (r: number | undefined, model?: string): CircuitDefinition => ({
  components: [
    { id: 'R1', type: 'core/resistor', ...(r === undefined ? {} : { params: { resistance: r } }) },
    { id: 'D1', type: 'core/diode', ...(model === undefined ? {} : { params: { model } }) },
  ],
  nets: [
    {
      id: 'a',
      pins: [
        { component: 'R1', pin: 'b' },
        { component: 'D1', pin: 'anode' },
      ],
    },
    { id: 'gnd', pins: [{ component: 'D1', pin: 'cathode' }] },
  ],
});

describe('diffCircuits', () => {
  it('sees no change, also when a default is written out', () => {
    expect(diffCircuits(base(undefined), base(1000), info)).toEqual({ kind: 'same' });
    expect(diffCircuits(base(1000, 'silicon'), base(undefined), info)).toEqual({ kind: 'same' });
  });

  it('reports the live parameters that changed', () => {
    expect(diffCircuits(base(undefined), base(4700), info)).toEqual({
      kind: 'params',
      changes: [{ component: 'R1', param: 'resistance', value: 4700 }],
    });
  });

  it('needs a restart for a parameter that is not live', () => {
    expect(diffCircuits(base(undefined), base(undefined, 'germanium'), info)).toEqual({
      kind: 'structure',
    });
  });

  it('needs a restart when components or connections change', () => {
    const fewer = base(undefined);
    fewer.components.pop();
    expect(diffCircuits(base(undefined), fewer, info)).toEqual({ kind: 'structure' });
    const rewired = base(undefined);
    rewired.nets[0]!.pins.pop();
    expect(diffCircuits(base(undefined), rewired, info)).toEqual({ kind: 'structure' });
    const retyped = base(undefined);
    retyped.components[0]!.type = 'core/capacitor';
    expect(diffCircuits(base(undefined), retyped, info)).toEqual({ kind: 'structure' });
  });

  it('does not care about the order of nets and pins', () => {
    const shuffled = base(undefined);
    shuffled.nets.reverse();
    shuffled.nets[1]!.pins.reverse();
    expect(diffCircuits(base(undefined), shuffled, info)).toEqual({ kind: 'same' });
  });
});
