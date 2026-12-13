import { describe, expect, it } from 'vitest';
import clipper from '../../../circuits/diode-clipper.json';
import bypassLed from '../../../circuits/clipper-bypass-led.json';
import lowpass from '../../../circuits/rc-lowpass.json';
import volumeTone from '../../../circuits/volume-tone.json';
import { panelControls } from '../src/panel';
import { findPorts } from '../src/ports';
import { coreKinds } from '../src/core';
import { fromFile, parseFile, toFile } from '../src/file';
import { solveOperatingPoint } from '../src/simulate';
import { analyze } from '../src/editor';

const circuit = (
  components: { id: string; type: string; params?: Record<string, number> }[],
  nets: { id: string; pins: string[] }[],
) => ({
  components,
  nets: nets.map((n) => ({
    id: n.id,
    pins: n.pins.map((p) => ({ component: p.split('.')[0]!, pin: p.split('.')[1]! })),
  })),
});

describe('solveOperatingPoint', () => {
  it('solves a divider', () => {
    const r = solveOperatingPoint(
      circuit(
        [
          { id: 'V1', type: 'core/voltage-source', params: { voltage: 9 } },
          { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
          { id: 'R2', type: 'core/resistor', params: { resistance: 2000 } },
        ],
        [
          { id: 'in', pins: ['V1.plus', 'R1.a'] },
          { id: 'mid', pins: ['R1.b', 'R2.a'] },
          { id: 'gnd', pins: ['V1.minus', 'R2.b'] },
        ],
      ),
    );
    if (!r.ok) throw new Error(r.message);
    const v = (n: string) => r.voltages.find((x) => x.net === n)!.volts;
    expect(v('in')).toBeCloseTo(9, 6);
    expect(v('mid')).toBeCloseTo(6, 6);
    expect(v('gnd')).toBe(0);
    expect(Math.abs(r.currents[0]!.amps)).toBeCloseTo(0.003, 6);
  });

  it('reports a circuit without a unique solution', () => {
    const r = solveOperatingPoint(
      circuit(
        [
          { id: 'V1', type: 'core/voltage-source' },
          { id: 'V2', type: 'core/voltage-source' },
        ],
        [
          { id: 'a', pins: ['V1.plus', 'V2.plus'] },
          { id: 'gnd', pins: ['V1.minus', 'V2.minus'] },
        ],
      ),
    );
    expect(r.ok).toBe(false);
  });
});

describe('example circuits', () => {
  it('opens diode-clipper.json as drawn and solves it', () => {
    const file = parseFile(JSON.stringify(clipper));
    const opened = fromFile(file, coreKinds);
    expect(opened.redrawn).toBe(false);
    const a = analyze(opened.schematic, coreKinds);
    expect(a.issues.filter((i) => i.severity === 'error').length).toBe(0);
    expect(toFile(opened.schematic, coreKinds, opened.extras).circuit).toEqual(file.circuit);
    const r = solveOperatingPoint(file.circuit);
    expect(r.ok).toBe(true);
  });

  it('opens rc-lowpass.json as drawn, with its audio ports', () => {
    const file = parseFile(JSON.stringify(lowpass));
    const opened = fromFile(file, coreKinds);
    expect(opened.redrawn).toBe(false);
    expect(findPorts(file.circuit)).toEqual({
      input: { component: 'IN1', param: 'signal' },
      output: 'out',
    });
    expect(solveOperatingPoint(file.circuit).ok).toBe(true);
  });

  it('opens volume-tone.json as drawn, with a knob for each potentiometer', () => {
    const file = parseFile(JSON.stringify(volumeTone));
    const opened = fromFile(file, coreKinds);
    expect(opened.redrawn).toBe(false);
    expect(panelControls(opened.schematic).map((c) => c.kind)).toEqual(['knob', 'knob']);
    expect(solveOperatingPoint(file.circuit).ok).toBe(true);
  });
});

describe('clipper-bypass-led.json', () => {
  it('opens as it was drawn, without issues, with the controls of a small pedal', () => {
    const opened = fromFile(parseFile(JSON.stringify(bypassLed)), coreKinds);
    expect(opened.redrawn).toBe(false);
    const issues = analyze(opened.schematic, coreKinds).issues;
    expect(issues).toEqual([]);
    const defaults = (type: string, param: string) =>
      type === 'core/diode' && param === 'model' ? 'silicon' : undefined;
    // A knob, the two switches, then the light: whatever the parts are called.
    expect(panelControls(opened.schematic, defaults).map((c) => c.kind)).toEqual([
      'knob',
      'switch',
      'switch',
      'led',
    ]);
  });
});
