import { describe, expect, it } from 'vitest';
import { parseSpice, parseSpiceNumber, resolveNumber } from '../../src/spice';

describe('parseSpiceNumber', () => {
  it('reads the suffixes of SPICE (m is milli, meg is mega)', () => {
    expect(parseSpiceNumber('10')).toBe(10);
    expect(parseSpiceNumber('4.7k')).toBeCloseTo(4700, 9);
    expect(parseSpiceNumber('100n')).toBeCloseTo(1e-7, 20);
    expect(parseSpiceNumber('1meg')).toBe(1e6);
    expect(parseSpiceNumber('1M')).toBeCloseTo(1e-3, 12);
    expect(parseSpiceNumber('2.2u')).toBeCloseTo(2.2e-6, 18);
    expect(parseSpiceNumber('33p')).toBeCloseTo(3.3e-11, 22);
    expect(parseSpiceNumber('5mil')).toBeCloseTo(127e-6, 12);
    expect(parseSpiceNumber('1e-9')).toBe(1e-9);
    expect(parseSpiceNumber('-.5')).toBe(-0.5);
  });

  it('ignores the unit after the suffix, and refuses what is not a number', () => {
    expect(parseSpiceNumber('10uF')).toBeCloseTo(1e-5, 15);
    expect(parseSpiceNumber('5V')).toBe(5);
    expect(parseSpiceNumber('1kOhm')).toBe(1000);
    expect(Number.isNaN(parseSpiceNumber('abc'))).toBe(true);
    expect(Number.isNaN(parseSpiceNumber(''))).toBe(true);
    expect(Number.isNaN(parseSpiceNumber('1..2'))).toBe(true);
  });
});

describe('resolveNumber', () => {
  it('reads a number, a name between braces, or a bare known name', () => {
    expect(resolveNumber('{rin}', { rin: 1000 })).toBe(1000);
    expect(resolveNumber('RIN', { rin: 1000 })).toBe(1000);
    expect(resolveNumber('2k', {})).toBe(2000);
    expect(Number.isNaN(resolveNumber('{nothing}', {}))).toBe(true);
  });
});

const SIMPLE = `Diode clipper
* a comment
V1 in 0 DC 0 AC 1 ; the input
R1 in out 1k
C1 out 0 100n
D1 out 0 D1N4148
D2 0 out D1N4148
.model D1N4148 D(IS=2.52n N=1.752)
.tran 1u 10m
.end
`;

describe('parseSpice: a simple netlist', () => {
  const net = parseSpice(SIMPLE);

  it('takes the first line as the title, and skips comments', () => {
    expect(net.title).toBe('Diode clipper');
    expect(net.elements.map((e) => e.name)).toEqual(['V1', 'R1', 'C1', 'D1', 'D2']);
  });

  it('reads nodes, values and models', () => {
    const r1 = net.elements.find((e) => e.name === 'R1');
    expect(r1?.nodes).toEqual(['in', 'out']);
    expect(r1?.values).toEqual(['1k']);
    const v1 = net.elements.find((e) => e.name === 'V1');
    expect(v1?.values).toEqual(['DC', '0', 'AC', '1']);
    const d1 = net.elements.find((e) => e.name === 'D1');
    expect(d1?.model).toBe('d1n4148');
    expect(d1?.nodes).toEqual(['out', '0']);
    expect(net.models['d1n4148']?.type).toBe('d');
    expect(net.models['d1n4148']?.params).toEqual({ is: '2.52n', n: '1.752' });
  });

  it('warns about the analyses it ignores, and finds no error', () => {
    expect(net.issues.some((i) => i.severity === 'error')).toBe(false);
    expect(net.issues.some((i) => i.message.includes('.tran'))).toBe(true);
  });
});

describe('parseSpice: the form of the text', () => {
  it('joins continuation lines and reads a netlist without a title', () => {
    const net = parseSpice('.subckt amp in out\n+ vcc gnd\nR1 in out 1k\n.ends\n');
    expect(net.title).toBe('');
    expect(net.subckts['amp']?.ports).toEqual(['in', 'out', 'vcc', 'gnd']);
  });

  it('is not case sensitive for nodes, and keeps the names of elements', () => {
    const net = parseSpice('t\nRin IN Out 1K\n');
    expect(net.elements[0]?.name).toBe('Rin');
    expect(net.elements[0]?.nodes).toEqual(['in', 'out']);
    expect(parseSpiceNumber(net.elements[0]?.values[0] ?? '')).toBe(1000);
  });

  it('reads name = value with spaces, and Windows line ends', () => {
    const net = parseSpice('t\r\nD1 a b dm\r\n.model dm D (is = 1e-14 n = 1.1)\r\n');
    expect(net.models['dm']?.params).toEqual({ is: '1e-14', n: '1.1' });
  });

  it('reads the .param values, also those that use an earlier one', () => {
    const net = parseSpice('t\n.param rin=10k gain=2\n.param rf={rin}\n');
    expect(net.params).toEqual({ rin: 10000, gain: 2, rf: 10000 });
  });
});

describe('parseSpice: subcircuits', () => {
  const net = parseSpice(`t
.subckt stage in out vcc params: g=2
R1 in n1 1k
R2 n1 out {g}
.ends stage
X1 a b vcc stage g=5
`);

  it('reads the definition: ports, default parameters and elements', () => {
    const stage = net.subckts['stage'];
    expect(stage?.ports).toEqual(['in', 'out', 'vcc']);
    expect(stage?.params).toEqual({ g: '2' });
    expect(stage?.elements.length).toBe(2);
  });

  it('reads an X card: the last word is the subcircuit', () => {
    const x = net.elements.find((e) => e.name === 'X1');
    expect(x?.nodes).toEqual(['a', 'b', 'vcc']);
    expect(x?.model).toBe('stage');
    expect(x?.params).toEqual({ g: '5' });
  });
});

describe('parseSpice: what it cannot read', () => {
  const codes = (text: string) => parseSpice(text).issues.map((i) => i.code);

  it('says so for an element type, a directive, a card that is too short and an open .subckt', () => {
    expect(codes('t\nZ1 a b 1\n')).toContain('unsupported-element');
    expect(codes('t\n.include lib.sub\n')).toContain('unsupported-directive');
    expect(codes('t\nR1 a\n')).toContain('bad-syntax');
    expect(codes('t\n.subckt a b\nR1 a b 1\n')).toContain('unterminated-subckt');
    expect(codes('t\n.ends\n')).toContain('unexpected-ends');
  });

  it('gives the line of the problem', () => {
    const net = parseSpice('t\nR1 a b 1\nZ1 a b 1\n');
    expect(net.issues.find((i) => i.code === 'unsupported-element')?.line).toBe(3);
  });

  it('does not throw for any text', () => {
    for (const text of ['', '\n\n', '*', '+', '.', 'R', '.model', '.subckt', 'X1', '(((', '=']) {
      expect(Array.isArray(parseSpice(text).issues)).toBe(true);
    }
  });
});
