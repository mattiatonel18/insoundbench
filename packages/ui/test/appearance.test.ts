import { describe, expect, it } from 'vitest';
import { parseFile, toFile } from '../src/file';
import {
  darken,
  luminance,
  printedName,
  sanitizeAppearance,
  skinFor,
  withLook,
} from '../src/appearance';
import { PLAIN, STOMPBOX } from '../src/panelSkin';
import { emptySchematic } from '../src/editor/schematic';
import { coreKinds } from '../src/core';

describe('sanitizeAppearance', () => {
  it('keeps what is valid and leaves out the rest', () => {
    expect(
      sanitizeAppearance({
        caseColor: '#A02020',
        knobStyle: 'plastic',
        backplate: 'black-plastic',
        footswitch: 'stomp-large',
        label: '  Big Fuzz  ',
      }),
    ).toEqual({
      caseColor: '#a02020',
      knobStyle: 'plastic',
      backplate: 'black-plastic',
      footswitch: 'stomp-large',
      label: 'Big Fuzz',
    });
    expect(
      sanitizeAppearance({ caseColor: 'red', knobStyle: 'gold', backplate: 3, label: ' ' }),
    ).toBeUndefined();
    expect(sanitizeAppearance({ caseColor: '#123456', knobStyle: 'x' })).toEqual({
      caseColor: '#123456',
    });
  });

  it('is nothing for what is not an object, and cuts a long name', () => {
    for (const bad of [undefined, null, 'x', 4, [], ['#ffffff']]) {
      expect(sanitizeAppearance(bad)).toBeUndefined();
    }
    expect(sanitizeAppearance({ label: 'a'.repeat(100) })!.label!.length).toBe(32);
  });
});

describe('colors', () => {
  it('measures the luminance of white, black and a mid gray', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1, 6);
    expect(luminance('#000000')).toBe(0);
    expect(luminance('#808080')).toBeGreaterThan(0.2);
    expect(luminance('#808080')).toBeLessThan(0.25);
  });

  it('darkens towards black', () => {
    expect(darken('#ffffff', 0.5)).toBe('#808080');
    expect(darken('#a02020', 0)).toBe('#a02020');
    expect(darken('#a02020', 1)).toBe('#000000');
  });
});

describe('skinFor', () => {
  it('is the skin itself without a look', () => {
    expect(skinFor(STOMPBOX, undefined)).toBe(STOMPBOX);
  });

  it('puts the case color on the box, with text that can be read on it', () => {
    const dark = skinFor(PLAIN, { caseColor: '#202830' });
    expect(dark.vars.box).toBe('#202830');
    expect(dark.vars.text).toBe('#f2f5f8');
    const light = skinFor(PLAIN, { caseColor: '#f0e0a0' });
    expect(light.vars.text).toBe('#1b1b1b');
    expect(light.vars['box-edge']).not.toBe(light.vars.box);
    expect(light.detailed).toBe(true);
  });

  it('sets the knobs and the footswitch, and leaves the other colors of the skin', () => {
    const s = skinFor(STOMPBOX, {
      knobStyle: 'plastic',
      backplate: 'brushed-metal',
      footswitch: 'push-small',
    });
    expect(s.knobStyle).toBe('plastic');
    expect(s.backplate).toBe('brushed-metal');
    expect(s.footswitch).toBe('push-small');
    expect(s.vars.knob).toBe('#1d1f22');
    expect(s.vars.box).toBe(STOMPBOX.vars.box);
  });
});

describe('printedName', () => {
  it('is the name of the look, or of the circuit', () => {
    expect(printedName({ label: 'Big Fuzz' }, 'Circuit')).toBe('Big Fuzz');
    expect(printedName(undefined, 'Circuit')).toBe('Circuit');
    expect(printedName({ caseColor: '#ffffff' }, 'Circuit')).toBe('Circuit');
  });
});

describe('the look in a file', () => {
  const file = (appearance: unknown) =>
    JSON.stringify({
      format: 'insoundbench-circuit',
      formatVersion: 1,
      meta: { name: 'Look' },
      circuit: { components: [], nets: [] },
      appearance,
    });

  it('is read and written back', () => {
    const read = parseFile(file({ caseColor: '#336699', knobStyle: 'metal' }));
    expect(read.appearance).toEqual({ caseColor: '#336699', knobStyle: 'metal' });
    const written = toFile(emptySchematic, coreKinds, {
      meta: { name: 'Look' },
      appearance: read.appearance,
    });
    expect(written.appearance).toEqual({ caseColor: '#336699', knobStyle: 'metal' });
  });

  it('is refused when it is not an object, and a file without one is fine', () => {
    expect(() => parseFile(file('blue'))).toThrow();
    expect(parseFile(file(undefined)).appearance).toBeUndefined();
  });
});

describe('withLook', () => {
  it('changes a field and keeps the others', () => {
    const look = withLook({ caseColor: '#336699' }, { knobStyle: 'plastic' });
    expect(look).toEqual({ caseColor: '#336699', knobStyle: 'plastic' });
    expect(withLook(undefined, { footswitch: 'stomp-large' })).toEqual({
      footswitch: 'stomp-large',
    });
  });

  it('takes a field away, and is nothing when no field is left', () => {
    expect(withLook({ caseColor: '#336699', backplate: 'none' }, { caseColor: undefined })).toEqual(
      {
        backplate: 'none',
      },
    );
    expect(withLook({ caseColor: '#336699' }, { caseColor: undefined })).toBeUndefined();
  });

  it('does not take a value that is not valid', () => {
    expect(withLook({ knobStyle: 'metal' }, { caseColor: 'red' })).toEqual({ knobStyle: 'metal' });
    expect(withLook(undefined, { label: '   ' })).toBeUndefined();
  });
});
