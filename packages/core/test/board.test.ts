import { describe, expect, it } from 'vitest';
import fuzzJson from '../../../circuits/fuzz-two-transistor.json';
import boosterJson from '../../../circuits/jfet-booster.json';
import overdriveJson from '../../../circuits/mosfet-overdrive.json';
import { assembleBoard, chainCables, pedalOf, signalPath } from '../src/board';
import { registerCorePlugins } from '../src/components';
import type { CircuitFile, ComponentInstance, Net } from '../src/format';
import { FORMAT_ID, FORMAT_VERSION } from '../src/format';
import { CircuitSolver, createPluginRegistry, flattenCircuit } from '../src/solver';

const registry = createPluginRegistry();
registerCorePlugins(registry);

function net(id: string, ...refs: string[]): Net {
  return {
    id,
    pins: refs.map((ref) => {
      const [component = '', pin = ''] = ref.split('.');
      return { component, pin };
    }),
  };
}

const part = (
  id: string,
  type: string,
  params: Record<string, number | string | boolean> = {},
): ComponentInstance => ({ id, type, params });

function file(
  name: string,
  components: ComponentInstance[],
  nets: Net[],
  extra: Partial<CircuitFile> = {},
): CircuitFile {
  return {
    format: FORMAT_ID,
    formatVersion: FORMAT_VERSION,
    meta: { name },
    circuit: { components, nets },
    ...extra,
  };
}

/** A resistive divider as a pedal: R1 in series, R2 to ground. Unloaded it halves the signal. */
const halver = (name = 'Halver'): CircuitFile =>
  file(
    name,
    [
      part('IN1', 'core/audio-input'),
      part('OUT1', 'core/audio-output'),
      part('R1', 'core/resistor', { resistance: 10000 }),
      part('R2', 'core/resistor', { resistance: 10000 }),
    ],
    [
      net('gnd', 'IN1.minus', 'R2.b'),
      net('in', 'IN1.plus', 'R1.a'),
      net('out', 'R1.b', 'R2.a', 'OUT1.signal'),
    ],
  );

function solverOf(f: CircuitFile): CircuitSolver {
  const flat = flattenCircuit(f.circuit, f.subcircuits);
  return new CircuitSolver(flat, registry, { dt: 1 / 48_000 });
}

/** Board for the file, with the guitar at `volts` (DC). */
function dc(f: CircuitFile, volts: number): CircuitSolver {
  const s = solverOf(f);
  s.setParam('IN1', 'signal', volts);
  s.solveDc();
  return s;
}

function board(
  pedals: Parameters<typeof assembleBoard>[0],
  options?: Parameters<typeof assembleBoard>[1],
) {
  const made = assembleBoard(pedals, options);
  if (!made.ok) throw new Error(made.issues.join('; '));
  return made.value;
}

describe('pedalOf', () => {
  it('makes the ports in and out of the audio input and output, and drops both parts', () => {
    const made = pedalOf(halver(), 'halver');
    if (!made.ok) throw new Error(made.issues.join('; '));
    const def = made.value.definition;
    expect(def.components.map((c) => c.id)).toEqual(['R1', 'R2']);
    expect(def.ports).toEqual([
      { id: 'in', label: 'IN', net: 'in' },
      { id: 'out', label: 'OUT', net: 'out' },
    ]);
    expect(def.nets.some((n) => n.pins.some((p) => p.component === 'IN1'))).toBe(false);
  });

  it('refuses a circuit without exactly one audio input and one audio output', () => {
    const noInput = halver();
    noInput.circuit.components = noInput.circuit.components.filter((c) => c.id !== 'IN1');
    expect(pedalOf(noInput, 'x').ok).toBe(false);
    const two = halver();
    two.circuit.components.push(part('OUT2', 'core/audio-output'));
    const result = pedalOf(two, 'x');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]).toContain('exactly one audio output');
  });

  it('refuses an input that is not on ground, and an input or output connected to nothing', () => {
    const floating = halver();
    floating.circuit.nets = floating.circuit.nets.map((n) =>
      n.id === 'gnd' ? { ...n, pins: n.pins.filter((p) => p.component !== 'IN1') } : n,
    );
    floating.circuit.nets.push(net('ret', 'IN1.minus'));
    const a = pedalOf(floating, 'x');
    expect(a.ok).toBe(false);
    const bare = halver();
    bare.circuit.nets = bare.circuit.nets.map((n) =>
      n.id === 'in' ? { ...n, pins: n.pins.filter((p) => p.component === 'IN1') } : n,
    );
    const b = pedalOf(bare, 'x');
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.issues.join()).toContain('connected to nothing');
  });

  it('turns the controls into parameters of the pedal', () => {
    const f = halver();
    f.circuit.components.push(
      part('Gain', 'core/potentiometer', { resistance: 1000 }),
      part('S1', 'core/switch'),
      part('FS', 'core/footswitch'),
    );
    const made = pedalOf(f, 'p');
    if (!made.ok) throw new Error(made.issues.join('; '));
    expect(made.value.definition.params?.map((p) => p.id)).toEqual([
      'Gain_position',
      'S1_closed',
      'FS_engaged',
    ]);
  });
});

describe('assembleBoard: the pedals load each other', () => {
  it('one pedal alone behaves as the pedal does on its own (DC, 1 V in)', () => {
    const single = dc(halver(), 1);
    const b = dc(board([{ id: 'P1', file: halver() }]), 1);
    expect(Math.abs(single.netVoltage('out') - 0.5)).toBeLessThan(1e-7);
    expect(Math.abs(b.netVoltage('out') - 0.5)).toBeLessThan(1e-7);
  });

  it('two dividers in a row give 0.2, not 0.25: the second one loads the first', () => {
    const f = halver();
    const b = dc(
      board([
        { id: 'P1', file: f },
        { id: 'P2', file: f },
      ]),
      1,
    );
    // 10 k to ground in parallel with 20 k = 6.667 k: 0.4 V at the middle, half of it at the end.
    expect(Math.abs(b.netVoltage('link1') - 0.4)).toBeLessThan(1e-7);
    expect(Math.abs(b.netVoltage('out') - 0.2)).toBeLessThan(1e-7);
  });

  it('the resistance of the guitar loads the first pedal: 0.125 with 10 k', () => {
    const f = halver();
    const b = dc(
      board(
        [
          { id: 'P1', file: f },
          { id: 'P2', file: f },
        ],
        { guitarResistance: 10000 },
      ),
      1,
    );
    // Input resistance of the chain: 10 k + (10 k || 20 k) = 16.667 k, in series with 10 k.
    expect(Math.abs(b.netVoltage('feed') - 16.6667 / 26.6667)).toBeLessThan(1e-4);
    expect(Math.abs(b.netVoltage('out') - 0.125)).toBeLessThan(1e-4);
  });

  it('an empty board connects the guitar to the output', () => {
    const b = dc(board([]), 1);
    expect(Math.abs(b.netVoltage('out') - 1)).toBeLessThan(1e-12);
  });

  it('one file used twice makes one definition, and each instance has its own knobs', () => {
    const pot = file(
      'Pot',
      [
        part('IN1', 'core/audio-input'),
        part('OUT1', 'core/audio-output'),
        part('Level', 'core/potentiometer', { resistance: 10000, position: 0.5 }),
      ],
      [
        net('gnd', 'IN1.minus', 'Level.b'),
        net('in', 'IN1.plus', 'Level.a'),
        net('out', 'Level.w', 'OUT1.signal'),
      ],
    );
    const made = board([
      { id: 'P1', file: pot, params: { Level_position: 0.2 } },
      { id: 'P2', file: pot, params: { Level_position: 0.6 } },
    ]);
    expect(Object.keys(made.subcircuits ?? {})).toEqual(['Pot']);
    const s = dc(made, 1);
    // First pot: 2 k above the wiper, 8 k below it in parallel with the 10 k of the second one.
    const r = (8000 * 10000) / 18000;
    const v1 = r / (2000 + r);
    expect(Math.abs(s.netVoltage('link1') - v1)).toBeLessThan(1e-7);
    expect(Math.abs(s.netVoltage('out') - v1 * 0.4)).toBeLessThan(1e-7);
  });

  it('refuses a wrong id, a repeated id and a pedal that is not a pedal', () => {
    const f = halver();
    expect(assembleBoard([{ id: 'IN1', file: f }]).ok).toBe(false);
    expect(
      assembleBoard([
        { id: 'P1', file: f },
        { id: 'P1', file: f },
      ]).ok,
    ).toBe(false);
    const broken = halver();
    broken.circuit.components = broken.circuit.components.filter((c) => c.id !== 'OUT1');
    const result = assembleBoard([{ id: 'P1', file: broken }]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]).toContain('P1 (Halver)');
    expect(assembleBoard([], { guitarResistance: -1 }).ok).toBe(false);
  });
});

describe('assembleBoard: subcircuits inside pedals', () => {
  const divider = (value: number) => ({
    name: 'Divider',
    components: [
      part('R1', 'core/resistor', { resistance: value }),
      part('R2', 'core/resistor', { resistance: value }),
    ],
    nets: [net('a', 'R1.a'), net('mid', 'R1.b', 'R2.a'), net('gnd', 'R2.b')],
    ports: [
      { id: 'in', net: 'a' },
      { id: 'out', net: 'mid' },
    ],
    params: [{ id: 'top', component: 'R1', param: 'resistance' }],
  });
  const withDivider = (name: string, value: number): CircuitFile =>
    file(
      name,
      [
        part('IN1', 'core/audio-input'),
        part('OUT1', 'core/audio-output'),
        { id: 'X1', type: 'sub:divider' },
      ],
      [
        net('gnd', 'IN1.minus'),
        net('in', 'IN1.plus', 'X1.in'),
        net('out', 'X1.out', 'OUT1.signal'),
      ],
      { subcircuits: { divider: divider(value) } },
    );

  it('two pedals that both have a subcircuit called "divider" keep their own', () => {
    const made = board([
      { id: 'P1', file: withDivider('One', 1000) },
      { id: 'P2', file: withDivider('Two', 4000) },
    ]);
    expect(Object.keys(made.subcircuits ?? {}).sort()).toEqual([
      'One',
      'One_divider',
      'Two',
      'Two_divider',
    ]);
    const s = dc(made, 1);
    // First: 1 k + 1 k, loaded by the second one's 8 k: (1 k || 8 k) / (1 k + 1 k || 8 k).
    const r = (1000 * 8000) / 9000;
    expect(Math.abs(s.netVoltage('link1') - r / (1000 + r))).toBeLessThan(1e-7);
  });

  it('the knobs of a subcircuit of the pedal are knobs of the pedal', () => {
    const made = board([{ id: 'P1', file: withDivider('One', 1000), params: { X1_top: 3000 } }]);
    const s = dc(made, 1);
    expect(Math.abs(s.netVoltage('out') - 0.25)).toBeLessThan(1e-7); // 1 k below, 3 k above
  });
});

describe('core/footswitch in a pedal: the bypass', () => {
  /** In to out through R1 / R2 (a halver) when engaged; a lamp supply through the third pole. */
  const switched = (): CircuitFile =>
    file(
      'Switched',
      [
        part('IN1', 'core/audio-input'),
        part('OUT1', 'core/audio-output'),
        part('FS', 'core/footswitch'),
        part('R1', 'core/resistor', { resistance: 10000 }),
        part('R2', 'core/resistor', { resistance: 10000 }),
        part('B1', 'core/voltage-source', { voltage: 9 }),
        part('RL', 'core/resistor', { resistance: 1000 }),
      ],
      [
        net('gnd', 'IN1.minus', 'R2.b', 'B1.minus', 'RL.b'),
        net('in', 'IN1.plus', 'FS.in'),
        net('send', 'FS.send', 'R1.a'),
        net('x', 'R1.b', 'R2.a', 'FS.ret'),
        net('out', 'FS.out', 'OUT1.signal'),
        net('bat', 'B1.plus', 'FS.lamp_a'),
        net('lamp', 'FS.lamp_b', 'RL.a'),
      ],
    );

  it('engaged (the default): the signal goes through the circuit, and the lamp is on', () => {
    const s = dc(board([{ id: 'P1', file: switched() }]), 1);
    expect(Math.abs(s.netVoltage('out') - 0.5)).toBeLessThan(1e-4);
    expect(Math.abs(s.netVoltage('P1.lamp') - 9)).toBeLessThan(1e-3);
  });

  it('bypassed: the signal goes straight through, the pedal circuit is cut off, the lamp is off', () => {
    const s = dc(board([{ id: 'P1', file: switched(), params: { FS_engaged: false } }]), 1);
    expect(Math.abs(s.netVoltage('out') - 1)).toBeLessThan(1e-6);
    expect(Math.abs(s.netVoltage('P1.lamp'))).toBeLessThan(1e-6);
    // `send` and `ret` are open: the circuit of the pedal does not load the guitar.
    expect(Math.abs(s.netVoltage('P1.x'))).toBeLessThan(1e-6);
  });

  it('a bypassed pedal does not load the pedal before it: same result as if it were not there', () => {
    const f = halver();
    const without = dc(board([{ id: 'P1', file: f }]), 1);
    const withBypassed = dc(
      board([
        { id: 'P1', file: f },
        { id: 'P2', file: switched(), params: { FS_engaged: false } },
      ]),
      1,
    );
    expect(Math.abs(withBypassed.netVoltage('out') - without.netVoltage('out'))).toBeLessThan(1e-6);
  });

  it('can be switched while the circuit runs', () => {
    const s = solverOf(board([{ id: 'P1', file: switched() }]));
    s.setParam('IN1', 'signal', 1);
    s.solveDc();
    expect(Math.abs(s.netVoltage('out') - 0.5)).toBeLessThan(1e-4);
    s.setParam('P1.FS', 'engaged', false);
    for (let k = 0; k < 5; k++) s.step();
    expect(Math.abs(s.netVoltage('out') - 1)).toBeLessThan(1e-6);
    s.setParam('P1.FS', 'engaged', true);
    for (let k = 0; k < 5; k++) s.step();
    expect(Math.abs(s.netVoltage('out') - 0.5)).toBeLessThan(1e-4);
  });
});

describe('assembleBoard: the example pedals of the repository', () => {
  const names = [fuzzJson, boosterJson, overdriveJson];
  const load = (json: unknown): CircuitFile => json as CircuitFile;

  it('each pedal keeps its own bias point on the board (all node voltages, DC)', () => {
    const files = names.map(load);
    const made = board(files.map((f, k) => ({ id: `P${k + 1}`, file: f })));
    const together = dc(made, 0);
    files.forEach((f, k) => {
      const alone = dc(f, 0);
      for (const n of f.circuit.nets) {
        // The nets of the guitar and of the output are the ones of the board.
        if (n.id === 'gnd' || n.pins.some((p) => p.component === 'IN1' || p.component === 'OUT1'))
          continue;
        const inner = `P${k + 1}.${n.id}`;
        expect(Math.abs(together.netVoltage(inner) - alone.netVoltage(n.id))).toBeLessThan(1e-6);
      }
    });
  });

  it('the three pedals in a row run on a signal, without trouble', () => {
    const made = board(
      names.map((n, k) => ({ id: `P${k + 1}`, file: load(n) })),
      {
        guitarResistance: 10000,
      },
    );
    const s = solverOf(made);
    s.solveDc();
    let peak = 0;
    for (let k = 0; k < 4800; k++) {
      s.setParam('IN1', 'signal', 0.05 * Math.sin((2 * Math.PI * 440 * k) / 48_000));
      s.step();
      expect(s.converged).toBe(true);
      const v = s.netVoltage('out');
      expect(Number.isFinite(v)).toBe(true);
      peak = Math.max(peak, Math.abs(v));
    }
    expect(peak).toBeGreaterThan(0.01);
    expect(peak).toBeLessThan(10);
  });
});

describe('the example pedals have a bypass footswitch and an LED', () => {
  for (const [name, file] of [
    ['fuzz', fuzzJson],
    ['booster', boosterJson],
    ['overdrive', overdriveJson],
  ] as const) {
    it(`${name}: engaged it works and the LED is on; bypassed the signal goes through and the LED is off`, () => {
      const made = board([{ id: 'A', file: file as unknown as CircuitFile }], {
        guitarResistance: 0,
        guitarInductance: 0,
        guitarCapacitance: 0,
      });
      const s = solverOf(made);
      s.setParam('IN1', 'signal', 0.1);
      s.solveDc();
      const engagedLed = s.portCurrent('A.LED1');
      expect(engagedLed).toBeGreaterThan(0.5e-3);
      expect(engagedLed).toBeLessThan(3e-3);
      s.setParam('A.FS1', 'engaged', false);
      s.solveDc();
      expect(Math.abs(s.netVoltage('out') - 0.1)).toBeLessThan(1e-3);
      expect(Math.abs(s.portCurrent('A.LED1'))).toBeLessThan(1e-9);
    });
  }
});

describe('assembleBoard: the work of the solver on a board', () => {
  const pedals = { fuzz: fuzzJson, booster: boosterJson, overdrive: overdriveJson };

  // A step that needs many Newton iterations, or is divided in smaller steps, is slow: two pedals
  // in a row must not cost much more than the sum of the two alone, or the sound stutters.
  for (const [first, second] of [
    ['fuzz', 'booster'],
    ['booster', 'fuzz'],
    ['fuzz', 'overdrive'],
    ['overdrive', 'fuzz'],
  ] as const) {
    it(`${first} then ${second} converge in a few iterations, without dividing the steps`, () => {
      const made = board([
        { id: 'A', file: pedals[first] as unknown as CircuitFile },
        { id: 'B', file: pedals[second] as unknown as CircuitFile },
      ]);
      const s = solverOf(made);
      s.solveDc();
      let iterations = 0;
      let solves = 0;
      const steps = 4800;
      for (let k = 0; k < steps; k++) {
        s.setParam('IN1', 'signal', 0.2 * Math.sin((2 * Math.PI * 196 * k) / 48_000));
        s.step();
        iterations += s.newtonIterations;
        solves += s.substeps;
      }
      expect(iterations / steps).toBeLessThan(8);
      expect(solves / steps).toBeLessThan(1.3);
    });
  }
});

describe('assembleBoard: the pickup of the guitar', () => {
  /** Peak at `out` for a sine of `freq` Hz and 1 V on the guitar, after the start-up has passed. */
  function peak(options: Parameters<typeof assembleBoard>[1], freq: number): number {
    const s = solverOf(board([{ id: 'P1', file: halver() }], options));
    s.solveDc();
    let max = 0;
    const n = 48_000 / freq;
    for (let k = 0; k < 20 * n; k++) {
      s.setParam('IN1', 'signal', Math.sin((2 * Math.PI * freq * k) / 48_000));
      s.step();
      if (k > 10 * n) max = Math.max(max, Math.abs(s.netVoltage('out')));
    }
    return max;
  }

  it('without a coil the source is flat: 1 V on 6k into 20k, halved at the output', () => {
    const p = peak({ guitarResistance: 6000 }, 1000);
    expect(Math.abs(p - (0.5 * 20_000) / 26_000)).toBeLessThan(2e-3);
  });

  it('a coil in series takes the highs away, and leaves the lows alone', () => {
    const options = { guitarResistance: 6000, guitarInductance: 2.5 };
    const low = peak(options, 50);
    const high = peak(options, 5000);
    // |Z| = 20k / |26k + jwL| with L = 2.5 H: w = 2 pi 5000 gives 78.5k of reactance.
    const expected = (f: number) => (0.5 * 20_000) / Math.hypot(26_000, 2 * Math.PI * f * 2.5);
    expect(Math.abs(low - expected(50))).toBeLessThan(5e-3);
    expect(Math.abs(high - expected(5000))).toBeLessThan(1e-2);
    expect(high).toBeLessThan(low / 2);
  });

  it('a capacitor to ground takes the highs away as well', () => {
    const flat = peak({ guitarResistance: 6000 }, 8000);
    const cabled = peak({ guitarResistance: 6000, guitarCapacitance: 5e-9 }, 8000);
    expect(cabled).toBeLessThan(flat * 0.7);
  });

  it('zero or no value leaves the part out, and the ids are reserved', () => {
    const none = board([{ id: 'P1', file: halver() }], {
      guitarResistance: 0,
      guitarInductance: 0,
      guitarCapacitance: 0,
    });
    expect(none.circuit.components.map((c) => c.id)).toEqual(['IN1', 'P1', 'OUT1']);
    const all = board([{ id: 'P1', file: halver() }], {
      guitarResistance: 6000,
      guitarInductance: 2.5,
      guitarCapacitance: 5e-10,
    });
    expect(all.circuit.components.map((c) => c.id)).toEqual([
      'IN1',
      'LG',
      'RG',
      'CG',
      'P1',
      'OUT1',
    ]);
    expect(assembleBoard([{ id: 'LG', file: halver() }]).ok).toBe(false);
    expect(assembleBoard([], { guitarInductance: -1 }).ok).toBe(false);
  });
});

describe('assembleBoard: free cables', () => {
  const f = halver();
  const two = [
    { id: 'P1', file: f },
    { id: 'P2', file: f },
  ];

  it('the cables of a chain give the same circuit as the chain itself, up to net names', () => {
    expect(chainCables(['P1', 'P2'])).toEqual([
      { from: 'IN1', to: 'P1' },
      { from: 'P1', to: 'P2' },
      { from: 'P2', to: 'OUT1' },
    ]);
    const b = dc(board(two, { cables: chainCables(['P1', 'P2']) }), 1);
    expect(Math.abs(b.netVoltage('P1_out') - 0.4)).toBeLessThan(1e-7);
    expect(Math.abs(b.netVoltage('P2_out') - 0.2)).toBeLessThan(1e-7);
  });

  it('the order is the order of the cables, not of the list', () => {
    const b = dc(
      board(
        [
          { id: 'P1', file: f, params: {} },
          { id: 'P2', file: halver('Other') },
        ],
        {
          cables: [
            { from: 'IN1', to: 'P2' },
            { from: 'P2', to: 'P1' },
            { from: 'P1', to: 'OUT1' },
          ],
        },
      ),
      1,
    );
    expect(Math.abs(b.netVoltage('P2_out') - 0.4)).toBeLessThan(1e-7);
    expect(Math.abs(b.netVoltage('P1_out') - 0.2)).toBeLessThan(1e-7);
  });

  it('a jack with nothing plugged in is left open, and the board still solves', () => {
    const b = dc(
      board(two, {
        cables: [
          { from: 'IN1', to: 'P1' },
          { from: 'P1', to: 'OUT1' },
        ],
      }),
      1,
    );
    expect(Math.abs(b.netVoltage('P1_out') - 0.5)).toBeLessThan(1e-4);
    expect(Math.abs(b.netVoltage('P2_out'))).toBeLessThan(1e-6);
  });

  it('one output into two inputs is a Y cable: both get the signal and load the source', () => {
    const b = dc(
      board(two, {
        cables: [
          { from: 'IN1', to: 'P1' },
          { from: 'IN1', to: 'P2' },
          { from: 'P1', to: 'OUT1' },
        ],
      }),
      1,
    );
    // Both dividers hang on the guitar (ideal source here): each one halves it.
    expect(Math.abs(b.netVoltage('P1_out') - 0.5)).toBeLessThan(1e-7);
    expect(Math.abs(b.netVoltage('P2_out') - 0.5)).toBeLessThan(1e-7);
  });

  it('two outputs into one input go through a passive mixer: the average, reduced', () => {
    const b = dc(
      board(two, {
        cables: [
          { from: 'IN1', to: 'P1' },
          { from: 'IN1', to: 'P2' },
          { from: 'P1', to: 'OUT1' },
          { from: 'P2', to: 'OUT1' },
        ],
      }),
      1,
    );
    // Two 0.5 V sources behind 10 k each, the output is open (10 M, so not exactly): about 0.5 V.
    // The dividers are stiff (5 k), the mixer leads see the same voltage, so no current flows.
    expect(Math.abs(b.netVoltage('OUT1_mix') - 0.5)).toBeLessThan(1e-3);
  });

  it('a mixer of two different levels settles between them', () => {
    const quarter = file(
      'Quarter',
      [
        part('IN1', 'core/audio-input'),
        part('OUT1', 'core/audio-output'),
        part('R1', 'core/resistor', { resistance: 30000 }),
        part('R2', 'core/resistor', { resistance: 10000 }),
      ],
      [
        net('gnd', 'IN1.minus', 'R2.b'),
        net('in', 'IN1.plus', 'R1.a'),
        net('out', 'R1.b', 'R2.a', 'OUT1.signal'),
      ],
    );
    const b = dc(
      board(
        [
          { id: 'P1', file: f },
          { id: 'P2', file: quarter },
        ],
        {
          cables: [
            { from: 'IN1', to: 'P1' },
            { from: 'IN1', to: 'P2' },
            { from: 'P1', to: 'OUT1' },
            { from: 'P2', to: 'OUT1' },
          ],
        },
      ),
      1,
    );
    const v = b.netVoltage('OUT1_mix');
    expect(v).toBeGreaterThan(0.25);
    expect(v).toBeLessThan(0.5);
  });

  it('refuses cables that make no sense', () => {
    const bad = (cables: { from: string; to: string }[]) => assembleBoard(two, { cables }).ok;
    expect(bad([{ from: 'OUT1', to: 'P1' }])).toBe(false);
    expect(bad([{ from: 'P1', to: 'IN1' }])).toBe(false);
    expect(bad([{ from: 'P1', to: 'P1' }])).toBe(false);
    expect(bad([{ from: 'P9', to: 'P1' }])).toBe(false);
    expect(
      bad([
        { from: 'IN1', to: 'P1' },
        { from: 'IN1', to: 'P1' },
      ]),
    ).toBe(false);
    expect(bad([])).toBe(true);
  });

  it('warns when the guitar does not reach the output', () => {
    const made = assembleBoard(two, { cables: [{ from: 'IN1', to: 'P1' }] });
    expect(made.ok && made.warnings.length).toBe(1);
  });

  it('knows which pedals are in the signal path', () => {
    const cables = [
      { from: 'IN1', to: 'P1' },
      { from: 'P1', to: 'OUT1' },
      { from: 'P2', to: 'P3' },
    ];
    const path = signalPath(['P1', 'P2', 'P3'], cables);
    expect([...path.fromGuitar]).toEqual(['P1']);
    expect([...path.toOutput]).toEqual(['P1']);
    expect(path.heard).toBe(true);
    expect(signalPath(['P1'], []).heard).toBe(false);
  });

  it('three real pedals wired out of order run on a signal', () => {
    const made = board(
      [fuzzJson, boosterJson, overdriveJson].map((n, k) => ({
        id: `P${k + 1}`,
        file: n as unknown as CircuitFile,
      })),
      {
        guitarResistance: 10000,
        cables: [
          { from: 'IN1', to: 'P3' },
          { from: 'P3', to: 'P1' },
          { from: 'P1', to: 'P2' },
          { from: 'P2', to: 'OUT1' },
        ],
      },
    );
    const s = solverOf(made);
    s.solveDc();
    let peak = 0;
    for (let k = 0; k < 2400; k++) {
      s.setParam('IN1', 'signal', 0.05 * Math.sin((2 * Math.PI * 440 * k) / 48_000));
      s.step();
      expect(s.converged).toBe(true);
      peak = Math.max(peak, Math.abs(s.netVoltage('P2_out')));
    }
    expect(peak).toBeGreaterThan(0.01);
  });
});
