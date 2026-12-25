import {
  FORMAT_ID,
  FORMAT_VERSION,
  GROUND_NET,
  MAIN_LAYOUT_KEY,
  SUBCIRCUIT_TYPE_PREFIX,
} from './format';
import type {
  CircuitFile,
  ComponentInstance,
  DefinitionLayout,
  Net,
  ParamValue,
  SubcircuitDefinition,
  SubcircuitParam,
} from './format';
import { flattenCircuit } from './solver/flatten';

/**
 * Pedalboard: pedal circuits chained one after the other, all in one circuit.
 *
 * A board is an ordinary circuit file. The guitar (`IN1`) feeds the first pedal, every pedal feeds
 * the next, and the last one feeds the output (`OUT1`); each pedal is an instance of a subcircuit
 * made from its own circuit file. Because the whole board is one circuit, the pedals load each
 * other exactly as the real ones do (the output of a pedal into the input of the next one), and
 * nothing is approximated between them.
 *
 * Bypass belongs to the circuit of the pedal: a pedal that can be switched off has a
 * `core/footswitch` in its schematic, and its `engaged` parameter is one of the knobs of the pedal.
 */

/** Components with a control that a player moves, and the parameter that is the control. */
const CONTROLS: Readonly<Record<string, string>> = {
  'core/potentiometer': 'position',
  'core/switch': 'closed',
  'core/switch-spdt': 'thrown',
  'core/pushbutton': 'pressed',
  'core/footswitch': 'engaged',
};

/** Ports of the subcircuit made from a pedal. */
export const PEDAL_INPUT_PORT = 'in';
export const PEDAL_OUTPUT_PORT = 'out';

export type BoardResult<T> =
  { ok: true; value: T; warnings: string[] } | { ok: false; issues: string[] };

export interface Pedal {
  /** Pedal of the circuit file: it needs one audio input and one audio output. */
  definition: SubcircuitDefinition;
  /** Subcircuits used inside the pedal, with ids that are free of clashes with other pedals. */
  subcircuits: Record<string, SubcircuitDefinition>;
  /** Drawing data of the pedal and of its subcircuits, by id. */
  layout: Record<string, DefinitionLayout>;
}

const ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;

/** Makes an id for a definition from a name: letters and digits, at most 24 characters. */
function slug(name: string, fallback = 'pedal'): string {
  const text = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return /^[A-Za-z]/.test(text) ? text : `${fallback}${text === '' ? '' : `-${text}`}`.slice(0, 24);
}

/**
 * Makes a pedal of a circuit file. The audio input and the audio output of the file become the
 * ports `in` and `out`; the controls (potentiometers, switches, footswitch) become parameters that
 * an instance can set, named `<component>_<parameter>`.
 *
 * `prefix` is put in front of the ids of the subcircuits the file uses, so two pedals can use
 * subcircuits of the same id.
 */
export function pedalOf(file: CircuitFile, prefix: string): BoardResult<Pedal> {
  const issues: string[] = [];
  const inputs = file.circuit.components.filter((c) => c.type === 'core/audio-input');
  const outputs = file.circuit.components.filter((c) => c.type === 'core/audio-output');
  if (inputs.length !== 1) issues.push(`needs exactly one audio input, has ${inputs.length}`);
  if (outputs.length !== 1) issues.push(`needs exactly one audio output, has ${outputs.length}`);
  if (issues.length > 0) return { ok: false, issues };
  const input = inputs[0]!;
  const output = outputs[0]!;

  const netOf = (component: string, pin: string): Net | undefined =>
    file.circuit.nets.find((n) => n.pins.some((p) => p.component === component && p.pin === pin));
  const inNet = netOf(input.id, 'plus');
  const returnNet = netOf(input.id, 'minus');
  const outNet = netOf(output.id, 'signal');
  if (inNet === undefined) issues.push('the audio input is not connected');
  if (returnNet?.id !== GROUND_NET) issues.push('the audio input has to be connected to ground');
  if (outNet === undefined) issues.push('the audio output is not connected');
  if (inNet?.id === GROUND_NET) issues.push('the audio input signal is on ground');
  if (inNet !== undefined && !inNet.pins.some((p) => p.component !== input.id)) {
    issues.push('the audio input is connected to nothing');
  }
  if (outNet !== undefined && !outNet.pins.some((p) => p.component !== output.id)) {
    issues.push('the audio output is connected to nothing');
  }
  if (issues.length > 0) return { ok: false, issues };

  // Subcircuits of the file get a prefix; instances (also inside them) follow.
  const rename = new Map<string, string>();
  for (const id of Object.keys(file.subcircuits ?? {})) {
    const renamed = `${prefix}_${id}`;
    if (!ID.test(renamed)) issues.push(`the subcircuit id "${id}" is too long or not valid`);
    rename.set(id, renamed);
  }
  if (issues.length > 0) return { ok: false, issues };
  const renameType = (c: ComponentInstance): ComponentInstance => {
    if (!c.type.startsWith(SUBCIRCUIT_TYPE_PREFIX)) return c;
    const id = c.type.slice(SUBCIRCUIT_TYPE_PREFIX.length);
    const to = rename.get(id);
    return to === undefined ? c : { ...c, type: SUBCIRCUIT_TYPE_PREFIX + to };
  };

  const components = file.circuit.components
    .filter((c) => c.id !== input.id && c.id !== output.id)
    .map(renameType);
  const nets = file.circuit.nets
    .map((n) => ({
      ...n,
      pins: n.pins.filter((p) => p.component !== input.id && p.component !== output.id),
    }))
    .filter((n) => n.pins.length > 0 || n.id === inNet!.id || n.id === outNet!.id);

  const params: SubcircuitParam[] = [];
  for (const c of file.circuit.components) {
    if (c.id === input.id || c.id === output.id) continue;
    const control = CONTROLS[c.type];
    if (control !== undefined) {
      params.push({ id: `${c.id}_${control}`, label: c.id, component: c.id, param: control });
    } else if (c.type.startsWith(SUBCIRCUIT_TYPE_PREFIX)) {
      // The knobs of a subcircuit used by the pedal are knobs of the pedal too.
      const own = file.subcircuits?.[c.type.slice(SUBCIRCUIT_TYPE_PREFIX.length)];
      for (const p of own?.params ?? []) {
        params.push({
          id: `${c.id}_${p.id}`,
          label: p.label ?? p.id,
          component: c.id,
          param: p.id,
        });
      }
    }
  }

  const definition: SubcircuitDefinition = {
    name: file.meta.name,
    ...(file.meta.description === undefined ? {} : { description: file.meta.description }),
    components,
    nets,
    ports: [
      { id: PEDAL_INPUT_PORT, label: 'IN', net: inNet!.id },
      { id: PEDAL_OUTPUT_PORT, label: 'OUT', net: outNet!.id },
    ],
    ...(params.length > 0 ? { params } : {}),
  };

  const subcircuits: Record<string, SubcircuitDefinition> = {};
  for (const [id, def] of Object.entries(file.subcircuits ?? {})) {
    subcircuits[rename.get(id)!] = { ...def, components: def.components.map(renameType) };
  }

  const layout: Record<string, DefinitionLayout> = {};
  const main = file.layout?.[MAIN_LAYOUT_KEY];
  if (main !== undefined) {
    const kept: DefinitionLayout['components'] = {};
    for (const [id, place] of Object.entries(main.components)) {
      if (id !== input.id && id !== output.id) kept[id] = place;
    }
    layout[''] = { ...main, components: kept };
  }
  for (const [id, l] of Object.entries(file.layout ?? {})) {
    if (id !== MAIN_LAYOUT_KEY && rename.has(id)) layout[rename.get(id)!] = l;
  }
  return { ok: true, value: { definition, subcircuits, layout }, warnings: [] };
}

export interface BoardPedal {
  /** Id of the instance in the board, for example `P1`. */
  id: string;
  /** The circuit of the pedal. Two pedals with the same file object share one definition. */
  file: CircuitFile;
  /** Values of the controls: `<component>_<parameter>`, for example `Gain_position`. */
  params?: Record<string, ParamValue>;
}

/**
 * A patch cable from a jack that sends the signal to a jack that receives it. `from` is the guitar
 * (`IN1`) or the id of a pedal (its output jack); `to` is the output (`OUT1`) or the id of a pedal
 * (its input jack).
 */
export interface BoardCable {
  from: string;
  to: string;
}

/** Resistance of each lead of the passive mixer that joins several cables into one input, in ohms. */
export const BOARD_MIX_RESISTANCE = 10_000;
/** Resistance to ground of a jack with nothing plugged in, in ohms: it keeps the matrix well posed. */
export const BOARD_OPEN_JACK_RESISTANCE = 1e7;

export interface BoardOptions {
  name?: string;
  /**
   * The wiring between the jacks. Without it the pedals are chained in the order they are given
   * (see `chainCables`). With it, any wiring is possible: a jack that sends can feed several jacks
   * (a Y cable: the loads add up), a jack that receives from several is fed through a passive mixer,
   * and a jack with nothing plugged in is left open.
   */
  cables?: readonly BoardCable[];
  /** Resistance in series with the guitar, in ohms (the source resistance of the pickup). */
  guitarResistance?: number;
  /** Inductance in series with the guitar, in henries (the coil of the pickup); zero or none: no coil. */
  guitarInductance?: number;
  /** Capacitance of the pickup and the cable to ground, in farads; zero or none: no capacitor. */
  guitarCapacitance?: number;
}

/** The cables of a chain: guitar, the pedals in the order given, output. */
export function chainCables(pedalIds: readonly string[]): BoardCable[] {
  const nodes = [BOARD_INPUT, ...pedalIds, BOARD_OUTPUT];
  return nodes.slice(1).map((to, i) => ({ from: nodes[i]!, to }));
}

/**
 * What the signal reaches: the pedals that can be reached from the guitar following the cables
 * (`fromGuitar`), and the pedals from which the output can be reached (`toOutput`). A pedal in both
 * is in the signal path; any other is not heard.
 */
export function signalPath(
  pedalIds: readonly string[],
  cables: readonly BoardCable[],
): { fromGuitar: Set<string>; toOutput: Set<string>; heard: boolean } {
  const walk = (start: string, next: (c: BoardCable) => [string, string]): Set<string> => {
    const seen = new Set<string>([start]);
    const queue = [start];
    while (queue.length > 0) {
      const at = queue.pop()!;
      for (const c of cables) {
        const [a, b] = next(c);
        if (a === at && !seen.has(b)) {
          seen.add(b);
          queue.push(b);
        }
      }
    }
    return seen;
  };
  const forward = walk(BOARD_INPUT, (c) => [c.from, c.to]);
  const backward = walk(BOARD_OUTPUT, (c) => [c.to, c.from]);
  const only = (set: Set<string>) => new Set(pedalIds.filter((id) => set.has(id)));
  return {
    fromGuitar: only(forward),
    toOutput: only(backward),
    heard: forward.has(BOARD_OUTPUT),
  };
}

/** Id of the guitar input, of the output and of the resistance of the guitar in a board. */
export const BOARD_INPUT = 'IN1';
export const BOARD_OUTPUT = 'OUT1';
export const BOARD_GUITAR_RESISTANCE = 'RG';
export const BOARD_GUITAR_INDUCTANCE = 'LG';
export const BOARD_GUITAR_CAPACITANCE = 'CG';
const RESERVED_IDS = [
  BOARD_INPUT,
  BOARD_OUTPUT,
  BOARD_GUITAR_RESISTANCE,
  BOARD_GUITAR_INDUCTANCE,
  BOARD_GUITAR_CAPACITANCE,
];

/**
 * Puts the pedals in a chain: guitar, first pedal, ..., last pedal, output. The result is a circuit
 * file that opens, simulates and saves like any other. Fails, with the list of problems, when a pedal
 * has no usable input or output, an id is wrong or repeated, or the circuit cannot be flattened.
 */
export function assembleBoard(
  pedals: readonly BoardPedal[],
  options: BoardOptions = {},
): BoardResult<CircuitFile> {
  const issues: string[] = [];
  const seen = new Set<string>();
  for (const p of pedals) {
    if (p.id === '' || RESERVED_IDS.includes(p.id)) {
      issues.push(`"${p.id}" cannot be the id of a pedal`);
    }
    if (seen.has(p.id)) issues.push(`the pedal id "${p.id}" is used twice`);
    seen.add(p.id);
  }
  const guitar = options.guitarResistance ?? 0;
  const coil = options.guitarInductance ?? 0;
  const cable = options.guitarCapacitance ?? 0;
  for (const [what, value] of [
    ['resistance', guitar],
    ['inductance', coil],
    ['capacitance', cable],
  ] as const) {
    if (!(value >= 0) || !Number.isFinite(value)) {
      issues.push(`the ${what} of the guitar has to be zero or more`);
    }
  }
  const cables = options.cables ?? chainCables(pedals.map((p) => p.id));
  const sources = new Set([BOARD_INPUT, ...pedals.map((p) => p.id)]);
  const targets = new Set([BOARD_OUTPUT, ...pedals.map((p) => p.id)]);
  const cableKeys = new Set<string>();
  for (const c of cables) {
    if (!sources.has(c.from))
      issues.push(`a cable starts at "${c.from}", which has no output jack`);
    if (!targets.has(c.to)) issues.push(`a cable ends at "${c.to}", which has no input jack`);
    if (c.from === c.to) issues.push(`the pedal "${c.from}" cannot be connected to itself`);
    const key = `${c.from}>${c.to}`;
    if (cableKeys.has(key)) issues.push(`there are two cables from "${c.from}" to "${c.to}"`);
    cableKeys.add(key);
  }
  const taken = new Set<string>(pedals.map((p) => p.id));
  const generated = (id: string): string => {
    if (taken.has(id)) issues.push(`"${id}" is used for a pedal and for a part of the wiring`);
    taken.add(id);
    return id;
  };
  if (issues.length > 0) return { ok: false, issues };

  const subcircuits: Record<string, SubcircuitDefinition> = {};
  const layout: Record<string, DefinitionLayout> = {};
  const byFile = new Map<CircuitFile, string>();
  const warnings: string[] = [];
  for (const p of pedals) {
    if (byFile.has(p.file)) continue;
    let id = slug(p.file.meta.name);
    for (let n = 2; id in subcircuits; n++) id = `${slug(p.file.meta.name).slice(0, 20)}-${n}`;
    const made = pedalOf(p.file, id);
    if (!made.ok) {
      return { ok: false, issues: made.issues.map((i) => `${p.id} (${p.file.meta.name}): ${i}`) };
    }
    subcircuits[id] = made.value.definition;
    Object.assign(subcircuits, made.value.subcircuits);
    const { '': main, ...rest } = made.value.layout;
    if (main !== undefined) layout[id] = main;
    Object.assign(layout, rest);
    byFile.set(p.file, id);
  }

  const instance = (p: BoardPedal): ComponentInstance => ({
    id: p.id,
    type: SUBCIRCUIT_TYPE_PREFIX + byFile.get(p.file)!,
    ...(p.params === undefined || Object.keys(p.params).length === 0 ? {} : { params: p.params }),
  });
  const components: ComponentInstance[] = [{ id: BOARD_INPUT, type: 'core/audio-input' }];
  const nets: Net[] = [];
  const pin = (component: string, pinId: string) => ({ component, pin: pinId });
  const ground: Net = { id: GROUND_NET, pins: [pin(BOARD_INPUT, 'minus')] };
  const first: Net = { id: 'guitar', pins: [pin(BOARD_INPUT, 'plus')] };
  nets.push(ground, first);
  let current = first;
  // The pickup: coil and resistance in series, then the capacitance of pickup and cable to ground.
  const series = (id: string, type: string, params: Record<string, ParamValue>, to: string) => {
    components.push({ id, type, params });
    current.pins.push(pin(id, 'a'));
    current = { id: to, pins: [pin(id, 'b')] };
    nets.push(current);
  };
  if (coil > 0) series(BOARD_GUITAR_INDUCTANCE, 'core/inductor', { inductance: coil }, 'coil');
  if (guitar > 0) {
    series(BOARD_GUITAR_RESISTANCE, 'core/resistor', { resistance: guitar }, 'feed');
  }
  if (cable > 0) {
    components.push({
      id: BOARD_GUITAR_CAPACITANCE,
      type: 'core/capacitor',
      params: { capacitance: cable },
    });
    current.pins.push(pin(BOARD_GUITAR_CAPACITANCE, 'a'));
    ground.pins.push(pin(BOARD_GUITAR_CAPACITANCE, 'b'));
  }
  const warnings2: string[] = [];
  const legacyChain = options.cables === undefined;
  if (legacyChain) {
    pedals.forEach((p, k) => {
      components.push(instance(p));
      current.pins.push(pin(p.id, PEDAL_INPUT_PORT));
      current = {
        id: k === pedals.length - 1 ? 'out' : `link${k + 1}`,
        pins: [pin(p.id, PEDAL_OUTPUT_PORT)],
      };
      nets.push(current);
    });
    components.push({ id: BOARD_OUTPUT, type: 'core/audio-output' });
    current.pins.push(pin(BOARD_OUTPUT, 'signal'));
    if (pedals.length === 0 && current.id !== 'out') current.id = 'out';
  } else {
    // Every jack that sends has a net; a jack that receives is on the net of its cable, on the net
    // of a mixer (several cables) or open (none).
    const sendNet = new Map<string, Net>([[BOARD_INPUT, current]]);
    for (const p of pedals) {
      components.push(instance(p));
      const net: Net = { id: `${p.id}_out`, pins: [pin(p.id, PEDAL_OUTPUT_PORT)] };
      nets.push(net);
      sendNet.set(p.id, net);
    }
    components.push({ id: BOARD_OUTPUT, type: 'core/audio-output' });
    const receive = (node: string, port: string): void => {
      const incoming = cables.filter((c) => c.to === node);
      let net: Net;
      if (incoming.length === 1) {
        net = sendNet.get(incoming[0]!.from)!;
      } else if (incoming.length === 0) {
        net = { id: `${node}_open`, pins: [] };
        nets.push(net);
        const id = generated(`${node}_open`);
        components.push({
          id,
          type: 'core/resistor',
          params: { resistance: BOARD_OPEN_JACK_RESISTANCE },
        });
        net.pins.push(pin(id, 'a'));
        ground.pins.push(pin(id, 'b'));
      } else {
        net = { id: `${node}_mix`, pins: [] };
        nets.push(net);
        incoming.forEach((c, k) => {
          const id = generated(`${node}_mix${k + 1}`);
          components.push({
            id,
            type: 'core/resistor',
            params: { resistance: BOARD_MIX_RESISTANCE },
          });
          sendNet.get(c.from)!.pins.push(pin(id, 'a'));
          net.pins.push(pin(id, 'b'));
        });
      }
      net.pins.push(pin(node, port));
    };
    for (const p of pedals) receive(p.id, PEDAL_INPUT_PORT);
    receive(BOARD_OUTPUT, 'signal');
    if (
      signalPath(
        pedals.map((p) => p.id),
        cables,
      ).heard === false
    ) {
      warnings2.push('the guitar is not connected to the output: nothing can be heard');
    }
  }

  const names = pedals.map((p) => p.file.meta.name);
  const licenses = [
    ...new Set(pedals.map((p) => p.file.meta.license).filter((l) => l !== undefined)),
  ];
  const file: CircuitFile = {
    format: FORMAT_ID,
    formatVersion: FORMAT_VERSION,
    meta: {
      name: options.name ?? 'Pedalboard',
      description:
        pedals.length === 0
          ? 'An empty pedalboard.'
          : `Pedalboard: ${legacyChain ? names.join(' → ') : names.join(', ')}.` +
            (licenses.length > 0 ? ` Pedal licenses: ${licenses.join(', ')}.` : ''),
    },
    circuit: { components, nets },
    ...(Object.keys(subcircuits).length > 0 ? { subcircuits } : {}),
    ...(Object.keys(layout).length > 0 ? { layout } : {}),
  };
  try {
    flattenCircuit(file.circuit, file.subcircuits);
  } catch (e) {
    return { ok: false, issues: [e instanceof Error ? e.message : String(e)] };
  }
  return { ok: true, value: file, warnings: [...warnings, ...warnings2] };
}
