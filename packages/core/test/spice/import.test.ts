import { describe, expect, it } from 'vitest';
import { registerCorePlugins } from '../../src/components';
import { CircuitSolver, createPluginRegistry, flattenCircuit } from '../../src/solver';
import { importSpice } from '../../src/spice';

const registry = createPluginRegistry();
registerCorePlugins(registry);

function imported(text: string) {
  const result = importSpice(text);
  if (!result.ok) throw new Error(result.issues.map((i) => i.message).join('; '));
  return result;
}

function failures(text: string): string[] {
  const result = importSpice(text);
  return result.ok ? [] : result.issues.filter((i) => i.severity === 'error').map((i) => i.code);
}

/** The DC voltage of a node of the imported circuit (subcircuits flattened). */
function dc(text: string, node: string): number {
  const file = imported(text).file;
  const solver = new CircuitSolver(flattenCircuit(file.circuit, file.subcircuits), registry);
  solver.solveDc();
  return solver.netVoltage(node);
}

describe('importSpice: the elements', () => {
  const file = imported(`Divider
V1 in 0 DC 9
R1 in out 1k
R2 out 0 2k
C1 out 0 10n
`).file;

  it('imports an inductor, within the limits of the part', () => {
    const file = imported('t\nL1 a 0 10m\n').file;
    expect(file.circuit.components[0]).toEqual({
      id: 'L1',
      type: 'core/inductor',
      params: { inductance: 0.01 },
    });
    expect(failures('t\nL1 a 0 1000\n')).toContain('bad-value');
  });

  it('imports a transistor with its model, and refuses a wrong one', () => {
    const file = imported('t\n.model q1 NPN(IS=1e-14 BF=200 BR=2)\nQ1 c b e q1\n').file;
    expect(file.circuit.components[0]).toEqual({
      id: 'Q1',
      type: 'core/npn',
      params: { model: 'custom', is: 1e-14, bf: 200, br: 2 },
    });
    const pins = file.circuit.nets.flatMap((n) => n.pins.map((p) => `${n.id}=${p.pin}`));
    expect(pins.sort()).toEqual(['b=b', 'c=c', 'e=e']);
    expect(imported('t\n.model p PNP\nQ1 c b e p\n').file.circuit.components[0]?.type).toBe(
      'core/pnp',
    );
    expect(failures('t\nQ1 c b e nomodel\n')).toContain('unknown-model');
    expect(failures('t\n.model d1 D\nQ1 c b e d1\n')).toContain('unknown-model');
    const early = imported('t\n.model q NPN(VAF=75)\nQ1 c b e q\n').file.circuit.components[0];
    expect(early?.params?.['vaf']).toBe(75);
    const warned = importSpice('t\n.model q NPN(BF=100 RB=10)\nQ1 c b e q\n');
    expect(warned.ok && warned.warnings.some((w) => w.code === 'ignored')).toBe(true);
  });

  it('imports a JFET with its model, and refuses a wrong one', () => {
    const file = imported('t\n.model j1 NJF(VTO=-1.5 BETA=1m LAMBDA=0.01 CGS=2p)\nJ1 d g s j1\n');
    expect(file.warnings.some((w) => w.code === 'ignored')).toBe(true);
    expect(file.file.circuit.components[0]).toEqual({
      id: 'J1',
      type: 'core/njfet',
      params: { model: 'custom', vto: -1.5, beta: 0.001, lambda: 0.01 },
    });
    const pins = file.file.circuit.nets.flatMap((n) => n.pins.map((p) => `${n.id}=${p.pin}`));
    expect(pins.sort()).toEqual(['d=d', 'g=g', 's=s']);
    expect(imported('t\n.model p PJF\nJ1 d g s p\n').file.circuit.components[0]?.type).toBe(
      'core/pjfet',
    );
    expect(failures('t\n.model q NPN\nJ1 d g s q\n')).toContain('unknown-model');
    expect(failures('t\nJ1 d g s nomodel\n')).toContain('unknown-model');
    expect(failures('t\n.model j NJF(VTO=1)\nJ1 d g s j\n')).toContain('bad-value');
  });

  it('imports a MOSFET: K = KP W / L, bulk on the source, level 1 only', () => {
    const card = 'M1 d g s s nm W=10u L=2u';
    const file = imported(`t\n.model nm NMOS(VTO=2 KP=20u LAMBDA=0.01 CBD=1p)\n${card}\n`);
    expect(file.warnings.some((w) => w.code === 'ignored')).toBe(true);
    const part = file.file.circuit.components[0]!;
    expect(part.type).toBe('core/nmos');
    expect(part.params?.['vto']).toBe(2);
    expect(Math.abs((part.params?.['kp'] as number) - 1e-4)).toBeLessThan(1e-12);
    const pins = file.file.circuit.nets.flatMap((n) => n.pins.map((p) => `${n.id}=${p.pin}`));
    expect(pins.sort()).toEqual(['d=d', 'g=g', 's=s']);
    const p = imported('t\n.model pm PMOS(VTO=-1.5 KP=5m)\nM1 d g s s pm\n').file.circuit
      .components[0];
    expect(p?.type).toBe('core/pmos');
    expect(p?.params?.['vto']).toBe(1.5);
    expect(failures('t\n.model nm NMOS(VTO=2 KP=5m)\nM1 d g s b nm\n')).toContain(
      'unsupported-element',
    );
    expect(failures('t\n.model nm NMOS(VTO=2 LEVEL=3)\nM1 d g s s nm\n')).toContain(
      'unknown-model',
    );
    expect(failures('t\n.model nm NMOS(VTO=-2)\nM1 d g s s nm\n')).toContain('bad-value');
    expect(failures('t\n.model nm D\nM1 d g s s nm\n')).toContain('unknown-model');
    expect(failures('t\nM1 d g s s nomodel\n')).toContain('unknown-model');
  });

  it('makes the parts with their values, and the ground from node 0', () => {
    expect(file.meta.name).toBe('Divider');
    const part = (id: string) => file.circuit.components.find((c) => c.id === id);
    expect(part('R1')).toEqual({ id: 'R1', type: 'core/resistor', params: { resistance: 1000 } });
    expect(part('C1')?.params?.['capacitance']).toBeCloseTo(1e-8, 18);
    expect(part('V1')?.type).toBe('core/voltage-source');
    const gnd = file.circuit.nets.find((n) => n.id === 'gnd');
    expect(gnd?.pins.map((p) => `${p.component}.${p.pin}`).sort()).toEqual([
      'C1.b',
      'R2.b',
      'V1.minus',
    ]);
  });

  it('gives the voltage a divider has', () => {
    expect(dc('t\nV1 in 0 9\nR1 in out 1k\nR2 out 0 2k\n', 'out')).toBeCloseTo(6, 6);
  });

  it('reads a current source with the SPICE direction (plus to minus through the source)', () => {
    // 1 mA from node 0 into `a` through I1 (plus = 0, minus = a): raises `a`.
    expect(dc('t\nI1 0 a 1m\nR1 a 0 1k\n', 'a')).toBeCloseTo(1, 6);
  });

  it('reads a sine source', () => {
    const f = imported('t\nV1 in 0 SIN(0.1 2 440)\nR1 in 0 1k\n').file;
    expect(f.circuit.components[0]).toEqual({
      id: 'V1',
      type: 'core/sine-source',
      params: { offset: 0.1, amplitude: 2, frequency: 440 },
    });
  });
});

describe('importSpice: the diode', () => {
  // A resistor into a diode: the voltage is the solution of (V - v)/R = IS (exp(v / (N Vt)) - 1).
  const IS = 2.52e-9;
  const N = 1.752;
  const VT = 0.025852;

  function expected(volts: number, ohms: number): number {
    let low = 0;
    let high = volts;
    for (let i = 0; i < 200; i += 1) {
      const mid = (low + high) / 2;
      const balance = (volts - mid) / ohms - IS * (Math.exp(mid / (N * VT)) - 1);
      if (balance > 0) low = mid;
      else high = mid;
    }
    return (low + high) / 2;
  }

  it('takes IS and N from the model, and agrees with the equation', () => {
    const text = `t
V1 in 0 5
R1 in a 1k
D1 a 0 DM
.model DM D(IS=2.52n N=1.752)
`;
    expect(dc(text, 'a')).toBeCloseTo(expected(5, 1000), 5);
  });

  it('uses the SPICE defaults for what the model leaves out', () => {
    const file = imported('t\nD1 a 0 DM\n.model DM D\n').file;
    expect(file.circuit.components[0]?.params).toEqual({
      model: 'custom',
      is: 1e-14,
      n: 1,
      panel: false,
    });
  });

  it('warns about the parameters it does not use, and not about those that are 0', () => {
    const warned = imported('t\nD1 a 0 DM\n.model DM D(IS=1n RS=10 CJO=0)\n').warnings;
    expect(warned.some((w) => w.message.includes('RS'))).toBe(true);
    expect(warned.some((w) => w.message.includes('CJO'))).toBe(false);
  });

  it('refuses a diode without its model, or with another type of model', () => {
    expect(failures('t\nD1 a 0 nothing\n')).toContain('unknown-model');
    expect(failures('t\nD1 a 0 q\n.model q NPN(IS=1f)\n')).toContain('unknown-model');
  });
});

describe('importSpice: subcircuits', () => {
  const text = `Two dividers
V1 in 0 9
X1 in mid div k=1k
X2 mid out div k=3k
R9 out 0 100meg
.subckt div a b params: k=2k
R1 a b {k}
R2 b 0 1k
.ends div
`;

  it('makes the definition, with its parameter exposed, and the instances with their values', () => {
    const file = imported(text).file;
    const def = file.subcircuits?.['div'];
    expect(def?.ports).toEqual([
      { id: 'a', net: 'a' },
      { id: 'b', net: 'b' },
    ]);
    expect(def?.params).toEqual([{ id: 'k', label: 'k', component: 'R1', param: 'resistance' }]);
    expect(def?.components.find((c) => c.id === 'R1')?.params?.['resistance']).toBe(2000);
    expect(file.circuit.components.find((c) => c.id === 'X2')).toEqual({
      id: 'X2',
      type: 'sub:div',
      params: { k: 3000 },
    });
  });

  it('gives the same voltages as the netlist written without subcircuits', () => {
    const flat = `t
V1 in 0 9
R1a in mid 1k
R2a mid 0 1k
R1b mid out 3k
R2b out 0 1k
R9 out 0 100meg
`;
    expect(dc(text, 'out')).toBeCloseTo(dc(flat, 'out'), 6);
    expect(dc(text, 'mid')).toBeCloseTo(dc(flat, 'mid'), 6);
  });

  it('refuses a subcircuit that is not defined, with the wrong number of nodes, or a parameter that is not there', () => {
    expect(failures('t\nX1 a b nothing\n')).toContain('unknown-subckt');
    expect(failures('t\nX1 a div\n.subckt div p q\nR1 p q 1\n.ends\n')).toContain('bad-syntax');
    expect(failures('t\nX1 a b div z=1\n.subckt div p q\nR1 p q 1\n.ends\n')).toContain(
      'unknown-parameter',
    );
  });

  it('refuses a parameter that two parts use, and a subcircuit that contains itself', () => {
    expect(failures('t\n.subckt s a b params: k=1\nR1 a b {k}\nR2 a b {k}\n.ends\n')).toContain(
      'shared-parameter',
    );
    expect(failures('t\nX1 a b s\n.subckt s p q\nX2 p q s\n.ends\n')).toContain('not-flattenable');
  });

  it('replaces a .param by its value, without exposing it', () => {
    const file = imported('t\n.param rin=4.7k\nR1 a 0 {rin}\n').file;
    expect(file.circuit.components[0]?.params).toEqual({ resistance: 4700 });
  });
});

describe('importSpice: what it refuses', () => {
  it('names the element types that are not supported yet', () => {
    expect(failures('t\nE1 o 0 i 0 10\n')).toContain('unsupported-element');
    expect(failures('t\nE1 o 0 i 0 10\n')).toContain('unsupported-element');
  });

  it('refuses sources it cannot play, and values that cannot be used', () => {
    expect(failures('t\nV1 a 0 PULSE(0 1 0 1n 1n 1m 2m)\n')).toContain('unsupported-source');
    expect(failures('t\nV1 a 0 SIN(0 1 1k 1m)\n')).toContain('unsupported-source');
    expect(failures('t\nR1 a b 0\n')).toContain('bad-value');
    expect(failures('t\nR1 a b abc\n')).toContain('bad-value');
    expect(failures('t\nR1 a b 1k\nr1 b 0 1k\n')).toContain('duplicate-name');
  });

  it('gives all the problems, with the lines, and no file', () => {
    const result = importSpice('t\nE1 o 0 i 0 10\nG1 o 0 i 0 1m\n');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.map((i) => i.line)).toEqual([2, 3]);
    }
  });

  it('gives warnings with a file that can be used', () => {
    const result = importSpice('t\nV1 in 0 DC 1 AC 1\nR1 in 0 1k\n.tran 1u 1m\n');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.warnings.length).toBeGreaterThan(0);
  });
});
