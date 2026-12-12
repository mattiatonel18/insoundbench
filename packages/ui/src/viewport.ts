/**
 * The part of the drawing shown by the editor: a zoom and the point of the drawing at the top left.
 * The drawing has no edges; the viewport only chooses what is shown in the canvas, which keeps the
 * aspect ratio of `BASE`. Pure functions, so they are tested without a browser.
 */
import type { Point } from './editor';

/** Size of the canvas in layout units at zoom 1. */
export const BASE = { width: 1200, height: 800 } as const;

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 8;
/** Factor of one step of the zoom buttons and keys. */
export const ZOOM_STEP = 1.25;

export interface Viewport {
  /** Left edge of the shown part, layout units. */
  x: number;
  /** Top edge of the shown part, layout units. */
  y: number;
  /** 1 shows `BASE` as it is; 2 shows half the width and half the height, twice as large. */
  zoom: number;
}

export const HOME: Viewport = { x: 0, y: 0, zoom: 1 };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** The rectangle of the drawing that the viewport shows. */
export function visibleRect(v: Viewport): Rect {
  return { x: v.x, y: v.y, width: BASE.width / v.zoom, height: BASE.height / v.zoom };
}

/** The value of the `viewBox` attribute of the canvas. */
export function viewBox(v: Viewport): string {
  const r = visibleRect(v);
  return `${r.x} ${r.y} ${r.width} ${r.height}`;
}

/**
 * Zooms by `factor`, keeping the point `focus` of the drawing at the same place on the screen (the
 * point under the mouse stays under the mouse).
 */
export function zoomAt(v: Viewport, factor: number, focus: Point): Viewport {
  const zoom = clampZoom(v.zoom * factor);
  if (zoom === v.zoom) return v;
  const ratio = v.zoom / zoom;
  return { zoom, x: focus.x - (focus.x - v.x) * ratio, y: focus.y - (focus.y - v.y) * ratio };
}

/** The centre of the shown part. */
export function centre(v: Viewport): Point {
  const r = visibleRect(v);
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

/** Moves the view by `dx`, `dy` layout units. */
export function panBy(v: Viewport, dx: number, dy: number): Viewport {
  return { ...v, x: v.x + dx, y: v.y + dy };
}

/**
 * The viewport that shows all of `bounds` with a margin, as large as it can be (never more than
 * `MAX_ZOOM`, and never zoomed in past 1 for a small drawing: a lone resistor is not blown up).
 * With no bounds it is `HOME`.
 */
export function fit(bounds: Rect | null, margin = 40): Viewport {
  if (bounds === null) return HOME;
  const width = bounds.width + 2 * margin;
  const height = bounds.height + 2 * margin;
  const zoom = clampZoom(Math.min(1, BASE.width / width, BASE.height / height));
  const shown = { width: BASE.width / zoom, height: BASE.height / zoom };
  return {
    zoom,
    x: bounds.x + bounds.width / 2 - shown.width / 2,
    y: bounds.y + bounds.height / 2 - shown.height / 2,
  };
}

/** Smallest rectangle that holds all the given rectangles, or null for none. */
export function union(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const r of rects) {
    left = Math.min(left, r.x);
    top = Math.min(top, r.y);
    right = Math.max(right, r.x + r.width);
    bottom = Math.max(bottom, r.y + r.height);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Zoom as a percentage for the display ("125 %"). */
export function zoomPercent(v: Viewport): string {
  return `${Math.round(v.zoom * 100)} %`;
}

/** The size of a step of the wheel as a zoom factor: one notch (100 units) is one `ZOOM_STEP`. */
export function wheelFactor(deltaY: number): number {
  return ZOOM_STEP ** (-deltaY / 100);
}
