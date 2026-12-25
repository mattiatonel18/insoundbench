/**
 * Saving and opening circuits (the JSON format of `docs/file-format.md`).
 *
 * The nets of the file are the truth about the connections; the layout (positions, wires, labels)
 * only says how the circuit is drawn. A file without a usable layout is drawn automatically: the
 * components in a grid and a label with the name of the net on every pin.
 */
import type { CircuitFile, CircuitMeta, DefinitionLayout } from './core';
import { FORMAT_ID, FORMAT_VERSION, MAIN_LAYOUT_KEY } from './core';
import {
  EditorError,
  addComponent,
  addLabel,
  addWire,
  alignToGrid,
  analyze,
  emptySchematic,
  isValidNetName,
  pinPosition,
} from './editor';
import type { KindLookup, Point, Rotation, Schematic, TextPlacement } from './editor';

export type FileErrorCode =
  | 'invalid-json'
  | 'not-insoundbench'
  | 'unsupported-version'
  | 'invalid-structure'
  | 'unknown-type';

export class FileError extends Error {
  readonly code: FileErrorCode;
  /** The part of the file the problem is about (a component type, for example). */
  readonly detail: string;
  constructor(code: FileErrorCode, message: string, detail = '') {
    super(message);
    this.name = 'FileError';
    this.code = code;
    this.detail = detail;
  }
}

/** What of a loaded file the editor does not edit, kept to be written back when saving. */
export type FileExtras = Pick<CircuitFile, 'subcircuits' | 'panel' | 'appearance'> & {
  meta?: CircuitMeta;
  /** Layouts of the definitions other than the main circuit. */
  otherLayouts?: Record<string, DefinitionLayout>;
};

/** The panel with the controls of component `from` pointing at `to` (a component was renamed). */
export function renamePanelTarget(
  panel: FileExtras['panel'],
  from: string,
  to: string,
): FileExtras['panel'] {
  if (panel === undefined) return undefined;
  return {
    ...panel,
    controls: panel.controls.map((control) =>
      control.target.component === from
        ? {
            ...control,
            // The id of a parameter a subcircuit exposes is `X1.gain`: it follows the component.
            ...(control.id === `${from}.${control.target.param}`
              ? { id: `${to}.${control.target.param}` }
              : {}),
            target: { ...control.target, component: to },
          }
        : control,
    ),
  };
}

/** Builds the file of a schematic. Wires that touch no pin are not saved (they connect nothing). */
export function toFile(s: Schematic, kinds: KindLookup, extras: FileExtras = {}): CircuitFile {
  const analysis = analyze(s, kinds);
  const layout: DefinitionLayout = {
    components: Object.fromEntries(
      s.components.map((c) => [
        c.id,
        {
          x: c.x,
          y: c.y,
          rotation: c.rotation,
          ...(c.mirrored ? { mirrored: true } : {}),
          ...(c.nameLabel !== undefined ? { nameLabel: { ...c.nameLabel } } : {}),
          ...(c.valueLabel !== undefined ? { valueLabel: { ...c.valueLabel } } : {}),
        },
      ]),
    ),
    wires: s.wires.flatMap((w) => {
      const net = analysis.wireNet.get(w.id);
      return net === undefined ? [] : [{ net, points: [{ ...w.a }, { ...w.b }] }];
    }),
    labels: s.labels.map((l) => ({ name: l.name, x: l.at.x, y: l.at.y })),
  };
  const file: CircuitFile = {
    format: FORMAT_ID,
    formatVersion: FORMAT_VERSION,
    meta: extras.meta ?? { name: 'Untitled' },
    circuit: analysis.circuit,
  };
  if (extras.subcircuits !== undefined) file.subcircuits = extras.subcircuits;
  if (extras.appearance !== undefined) file.appearance = extras.appearance;
  if (extras.panel !== undefined) {
    // A control whose component is gone (deleted, or renamed and then undone) would make an
    // invalid file: it is left out.
    const ids = new Set(s.components.map((c) => c.id));
    file.panel = {
      ...extras.panel,
      controls: extras.panel.controls.filter((control) => ids.has(control.target.component)),
    };
  }
  file.layout = { ...extras.otherLayouts, [MAIN_LAYOUT_KEY]: layout };
  return file;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function structure(ok: boolean, what: string): void {
  if (!ok) throw new FileError('invalid-structure', `Invalid file: ${what}`, what);
}

/** Reads and checks the text of a file. It does not check the types of the components. */
export function parseFile(text: string): CircuitFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new FileError('invalid-json', 'The file is not valid JSON');
  }
  if (!isObject(data) || data['format'] !== FORMAT_ID) {
    throw new FileError('not-insoundbench', 'The file is not an Insoundbench circuit');
  }
  const version = data['formatVersion'];
  if (typeof version !== 'number') structure(false, 'formatVersion');
  if ((version as number) > FORMAT_VERSION) {
    throw new FileError(
      'unsupported-version',
      `The file uses format version ${String(version)}, newer than ${FORMAT_VERSION}`,
      String(version),
    );
  }
  const circuit = data['circuit'];
  structure(isObject(circuit), 'circuit');
  const c = circuit as Record<string, unknown>;
  structure(Array.isArray(c['components']) && Array.isArray(c['nets']), 'circuit.components/nets');
  for (const comp of c['components'] as unknown[]) {
    structure(
      isObject(comp) && typeof comp['id'] === 'string' && typeof comp['type'] === 'string',
      'a component needs an id and a type',
    );
  }
  for (const net of c['nets'] as unknown[]) {
    structure(
      isObject(net) &&
        typeof net['id'] === 'string' &&
        Array.isArray(net['pins']) &&
        (net['pins'] as unknown[]).every(
          (p) => isObject(p) && typeof p['component'] === 'string' && typeof p['pin'] === 'string',
        ),
      'a net needs an id and a list of pins',
    );
  }
  structure(data['layout'] === undefined || isObject(data['layout']), 'layout');
  structure(data['appearance'] === undefined || isObject(data['appearance']), 'appearance');
  if (!isObject(data['meta']) || typeof data['meta']['name'] !== 'string') {
    data['meta'] = { ...(isObject(data['meta']) ? data['meta'] : {}), name: 'Untitled' };
  }
  return data as unknown as CircuitFile;
}

export interface OpenedFile {
  schematic: Schematic;
  /** True if the layout of the file was missing or did not match its nets, and it was redrawn. */
  redrawn: boolean;
  extras: FileExtras;
}

/** Turns a file into a schematic. Throws `FileError` for a type of component it does not know. */
export function fromFile(file: CircuitFile, kinds: KindLookup): OpenedFile {
  for (const comp of file.circuit.components) {
    if (kinds(comp.type) === undefined) {
      throw new FileError('unknown-type', `Unknown component type "${comp.type}"`, comp.type);
    }
  }
  const { [MAIN_LAYOUT_KEY]: main, ...otherLayouts } = file.layout ?? {};
  const extras: FileExtras = { meta: file.meta };
  if (file.subcircuits !== undefined) extras.subcircuits = file.subcircuits;
  if (file.panel !== undefined) extras.panel = file.panel;
  if (file.appearance !== undefined) extras.appearance = file.appearance;
  if (Object.keys(otherLayouts).length > 0) extras.otherLayouts = otherLayouts;

  if (main !== undefined && file.circuit.components.every((c) => main.components?.[c.id])) {
    const drawn = drawFromLayout(file, main, kinds);
    if (drawn !== null && sameConnections(file, drawn, kinds)) {
      return { schematic: drawn, redrawn: false, extras };
    }
  }
  return { schematic: autoLayout(file, kinds), redrawn: true, extras };
}

/** Reads the placement of a name or a value from a file, ignoring what is not a number or a flag. */
function textOptions(
  key: 'nameLabel' | 'valueLabel',
  raw: unknown,
): Partial<Record<'nameLabel' | 'valueLabel', TextPlacement>> {
  if (typeof raw !== 'object' || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const t: TextPlacement = {};
  if (typeof r['dx'] === 'number' && Number.isFinite(r['dx'])) t.dx = r['dx'];
  if (typeof r['dy'] === 'number' && Number.isFinite(r['dy'])) t.dy = r['dy'];
  if (r['hidden'] === true) t.hidden = true;
  return Object.keys(t).length === 0 ? {} : { [key]: t };
}

function drawFromLayout(
  file: CircuitFile,
  layout: DefinitionLayout,
  kinds: KindLookup,
): Schematic | null {
  try {
    let s = emptySchematic;
    for (const comp of file.circuit.components) {
      const place = layout.components[comp.id]!;
      s = addComponent(
        s,
        kinds,
        comp.type,
        { x: place.x, y: place.y },
        {
          id: comp.id,
          rotation: place.rotation as Rotation,
          mirrored: place.mirrored === true,
          params: comp.params ?? {},
          ...textOptions('nameLabel', place.nameLabel),
          ...textOptions('valueLabel', place.valueLabel),
        },
      );
    }
    for (const wire of layout.wires ?? []) {
      for (let i = 1; i < wire.points.length; i++) {
        const a = wire.points[i - 1]!;
        const b = wire.points[i]!;
        if (a.x === b.x && a.y === b.y) continue;
        if (a.x === b.x || a.y === b.y) s = addWire(s, a, b);
        else {
          const corner: Point = { x: b.x, y: a.y };
          s = addWire(addWire(s, a, corner), corner, b);
        }
      }
    }
    for (const label of layout.labels ?? []) s = addLabel(s, label, label.name);
    return s;
  } catch (error) {
    if (error instanceof EditorError) return null; // a damaged layout: draw it again
    throw error;
  }
}

/** Nets as sets of pins; the names count only when a person chose them (not `n1`, `n2`, ...). */
function connectionSet(
  nets: readonly { id: string; pins: readonly { component: string; pin: string }[] }[],
): string[] {
  return nets
    .filter((n) => n.pins.length > 1)
    .map((n) => {
      const name = /^n\d+$/.test(n.id) ? '*' : n.id;
      return `${name}:${n.pins
        .map((p) => `${p.component}.${p.pin}`)
        .sort()
        .join(',')}`;
    })
    .sort();
}

function sameConnections(file: CircuitFile, drawn: Schematic, kinds: KindLookup): boolean {
  const a = connectionSet(file.circuit.nets);
  const b = connectionSet(analyze(drawn, kinds).circuit.nets);
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

/** A valid and unique label name for each net id. */
function labelNames(ids: readonly string[]): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Set<string>();
  for (const id of ids) {
    let name = isValidNetName(id) ? id : id.replace(/[^A-Za-z0-9_]/g, '_');
    if (!isValidNetName(name)) name = `_${name}`;
    let candidate = name;
    for (let n = 2; used.has(candidate); n++) candidate = `${name}_${n}`;
    used.add(candidate);
    result.set(id, candidate);
  }
  return result;
}

const CELL_WIDTH = 200;
const CELL_HEIGHT = 140;
const COLUMNS = 5;

/** Components in a grid, and a label with the net name on each pin. */
function autoLayout(file: CircuitFile, kinds: KindLookup): Schematic {
  let s = emptySchematic;
  file.circuit.components.forEach((comp, i) => {
    const kind = kinds(comp.type)!;
    const at = alignToGrid(kind, {
      x: 40 + (i % COLUMNS) * CELL_WIDTH,
      y: 60 + Math.floor(i / COLUMNS) * CELL_HEIGHT,
      rotation: 0,
      mirrored: false,
    });
    s = addComponent(s, kinds, comp.type, at, { id: comp.id, params: comp.params ?? {} });
  });
  const names = labelNames(file.circuit.nets.map((n) => n.id));
  for (const net of file.circuit.nets) {
    const name = names.get(net.id)!;
    for (const pin of net.pins) {
      const comp = s.components.find((c) => c.id === pin.component);
      const kind = comp === undefined ? undefined : kinds(comp.type);
      if (comp === undefined || kind === undefined) continue;
      if (!kind.pins.some((p) => p.id === pin.pin)) continue;
      s = addLabel(s, pinPosition(kind, comp, pin.pin), name);
    }
  }
  return s;
}
