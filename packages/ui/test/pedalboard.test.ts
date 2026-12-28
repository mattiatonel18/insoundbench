import { describe, expect, it } from 'vitest';
import fuzz from '../../../circuits/fuzz-two-transistor.json';
import boost from '../../../circuits/jfet-booster.json';
import overdrive from '../../../circuits/op-amp-overdrive.json';
import tremolo from '../../../circuits/jfet-tremolo.json';
import wah from '../../../circuits/wah-filter.json';
import divider from '../../../circuits/relaxation-oscillator.json';
import { coreKinds } from '../src/core';
import type { CircuitFile } from '../src/core';
import { fromFile, parseFile } from '../src/file';
import { controlKey, panelControls } from '../src/panel';
import {
  addPedal,
  boardCables,
  buildBoard,
  chainBoard,
  connectJacks,
  disconnectJacks,
  emptyBoard,
  placeNode,
  unheardPedals,
  keepControls,
  movePedal,
  applyGuitarPreset,
  parseBoard,
  pedalControls,
  pedalLeds,
  setGuitar,
  serializeBoard,
  pedalIssues,
  removePedal,
  replacePedal,
  starterBoard,
  STARTER_BOARD,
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
    expect(three.entries.map((e) => e.id)).toEqual(['Fuzz1', 'Booster1', 'Fuzz2']);
    const two = removePedal(three, 'Booster1');
    expect(two.entries.map((e) => e.id)).toEqual(['Fuzz1', 'Fuzz2']);
    const r = addPedal(two, files.fuzz);
    expect(r.ok && r.value.entries.map((e) => e.id)).toEqual(['Fuzz1', 'Fuzz2', 'Fuzz3']);
  });

  it('moves a pedal along the chain and stops at the ends', () => {
    const three = board('fuzz', 'boost', 'fuzz');
    expect(movePedal(three, 'Fuzz2', -1).entries.map((e) => e.id)).toEqual([
      'Fuzz1',
      'Fuzz2',
      'Booster1',
    ]);
    expect(movePedal(three, 'Fuzz1', -1)).toBe(three);
    expect(movePedal(three, 'Fuzz2', 5)).toBe(three);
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
      'Booster1',
      'CG',
      'Fuzz1',
      'IN1',
      'LG',
      'OUT1',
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
    expect(keys.some((k) => k.startsWith('Fuzz1.') && k.endsWith('position'))).toBe(true);
    expect(keys.some((k) => k.startsWith('Booster1.') && k.endsWith('position'))).toBe(true);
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

describe('keeping the knobs when the board is built again', () => {
  it('takes the parameters of the open parts, and leaves the others alone', () => {
    const state = board('fuzz', 'boost');
    const kept = keepControls(state, (id) => (id === 'Fuzz1' ? { Fuzz_position: 0.8 } : undefined));
    expect(kept.entries[0]!.params).toEqual({ Fuzz_position: 0.8 });
    expect(kept.entries[1]).toBe(state.entries[1]);
    const built = buildBoard(kept, 'Board');
    if (!built.ok) throw new Error(built.issues.join(', '));
    const inst = built.value.circuit.components.find((c) => c.id === 'Fuzz1')!;
    expect(inst.params).toEqual({ Fuzz_position: 0.8 });
  });
});

describe('saving and reading a board', () => {
  it('gives back the same chain, controls and guitar', () => {
    const state = {
      ...keepControls(board('fuzz', 'boost'), (id) =>
        id === 'Fuzz1' ? { Fuzz_position: 0.3 } : undefined,
      ),
      guitarResistance: 6800,
      guitarInductance: 4.5,
      coilOn: false,
      guitarCapacitance: 1e-9,
      cableOn: true,
    };
    const read = parseBoard(serializeBoard(state));
    if (!read.ok) throw new Error(read.issues.join(', '));
    expect(read.value.guitarResistance).toBe(6800);
    expect(read.value).toMatchObject({
      guitarInductance: 4.5,
      coilOn: false,
      guitarCapacitance: 1e-9,
      cableOn: true,
    });
    expect(read.value.entries.map((e) => e.id)).toEqual(['Fuzz1', 'Booster1']);
    expect(read.value.entries[0]!.params).toEqual({ Fuzz_position: 0.3 });
    expect(read.value.entries[1]!.file).toEqual(state.entries[1]!.file);
    const built = buildBoard(read.value, 'Board');
    expect(built.ok).toBe(true);
  });

  it('refuses what is not a board, with the reason', () => {
    const bad = (text: string) => {
      const r = parseBoard(text);
      return r.ok ? [] : r.issues;
    };
    expect(bad('{')).toEqual(['The file is not valid JSON']);
    expect(bad(JSON.stringify(fuzz))[0]).toContain('not an Insoundbench pedalboard');
    const base = JSON.parse(serializeBoard(board('fuzz')));
    expect(bad(JSON.stringify({ ...base, formatVersion: 99 }))[0]).toContain('newer');
    expect(bad(JSON.stringify({ ...base, guitarResistance: -1 }))[0]).toContain('resistance');
    expect(
      bad(JSON.stringify({ ...base, pedals: [{ ...base.pedals[0], id: 'IN1' }] }))[0],
    ).toContain('not valid');
    expect(bad(JSON.stringify({ ...base, pedals: [base.pedals[0], base.pedals[0]] }))[0]).toContain(
      'twice',
    );
    expect(
      bad(JSON.stringify({ ...base, pedals: [{ ...base.pedals[0], circuit: divider }] }))[0],
    ).toContain('Fuzz1');
  });
});

describe('the guitar of the board', () => {
  const coils = (state: BoardState) => {
    const built = buildBoard(state, 'Board');
    if (!built.ok) throw new Error(built.issues.join(', '));
    return built.value.circuit.components.map((c) => c.id).filter((id) => /^[LRC]G$/.test(id));
  };

  it('starts as a single coil with a cable, and every part can be switched off', () => {
    expect(coils(emptyBoard)).toEqual(['LG', 'RG', 'CG']);
    expect(coils(setGuitar(emptyBoard, { coilOn: false }))).toEqual(['RG', 'CG']);
    expect(coils(setGuitar(emptyBoard, { cableOn: false }))).toEqual(['LG', 'RG']);
  });

  it('keeps the value of a part that is off, so that switching it on again gives it back', () => {
    const off = setGuitar(emptyBoard, { coilOn: false });
    expect(off.guitarInductance).toBe(2.5);
    expect(setGuitar(off, { coilOn: true })).toMatchObject({ guitarInductance: 2.5, coilOn: true });
  });

  it('applies a preset, and the ideal one has no parts', () => {
    const hum = applyGuitarPreset(emptyBoard, 'humbucker');
    expect(hum).toMatchObject({ guitarResistance: 8000, guitarInductance: 4.5, coilOn: true });
    expect(coils(applyGuitarPreset(emptyBoard, 'ideal'))).toEqual([]);
  });

  it('does not take a value below zero or not a number', () => {
    expect(setGuitar(emptyBoard, { guitarInductance: -1 })).toBe(emptyBoard);
    expect(setGuitar(emptyBoard, { guitarCapacitance: Number.NaN })).toBe(emptyBoard);
  });

  it('reads a file from before the coil existed as a resistance alone', () => {
    const old = JSON.parse(serializeBoard(board('fuzz')));
    delete old.guitarInductance;
    delete old.coilOn;
    delete old.guitarCapacitance;
    delete old.cableOn;
    const read = parseBoard(JSON.stringify(old));
    if (!read.ok) throw new Error(read.issues.join(', '));
    expect(coils(read.value)).toEqual(['RG']);
  });
});

describe('the panel of a pedal on the board', () => {
  // A pedal with a bypass footswitch, an effect (a resistor) and an LED.
  const pedal = parseFile(
    JSON.stringify({
      format: 'insoundbench-circuit',
      formatVersion: 1,
      meta: { name: 'Lamp' },
      circuit: {
        components: [
          { id: 'IN1', type: 'core/audio-input' },
          { id: 'OUT1', type: 'core/audio-output' },
          { id: 'FS1', type: 'core/footswitch' },
          { id: 'R1', type: 'core/resistor', params: { resistance: 1000 } },
          { id: 'R2', type: 'core/resistor', params: { resistance: 1000 } },
          { id: 'D1', type: 'core/diode', params: { model: 'led' } },
          { id: 'D2', type: 'core/diode', params: { model: 'led', panel: false } },
          { id: 'D3', type: 'core/diode', params: { model: 'silicon' } },
        ],
        nets: [
          {
            id: 'gnd',
            pins: [
              { component: 'IN1', pin: 'minus' },
              { component: 'R2', pin: 'b' },
            ],
          },
          {
            id: 'in',
            pins: [
              { component: 'IN1', pin: 'plus' },
              { component: 'FS1', pin: 'in' },
            ],
          },
          {
            id: 'a',
            pins: [
              { component: 'FS1', pin: 'send' },
              { component: 'R1', pin: 'a' },
            ],
          },
          {
            id: 'b',
            pins: [
              { component: 'R1', pin: 'b' },
              { component: 'FS1', pin: 'ret' },
            ],
          },
          {
            id: 'out',
            pins: [
              { component: 'FS1', pin: 'out' },
              { component: 'OUT1', pin: 'signal' },
              { component: 'R2', pin: 'a' },
            ],
          },
        ],
      },
    }),
  );

  it('has the lights that are shown, named as the engine names them', () => {
    const lamp = board('fuzz');
    const added = addPedal(emptyBoard, pedal);
    if (!added.ok) throw new Error(added.issues.join(', '));
    const entry = added.value.entries[0]!;
    expect(entry.id).toBe('Lamp1');
    expect(pedalLeds(entry).map((c) => c.component)).toEqual(['Lamp1.D1']);
    // The fuzz has its own LED, the one of its footswitch.
    expect(pedalLeds(lamp.entries[0]!).map((c) => c.component)).toEqual(['Fuzz1.LED1']);
  });

  it('is found in the circuit of the board as that name, with the footswitch among its controls', () => {
    const added = addPedal(emptyBoard, pedal);
    if (!added.ok) throw new Error(added.issues.join(', '));
    const built = buildBoard(added.value, 'Board');
    if (!built.ok) throw new Error(built.issues.join(', '));
    const table = built.value.subcircuits ?? {};
    const kinds = kindsWithSubcircuits(coreKinds, () => table);
    const opened = fromFile(built.value, kinds);
    const circuit = simulationCircuit(opened.schematic, kinds, table);
    expect(circuit.components.map((c) => c.id)).toContain('Lamp1.D1');
    const exposed = (type: string) => {
      const def = table[type.replace('sub:', '')];
      return def === undefined ? [] : exposedControls(def);
    };
    const controls = panelControls(opened.schematic, () => undefined, exposed);
    const mine = pedalControls(added.value.entries[0]!, controls);
    expect(mine.map((c) => [c.kind, c.param])).toEqual([['switch', 'FS1_engaged']]);
    expect(mine[0]!.name).toBe('FS1');
  });
});

describe('replacing a pedal that was edited', () => {
  it('takes the new circuit, and drops the settings of controls it does not have', () => {
    const state = keepControls(board('fuzz', 'boost'), (id) =>
      id === 'Fuzz1' ? { Fuzz_position: 0.9 } : undefined,
    );
    const r = replacePedal(state, 'Fuzz1', files.boost);
    if (!r.ok) throw new Error(r.issues.join(', '));
    expect(r.value.entries[0]!.file).toBe(files.boost);
    expect(r.value.entries[0]!.params).toEqual({});
    expect(r.value.entries[0]!.id).toBe('Fuzz1');
    expect(r.value.entries[1]).toBe(state.entries[1]);
  });

  it('keeps the settings of the controls that the new circuit still has', () => {
    const state = keepControls(board('fuzz'), () => ({ Fuzz_position: 0.9, Gone_position: 0.2 }));
    const r = replacePedal(state, 'Fuzz1', files.fuzz);
    if (!r.ok) throw new Error(r.issues.join(', '));
    expect(r.value.entries[0]!.params).toEqual({ Fuzz_position: 0.9 });
  });

  it('refuses a circuit that cannot be a pedal and leaves the board alone', () => {
    const noAudio = parseFile(JSON.stringify(divider));
    const r = replacePedal(board('fuzz'), 'Fuzz1', noAudio);
    expect(r.ok).toBe(false);
  });
});

describe('the look of a pedal control on the board', () => {
  it('shows the label and the rocker that the pedal file chose', () => {
    const file = {
      ...files.fuzz,
      panel: {
        controls: [
          {
            id: 'Fuzz',
            kind: 'knob',
            label: 'Wah',
            display: 'treadle',
            target: { component: 'Fuzz', param: 'position' },
          },
        ],
      },
    } as unknown as typeof files.fuzz;
    const added = addPedal(emptyBoard, file);
    if (!added.ok) throw new Error(added.issues.join(', '));
    const entry = added.value.entries[0]!;
    const control = {
      component: entry.id,
      kind: 'knob' as const,
      param: 'Fuzz_position',
      value: 0.5,
      name: `${entry.id} Fuzz`,
    };
    const [shown] = pedalControls(entry, [control]);
    expect(shown!.display).toBe('treadle');
    expect(shown!.name).toBe('Wah');
  });
});

describe('free cables and places on the board', () => {
  const fuzzFile = (): CircuitFile => JSON.parse(JSON.stringify(fuzz)) as CircuitFile;
  const three = (): BoardState => {
    let s = emptyBoard;
    for (let i = 0; i < 3; i++) {
      const added = addPedal(s, fuzzFile());
      if (!added.ok) throw new Error('add');
      s = added.value;
    }
    return s;
  };

  it('are a chain until a cable is drawn', () => {
    const s = three();
    expect(s.cables).toBe(undefined);
    expect(boardCables(s).map((c) => `${c.from}>${c.to}`)).toEqual([
      'IN1>Fuzz1',
      'Fuzz1>Fuzz2',
      'Fuzz2>Fuzz3',
      'Fuzz3>OUT1',
    ]);
  });

  it('a cable keeps the other ones of the chain and is refused when it makes no sense', () => {
    const s = three();
    const made = connectJacks(s, 'IN1', 'Fuzz3');
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    expect(boardCables(made.value).length).toBe(5);
    expect(connectJacks(made.value, 'IN1', 'Fuzz3').ok).toBe(false);
    expect(connectJacks(s, 'Fuzz1', 'Fuzz1').ok).toBe(false);
    expect(connectJacks(s, 'OUT1', 'Fuzz1').ok).toBe(false);
    expect(connectJacks(s, 'Fuzz1', 'IN1').ok).toBe(false);
    expect(connectJacks(s, 'Nope', 'Fuzz1').ok).toBe(false);
  });

  it('unplugging and going back to the chain', () => {
    const s = disconnectJacks(three(), 'Fuzz1', 'Fuzz2');
    expect(boardCables(s).length).toBe(3);
    expect([...unheardPedals(s)].sort()).toEqual(['Fuzz1', 'Fuzz2', 'Fuzz3']);
    const back = chainBoard(s);
    expect(back.cables).toBe(undefined);
    expect(unheardPedals(back).size).toBe(0);
  });

  it('removing a pedal takes its cables and its place', () => {
    let s = placeNode(three(), 'Fuzz2', { x: 10.4, y: 20.6 });
    const made = connectJacks(s, 'Fuzz1', 'Fuzz3');
    if (!made.ok) throw new Error('connect');
    s = removePedal(made.value, 'Fuzz2');
    expect(s.places).toEqual({});
    expect(boardCables(s).every((c) => c.from !== 'Fuzz2' && c.to !== 'Fuzz2')).toBe(true);
    expect(placeNode(three(), 'IN1', { x: 10.4, y: 20.6 }).places).toEqual({
      IN1: { x: 10, y: 21 },
    });
    expect(placeNode(three(), 'IN1', { x: NaN, y: 0 }).places).toBe(undefined);
  });

  it('build a circuit with the wiring, and are saved and read back', () => {
    const made = connectJacks(disconnectJacks(three(), 'Fuzz1', 'Fuzz2'), 'IN1', 'Fuzz2');
    if (!made.ok) throw new Error('connect');
    const state = placeNode(made.value, 'Fuzz3', { x: 300, y: 40 });
    const built = buildBoard(state, 'Board');
    expect(built.ok).toBe(true);
    const text = serializeBoard(state);
    const read = parseBoard(text);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.value.cables).toEqual(state.cables);
    expect(read.value.places).toEqual({ Fuzz3: { x: 300, y: 40 } });
  });

  it('a board file without cables is still a chain, and a cable to nowhere is refused', () => {
    const plain = parseBoard(serializeBoard(three()));
    expect(plain.ok && plain.value.cables).toBe(undefined);
    const broken = JSON.parse(serializeBoard(three())) as Record<string, unknown>;
    broken['cables'] = [{ from: 'IN1', to: 'Ghost' }];
    expect(parseBoard(JSON.stringify(broken)).ok).toBe(false);
  });
});

describe('the starter board', () => {
  const examples = [
    { id: 'jfet-tremolo', file: parseFile(JSON.stringify(tremolo)) },
    { id: 'wah-filter', file: parseFile(JSON.stringify(wah)) },
    { id: 'op-amp-overdrive', file: parseFile(JSON.stringify(overdrive)) },
  ];

  it('chains wah, overdrive and tremolo in that order, whatever the order of the examples', () => {
    const board = starterBoard(examples);
    expect(board.entries.map((e) => e.file.meta.name)).toEqual([
      wah.meta.name,
      overdrive.meta.name,
      tremolo.meta.name,
    ]);
    expect(STARTER_BOARD.length).toBe(3);
    const built = buildBoard(board, 'Starter');
    expect(built.ok).toBe(true);
  });

  it('leaves out the examples that are missing', () => {
    expect(starterBoard(examples.slice(0, 1)).entries.length).toBe(1);
    expect(starterBoard([]).entries.length).toBe(0);
  });
});
