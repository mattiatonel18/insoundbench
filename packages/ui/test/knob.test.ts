import { describe, expect, it } from 'vitest';
import {
  DRAG_RANGE,
  KNOB_MAX_ANGLE,
  KNOB_MIN_ANGLE,
  arcPath,
  clamp01,
  dragValue,
  keyValue,
  knobAngle,
  percent,
  polar,
} from '../src/knob';
import type { PanelControl } from '../src/panel';
import { CELL, MARGIN, layoutPanel } from '../src/panelLayout';

describe('knob', () => {
  it('turns the value into an angle from -135 to 135 degrees', () => {
    expect(knobAngle(0)).toBe(KNOB_MIN_ANGLE);
    expect(knobAngle(1)).toBe(KNOB_MAX_ANGLE);
    expect(knobAngle(0.5)).toBe(0);
    expect(knobAngle(2)).toBe(KNOB_MAX_ANGLE);
    expect(knobAngle(-1)).toBe(KNOB_MIN_ANGLE);
  });

  it('places the pointer from straight up, clockwise', () => {
    const up = polar(10, 10, 5, 0);
    expect(up.x).toBeCloseTo(10, 9);
    expect(up.y).toBeCloseTo(5, 9);
    const right = polar(10, 10, 5, 90);
    expect(right.x).toBeCloseTo(15, 9);
    expect(right.y).toBeCloseTo(10, 9);
  });

  it('draws an arc, flagging a large one', () => {
    expect(arcPath(0, 0, 10, 0, 90)).toBe('M0 -10A10 10 0 0 1 10 0');
    expect(arcPath(0, 0, 10, -135, 135)).toContain(' 0 1 1 ');
  });

  it('moves with a vertical drag: up raises, a whole range in DRAG_RANGE pixels, and stops at the ends', () => {
    expect(dragValue(0.5, -DRAG_RANGE / 2)).toBeCloseTo(1, 9);
    expect(dragValue(0.5, DRAG_RANGE / 2)).toBeCloseTo(0, 9);
    expect(dragValue(0.5, -1000)).toBe(1);
    expect(dragValue(0.5, 1000)).toBe(0);
    expect(dragValue(0.3, 0)).toBe(0.3);
  });

  it('moves with the keys', () => {
    expect(keyValue(0.5, 'ArrowUp')).toBeCloseTo(0.51, 9);
    expect(keyValue(0.5, 'ArrowLeft')).toBeCloseTo(0.49, 9);
    expect(keyValue(0.5, 'ArrowUp', true)).toBeCloseTo(0.6, 9);
    expect(keyValue(0.95, 'PageUp')).toBe(1);
    expect(keyValue(0.05, 'PageDown')).toBe(0);
    expect(keyValue(0.4, 'Home')).toBe(0);
    expect(keyValue(0.4, 'End')).toBe(1);
    expect(keyValue(0.4, 'a')).toBeNull();
  });

  it('formats and clamps', () => {
    expect(percent(0.374)).toBe('37 %');
    expect(percent(5)).toBe('100 %');
    expect(clamp01(-3)).toBe(0);
  });
});

describe('panel layout', () => {
  const knob = (component: string): PanelControl => ({
    component,
    kind: 'knob',
    param: 'position',
    value: 0.5,
  });
  const sw = (component: string): PanelControl => ({
    component,
    kind: 'switch',
    param: 'closed',
    value: false,
  });
  const button = (component: string): PanelControl => ({
    component,
    kind: 'button',
    param: 'pressed',
    value: false,
  });

  it('puts the knobs first, three in a row, then the switches and buttons', () => {
    const layout = layoutPanel([
      sw('SW1'),
      knob('A'),
      knob('B'),
      button('PB1'),
      knob('C'),
      knob('D'),
    ]);
    const at = (id: string) => layout.items.find((i) => i.control.component === id)!;
    expect([at('A').row, at('A').column]).toEqual([0, 0]);
    expect([at('C').row, at('C').column]).toEqual([0, 2]);
    expect([at('D').row, at('D').column]).toEqual([1, 0]);
    // The others start on a new row after the knobs.
    expect([at('SW1').row, at('SW1').column]).toEqual([2, 0]);
    expect([at('PB1').row, at('PB1').column]).toEqual([2, 1]);
  });

  it('centres each control in its cell and sizes the panel to fit', () => {
    const layout = layoutPanel([knob('A'), knob('B')]);
    expect(layout.items[0]).toMatchObject({
      x: MARGIN + CELL.width / 2,
      y: MARGIN + CELL.height / 2,
    });
    expect(layout.items[1]!.x - layout.items[0]!.x).toBe(CELL.width);
    expect(layout.width).toBe(2 * MARGIN + 2 * CELL.width);
    expect(layout.height).toBe(2 * MARGIN + CELL.height);
  });

  it('keeps the order inside each group, and has a size with no controls', () => {
    const layout = layoutPanel([knob('B'), knob('A')]);
    expect(layout.items.map((i) => i.control.component)).toEqual(['B', 'A']);
    const empty = layoutPanel([]);
    expect(empty.items).toEqual([]);
    expect(empty.width).toBeGreaterThan(0);
  });
});
