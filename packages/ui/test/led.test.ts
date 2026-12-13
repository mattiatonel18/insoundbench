import { describe, expect, it } from 'vitest';
import { LED_DIM, LED_FULL, ledBrightness } from '../src/led';

describe('ledBrightness', () => {
  it('is dark without current, or with a current that is too small or not a number', () => {
    expect(ledBrightness(0)).toBe(0);
    expect(ledBrightness(LED_DIM)).toBe(0);
    expect(ledBrightness(-1)).toBe(0);
    expect(ledBrightness(Number.NaN)).toBe(0);
  });

  it('is full from the full current up', () => {
    expect(ledBrightness(LED_FULL)).toBeCloseTo(1, 12);
    expect(ledBrightness(1)).toBe(1);
  });

  it('grows with the current, on a log scale', () => {
    const levels = [1e-4, 1e-3, 5e-3].map(ledBrightness);
    expect(levels[0]! > 0 && levels[0]! < levels[1]! && levels[1]! < levels[2]!).toBe(true);
    expect(ledBrightness(Math.sqrt(LED_DIM * LED_FULL))).toBeCloseTo(0.5, 12);
  });
});
