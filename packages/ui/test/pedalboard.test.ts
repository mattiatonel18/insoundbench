import { describe, expect, it } from 'vitest';
import fuzz from '../../../circuits/fuzz-two-transistor.json';
import boost from '../../../circuits/jfet-booster.json';
import divider from '../../../circuits/relaxation-oscillator.json';
import { coreKinds } from '../src/core';
import { fromFile, parseFile } from '../src/file';
import { controlKey, panelControls } from '../src/panel';
import {
  addPedal,
  buildBoard,
  emptyBoard,
  movePedal,
  pedalIssues,
  removePedal,
} from '../src/pedalboard';
import type { BoardState } from '../src/pedalboard';
import { solveOperatingPoint } from '../src/simulate';
import { exposedControls, kindsWithSubcircuits, simulationCircuit } from '../src/subcircuit';

const files = {
  fuzz: parseFile(JSON.stringify(fuzz)),
  boost: parseFile(JSON.stringify(boost)),
};

function board(...names: (keyof typeof files)[]): BoardState {
  let state = emptyBoard;
  for (const n of names) {
    const r = addPedal(state, files[n]);
    if (!r.ok) throw new Error(r.issues.join(', '));
    state = r.value;
  }
  return state;
}

describe('pedalboard state', () => {
  it('gives each pedal a free id, also after one is removed', () => {
    const three = board('fuzz', 'boost', 'fuzz');
    expect(three.entries.map((e) => e.id)).toEqual(['P1', 'P2', 'P3']);
    const two = removePedal(three, 'P2');
    expect(two.entries.map((e) => e.id)).toEqual(['P1', 'P3']);
    const r = addPedal(two, files.boost);
    expect(r.ok && r.value.entries.map((e) => e.id)).toEqual(['P1', 'P3', 'P2']);
  });

  it('moves a pedal along the chain and stops at the ends', () => {
    const three = board('fuzz', 'boost', 'fuzz');
    expect(movePedal(three, 'P3', -1).entries.map((e) => e.id)).toEqual(['P1', 'P3', 'P2']);
    expect(movePedal(three, 'P1', -1)).toBe(three);
    expect(movePedal(three, 'P3', 5)).toBe(three);
    expect(movePedal(three, 'nope', 1)).toBe(three);
  });

  it('refuses a circuit that is not a pedal, and says why', () => {
    const noAudio = parseFile(JSON.stringify(divider));
    const issues = pedalIssues(noAudio);
    const r = addPedal(emptyBoard, noAudio);
    expect(r.ok).toBe(false);
    expect(issues.length).toBeGreaterThan(0);
  });
});

describe('the board as a circuit that opens and plays', () => {
  const state = board('fuzz', 'boost');
  const built = buildBoard(state, 'My board');

  it('builds a file that the editor opens, with the pedals as parts', () => {
    if (!built.ok) throw new Error(built.issues.join(', '));
    const table = () => built.value.subcircuits ?? {};
    const kinds = kindsWithSubcircuits(coreKinds, table);
    const opened = fromFile(built.value, kinds);
    expect(opened.schematic.components.map((c) => c.id).sort()).toEqual([
      'IN1',
      'OUT1',
      'P1',
      'P2',
      'RG',
    ]);
  });

  it('shows the knobs of every pedal on the panel, with their own names', () => {
    if (!built.ok) throw new Error(built.issues.join(', '));
    const table = built.value.subcircuits ?? {};
    const kinds = kindsWithSubcircuits(coreKinds, () => table);
    const opened = fromFile(built.value, kinds);
    const exposed = (type: string) => {
      const def = table[type.replace('sub:', '')];
      return def === undefined ? [] : exposedControls(def);
    };
    const controls = panelControls(opened.schematic, () => undefined, exposed);
    const keys = controls.map(controlKey);
    expect(keys.some((k) => k.startsWith('P1.') && k.endsWith('position'))).toBe(true);
    expect(keys.some((k) => k.startsWith('P2.') && k.endsWith('position'))).toBe(true);
  });

  it('solves for the operating point of the whole board', () => {
    if (!built.ok) throw new Error(built.issues.join(', '));
    const table = built.value.subcircuits ?? {};
    const kinds = kindsWithSubcircuits(coreKinds, () => table);
    const opened = fromFile(built.value, kinds);
    const circuit = simulationCircuit(opened.schematic, kinds, table);
    const op = solveOperatingPoint(circuit);
    expect(op.ok).toBe(true);
  });

  it('an empty board is the guitar into the output', () => {
    const r = buildBoard(emptyBoard, 'Empty');
    expect(r.ok).toBe(true);
  });
});
