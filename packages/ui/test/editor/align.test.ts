import { describe, expect, it } from 'vitest';
import { GRID, addComponent, alignToGrid, emptySchematic, pinPosition } from '../../src/editor';
import type { Rotation } from '../../src/editor';
import { coreKinds, corePlugins } from '../../src/core';

const onGrid = (v: number): boolean => Math.abs(v / GRID - Math.round(v / GRID)) < 1e-9;
const rotations: Rotation[] = [0, 90, 180, 270];

describe('alignment of pins to the grid', () => {
  it('puts every pin of every core component on the grid, for every turn and mirror', () => {
    for (const plugin of corePlugins) {
      const kind = coreKinds(plugin.id)!;
      for (const rotation of rotations) {
        for (const mirrored of [false, true]) {
          for (const [x, y] of [
            [0, 0],
            [13, 27],
            [-41, 58],
          ] as const) {
            const at = alignToGrid(kind, { x, y, rotation, mirrored });
            for (const pin of kind.pins) {
              const q = pinPosition(kind, { ...at, rotation, mirrored }, pin.id);
              expect(onGrid(q.x) && onGrid(q.y)).toBe(true);
            }
          }
        }
      }
    }
  });

  it('moves a component by at most half a grid step per axis', () => {
    const kind = coreKinds('core/capacitor')!;
    const at = alignToGrid(kind, { x: 100, y: 100, rotation: 0, mirrored: false });
    expect(Math.abs(at.x - 100) <= GRID / 2 && Math.abs(at.y - 100) <= GRID / 2).toBe(true);
  });

  it('a capacitor and a resistor placed side by side meet at the same height', () => {
    const r = coreKinds('core/resistor')!;
    const c = coreKinds('core/capacitor')!;
    const ar = alignToGrid(r, { x: 100, y: 100, rotation: 0, mirrored: false });
    const ac = alignToGrid(c, { x: 160, y: 96, rotation: 0, mirrored: false });
    const rb = pinPosition(r, { ...ar, rotation: 0, mirrored: false }, 'b');
    const ca = pinPosition(c, { ...ac, rotation: 0, mirrored: false }, 'a');
    expect(rb.y).toBe(ca.y);
  });

  it('an added component keeps the position it is given', () => {
    const s = addComponent(emptySchematic, coreKinds, 'core/capacitor', { x: 5, y: 5 });
    expect(s.components[0]!.x).toBe(5);
  });
});
