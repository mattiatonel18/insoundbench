/**
 * The pedalboard as the interface keeps it: a list of pedals in a chain and the resistance of the
 * guitar. Everything here is a pure function of that state; `buildBoard` hands it to the engine of
 * the core (`assembleBoard`), which makes one circuit file out of it.
 *
 * The chain is linear for now (guitar, pedal 1, pedal 2, ..., output). The state keeps each pedal
 * as an entry with its own id, so a free wiring between pedals can come later without changing it.
 */
import {
  BOARD_INPUT,
  BOARD_OUTPUT,
  assembleBoard,
  chainBoardCables,
  pedalOf,
  signalPath,
} from './core';
import { parseFile } from './file';
import type { BoardCable, BoardResult, CircuitFile, ParamValue } from './core';
import type { PanelControl } from './panel';
import { settingsFromPanel } from './panelFile';

export interface BoardEntry {
  /** Id of the instance on the board (`P1`, `P2`, ...). */
  id: string;
  file: CircuitFile;
  /** Values the player has set, by `<component>_<parameter>`; the rest keep the pedal's own. */
  params: Record<string, ParamValue>;
}

export interface BoardState {
  entries: readonly BoardEntry[];
  /** Resistance of the pickup in series with the guitar, in ohms (0 for an ideal source). */
  guitarResistance: number;
  /** Inductance of the coil of the pickup, in henries; used only while `coilOn`. */
  guitarInductance: number;
  coilOn: boolean;
  /** Capacitance of the pickup and the cable to ground, in farads; used only while `cableOn`. */
  guitarCapacitance: number;
  cableOn: boolean;
  /**
   * The patch cables between the jacks. Without it the pedals are chained in the order of `entries`;
   * with it (as soon as a cable is drawn or removed by hand) the cables are the wiring and the order
   * of `entries` is only the order of the list.
   */
  cables?: readonly BoardCable[];
  /** Where the guitar (`IN1`), the output (`OUT1`) and the pedals are on the board view, by id. */
  places?: Readonly<Record<string, { x: number; y: number }>>;
}

export interface GuitarPreset {
  id: 'single-coil' | 'humbucker' | 'ideal';
  resistance: number;
  inductance: number;
  capacitance: number;
}

/** Typical values of a pickup (DC resistance, inductance) with about 5 m of cable. */
export const GUITAR_PRESETS: readonly GuitarPreset[] = [
  { id: 'single-coil', resistance: 6000, inductance: 2.5, capacitance: 5e-10 },
  { id: 'humbucker', resistance: 8000, inductance: 4.5, capacitance: 5e-10 },
  { id: 'ideal', resistance: 0, inductance: 0, capacitance: 0 },
];

export const emptyBoard: BoardState = {
  entries: [],
  guitarResistance: 6000,
  guitarInductance: 2.5,
  coilOn: true,
  guitarCapacitance: 5e-10,
  cableOn: true,
};

/** Sets the guitar to a preset: a part that the preset has at zero is switched off. */
export function applyGuitarPreset(state: BoardState, id: GuitarPreset['id']): BoardState {
  const preset = GUITAR_PRESETS.find((p) => p.id === id);
  if (preset === undefined) return state;
  return {
    ...state,
    guitarResistance: preset.resistance,
    guitarInductance: preset.inductance,
    coilOn: preset.inductance > 0,
    guitarCapacitance: preset.capacitance,
    cableOn: preset.capacitance > 0,
  };
}

/** What is wrong with a circuit as a pedal (it needs one audio input and one audio output). */
export function pedalIssues(file: CircuitFile): string[] {
  const made = pedalOf(file, 'check');
  return made.ok ? [] : made.issues;
}

/** A short name for the id of a pedal: the last word of its name, for example `Fuzz`. */
export function pedalIdBase(file: CircuitFile): string {
  const words = file.meta.name.split(/[^A-Za-z0-9]+/).filter((w) => /^[A-Za-z]/.test(w));
  const word = (words[words.length - 1] ?? 'Pedal').slice(0, 12);
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** The first `<Name><n>` that no entry has, for example `Fuzz1`, `Fuzz2`. */
export function freePedalId(state: BoardState, file: CircuitFile): string {
  const used = new Set(state.entries.map((e) => e.id));
  const base = pedalIdBase(file);
  for (let n = 1; ; n++) if (!used.has(`${base}${n}`)) return `${base}${n}`;
}

/** Puts a pedal at the end of the chain. Fails with the problems of the circuit as a pedal. */
export function addPedal(state: BoardState, file: CircuitFile): BoardResult<BoardState> {
  const issues = pedalIssues(file);
  if (issues.length > 0) return { ok: false, issues };
  const entry: BoardEntry = { id: freePedalId(state, file), file, params: {} };
  return { ok: true, value: { ...state, entries: [...state.entries, entry] }, warnings: [] };
}

/** The examples of the starter board, in the order of the chain: wah, overdrive, tremolo. */
export const STARTER_BOARD = ['wah-filter', 'op-amp-overdrive', 'jfet-tremolo'] as const;

/**
 * A board with the pedals of `STARTER_BOARD` chained in that order, taken from the examples. An
 * example that is missing (or is not a pedal) is left out.
 */
export function starterBoard(examples: readonly { id: string; file: CircuitFile }[]): BoardState {
  let state = emptyBoard;
  for (const id of STARTER_BOARD) {
    const example = examples.find((e) => e.id === id);
    if (example === undefined) continue;
    const added = addPedal(state, example.file);
    if (added.ok) state = added.value;
  }
  return state;
}

/**
 * Puts another circuit in place of a pedal (it was edited, or its file was updated). The settings of
 * the controls that the new circuit still has are kept; the others start from the circuit's own.
 */
export function replacePedal(
  state: BoardState,
  id: string,
  file: CircuitFile,
): BoardResult<BoardState> {
  const made = pedalOf(file, 'check');
  if (!made.ok) return made;
  const still = new Set((made.value.definition.params ?? []).map((p) => p.id));
  const entries = state.entries.map((e) =>
    e.id === id
      ? {
          ...e,
          file,
          params: Object.fromEntries(Object.entries(e.params).filter(([k]) => still.has(k))),
        }
      : e,
  );
  return { ok: true, value: { ...state, entries }, warnings: made.warnings };
}

export function removePedal(state: BoardState, id: string): BoardState {
  const next: BoardState = { ...state, entries: state.entries.filter((e) => e.id !== id) };
  if (state.cables !== undefined) {
    next.cables = state.cables.filter((c) => c.from !== id && c.to !== id);
  }
  if (state.places !== undefined && id in state.places) {
    const { [id]: gone, ...rest } = state.places;
    void gone;
    next.places = rest;
  }
  return next;
}

/** The cables of the board: the ones drawn, or those of the chain in the order of the list. */
export function boardCables(state: BoardState): readonly BoardCable[] {
  return state.cables ?? chainBoardCables(state.entries.map((e) => e.id));
}

/** Plugs a cable from the output jack of `from` (the guitar or a pedal) into the input jack of `to`. */
export function connectJacks(state: BoardState, from: string, to: string): BoardResult<BoardState> {
  const ids = new Set(state.entries.map((e) => e.id));
  const issues: string[] = [];
  if (from !== BOARD_INPUT && !ids.has(from)) issues.push(`"${from}" has no output jack`);
  if (to !== BOARD_OUTPUT && !ids.has(to)) issues.push(`"${to}" has no input jack`);
  if (from === to) issues.push('a pedal cannot be connected to itself');
  const cables = boardCables(state);
  if (cables.some((c) => c.from === from && c.to === to)) issues.push('these jacks are connected');
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: { ...state, cables: [...cables, { from, to }] }, warnings: [] };
}

/** Unplugs the cable between two jacks. */
export function disconnectJacks(state: BoardState, from: string, to: string): BoardState {
  return {
    ...state,
    cables: boardCables(state).filter((c) => !(c.from === from && c.to === to)),
  };
}

/** Goes back to the chain: the cables follow the order of the list, and the ones drawn are gone. */
export function chainBoard(state: BoardState): BoardState {
  const { cables, ...rest } = state;
  void cables;
  return rest;
}

/** Puts the guitar, the output or a pedal at a place of the board view. */
export function placeNode(state: BoardState, id: string, at: { x: number; y: number }): BoardState {
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return state;
  return {
    ...state,
    places: { ...state.places, [id]: { x: Math.round(at.x), y: Math.round(at.y) } },
  };
}

/** The pedals that are not in the path of the signal (the guitar does not reach them, or they do not reach the output). */
export function unheardPedals(state: BoardState): Set<string> {
  const ids = state.entries.map((e) => e.id);
  const path = signalPath(ids, boardCables(state));
  return new Set(ids.filter((id) => !(path.fromGuitar.has(id) && path.toOutput.has(id))));
}

/** Moves a pedal `delta` places along the chain (negative: towards the guitar). */
export function movePedal(state: BoardState, id: string, delta: number): BoardState {
  const from = state.entries.findIndex((e) => e.id === id);
  if (from < 0) return state;
  const to = Math.min(Math.max(from + delta, 0), state.entries.length - 1);
  if (to === from) return state;
  const entries = [...state.entries];
  const [moved] = entries.splice(from, 1);
  entries.splice(to, 0, moved!);
  return { ...state, entries };
}

/**
 * Takes the values of the knobs from the circuit that is open (`paramsOf` gives the parameters of
 * the part with an id, or nothing), so that building the board again keeps what the player set.
 */
export function keepControls(
  state: BoardState,
  paramsOf: (id: string) => Readonly<Record<string, ParamValue>> | undefined,
): BoardState {
  return {
    ...state,
    entries: state.entries.map((e) => {
      const now = paramsOf(e.id);
      return now === undefined ? e : { ...e, params: { ...e.params, ...now } };
    }),
  };
}

/**
 * Changes values of the guitar. A number that is below zero, not a number or missing (`undefined`,
 * from a field that is empty) is not taken: the state stays as it was.
 */
/**
 * The lights of a pedal: its LEDs that are shown on the panel. The component is the name of the LED
 * in the circuit of the board (`<pedal>.<led>`), which is what the engine reports the current of.
 */
export function pedalLeds(entry: BoardEntry): PanelControl[] {
  return entry.file.circuit.components
    .filter(
      (c) =>
        c.type === 'core/diode' && c.params?.['model'] === 'led' && c.params['panel'] !== false,
    )
    .map((c) => ({
      component: `${entry.id}.${c.id}`,
      kind: 'led' as const,
      param: 'panel',
      value: false,
      name: c.id,
    }));
}

/** The controls of a pedal among the controls of the board: knobs and switches, named as in the pedal. */
export function pedalControls(
  entry: BoardEntry,
  controls: readonly PanelControl[],
): PanelControl[] {
  const settings = settingsFromPanel(entry.file.panel);
  return controls
    .filter((c) => c.component === entry.id && c.kind !== 'led')
    .map((c) => {
      const prefix = `${entry.id} `;
      const name = c.name?.startsWith(prefix) ? c.name.slice(prefix.length) : c.name;
      const shown = name === undefined ? c : { ...c, name };
      // The control is exposed as `<component>_<param>`; the pedal keeps its look under the component.
      const setting = settings[c.param.slice(0, Math.max(0, c.param.lastIndexOf('_')))];
      if (setting === undefined) return shown;
      const look: PanelControl = { ...shown };
      if (setting.label !== undefined) look.name = setting.label;
      if (setting.display !== undefined && c.kind === 'knob') look.display = setting.display;
      return look;
    });
}

export function setGuitar(
  state: BoardState,
  change: {
    guitarResistance?: number | undefined;
    guitarInductance?: number | undefined;
    guitarCapacitance?: number | undefined;
    coilOn?: boolean;
    cableOn?: boolean;
  },
): BoardState {
  for (const key of ['guitarResistance', 'guitarInductance', 'guitarCapacitance'] as const) {
    if (!(key in change)) continue;
    const v = change[key];
    if (v === undefined || !Number.isFinite(v) || v < 0) return state;
  }
  return { ...state, ...(change as Partial<BoardState>) };
}

/** The circuit file of the board, ready to open and play. */
export function buildBoard(state: BoardState, name: string): BoardResult<CircuitFile> {
  return assembleBoard(
    state.entries.map((e) => ({ id: e.id, file: e.file, params: e.params })),
    {
      name,
      guitarResistance: state.guitarResistance,
      guitarInductance: state.coilOn ? state.guitarInductance : 0,
      guitarCapacitance: state.cableOn ? state.guitarCapacitance : 0,
      ...(state.cables === undefined ? {} : { cables: state.cables }),
    },
  );
}

/** The format of a saved board: the pedals as circuit files, their controls and the guitar. */
export const BOARD_FORMAT = 'insoundbench-board';
export const BOARD_FORMAT_VERSION = 1;

const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const RESERVED_IDS = ['IN1', 'OUT1', 'RG', 'LG', 'CG'];

/** The text of a board file. Build it from a state that has `keepControls` applied. */
export function serializeBoard(state: BoardState): string {
  return (
    JSON.stringify(
      {
        format: BOARD_FORMAT,
        formatVersion: BOARD_FORMAT_VERSION,
        guitarResistance: state.guitarResistance,
        guitarInductance: state.guitarInductance,
        coilOn: state.coilOn,
        guitarCapacitance: state.guitarCapacitance,
        cableOn: state.cableOn,
        ...(state.cables === undefined ? {} : { cables: state.cables }),
        ...(state.places === undefined ? {} : { places: state.places }),
        pedals: state.entries.map((e) => ({ id: e.id, params: e.params, circuit: e.file })),
      },
      null,
      2,
    ) + '\n'
  );
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads a board file; it says what is wrong instead of throwing. */
export function parseBoard(text: string): BoardResult<BoardState> {
  const fail = (issue: string): BoardResult<BoardState> => ({ ok: false, issues: [issue] });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail('The file is not valid JSON');
  }
  if (!isObject(data) || data['format'] !== BOARD_FORMAT) {
    return fail('The file is not an Insoundbench pedalboard');
  }
  const version = data['formatVersion'];
  if (typeof version !== 'number' || version > BOARD_FORMAT_VERSION) {
    return fail('The file is of a newer version than this program reads');
  }
  const ohms = data['guitarResistance'];
  if (typeof ohms !== 'number' || !Number.isFinite(ohms) || ohms < 0) {
    return fail('The resistance of the guitar is not a number of ohms');
  }
  // Files from before the coil and the cable existed have the resistance alone.
  const optional = (key: string, fallback: number): number | null => {
    const v = data[key];
    if (v === undefined) return fallback;
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  };
  const inductance = optional('guitarInductance', 0);
  const capacitance = optional('guitarCapacitance', 0);
  if (inductance === null || capacitance === null) {
    return fail('The inductance or the capacitance of the guitar is not valid');
  }
  const on = (key: string, fallback: boolean): boolean =>
    typeof data[key] === 'boolean' ? (data[key] as boolean) : fallback;
  const pedals = data['pedals'];
  if (!Array.isArray(pedals)) return fail('The list of pedals is missing');
  const entries: BoardEntry[] = [];
  for (const pedal of pedals as unknown[]) {
    if (!isObject(pedal)) return fail('A pedal is not an object');
    const id = pedal['id'];
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || RESERVED_IDS.includes(id)) {
      return fail(`The id of a pedal is not valid: ${String(id)}`);
    }
    if (entries.some((e) => e.id === id)) return fail(`The id ${id} is used twice`);
    const params = pedal['params'];
    if (
      !isObject(params) ||
      !Object.values(params).every((v) => ['number', 'string', 'boolean'].includes(typeof v))
    ) {
      return fail(`The settings of ${id} are not valid`);
    }
    let file: CircuitFile;
    try {
      file = parseFile(JSON.stringify(pedal['circuit']));
    } catch (error) {
      return fail(`${id}: ${error instanceof Error ? error.message : 'not a circuit'}`);
    }
    const issues = pedalIssues(file);
    if (issues.length > 0) return { ok: false, issues: issues.map((i) => `${id}: ${i}`) };
    entries.push({ id, file, params: params as Record<string, ParamValue> });
  }
  const ids = new Set([BOARD_INPUT, BOARD_OUTPUT, ...entries.map((e) => e.id)]);
  let cables: BoardCable[] | undefined;
  if (data['cables'] !== undefined) {
    if (!Array.isArray(data['cables'])) return fail('The cables are not a list');
    cables = [];
    for (const c of data['cables'] as unknown[]) {
      if (!isObject(c) || typeof c['from'] !== 'string' || typeof c['to'] !== 'string') {
        return fail('A cable is not valid');
      }
      if (!ids.has(c['from']) || !ids.has(c['to'])) {
        return fail(`A cable joins jacks that do not exist: ${c['from']} to ${c['to']}`);
      }
      cables.push({ from: c['from'], to: c['to'] });
    }
  }
  let places: Record<string, { x: number; y: number }> | undefined;
  if (isObject(data['places'])) {
    places = {};
    for (const [id, at] of Object.entries(data['places'])) {
      if (!ids.has(id) || !isObject(at)) continue;
      const { x, y } = at;
      if (
        typeof x === 'number' &&
        typeof y === 'number' &&
        Number.isFinite(x) &&
        Number.isFinite(y)
      ) {
        places[id] = { x, y };
      }
    }
  }
  return {
    ok: true,
    value: {
      ...(cables === undefined ? {} : { cables }),
      ...(places === undefined ? {} : { places }),
      entries,
      guitarResistance: ohms,
      guitarInductance: inductance,
      coilOn: on('coilOn', inductance > 0),
      guitarCapacitance: capacitance,
      cableOn: on('cableOn', capacitance > 0),
    },
    warnings: [],
  };
}
