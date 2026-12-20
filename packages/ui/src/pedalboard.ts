/**
 * The pedalboard as the interface keeps it: a list of pedals in a chain and the resistance of the
 * guitar. Everything here is a pure function of that state; `buildBoard` hands it to the engine of
 * the core (`assembleBoard`), which makes one circuit file out of it.
 *
 * The chain is linear for now (guitar, pedal 1, pedal 2, ..., output). The state keeps each pedal
 * as an entry with its own id, so a free wiring between pedals can come later without changing it.
 */
import { assembleBoard, pedalOf } from './core';
import { parseFile } from './file';
import type { BoardResult, CircuitFile, ParamValue } from './core';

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
}

/** A single-coil pickup is a few kilohms in series with an inductance: this is its DC part. */
export const DEFAULT_GUITAR_RESISTANCE = 10_000;

export const emptyBoard: BoardState = { entries: [], guitarResistance: DEFAULT_GUITAR_RESISTANCE };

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

export function removePedal(state: BoardState, id: string): BoardState {
  return { ...state, entries: state.entries.filter((e) => e.id !== id) };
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

export function setGuitarResistance(state: BoardState, ohms: number): BoardState {
  return { ...state, guitarResistance: ohms };
}

/** The circuit file of the board, ready to open and play. */
export function buildBoard(state: BoardState, name: string): BoardResult<CircuitFile> {
  return assembleBoard(
    state.entries.map((e) => ({ id: e.id, file: e.file, params: e.params })),
    { name, guitarResistance: state.guitarResistance },
  );
}

/** The format of a saved board: the pedals as circuit files, their controls and the guitar. */
export const BOARD_FORMAT = 'insoundbench-board';
export const BOARD_FORMAT_VERSION = 1;

const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const RESERVED_IDS = ['IN1', 'OUT1', 'RG'];

/** The text of a board file. Build it from a state that has `keepControls` applied. */
export function serializeBoard(state: BoardState): string {
  return (
    JSON.stringify(
      {
        format: BOARD_FORMAT,
        formatVersion: BOARD_FORMAT_VERSION,
        guitarResistance: state.guitarResistance,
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
  return { ok: true, value: { entries, guitarResistance: ohms }, warnings: [] };
}
