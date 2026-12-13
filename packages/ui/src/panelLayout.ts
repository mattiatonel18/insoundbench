/**
 * Where the controls of the front panel go. The placement is automatic and simple: the knobs
 * first, in rows, then the switches and the buttons, in rows too. Each control has its label
 * under it.
 */
import type { PanelControl } from './panel';

/** Size of the cell of a control, in panel units. */
export const CELL = { width: 96, height: 112 } as const;
/** Space around the controls. */
export const MARGIN = 16;
/** Controls in a row. */
export const PER_ROW = 3;
/** A control that is placed by hand snaps to this grid, in panel units. */
export const SNAP = 8;
/** The nearest centre of a control that is inside the panel, on the grid of `SNAP`. */
export function snapPosition(x: number, y: number): { x: number; y: number } {
  const clamp = (value: number, min: number): number =>
    Math.max(min, Math.round(value / SNAP) * SNAP);
  return {
    x: clamp(x, MARGIN + CELL.width / 2),
    y: clamp(y, MARGIN + CELL.height / 2),
  };
}

export interface PanelItem {
  control: PanelControl;
  /** Centre of the cell of the control. */
  x: number;
  y: number;
  /** True if a person placed the control (its `position`), false if the layout did. */
  custom: boolean;
  /** Row and column, from 0 (of the automatic slot, also for a control placed by hand). */
  row: number;
  column: number;
}

export interface PanelLayout {
  width: number;
  height: number;
  items: PanelItem[];
}

/** Places the controls: the knobs first, then the switches and the buttons, `perRow` in a row. */
export function layoutPanel(controls: readonly PanelControl[], perRow = PER_ROW): PanelLayout {
  const knobs = controls.filter((c) => c.kind === 'knob');
  const others = controls.filter((c) => c.kind !== 'knob');
  const items: PanelItem[] = [];
  let row = 0;
  for (const group of [knobs, others]) {
    group.forEach((control, i) => {
      const column = i % perRow;
      const r = row + Math.floor(i / perRow);
      const custom = control.position !== undefined;
      items.push({
        control,
        custom,
        row: r,
        column,
        x: control.position?.x ?? MARGIN + CELL.width * column + CELL.width / 2,
        y: control.position?.y ?? MARGIN + CELL.height * r + CELL.height / 2,
      });
    });
    row += Math.ceil(group.length / perRow);
  }
  const columns = Math.min(perRow, Math.max(1, controls.length));
  // The panel is as big as the automatic slots need, and bigger if a control was placed outside.
  const width = Math.max(
    2 * MARGIN + CELL.width * columns,
    ...items.map((item) => item.x + CELL.width / 2 + MARGIN),
  );
  const height = Math.max(
    2 * MARGIN + CELL.height * Math.max(1, row),
    ...items.map((item) => item.y + CELL.height / 2 + MARGIN),
  );
  return { width, height, items };
}
