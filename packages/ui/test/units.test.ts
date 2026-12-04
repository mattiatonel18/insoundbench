import { describe, expect, it } from 'vitest';
import { formatSi, nearestInSeries, parseSi, seriesMantissas, stepInSeries } from '../src/units';

describe('formatSi', () => {
  it('uses prefixes and three significant digits', () => {
    expect(formatSi(4700, 'Ω')).toBe('4.7 kΩ');
    expect(formatSi(1e-7, 'F')).toBe('100 nF');
    expect(formatSi(2.2e-6, 'F')).toBe('2.2 µF');
    expect(formatSi(1e6, 'Ω')).toBe('1 MΩ');
    expect(formatSi(9, 'V')).toBe('9 V');
    expect(formatSi(0.001, 'A')).toBe('1 mA');
    expect(formatSi(1e-12, 'F')).toBe('1 pF');
    expect(formatSi(-0.5, 'V')).toBe('-500 mV');
    expect(formatSi(0, 'V')).toBe('0 V');
    expect(formatSi(100000)).toBe('100 k');
    expect(formatSi(5)).toBe('5');
  });

  it('moves to the next prefix when rounding reaches 1000', () => {
    expect(formatSi(999.9, 'Ω')).toBe('1 kΩ');
    expect(formatSi(999400, 'Ω')).toBe('999 kΩ');
  });
});

describe('parseSi', () => {
  it('reads plain numbers and exponents', () => {
    expect(parseSi('10')).toBe(10);
    expect(parseSi('0.5')).toBe(0.5);
    expect(parseSi('0,5')).toBe(0.5);
    expect(parseSi('1e-7')).toBe(1e-7);
    expect(parseSi('-3')).toBe(-3);
  });

  it('reads prefixes, with or without the unit', () => {
    expect(parseSi('4.7k')).toBe(4700);
    expect(parseSi('4.7 kΩ')).toBe(4700);
    expect(parseSi('100n')).toBe(1e-7);
    expect(parseSi('100nF')).toBe(1e-7);
    expect(parseSi('47u')).toBe(47e-6);
    expect(parseSi('47µF')).toBe(47e-6);
    expect(parseSi('1M')).toBe(1e6);
    expect(parseSi('1meg')).toBe(1e6);
    expect(parseSi('5m')).toBe(0.005);
    expect(parseSi('10 ohm')).toBe(10);
    expect(parseSi('9V')).toBe(9);
    expect(parseSi('440Hz')).toBe(440);
    expect(parseSi('1MHz')).toBe(1e6);
  });

  it('reads the notation with the prefix in place of the point', () => {
    expect(parseSi('4k7')).toBe(4700);
    expect(parseSi('2u2')).toBe(2.2e-6);
    expect(parseSi('4R7')).toBe(4.7);
    expect(parseSi('1M5')).toBe(1.5e6);
  });

  it('rejects what is not a number', () => {
    for (const text of ['', 'abc', 'k', '4.7.1k', '4.7k3', '1x', '--2']) {
      expect(parseSi(text)).toBe(null);
    }
  });

  it('reads back what formatSi writes', () => {
    for (const value of [1, 4700, 1e-7, 2.2e-6, 330000, 0.05, 1e9]) {
      const text = formatSi(value, 'Ω');
      expect(Math.abs((parseSi(text) ?? 0) / value - 1)).toBeLessThan(1e-9);
    }
  });
});

describe('series of preferred values', () => {
  it('have the right number of values, in order', () => {
    expect(seriesMantissas('E12').length).toBe(12);
    expect(seriesMantissas('E24').length).toBe(24);
    expect(seriesMantissas('E96').length).toBe(96);
    for (const name of ['E12', 'E24', 'E96'] as const) {
      const list = seriesMantissas(name);
      for (let i = 1; i < list.length; i++) expect(list[i]! > list[i - 1]!).toBe(true);
      expect(list[0]).toBe(1);
      expect(list[list.length - 1]! < 10).toBe(true);
    }
  });

  it('follow the geometric progression closely (the values are rounded)', () => {
    for (const [name, n] of [
      ['E12', 12],
      ['E24', 24],
      ['E96', 96],
    ] as const) {
      seriesMantissas(name).forEach((m, i) => {
        expect(Math.abs(m / 10 ** (i / n) - 1)).toBeLessThan(0.05);
      });
    }
  });

  it('steps up and down across decades', () => {
    expect(stepInSeries(4700, 1, 'E12')).toBe(5600);
    expect(stepInSeries(4700, -1, 'E12')).toBe(3900);
    expect(stepInSeries(8200, 1, 'E12')).toBe(10000);
    expect(stepInSeries(10000, -1, 'E12')).toBe(8200);
    expect(stepInSeries(1e-7, 1, 'E12')).toBe(1.2e-7);
    expect(stepInSeries(1e-7, -1, 'E12')).toBe(8.2e-8);
    expect(stepInSeries(1000, 1, 'E24')).toBe(1100);
    expect(stepInSeries(4990, 1, 'E96')).toBe(5110);
  });

  it('steps from a value that is not in the series to its neighbours', () => {
    expect(stepInSeries(5000, 1, 'E12')).toBe(5600);
    expect(stepInSeries(5000, -1, 'E12')).toBe(4700);
  });

  it('finds the nearest value', () => {
    expect(nearestInSeries(4800, 'E12')).toBe(4700);
    expect(nearestInSeries(5300, 'E12')).toBe(5600);
    expect(nearestInSeries(9800, 'E12')).toBe(10000);
    expect(nearestInSeries(1e-7, 'E12')).toBe(1e-7);
  });
});
