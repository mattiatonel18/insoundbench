import { EPSILON, samePoint, snapPoint } from './geometry';
import type { Point, Rotation as PlacedRotation } from './geometry';
import type { Editor } from './history';
import { hitTest, isConnectionPoint, nearestConnectionPoint } from './hit';
import type { Hit } from './hit';
import type { KindInfo, KindLookup } from './kinds';
import {
  alignToGrid,
  addComponent,
  addLabel,
  addWire,
  mirrorComponent,
  moveComponent,
  nextComponentId,
  removeComponent,
  removeLabel,
  removeWire,
  rotateComponent,
  setParam,
} from './schematic';
import type { ParamValue, Schematic } from './schematic';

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

interface Drag {
  id: string;
  kind: KindInfo;
  rotation: PlacedRotation;
  mirrored: boolean;
  grabX: number;
  grabY: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
}

/**
 * Turns pointer and keyboard input into edits. It knows nothing about the DOM: the view gives it
 * positions in schematic coordinates and draws what it exposes (`tool`, `selection`, `cursor`,
 * `wireStart`, `drag`). Each gesture is one step of the undo history.
 */
export class EditorController {
  readonly editor: Editor;
  tool: Tool = { kind: 'select' };
  selection: Selection | null = null;
  /** Where the next wire segment starts, while a wire is being drawn. */
  wireStart: Point | null = null;
  /** The component being dragged, with its position so far. */
  drag: { id: string; x: number; y: number } | null = null;

  private pointer: Point | null = null;
  private clipboard: Copied | null = null;
  private pastes = 0;
  private dragState: Drag | null = null;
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
    if (tool.kind !== 'select') this.selection = null;
    this.notify();
  }

  pointerMove(p: Point): void {
    this.pointer = p;
    const d = this.dragState;
    if (d !== null) {
      const at = alignToGrid(d.kind, {
        x: p.x - d.grabX,
        y: p.y - d.grabY,
        rotation: d.rotation,
        mirrored: d.mirrored,
      });
      d.x = at.x;
      d.y = at.y;
      this.drag = { id: d.id, x: d.x, y: d.y };
    }
    this.notify();
  }

  /** Call when the pointer leaves the drawing, to hide the previews. */
  pointerLeave(): void {
    this.pointer = null;
    this.notify();
  }

  pointerDown(p: Point): void {
    this.pointer = p;
    switch (this.tool.kind) {
      case 'select':
        this.selectAt(p);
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
    const d = this.dragState;
    if (d !== null) {
      this.dragState = null;
      this.drag = null;
      if (d.x !== d.startX || d.y !== d.startY) {
        this.editor.apply((s) => moveComponent(s, d.id, { x: d.x, y: d.y }));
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
    if (command && key === 'c') return this.copySelection();
    if (command && key === 'v') return this.paste();
    if (command) return false;
    switch (input.key) {
      case 'Escape':
        if (this.wireStart !== null) this.wireStart = null;
        else if (this.tool.kind !== 'select') this.setTool({ kind: 'select' });
        else this.selection = null;
        this.notify();
        return true;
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
    if (sel === null || sel.kind !== 'component') return false;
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
    this.selection = { kind: 'component', id };
    this.notify();
    return true;
  }

  rotateSelection(): boolean {
    const sel = this.selection;
    if (sel === null || sel.kind !== 'component') return false;
    this.editor.apply((s) => this.realigned(rotateComponent(s, sel.id), sel.id));
    return true;
  }

  mirrorSelection(): boolean {
    const sel = this.selection;
    if (sel === null || sel.kind !== 'component') return false;
    this.editor.apply((s) => this.realigned(mirrorComponent(s, sel.id), sel.id));
    return true;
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
    const sel = this.selection;
    if (sel === null) return false;
    this.selection = null;
    this.editor.apply((s) => {
      switch (sel.kind) {
        case 'component':
          return removeComponent(s, sel.id);
        case 'wire':
          return removeWire(s, sel.id);
        case 'label':
          return removeLabel(s, sel.id);
      }
    });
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

  private selectAt(p: Point): void {
    const hit = hitTest(this.editor.schematic, this.kinds, p);
    this.selection = hit;
    if (hit?.kind !== 'component') return;
    const c = this.editor.schematic.components.find((x) => x.id === hit.id);
    if (c === undefined) return;
    const kind = this.kinds(c.type);
    if (kind === undefined) return;
    this.dragState = {
      id: c.id,
      kind,
      rotation: c.rotation,
      mirrored: c.mirrored,
      grabX: p.x - c.x,
      grabY: p.y - c.y,
      startX: c.x,
      startY: c.y,
      x: c.x,
      y: c.y,
    };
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
    const sel = this.selection;
    if (sel === null) return;
    const s = this.editor.schematic;
    const list = sel.kind === 'component' ? s.components : sel.kind === 'wire' ? s.wires : s.labels;
    if (!list.some((x) => x.id === sel.id)) this.selection = null;
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}
