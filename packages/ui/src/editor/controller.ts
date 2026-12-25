import { EPSILON, GRID, samePoint, snap, snapPoint } from './geometry';
import type { Point, Rotation as PlacedRotation } from './geometry';
import type { Editor } from './history';
import {
  allItems,
  componentBounds,
  hitTest,
  isConnectionPoint,
  itemsInRect,
  nearestConnectionPoint,
  normalizedRect,
  sameItem,
} from './hit';
import type { Hit } from './hit';
import { moveWithWires } from './follow';
import { groupBounds, mirrorItems, pasteSnapshot, pivotOf, rotateItems, snapshotOf } from './group';
import type { Snapshot } from './group';
import type { KindInfo, KindLookup } from './kinds';
import {
  alignToGrid,
  addComponent,
  addLabel,
  addWire,
  mirrorComponent,
  moveComponent,
  nextComponentId,
  removeItems,
  renameComponent,
  rotateComponent,
  setParam,
  setTextPlacement,
  EditorError,
} from './schematic';
import type { ItemRef, ParamValue, Schematic, TextKind } from './schematic';

export type Tool =
  | { kind: 'select' }
  | { kind: 'place'; type: string }
  | { kind: 'wire' }
  | { kind: 'label'; name: string };

export type Selection = Hit;

/** Distance within which a wire or a label snaps to a pin, a wire end or a label. */
export const MAGNET_RADIUS = 10;

export interface KeyInput {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

/** Shift + letter chooses a component to place. */
const PLACE_KEYS: Readonly<Record<string, string>> = {
  r: 'core/resistor',
  c: 'core/capacitor',
  l: 'core/inductor',
  d: 'core/diode',
  p: 'core/potentiometer',
  s: 'core/switch',
  v: 'core/voltage-source',
};

/** A copied component, ready to paste. */
interface Copied {
  type: string;
  x: number;
  y: number;
  rotation: PlacedRotation;
  mirrored: boolean;
  params: Record<string, ParamValue>;
}

/** How far a paste without a pointer position lands from the original, in schematic units. */
const PASTE_OFFSET = 20;

/** A gesture that moves the selected parts. */
interface Drag {
  /** What the pointer took hold of; the others follow it. */
  anchor: Hit;
  /** Set when the anchor is a component, to keep its pins on the grid. */
  component: {
    kind: KindInfo;
    rotation: PlacedRotation;
    mirrored: boolean;
    x: number;
    y: number;
  } | null;
  grab: Point;
  dx: number;
  dy: number;
}

/** The rubber band being drawn on empty space. */
interface Band {
  from: Point;
  to: Point;
  /** True if the parts it takes are added to the selection instead of replacing it. */
  additive: boolean;
}

/** A name or a value dragged by hand lands on a multiple of this (schematic units). */
const TEXT_SNAP = 5;

/** A rubber band smaller than this (schematic units) is a click. */
const MIN_BAND = 4;

/**
 * Turns pointer and keyboard input into edits. It knows nothing about the DOM: the view gives it
 * positions in schematic coordinates and draws what it exposes (`tool`, `selection`, `cursor`,
 * `wireStart`, `drag`). Each gesture is one step of the undo history.
 */
export class EditorController {
  readonly editor: Editor;
  tool: Tool = { kind: 'select' };
  /** The main selected part (the one the parameter panel shows when it is alone). */
  selection: Selection | null = null;
  /** The other selected parts, when there are several (Shift+click, a rubber band, Ctrl+A). */
  others: Selection[] = [];
  /** Where the next wire segment starts, while a wire is being drawn. */
  wireStart: Point | null = null;
  /**
   * The selection being dragged: `id`, `x` and `y` are the grabbed component's position so far (when
   * it is one), `dx` and `dy` how far all the selected parts have moved.
   */
  drag: { id: string; x: number; y: number; dx: number; dy: number } | null = null;
  /** The rubber band being drawn, as a rectangle. */
  band: { x: number; y: number; width: number; height: number; crossing: boolean } | null = null;

  /** The name or value being dragged: where its center is so far. */
  textDrag: { id: string; which: TextKind; x: number; y: number } | null = null;

  private textState: { id: string; which: TextKind; grab: Point; center: Point } | null = null;
  private pointer: Point | null = null;
  private clipboard: Copied | null = null;
  private pastes = 0;
  /** Several parts that were copied: the parts and the centre of the group. */
  private groupClipboard: { snapshot: Snapshot; centre: Point } | null = null;
  private dragState: Drag | null = null;
  private bandState: Band | null = null;
  private readonly kinds: KindLookup;
  private readonly listeners = new Set<() => void>();

  constructor(editor: Editor, kinds: KindLookup) {
    this.editor = editor;
    this.kinds = kinds;
    editor.subscribe(() => {
      this.dropStaleSelection();
      this.notify();
    });
  }

  /** The snapped position the current tool would act on, for drawing a preview. */
  get cursor(): Point | null {
    if (this.pointer === null) return null;
    switch (this.tool.kind) {
      case 'place': {
        const kind = this.kinds(this.tool.type);
        return kind === undefined ? null : this.placePosition(kind, this.pointer);
      }
      case 'wire':
      case 'label':
        return this.snapToConnection(this.pointer);
      default:
        return null;
    }
  }

  get schematic(): Schematic {
    return this.editor.schematic;
  }

  setTool(tool: Tool): void {
    this.tool = tool;
    this.wireStart = null;
    this.dragState = null;
    this.drag = null;
    this.bandState = null;
    this.band = null;
    if (tool.kind !== 'select') this.setSelected([]);
    this.notify();
  }

  /** All the selected parts, the main one first. */
  get selected(): Selection[] {
    return this.selection === null ? [] : [this.selection, ...this.others];
  }

  /** Replaces the selection; the first part becomes the main one. */
  setSelected(items: readonly Selection[]): void {
    this.selection = items[0] ?? null;
    this.others = items.slice(1);
  }

  /** Selects every part of the drawing. */
  selectAll(): void {
    this.setSelected(allItems(this.editor.schematic));
    this.notify();
  }

  pointerMove(p: Point): void {
    this.pointer = p;
    const t = this.textState;
    if (t !== null) {
      this.textDrag = {
        id: t.id,
        which: t.which,
        x: snap(t.center.x + (p.x - t.grab.x), TEXT_SNAP),
        y: snap(t.center.y + (p.y - t.grab.y), TEXT_SNAP),
      };
      this.notify();
      return;
    }
    const d = this.dragState;
    if (d !== null) {
      if (d.component !== null) {
        const k = d.component;
        const at = alignToGrid(k.kind, {
          x: k.x + (p.x - d.grab.x),
          y: k.y + (p.y - d.grab.y),
          rotation: k.rotation,
          mirrored: k.mirrored,
        });
        d.dx = at.x - k.x;
        d.dy = at.y - k.y;
      } else {
        d.dx = snap(p.x - d.grab.x, GRID);
        d.dy = snap(p.y - d.grab.y, GRID);
      }
      const k = d.component;
      this.drag = {
        id: d.anchor.id,
        x: k === null ? 0 : k.x + d.dx,
        y: k === null ? 0 : k.y + d.dy,
        dx: d.dx,
        dy: d.dy,
      };
    }
    const band = this.bandState;
    if (band !== null) {
      band.to = p;
      this.band = { ...normalizedRect(band.from, band.to), crossing: band.to.x < band.from.x };
    }
    this.notify();
  }

  /** Call when the pointer leaves the drawing, to hide the previews. */
  pointerLeave(): void {
    this.pointer = null;
    this.notify();
  }

  /** `additive` is Shift or Ctrl held: the part under the pointer is added to the selection or taken off it. */
  pointerDown(p: Point, additive = false): void {
    this.pointer = p;
    switch (this.tool.kind) {
      case 'select':
        this.selectAt(p, additive);
        break;
      case 'place':
        this.placeAt(this.tool.type, p);
        break;
      case 'wire':
        this.wireClick(p);
        break;
      case 'label': {
        const name = this.tool.name;
        const at = this.snapToConnection(p);
        this.editor.apply((s) => addLabel(s, at, name));
        break;
      }
    }
    this.notify();
  }

  pointerUp(p: Point): void {
    this.pointer = p;
    const t = this.textState;
    if (t !== null) {
      const moved = this.textDrag;
      this.textState = null;
      this.textDrag = null;
      const c = this.editor.schematic.components.find((x) => x.id === t.id);
      const kind = c === undefined ? undefined : this.kinds(c.type);
      if (moved !== null && c !== undefined && kind !== undefined) {
        const body = componentBounds(kind, c);
        const dx = moved.x - (body.x + body.width / 2);
        const dy = moved.y - (body.y + body.height / 2);
        if (moved.x !== t.center.x || moved.y !== t.center.y) {
          this.editor.apply((s) => setTextPlacement(s, t.id, t.which, { dx, dy }));
        }
      }
      this.notify();
      return;
    }
    const d = this.dragState;
    if (d !== null) {
      this.dragState = null;
      this.drag = null;
      if (d.dx !== 0 || d.dy !== 0) {
        const items = this.selected;
        this.editor.apply((s) => moveWithWires(s, this.kinds, items, d.dx, d.dy));
      }
    }
    const band = this.bandState;
    if (band !== null) {
      this.bandState = null;
      this.band = null;
      const rect = normalizedRect(band.from, band.to);
      if (rect.width >= MIN_BAND || rect.height >= MIN_BAND) {
        const crossing = band.to.x < band.from.x;
        const found = itemsInRect(this.editor.schematic, this.kinds, rect, crossing);
        const kept = band.additive
          ? this.selected.filter((i) => !found.some((f) => sameItem(f, i)))
          : [];
        this.setSelected([...kept, ...found]);
      }
    }
    this.notify();
  }

  doubleClick(): void {
    if (this.tool.kind === 'wire') {
      this.wireStart = null;
      this.notify();
    }
  }

  /** Returns true if the key was used (the view should then prevent the default action). */
  key(input: KeyInput): boolean {
    const command = input.ctrlKey === true || input.metaKey === true;
    const key = input.key.toLowerCase();
    if (command && key === 'z') {
      if (input.shiftKey === true) this.editor.redo();
      else this.editor.undo();
      return true;
    }
    if (command && key === 'y') {
      this.editor.redo();
      return true;
    }
    if (command && key === 'a') {
      this.selectAll();
      return true;
    }
    if (command && key === 'c') return this.copySelection();
    if (command && key === 'v') return this.paste();
    if (command) return false;
    switch (input.key) {
      case 'Escape':
        if (this.textState !== null) {
          this.textState = null;
          this.textDrag = null;
        } else if (this.dragState !== null || this.bandState !== null) {
          this.dragState = null;
          this.drag = null;
          this.bandState = null;
          this.band = null;
        } else if (this.wireStart !== null) this.wireStart = null;
        else if (this.tool.kind !== 'select') this.setTool({ kind: 'select' });
        else this.setSelected([]);
        this.notify();
        return true;
      case 'ArrowLeft':
        return this.nudge(-GRID, 0);
      case 'ArrowRight':
        return this.nudge(GRID, 0);
      case 'ArrowUp':
        return this.nudge(0, -GRID);
      case 'ArrowDown':
        return this.nudge(0, GRID);
      case 'Delete':
      case 'Backspace':
        return this.deleteSelection();
      default:
        break;
    }
    if (input.shiftKey === true) {
      const type = PLACE_KEYS[key];
      if (type === undefined || this.kinds(type) === undefined) return false;
      this.setTool({ kind: 'place', type });
      return true;
    }
    if (key === 'g') {
      this.setTool({ kind: 'label', name: 'gnd' });
      return true;
    }
    if (key === 'w') {
      this.setTool({ kind: 'wire' });
      return true;
    }
    if (key === 'r') return this.rotateSelection();
    if (key === 'm') return this.mirrorSelection();
    return false;
  }

  /** Remembers the selected component. Returns false if no component is selected. */
  copySelection(): boolean {
    const sel = this.selection;
    if (sel === null) return false;
    if (sel.kind !== 'component' || this.others.length > 0) return this.copyGroup();
    this.groupClipboard = null;
    const c = this.editor.schematic.components.find((x) => x.id === sel.id);
    if (c === undefined) return false;
    this.clipboard = {
      type: c.type,
      x: c.x,
      y: c.y,
      rotation: c.rotation,
      mirrored: c.mirrored,
      params: { ...c.params },
    };
    this.pastes = 0;
    return true;
  }

  /**
   * Places a copy of the copied component under the pointer (or, with no pointer, a little
   * away from the original) and selects it. Returns false if nothing was copied.
   */
  paste(): boolean {
    if (this.groupClipboard !== null) return this.pasteGroup(this.groupClipboard);
    const copied = this.clipboard;
    if (copied === null) return false;
    const kind = this.kinds(copied.type);
    if (kind === undefined) return false;
    this.pastes++;
    const at =
      this.pointer === null
        ? { x: copied.x + PASTE_OFFSET * this.pastes, y: copied.y + PASTE_OFFSET * this.pastes }
        : alignToGrid(kind, {
            x: this.pointer.x - kind.width / 2,
            y: this.pointer.y - kind.height / 2,
            rotation: copied.rotation,
            mirrored: copied.mirrored,
          });
    const id = nextComponentId(this.editor.schematic, kind);
    if (this.tool.kind !== 'select') this.setTool({ kind: 'select' });
    this.editor.apply((s) =>
      addComponent(s, this.kinds, copied.type, at, {
        id,
        rotation: copied.rotation,
        mirrored: copied.mirrored,
        params: copied.params,
      }),
    );
    this.setSelected([{ kind: 'component', id }]);
    this.notify();
    return true;
  }

  /** Remembers the selected parts (several, or one that is not a component). */
  private copyGroup(): boolean {
    const items = this.selected;
    const s = this.editor.schematic;
    const bounds = groupBounds(s, this.kinds, items);
    if (bounds === null) return false;
    this.groupClipboard = { snapshot: snapshotOf(s, items), centre: pivotOf(bounds) };
    this.clipboard = null;
    this.pastes = 0;
    return true;
  }

  /** Pastes the copied group under the pointer (or a little away from the original) and selects it. */
  private pasteGroup(copied: { snapshot: Snapshot; centre: Point }): boolean {
    this.pastes++;
    const { snapshot, centre } = copied;
    const dx =
      this.pointer === null ? PASTE_OFFSET * this.pastes : snap(this.pointer.x - centre.x, GRID);
    const dy =
      this.pointer === null ? PASTE_OFFSET * this.pastes : snap(this.pointer.y - centre.y, GRID);
    let added: ItemRef[] = [];
    if (this.tool.kind !== 'select') this.setTool({ kind: 'select' });
    this.editor.apply((s) => {
      const result = pasteSnapshot(s, this.kinds, snapshot, dx, dy);
      added = result.items;
      return result.schematic;
    });
    this.setSelected(added);
    this.notify();
    return true;
  }

  /**
   * Replaces the selected parts with the drawing that `make` gives for them, as one edit, and selects
   * the parts it names. Returns false if nothing is selected or `make` gives nothing.
   */
  replaceSelection(
    make: (
      s: Schematic,
      items: readonly Selection[],
    ) => { schematic: Schematic; select?: Selection[] } | null,
  ): boolean {
    const items = this.selected;
    if (items.length === 0) return false;
    const made = make(this.editor.schematic, items);
    if (made === null) return false;
    this.setSelected([]);
    this.editor.apply(() => made.schematic);
    this.setSelected(made.select ?? []);
    this.notify();
    return true;
  }

  /** Moves the selected parts one step (an arrow key). Returns false if nothing is selected. */
  nudge(dx: number, dy: number): boolean {
    const items = this.selected;
    if (items.length === 0) return false;
    this.editor.apply((s) => moveWithWires(s, this.kinds, items, dx, dy));
    return true;
  }

  rotateSelection(): boolean {
    const sel = this.selection;
    if (sel === null) return false;
    if (sel.kind !== 'component' || this.others.length > 0) {
      const items = this.selected;
      this.editor.apply((s) => rotateItems(s, this.kinds, items));
      return true;
    }
    this.editor.apply((s) => this.realigned(rotateComponent(s, sel.id), sel.id));
    return true;
  }

  mirrorSelection(): boolean {
    const sel = this.selection;
    if (sel === null) return false;
    if (sel.kind !== 'component' || this.others.length > 0) {
      const items = this.selected;
      this.editor.apply((s) => mirrorItems(s, this.kinds, items));
      return true;
    }
    this.editor.apply((s) => this.realigned(mirrorComponent(s, sel.id), sel.id));
    return true;
  }

  /**
   * Renames a component (one step of the history) and keeps it selected. Returns 'ok', or why it
   * could not be done: 'invalid' (letters, digits and _ only, not starting with a digit) or
   * 'duplicate' (another component has that name).
   */
  renameComponent(id: string, newId: string): 'ok' | 'invalid' | 'duplicate' {
    const before = this.selected;
    // The selection is moved first: the editor tells the controller of the change while it
    // applies it, and a selection of an id that is gone is dropped.
    this.setSelected(
      before.map((i) => (i.kind === 'component' && i.id === id ? { ...i, id: newId } : i)),
    );
    try {
      this.editor.apply((s) => renameComponent(s, id, newId));
    } catch (error) {
      this.setSelected(before);
      this.notify();
      if (error instanceof EditorError)
        return error.code === 'duplicate-id' ? 'duplicate' : 'invalid';
      throw error;
    }
    this.notify();
    return 'ok';
  }

  /**
   * Takes hold of the name or the value of a component (its center is at `center`); the next pointer
   * moves drag it and the release puts it there. The component becomes the selection.
   */
  startTextDrag(id: string, which: TextKind, p: Point, center: Point): void {
    if (this.tool.kind !== 'select') return;
    this.setSelected([{ kind: 'component', id }]);
    this.textState = { id, which, grab: p, center };
    this.textDrag = null;
    this.notify();
  }

  /** Gives the name or the value back to the automatic placement (one step of the history). */
  resetText(id: string, which: TextKind): void {
    const c = this.editor.schematic.components.find((x) => x.id === id);
    const current = which === 'name' ? c?.nameLabel : c?.valueLabel;
    this.editor.apply((s) =>
      setTextPlacement(s, id, which, current?.hidden === true ? { hidden: true } : null),
    );
  }

  /** Shows or hides the name or the value of a component; where it was placed is kept. */
  setTextVisible(id: string, which: TextKind, visible: boolean): void {
    const c = this.editor.schematic.components.find((x) => x.id === id);
    const current = (which === 'name' ? c?.nameLabel : c?.valueLabel) ?? {};
    const { hidden, ...place } = current;
    void hidden;
    this.editor.apply((s) =>
      setTextPlacement(s, id, which, visible ? place : { ...place, hidden: true }),
    );
  }

  /** Changes a parameter of a component (one step of the history). */
  setParam(id: string, param: string, value: ParamValue): void {
    this.editor.apply((s) => setParam(s, id, param, value));
  }

  /** Changes a parameter while playing (a knob or a switch). It is not a step of the history. */
  setLiveParam(id: string, param: string, value: ParamValue): void {
    this.editor.applyLive((s) => setParam(s, id, param, value));
  }

  deleteSelection(): boolean {
    const items = this.selected;
    if (items.length === 0) return false;
    this.setSelected([]);
    this.editor.apply((s) => removeItems(s, items));
    this.notify();
    return true;
  }

  /** Calls `listener` after every change of the schematic or of the controller. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // ---------------------------------------------------------------------------------------

  /** After a turn or a mirror, moves the component the least needed to keep its pins on the grid. */
  private realigned(s: Schematic, id: string): Schematic {
    const c = s.components.find((x) => x.id === id);
    const kind = c === undefined ? undefined : this.kinds(c.type);
    if (c === undefined || kind === undefined) return s;
    return moveComponent(s, id, alignToGrid(kind, c));
  }

  private selectAt(p: Point, additive: boolean): void {
    const s = this.editor.schematic;
    const hit = hitTest(s, this.kinds, p);
    if (hit === null) {
      // Empty space: a click clears the selection, a drag draws a rubber band.
      if (!additive) this.setSelected([]);
      this.bandState = { from: p, to: p, additive };
      this.band = { ...normalizedRect(p, p), crossing: false };
      return;
    }
    if (additive) {
      const items = this.selected;
      const present = items.some((i) => sameItem(i, hit));
      this.setSelected(present ? items.filter((i) => !sameItem(i, hit)) : [...items, hit]);
      return;
    }
    // A part that is already selected keeps the selection, so the group can be dragged; it becomes
    // the main one.
    const items = this.selected;
    if (items.some((i) => sameItem(i, hit))) {
      this.setSelected([hit, ...items.filter((i) => !sameItem(i, hit))]);
    } else {
      this.setSelected([hit]);
    }
    let component: Drag['component'] = null;
    if (hit.kind === 'component') {
      const c = s.components.find((x) => x.id === hit.id);
      const kind = c === undefined ? undefined : this.kinds(c.type);
      if (c !== undefined && kind !== undefined) {
        component = { kind, rotation: c.rotation, mirrored: c.mirrored, x: c.x, y: c.y };
      }
    }
    this.dragState = { anchor: hit, component, grab: p, dx: 0, dy: 0 };
  }

  /** Top-left corner for a new component: its center is near the pointer and its pins are on the grid. */
  private placePosition(kind: KindInfo, p: Point): Point {
    return alignToGrid(kind, {
      x: p.x - kind.width / 2,
      y: p.y - kind.height / 2,
      rotation: 0,
      mirrored: false,
    });
  }

  private placeAt(type: string, p: Point): void {
    const kind = this.kinds(type);
    if (kind === undefined) return;
    const at = this.placePosition(kind, p);
    const id = nextComponentId(this.editor.schematic, kind);
    this.editor.apply((s) => addComponent(s, this.kinds, type, at, { id }));
  }

  private snapToConnection(p: Point): Point {
    const near = nearestConnectionPoint(this.editor.schematic, this.kinds, p, MAGNET_RADIUS);
    return near ?? snapPoint(p);
  }

  /**
   * The first click starts a wire, the next ones add segments (an L if the points are not in line).
   * A wire ends by itself on something it can connect to; double click or Escape ends it too.
   */
  private wireClick(p: Point): void {
    const end = this.snapToConnection(p);
    const start = this.wireStart;
    if (start === null) {
      this.wireStart = end;
      return;
    }
    if (samePoint(start, end)) return;
    const connects = isConnectionPoint(this.editor.schematic, this.kinds, end);
    const inLine = Math.abs(start.x - end.x) < EPSILON || Math.abs(start.y - end.y) < EPSILON;
    const corner: Point = { x: end.x, y: start.y };
    this.editor.apply((s) =>
      inLine ? addWire(s, start, end) : addWire(addWire(s, start, corner), corner, end),
    );
    this.wireStart = connects ? null : end;
  }

  private dropStaleSelection(): void {
    const s = this.editor.schematic;
    const exists = (i: Selection): boolean => {
      const list = i.kind === 'component' ? s.components : i.kind === 'wire' ? s.wires : s.labels;
      return list.some((x) => x.id === i.id);
    };
    this.setSelected(this.selected.filter(exists));
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
