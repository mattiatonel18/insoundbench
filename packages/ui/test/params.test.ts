import { describe, expect, it } from 'vitest';
import { corePlugins } from '../src/core';
import { controlFor, formatParam, paramValue, parseParam, summary } from '../src/params';

const plugin = (id: string) => corePlugins.find((p) => p.id === id)!;
const def = (type: string, param: string) => plugin(type).params.find((d) => d.id === param)!;

describe('parameters', () => {
  it('use the default when nothing is set', () => {
    expect(paramValue(def('core/resistor', 'resistance'), {})).toBe(1000);
    expect(paramValue(def('core/resistor', 'resistance'), { resistance: 4700 })).toBe(4700);
  });

  it('pick a control by kind', () => {
    expect(controlFor(def('core/switch', 'closed'))).toBe('toggle');
    expect(controlFor(def('core/potentiometer', 'taper'))).toBe('choice');
    expect(controlFor(def('core/potentiometer', 'position'))).toBe('slider');
    expect(controlFor(def('core/resistor', 'resistance'))).toBe('value');
    expect(controlFor(def('core/opamp', 'gain'))).toBe('value');
  });

  it('are read and kept within the allowed range', () => {
    const r = def('core/resistor', 'resistance');
    expect(parseParam(r, '4.7k')).toEqual({ ok: true, value: 4700 });
    expect(parseParam(r, 'nope')).toEqual({ ok: false });
    expect(parseParam(r, '1e15')).toEqual({ ok: true, value: r.max });
    expect(parseParam(r, '0')).toEqual({ ok: true, value: r.min });
    expect(parseParam(def('core/potentiometer', 'position'), '1.5')).toEqual({
      ok: true,
      value: 1,
    });
  });

  it('are shown with their unit', () => {
    expect(formatParam(def('core/capacitor', 'capacitance'), 1e-7)).toBe('100 nF');
    expect(formatParam(def('core/diode', 'model'), 'led')).toBe('led');
  });

  it('give a short summary to draw next to the component', () => {
    expect(summary(plugin('core/resistor').params, {})).toBe('1 kΩ');
    expect(summary(plugin('core/capacitor').params, { capacitance: 4.7e-8 })).toBe('47 nF');
    expect(summary(plugin('core/voltage-source').params, {})).toBe('9 V');
    expect(summary(plugin('core/diode').params, {})).toBe('silicon');
    expect(summary(plugin('core/potentiometer').params, { resistance: 100000 })).toBe('100 kΩ');
    expect(summary(plugin('core/opamp').params, {})).toBe('');
    expect(summary(plugin('core/switch').params, {})).toBe('');
  });

  it('every parameter of every core component can be edited and has a valid default', () => {
    for (const p of corePlugins) {
      for (const d of p.params) {
        const control = controlFor(d);
        expect(['toggle', 'choice', 'slider', 'value'].includes(control)).toBe(true);
        const value = paramValue(d, {});
        if (typeof value === 'number') {
          const parsed = parseParam(d, String(value));
          expect(parsed.ok).toBe(true);
        }
      }
    }
  });

  it('accept the slew rate in several units', () => {
    const slew = def('core/opamp', 'slew');
    expect(formatParam(slew, 5e5)).toBe('0.5 V/µs');
    expect(parseParam(slew, '13')).toEqual({ ok: true, value: 13e6 });
    expect(parseParam(slew, '0.5 V/us')).toEqual({ ok: true, value: 5e5 });
    expect(parseParam(slew, '0.5V/µs')).toEqual({ ok: true, value: 5e5 });
    expect(parseParam(slew, '2 V/ms')).toEqual({ ok: true, value: 2000 });
    expect(parseParam(slew, '500 kV/s')).toEqual({ ok: true, value: 5e5 });
    expect(parseParam(slew, '1 V/ns')).toEqual({ ok: true, value: 1e9 });
    expect(parseParam(slew, 'fast')).toEqual({ ok: false });
    expect(parseParam(slew, '1 V/day')).toEqual({ ok: false });
  });
});
