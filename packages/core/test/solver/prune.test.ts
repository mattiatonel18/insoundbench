import { describe, expect, it } from 'vitest';
import { registerCorePlugins } from '../../src/components';
import type { CircuitDefinition, ComponentInstance, Net } from '../../src/format';
import { CircuitSolver, createPluginRegistry, pruneBypassed } from '../../src/solver';

const registry = createPluginRegistry();
registerCorePlugins(registry);

const part = (
  id: string,
  type: string,
  params: Record<string, number | string | boolean> = {},
): ComponentInstance => ({ id, type, params });

const net = (id: string, ...refs: string[]): Net => ({
  id,
  pins: refs.map((ref) => {
    const [component = '', pin = ''] = ref.split('.');
    return { component, pin };
  }),
});

/**
 * A pedal as the solver sees it: the guitar, a footswitch with the circuit of the pedal between
 * `send` and `ret` (a clipper, with its battery), and the lamp pole feeding an LED.
 */
function pedal(engaged: boolean, extra: { components?: ComponentInstance[]; nets?: Net[] } = {}) {
  const circuit: CircuitDefinition = {
    components: [
      part('IN1', 'core/audio-input'),
      part('FS1', 'core/footswitch', { engaged }),
      part('R1', 'core/resistor', { resistance: 4700 }),
      part('D1', 'core/diode'),
      part('D2', 'core/diode'),
      part('R2', 'core/resistor', { resistance: 1000 }),
      part('V1', 'core/voltage-source', { voltage: 9 }),
      part('R3', 'core/resistor', { resistance: 1000 }),
      part('D3', 'core/diode'),
      part('R9', 'core/resistor', { resistance: 100000 }),
      part('OUT1', 'core/audio-output'),
      ...(extra.components ?? []),
    ],
    nets: [
      net('gnd', 'IN1.minus', 'D1.cathode', 'D2.anode', 'V1.minus', 'D3.cathode', 'R9.b'),
      net('in', 'IN1.plus', 'FS1.in'),
      net('send', 'FS1.send', 'R1.a'),
      net('mid', 'R1.b', 'D1.anode', 'D2.cathode', 'R2.a'),
      net('ret', 'R2.b', 'FS1.ret'),
      net('bat', 'V1.plus', 'R3.a'),
      net('la', 'R3.b', 'FS1.lamp_a'),
      net('lb', 'FS1.lamp_b', 'D3.anode'),
      net('out', 'FS1.out', 'R9.a', 'OUT1.signal'),
      ...(extra.nets ?? []),
    ],
  };
  return circuit;
}

const ids = (c: CircuitDefinition): string[] => c.components.map((x) => x.id).sort();

function solved(circuit: CircuitDefinition, volts: number): CircuitSolver {
  const s = new CircuitSolver(circuit, registry, { dt: 1 / 48_000 });
  s.setParam('IN1', 'signal', volts);
  s.solveDc();
  return s;
}

describe('pruneBypassed', () => {
  it('gives the same circuit while the footswitch is engaged', () => {
    const circuit = pedal(true);
    expect(pruneBypassed(circuit)).toBe(circuit);
  });

  it('takes out the circuit of the pedal, its battery and its LED when it is bypassed', () => {
    const cut = pruneBypassed(pedal(false));
    expect(ids(cut)).toEqual(['FS1', 'IN1', 'OUT1', 'R9']);
  });

  it('leaves every pin of the footswitch on a net, so the solver accepts it', () => {
    const cut = pruneBypassed(pedal(false));
    const onNets = new Set(cut.nets.flatMap((n) => n.pins.map((p) => `${p.component}.${p.pin}`)));
    for (const pin of ['in', 'out', 'send', 'ret', 'lamp_a', 'lamp_b']) {
      expect(onNets.has(`FS1.${pin}`)).toBe(true);
    }
    const compiled = new CircuitSolver(cut, registry, { dt: 1 / 48_000 });
    expect(compiled.componentCount).toBe(4);
  });

  it('does not change what the rest of the circuit does', () => {
    const full = pedal(false);
    const cut = pruneBypassed(full);
    const a = solved(full, 0.3);
    const b = solved(cut, 0.3);
    expect(Math.abs(a.netVoltage('out') - b.netVoltage('out'))).toBeLessThan(1e-9);
    expect(Math.abs(b.netVoltage('out') - 0.3 * (100000 / 100000))).toBeLessThan(1e-3);
    for (let k = 0; k < 200; k++) {
      const v = 0.3 * Math.sin((2 * Math.PI * 440 * k) / 48_000);
      a.setParam('IN1', 'signal', v);
      b.setParam('IN1', 'signal', v);
      a.step();
      b.step();
      expect(Math.abs(a.netVoltage('out') - b.netVoltage('out'))).toBeLessThan(1e-9);
    }
  });

  it('keeps a part that is joined to the signal by anything but the open contacts', () => {
    const joined = pedal(false, {
      components: [part('RS', 'core/resistor', { resistance: 1e6 })],
      nets: [],
    });
    // RS joins the `in` net and the `send` net: the circuit of the pedal is still reachable.
    joined.nets.find((n) => n.id === 'in')!.pins.push({ component: 'RS', pin: 'a' });
    joined.nets.find((n) => n.id === 'send')!.pins.push({ component: 'RS', pin: 'b' });
    // The circuit of the pedal stays; only the lamp, which hangs on the open pole, goes.
    expect(ids(pruneBypassed(joined))).toEqual([
      'D1',
      'D2',
      'FS1',
      'IN1',
      'OUT1',
      'R1',
      'R2',
      'R9',
      'RS',
    ]);
  });

  it('leaves alone a part that the audio never reached, even with the footswitch engaged', () => {
    const lonely = pedal(false, {
      components: [part('R7', 'core/resistor'), part('R8', 'core/resistor')],
      nets: [net('x', 'R7.a', 'R8.a'), net('y', 'R7.b', 'R8.b')],
    });
    expect(ids(pruneBypassed(lonely))).toEqual(['FS1', 'IN1', 'OUT1', 'R7', 'R8', 'R9']);
  });

  it('is the same for a circuit without a footswitch, and does not change its input', () => {
    const circuit = pedal(false);
    const before = JSON.stringify(circuit);
    pruneBypassed(circuit);
    expect(JSON.stringify(circuit)).toBe(before);
    const plain: CircuitDefinition = {
      components: [part('IN1', 'core/audio-input'), part('R9', 'core/resistor')],
      nets: [net('gnd', 'IN1.minus', 'R9.b'), net('in', 'IN1.plus', 'R9.a')],
    };
    expect(pruneBypassed(plain)).toBe(plain);
  });
});

describe('CircuitSolver.captureState and restoreState', () => {
  it('a solver built from the same circuit goes on where the first one stopped', () => {
    const circuit = pedal(true);
    const first = solved(circuit, 0);
    for (let k = 0; k < 300; k++) {
      first.setParam('IN1', 'signal', 0.2 * Math.sin((2 * Math.PI * 330 * k) / 48_000));
      first.step();
    }
    const second = solved(circuit, 0);
    second.restoreState(first.captureState());
    for (let k = 300; k < 360; k++) {
      const v = 0.2 * Math.sin((2 * Math.PI * 330 * k) / 48_000);
      first.setParam('IN1', 'signal', v);
      second.setParam('IN1', 'signal', v);
      first.step();
      second.step();
      expect(Math.abs(first.netVoltage('out') - second.netVoltage('out'))).toBeLessThan(1e-9);
      expect(Math.abs(first.netVoltage('mid') - second.netVoltage('mid'))).toBeLessThan(1e-9);
    }
    expect(second.time).toBeCloseTo(first.time, 12);
  });

  it('knows its nets and components', () => {
    const s = solved(pruneBypassed(pedal(false)), 0);
    expect(s.hasComponent('FS1')).toBe(true);
    expect(s.hasComponent('R1')).toBe(false);
    expect(s.hasNet('mid')).toBe(false);
    expect(s.hasNet('out')).toBe(true);
    expect(s.componentCount).toBe(4);
  });
});
