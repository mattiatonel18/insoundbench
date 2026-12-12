import { describe, expect, it } from 'vitest';
import {
  BASE,
  HOME,
  MAX_ZOOM,
  MIN_ZOOM,
  ZOOM_STEP,
  centre,
  fit,
  panBy,
  union,
  viewBox,
  visibleRect,
  wheelFactor,
  zoomAt,
  zoomPercent,
} from '../src/viewport';

describe('viewport', () => {
  it('shows the whole canvas at zoom 1', () => {
    expect(viewBox(HOME)).toBe('0 0 1200 800');
    expect(zoomPercent(HOME)).toBe('100 %');
  });

  it('shows a smaller part when zoomed in', () => {
    const r = visibleRect({ x: 100, y: 50, zoom: 2 });
    expect(r).toEqual({ x: 100, y: 50, width: 600, height: 400 });
  });

  it('keeps the point under the mouse where it is', () => {
    const focus = { x: 400, y: 300 };
    const v = zoomAt(HOME, ZOOM_STEP, focus);
    expect(v.zoom).toBeCloseTo(1.25, 12);
    // The focus is at the same fraction of the shown part as before.
    const before = { fx: (focus.x - HOME.x) / BASE.width, fy: (focus.y - HOME.y) / BASE.height };
    const r = visibleRect(v);
    expect((focus.x - r.x) / r.width).toBeCloseTo(before.fx, 12);
    expect((focus.y - r.y) / r.height).toBeCloseTo(before.fy, 12);
  });

  it('zooms in and out to the same place', () => {
    const start = { x: -30, y: 20, zoom: 1.5 };
    const there = zoomAt(zoomAt(start, ZOOM_STEP, { x: 500, y: 200 }), 1 / ZOOM_STEP, {
      x: 500,
      y: 200,
    });
    expect(there.zoom).toBeCloseTo(start.zoom, 12);
    expect(there.x).toBeCloseTo(start.x, 9);
    expect(there.y).toBeCloseTo(start.y, 9);
  });

  it('stops at the limits of the zoom', () => {
    let v = HOME;
    for (let i = 0; i < 40; i++) v = zoomAt(v, ZOOM_STEP, { x: 0, y: 0 });
    expect(v.zoom).toBe(MAX_ZOOM);
    expect(zoomAt(v, ZOOM_STEP, { x: 5, y: 5 })).toBe(v);
    for (let i = 0; i < 80; i++) v = zoomAt(v, 1 / ZOOM_STEP, { x: 0, y: 0 });
    expect(v.zoom).toBe(MIN_ZOOM);
  });

  it('pans in layout units and keeps the centre consistent', () => {
    const v = panBy({ x: 10, y: 10, zoom: 2 }, -30, 5);
    expect(v).toEqual({ x: -20, y: 15, zoom: 2 });
    expect(centre(HOME)).toEqual({ x: 600, y: 400 });
  });

  it('turns a wheel notch into a zoom step, and back', () => {
    expect(wheelFactor(-100)).toBeCloseTo(ZOOM_STEP, 12);
    expect(wheelFactor(100)).toBeCloseTo(1 / ZOOM_STEP, 12);
    expect(wheelFactor(0)).toBe(1);
  });

  it('fits a drawing in the view, with a margin', () => {
    const bounds = { x: 100, y: 100, width: 2000, height: 600 };
    const v = fit(bounds);
    const r = visibleRect(v);
    expect(r.x).toBeLessThanOrEqual(bounds.x - 40 + 1e-9);
    expect(r.x + r.width).toBeGreaterThanOrEqual(bounds.x + bounds.width + 40 - 1e-9);
    expect(r.y).toBeLessThanOrEqual(bounds.y);
    expect(r.y + r.height).toBeGreaterThanOrEqual(bounds.y + bounds.height);
    // As large as it can be: the width is the limit.
    expect(r.width).toBeCloseTo(bounds.width + 80, 9);
  });

  it('does not blow up a small drawing, and shows a lone drawing in the middle', () => {
    const v = fit({ x: 500, y: 300, width: 40, height: 20 });
    expect(v.zoom).toBe(1);
    const c = centre(v);
    expect(c.x).toBeCloseTo(520, 9);
    expect(c.y).toBeCloseTo(310, 9);
    expect(fit(null)).toBe(HOME);
  });

  it('is limited by the lowest zoom for a very large drawing', () => {
    expect(fit({ x: 0, y: 0, width: 100000, height: 10 }).zoom).toBe(MIN_ZOOM);
  });

  it('joins rectangles', () => {
    expect(union([])).toBeNull();
    expect(
      union([
        { x: 0, y: 10, width: 5, height: 5 },
        { x: -4, y: 0, width: 2, height: 3 },
      ]),
    ).toEqual({ x: -4, y: 0, width: 9, height: 15 });
  });
});
