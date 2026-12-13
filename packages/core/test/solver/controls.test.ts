import { describe, expect, it } from 'vitest';
import {
  changeoverSwitch,
  corePlugins,
  potentiometer,
  pushbutton,
  toggleSwitch,
  registerCorePlugins,
  wiperFraction,
} from '../../src/components';
import type { CircuitDefinition, ComponentInstance, Net } from '../../src/format';
import { CircuitError, CircuitSolver, createPluginRegistry } from '../../src/solver';

const V = (id: string, volts: number): ComponentInstance => ({
  id,
  type: 'core/voltage-source',
  params: { voltage: volts },
});
const R = (id: string, ohms: number): ComponentInstance => ({
  id,
  type: 'core/resistor',
  params: { resistance: ohms },
});

function net(id: string, ...refs: string[]): Net {
  return {
    id,
    pins: refs.map((ref) => {
      const [component = '', pin = ''] = ref.split('.');
      return { component, pin };
    }),
  };
}

function solverFor(circuit: CircuitDefinition): CircuitSolver {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);
  return new CircuitSolver(circuit, registry, { gmin: 0 });
}

/** 9 V across a potentiometer (a to ground, b to 9 V), with an optional load on the wiper. */
function potCircuit(params: Record<string, number | string>, load?: number): CircuitDefinition {
  const components: ComponentInstance[] = [
    V('V1', 9),
    { id: 'P1', type: 'core/potentiometer', params },
  ];
  const out = ['P1.w'];
  const gnd = ['V1.minus', 'P1.a'];
  if (load !== undefined) {
    components.push(R('RL', load));
    out.push('RL.a');
    gnd.push('RL.b');
  }
  return {
    components,
    nets: [net('gnd', ...gnd), net('hot', 'V1.plus', 'P1.b'), net('out', ...out)],
  };
}

describe('core/potentiometer', () => {
  it('divides the voltage by the knob position', () => {
    for (const position of [0, 0.1, 0.5, 0.9, 1]) {
      const s = solverFor(potCircuit({ resistance: 10000, position }));
      s.solveDc();
      expect(Math.abs(s.netVoltage('out') - 9 * position)).toBeLessThan(1e-6);
    }
  });

  it('is loaded by what is connected to the wiper', () => {
    const f = 0.5;
    const total = 100000;
    const load = 47000;
    const s = solverFor(potCircuit({ resistance: total, position: f }, load));
    s.solveDc();
    const bottom = (f * total * load) / (f * total + load);
    const expected = (9 * bottom) / (bottom + (1 - f) * total);
    expect(Math.abs(s.netVoltage('out') - expected)).toBeLessThan(1e-9);
  });

  it('log taper gives about 18 % at mid-travel; revlog is its mirror', () => {
    expect(wiperFraction('log', 0.5)).toBeCloseTo(0.1829, 3);
    expect(wiperFraction('log', 0)).toBe(0);
    expect(wiperFraction('log', 1)).toBeCloseTo(1, 12);
    expect(wiperFraction('revlog', 0.5)).toBeCloseTo(1 - 0.1829, 3);
    expect(wiperFraction('linear', 0.3)).toBe(0.3);
    const s = solverFor(potCircuit({ resistance: 10000, position: 0.5, taper: 'log' }));
    s.solveDc();
    expect(Math.abs(s.netVoltage('out') - 9 * wiperFraction('log', 0.5))).toBeLessThan(1e-6);
  });

  it('turning the knob while running changes the output without recompiling', () => {
    const s = solverFor(potCircuit({ resistance: 10000, position: 0.2 }, 1e6));
    s.solveDc();
    s.step();
    const before = s.netVoltage('out');
    s.setParam('P1', 'position', 0.8);
    s.step();
    expect(Math.abs(before - 9 * 0.2)).toBeLessThan(0.01);
    expect(Math.abs(s.netVoltage('out') - 9 * 0.8)).toBeLessThan(0.02);
  });

  it('rejects a position outside 0..1', () => {
    expect(() => solverFor(potCircuit({ resistance: 10000, position: 1.5 }))).toThrow(CircuitError);
    const s = solverFor(potCircuit({ resistance: 10000, position: 0.5 }));
    expect(() => s.setParam('P1', 'position', -0.1)).toThrow(CircuitError);
  });
});

function contactCircuit(type: string, param: string, value: boolean): CircuitDefinition {
  return {
    components: [
      V('V1', 9),
      R('R1', 1000),
      { id: 'S1', type, params: { [param]: value } },
      R('R2', 1000),
    ],
    nets: [
      net('gnd', 'V1.minus', 'R2.b'),
      net('in', 'V1.plus', 'R1.a'),
      net('x', 'R1.b', 'S1.a'),
      net('y', 'S1.b', 'R2.a'),
    ],
  };
}

describe('core/switch and core/pushbutton', () => {
  const cases: [string, string][] = [
    ['core/switch', 'closed'],
    ['core/pushbutton', 'pressed'],
  ];
  for (const [type, param] of cases) {
    it(`${type}: conducts when ${param}, blocks otherwise`, () => {
      const closed = solverFor(contactCircuit(type, param, true));
      closed.solveDc();
      expect(Math.abs(closed.netVoltage('y') - (9 * 1000) / 2000.01)).toBeLessThan(1e-4);
      const open = solverFor(contactCircuit(type, param, false));
      open.solveDc();
      expect(Math.abs(open.netVoltage('y'))).toBeLessThan(1e-6);
      expect(Math.abs(open.netVoltage('x') - 9)).toBeLessThan(1e-6);
    });

    it(`${type}: can change while running`, () => {
      const s = solverFor(contactCircuit(type, param, false));
      s.solveDc();
      s.step();
      expect(Math.abs(s.netVoltage('y'))).toBeLessThan(1e-6);
      s.setParam('S1', param, true);
      s.step();
      expect(s.netVoltage('y')).toBeGreaterThan(4.4);
      s.setParam('S1', param, false);
      s.step();
      expect(Math.abs(s.netVoltage('y'))).toBeLessThan(1e-6);
    });
  }
});

describe('core plugins', () => {
  it('have unique ids in the core/ namespace', () => {
    const ids = corePlugins.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id.startsWith('core/')).toBe(true);
    for (const id of ['core/potentiometer', 'core/switch', 'core/pushbutton', 'core/opamp']) {
      expect(ids.includes(id)).toBe(true);
    }
  });

  it('declare every pin of their symbol', () => {
    for (const p of corePlugins) {
      expect(Object.keys(p.symbol.pins).sort()).toEqual(p.pins.map((x) => x.id).sort());
    }
  });
});

describe('potentiometer symbol', () => {
  const markup = (position: number, taper = 'linear'): string =>
    potentiometer.symbol.dynamic!((id) => ({ position, taper })[id as 'position' | 'taper']);
  const wiperX = (svg: string): number => Number(/M30 0V8H([\d.]+)V24/.exec(svg)![1]);

  it('moves the wiper arrow along the track, from pin a to pin b', () => {
    expect(wiperX(markup(0))).toBe(15);
    expect(wiperX(markup(0.5))).toBe(30);
    expect(wiperX(markup(1))).toBe(45);
    expect(wiperX(markup(0.25)) < wiperX(markup(0.75))).toBe(true);
  });

  it('follows the taper: a log taper is nearer to pin a at mid-travel', () => {
    expect(wiperX(markup(0.5, 'log')) < 30).toBe(true);
    expect(wiperX(markup(0.5, 'revlog')) > 30).toBe(true);
  });

  it('keeps the pin of the wiper where it is declared', () => {
    expect(markup(0.9).includes('M30 0V8')).toBe(true);
    expect(potentiometer.symbol.pins['w']).toEqual({ x: 30, y: 0 });
  });
});

describe('switch and push button symbols', () => {
  const closedMarkup = (plugin: typeof toggleSwitch, id: string, value: boolean): string =>
    plugin.symbol.dynamic!((p) => (p === id ? value : false));

  it('the switch blade lies flat when closed and rises when open', () => {
    expect(closedMarkup(toggleSwitch, 'closed', true)).toContain('M10 20L30 20');
    expect(closedMarkup(toggleSwitch, 'closed', false)).toContain('M10 20L28 8');
    expect(toggleSwitch.symbol.svg).toContain('M10 20L28 8'); // the static symbol is the open one
  });

  it('the push button bar drops when pressed', () => {
    expect(closedMarkup(pushbutton, 'pressed', false)).toContain('M8 14H32');
    expect(closedMarkup(pushbutton, 'pressed', true)).toContain('M8 18H32');
    expect(pushbutton.symbol.svg).toContain('M8 14H32');
  });

  it('keeps the pins where they are', () => {
    for (const plugin of [toggleSwitch, pushbutton]) {
      expect(plugin.symbol.pins['a']).toEqual({ x: 0, y: 20 });
      expect(plugin.symbol.pins['b']).toEqual({ x: 40, y: 20 });
    }
  });
});

describe('open contacts', () => {
  const registry = createPluginRegistry();
  registerCorePlugins(registry);

  /** V1 (1 V) - contact - out, with nothing else on `out`. */
  const behind = (type: string, params: Record<string, boolean>): number => {
    const circuit: CircuitDefinition = {
      components: [
        { id: 'V1', type: 'core/voltage-source', params: { voltage: 1 } },
        { id: 'S1', type, params },
      ],
      nets: [
        {
          id: 'in',
          pins: [
            { component: 'V1', pin: 'plus' },
            { component: 'S1', pin: 'a' },
          ],
        },
        { id: 'out', pins: [{ component: 'S1', pin: 'b' }] },
        { id: 'gnd', pins: [{ component: 'V1', pin: 'minus' }] },
      ],
    };
    const solver = new CircuitSolver(circuit, registry);
    solver.solveDc();
    return solver.netVoltage('out');
  };

  it('an open switch or push button lets nothing through, not even half', () => {
    expect(Math.abs(behind('core/switch', { closed: false }))).toBeLessThan(1e-9);
    expect(Math.abs(behind('core/pushbutton', { pressed: false }))).toBeLessThan(1e-9);
  });

  it('a closed one lets everything through', () => {
    expect(behind('core/switch', { closed: true })).toBeCloseTo(1, 6);
    expect(behind('core/pushbutton', { pressed: true })).toBeCloseTo(1, 6);
  });
});

describe('core/switch-spdt', () => {
  /** 9 V into the common pin; a load of 1 k on each throw: only the joined one is fed. */
  const circuit = (thrown: boolean): CircuitDefinition => ({
    components: [
      V('V1', 9),
      { id: 'S1', type: 'core/switch-spdt', params: { thrown } },
      R('RA', 1000),
      R('RB', 1000),
    ],
    nets: [
      net('gnd', 'V1.minus', 'RA.b', 'RB.b'),
      net('in', 'V1.plus', 'S1.c'),
      net('x', 'S1.a', 'RA.a'),
      net('y', 'S1.b', 'RB.a'),
    ],
  });

  it('joins the common pin to a, or to b when thrown', () => {
    const rest = solverFor(circuit(false));
    rest.solveDc();
    expect(rest.netVoltage('x')).toBeGreaterThan(8.99);
    expect(Math.abs(rest.netVoltage('y'))).toBeLessThan(1e-6);
    const thrown = solverFor(circuit(true));
    thrown.solveDc();
    expect(thrown.netVoltage('y')).toBeGreaterThan(8.99);
    expect(Math.abs(thrown.netVoltage('x'))).toBeLessThan(1e-6);
  });

  it('can change while running', () => {
    const s = solverFor(circuit(false));
    s.solveDc();
    s.setParam('S1', 'thrown', true);
    s.step();
    expect(s.netVoltage('y')).toBeGreaterThan(8.99);
    expect(Math.abs(s.netVoltage('x'))).toBeLessThan(1e-6);
  });

  it('moves the blade with the parameter and keeps its pins', () => {
    const up = changeoverSwitch.symbol.dynamic!(() => false);
    const down = changeoverSwitch.symbol.dynamic!((p) => p === 'thrown');
    expect(up).toContain('M10 20L30 10');
    expect(down).toContain('M10 20L30 30');
    expect(changeoverSwitch.symbol.pins['c']).toEqual({ x: 0, y: 20 });
    expect(changeoverSwitch.symbol.pins['a']).toEqual({ x: 40, y: 10 });
    expect(changeoverSwitch.symbol.pins['b']).toEqual({ x: 40, y: 30 });
  });
});
