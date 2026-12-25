import { describe, expect, it } from 'vitest';
import { pluckVelocity, stringAt, stringsCrossed } from '../src/stringPick';

const ys = [10, 30, 50, 70, 90, 110];

describe('stringsCrossed', () => {
  it('lists the strings in the order the pointer reaches them', () => {
    expect(stringsCrossed(0, 60, ys)).toEqual([0, 1, 2]);
    expect(stringsCrossed(120, 60, ys)).toEqual([5, 4, 3]);
  });

  it('counts a string once, and takes none when the pointer stays put', () => {
    expect(stringsCrossed(20, 20, ys)).toEqual([]);
    expect(stringsCrossed(0, 5, ys)).toEqual([]);
    expect(stringsCrossed(0, 10, ys)).toEqual([0]);
    expect(stringsCrossed(10, 0, ys)).toEqual([]);
    expect(stringsCrossed(10, 30, ys)).toEqual([1]);
  });
});

describe('stringAt', () => {
  it('finds the nearest string within reach', () => {
    expect(stringAt(52, ys, 6)).toBe(2);
    expect(stringAt(60, ys, 6)).toBe(-1);
    expect(stringAt(20, ys, 10)).toBe(0);
  });
});

describe('pluckVelocity', () => {
  it('goes from soft to full as the pointer is faster', () => {
    expect(pluckVelocity(0)).toBe(0.3);
    expect(pluckVelocity(Number.NaN)).toBe(0.3);
    expect(pluckVelocity(0.5)).toBeCloseTo(0.6, 6);
    expect(pluckVelocity(10)).toBe(1);
  });
});

describe('frets', () => {
  it('are chosen by the bottom row of keys, from the open string', async () => {
    const { fretOfKey, FRET_KEYS } = await import('../src/stringPick');
    expect(fretOfKey('z')).toBe(0);
    expect(fretOfKey('Z')).toBe(0);
    expect(fretOfKey('/')).toBe(9);
    expect(fretOfKey('q')).toBe(-1);
    expect(FRET_KEYS.length).toBe(10);
  });

  it('give the name of the note', async () => {
    const { noteAt } = await import('../src/stringPick');
    expect(noteAt('E2', 0)).toBe('E2');
    expect(noteAt('E2', 5)).toBe('A2');
    expect(noteAt('E2', 8)).toBe('C3');
    expect(noteAt('B3', 1)).toBe('C4');
    expect(noteAt('G3', 1)).toBe('G♯3');
    expect(noteAt('E4', 12)).toBe('E5');
    expect(noteAt('?', 3)).toBe('');
  });
});
