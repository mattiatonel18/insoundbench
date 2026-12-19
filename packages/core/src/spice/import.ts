/**
 * From a SPICE netlist to a circuit file. Everything the file says has to become something that
 * behaves like the original, or the import is refused with a list of what is the matter: a
 * circuit that sounds different from its netlist without telling is worse than no circuit.
 *
 *   R, C            resistor, capacitor
 *   D + .model D    diode with the `IS` and `N` of the model (other parameters are warned about)
 *   V               DC voltage source, or a sine source for `SIN(offset amplitude frequency)`
 *   I               DC current source
 *   X + .subckt     an instance of a subcircuit of the file; a `.subckt` parameter that is the
 *                   value of one element becomes an exposed parameter of the subcircuit
 *   node 0 / gnd    the ground
 */
import { corePlugins } from '../components';
import {
  FORMAT_ID,
  FORMAT_VERSION,
  GROUND_NET,
  SUBCIRCUIT_TYPE_PREFIX,
  type CircuitDefinition,
  type CircuitFile,
  type ComponentInstance,
  type ParamValue,
  type SubcircuitDefinition,
  type SubcircuitParam,
} from '../format';
import { CircuitError } from '../solver/errors';
import { flattenCircuit } from '../solver/flatten';
import {
  parseSpice,
  parseSpiceNumber,
  resolveNumber,
  type SpiceElement,
  type SpiceIssue,
  type SpiceModel,
  type SpiceNetlist,
} from './parse';

export type SpiceImport =
  { ok: true; file: CircuitFile; warnings: SpiceIssue[] } | { ok: false; issues: SpiceIssue[] };

/** Diode model parameters that change the behaviour and are not used (SPICE defaults are 0). */
const DIODE_IGNORED = [
  'rs',
  'cjo',
  'cj0',
  'tt',
  'bv',
  'ibv',
  'vj',
  'm',
  'eg',
  'xti',
  'fc',
  'kf',
  'af',
];

const node = (name: string): string => (name === '0' || name === 'gnd' ? GROUND_NET : name);

interface Scope {
  /** The values of the names that can be used: `.param`s, and the `.subckt` parameters. */
  params: Readonly<Record<string, number>>;
  /** The names that are parameters of the `.subckt` (they can be exposed); none at the top level. */
  subParams: ReadonlySet<string>;
  exposed: SubcircuitParam[];
  /** For the parameters that were used: the component that uses them. */
  usedBy: Map<string, string>;
}

/** Reads a netlist and gives the circuit file, or the problems. */
/** Plugin and parameter of the two-pin passive elements. */
const PASSIVES = {
  R: ['core/resistor', 'resistance'],
  C: ['core/capacitor', 'capacitance'],
  L: ['core/inductor', 'inductance'],
} as const;

export function importSpice(text: string): SpiceImport {
  const net = parseSpice(text);
  const issues: SpiceIssue[] = [...net.issues];
  const add = (
    line: number,
    code: SpiceIssue['code'],
    message: string,
    severity: SpiceIssue['severity'] = 'error',
  ) => issues.push({ line, severity, code, message });

  const subcircuits: Record<string, SubcircuitDefinition> = {};
  for (const sub of Object.values(net.subckts)) {
    const defaults: Record<string, number> = { ...net.params };
    for (const [key, value] of Object.entries(sub.params)) {
      const n = resolveNumber(value, net.params);
      if (Number.isNaN(n))
        add(sub.line, 'bad-value', `.subckt ${sub.name}: the default of ${key} is not a number`);
      else defaults[key] = n;
    }
    const scope: Scope = {
      params: defaults,
      subParams: new Set(Object.keys(sub.params)),
      exposed: [],
      usedBy: new Map(),
    };
    const body = build(sub.elements, net, scope, add);
    const names = new Set<string>();
    for (const port of sub.ports) {
      if (names.has(port))
        add(sub.line, 'bad-syntax', `.subckt ${sub.name}: the node ${port} is listed twice`);
      names.add(port);
    }
    subcircuits[sub.name] = {
      name: sub.name,
      components: body.components,
      nets: body.nets,
      ports: sub.ports.map((port) => ({ id: port, net: node(port) })),
      ...(scope.exposed.length === 0 ? {} : { params: scope.exposed }),
    };
  }

  const top = build(
    net.elements,
    net,
    { params: net.params, subParams: new Set(), exposed: [], usedBy: new Map() },
    add,
  );
  // The instances must be the right size and refer to subcircuits that exist.
  for (const el of net.elements) checkInstance(el, net, add);
  for (const sub of Object.values(net.subckts))
    for (const el of sub.elements) checkInstance(el, net, add);
  if (net.elements.length === 0) {
    add(1, 'ignored', 'The netlist has no elements outside the subcircuits', 'warning');
  }

  const file: CircuitFile = {
    format: FORMAT_ID,
    formatVersion: FORMAT_VERSION,
    meta: {
      name: net.title === '' ? 'Imported netlist' : net.title,
      description: 'Imported from a SPICE netlist.',
    },
    circuit: top,
    ...(Object.keys(subcircuits).length === 0 ? {} : { subcircuits }),
  };
  if (!issues.some((i) => i.severity === 'error')) {
    try {
      flattenCircuit(file.circuit, subcircuits);
    } catch (error) {
      if (error instanceof CircuitError) add(1, 'not-flattenable', error.message);
      else throw error;
    }
  }
  const errors = issues.filter((i) => i.severity === 'error');
  if (errors.length > 0)
    return { ok: false, issues: errors.concat(issues.filter((i) => i.severity !== 'error')) };
  return { ok: true, file, warnings: issues };
}

type AddFn = (
  line: number,
  code: SpiceIssue['code'],
  message: string,
  severity?: SpiceIssue['severity'],
) => void;

function checkInstance(el: SpiceElement, net: SpiceNetlist, add: AddFn): void {
  if (el.kind !== 'X' || el.model === undefined) return;
  const sub = net.subckts[el.model];
  if (sub === undefined) {
    add(
      el.line,
      'unknown-subckt',
      `${el.name}: the subcircuit "${el.model}" is not defined in the netlist`,
    );
  } else if (sub.ports.length !== el.nodes.length) {
    add(
      el.line,
      'bad-syntax',
      `${el.name}: ${el.model} has ${sub.ports.length} nodes, the card gives ${el.nodes.length}`,
    );
  }
}

/** A value of an element: a number, or a parameter of the subcircuit (which then is exposed). */
function value(
  text: string | undefined,
  el: SpiceElement,
  paramId: string,
  scope: Scope,
  add: AddFn,
): number | null {
  if (text === undefined) {
    add(el.line, 'bad-syntax', `${el.name}: the value is missing`);
    return null;
  }
  const direct = parseSpiceNumber(text.replace(/^\{(.*)\}$/, '$1'));
  if (!Number.isNaN(direct)) return direct;
  const key = text
    .replace(/^\{(.*)\}$/, '$1')
    .trim()
    .toLowerCase();
  const known = scope.params[key];
  if (known === undefined) {
    add(el.line, 'bad-value', `${el.name}: "${text}" is not a number or a known parameter`);
    return null;
  }
  if (scope.subParams.has(key)) {
    // A parameter of the `.subckt` is exposed; a `.param` is only replaced by its value.
    const other = scope.usedBy.get(key);
    if (other !== undefined && other !== el.name) {
      add(
        el.line,
        'shared-parameter',
        `${el.name}: the parameter ${key} is also used by ${other}; a parameter can be given to one part only`,
      );
      return known;
    }
    scope.usedBy.set(key, el.name);
    scope.exposed.push({ id: key, label: key, component: el.name, param: paramId });
  }
  return known;
}

function inRange(el: SpiceElement, type: string, param: string, v: number, add: AddFn): boolean {
  const def = corePlugins.find((p) => p.id === type)?.params.find((p) => p.id === param);
  if (def === undefined) return true;
  if ((def.min !== undefined && v < def.min) || (def.max !== undefined && v > def.max)) {
    add(
      el.line,
      'bad-value',
      `${el.name}: ${param} ${v} is out of the range that is supported (${def.min ?? '-∞'} to ${def.max ?? '∞'})`,
    );
    return false;
  }
  return true;
}

function diodeParams(
  el: SpiceElement,
  model: SpiceModel | undefined,
  add: AddFn,
): Record<string, ParamValue> | null {
  if (model === undefined) {
    add(
      el.line,
      'unknown-model',
      `${el.name}: the model "${el.model ?? ''}" is not defined (.model)`,
    );
    return null;
  }
  if (model.type !== 'd') {
    add(
      model.line,
      'unknown-model',
      `${model.name}: a diode needs a model of type D, not ${model.type.toUpperCase()}`,
    );
    return null;
  }
  const is = model.params['is'] === undefined ? 1e-14 : parseSpiceNumber(model.params['is']);
  const n = model.params['n'] === undefined ? 1 : parseSpiceNumber(model.params['n']);
  if (Number.isNaN(is) || Number.isNaN(n)) {
    add(model.line, 'bad-number', `${model.name}: IS and N have to be numbers`);
    return null;
  }
  for (const key of Object.keys(model.params)) {
    if (key === 'is' || key === 'n') continue;
    const given = parseSpiceNumber(model.params[key] ?? '');
    if (DIODE_IGNORED.includes(key) && given === 0) continue;
    add(
      model.line,
      DIODE_IGNORED.includes(key) ? 'ignored' : 'unknown-parameter',
      `${model.name}: ${key.toUpperCase()} is not used by the simulator`,
      'warning',
    );
  }
  if (!inRange(el, 'core/diode', 'is', is, add) || !inRange(el, 'core/diode', 'n', n, add))
    return null;
  return { model: 'custom', is, n, panel: false };
}

/** Transistor model parameters the simulator has no use for (a warning unless they are zero). */
const BJT_IGNORED = ['var', 'ikf', 'ikr', 'rb', 're', 'rc', 'cje', 'cjc', 'tf', 'tr', 'nf', 'nr'];

/** The plugin and the parameters of a bipolar transistor from its `.model`. */
function bjtParams(
  el: SpiceElement,
  model: SpiceModel | undefined,
  add: AddFn,
): { type: string; params: Record<string, ParamValue> } | null {
  if (model === undefined) {
    add(
      el.line,
      'unknown-model',
      `${el.name}: the model "${el.model ?? ''}" is not defined (.model)`,
    );
    return null;
  }
  if (model.type !== 'npn' && model.type !== 'pnp') {
    add(
      model.line,
      'unknown-model',
      `${model.name}: a transistor needs a model of type NPN or PNP, not ${model.type.toUpperCase()}`,
    );
    return null;
  }
  const type = `core/${model.type}`;
  const read = (key: string, fallback: number): number =>
    model.params[key] === undefined ? fallback : parseSpiceNumber(model.params[key]);
  const is = read('is', 1e-16);
  const bf = read('bf', 100);
  const br = read('br', 1);
  const vaf = read('vaf', 0);
  if (Number.isNaN(is) || Number.isNaN(bf) || Number.isNaN(br) || Number.isNaN(vaf)) {
    add(model.line, 'bad-number', `${model.name}: IS, BF, BR and VAF have to be numbers`);
    return null;
  }
  for (const key of Object.keys(model.params)) {
    if (key === 'is' || key === 'bf' || key === 'br' || key === 'vaf') continue;
    const given = parseSpiceNumber(model.params[key] ?? '');
    if (BJT_IGNORED.includes(key) && given === 0) continue;
    add(
      model.line,
      BJT_IGNORED.includes(key) ? 'ignored' : 'unknown-parameter',
      `${model.name}: ${key.toUpperCase()} is not used by the simulator`,
      'warning',
    );
  }
  if (
    !inRange(el, type, 'is', is, add) ||
    !inRange(el, type, 'bf', bf, add) ||
    !inRange(el, type, 'br', br, add) ||
    (vaf > 0 && !inRange(el, type, 'vaf', vaf, add))
  )
    return null;
  // VAF = 0 (or missing) means no Early effect, which is the default of the part.
  return { type, params: { model: 'custom', is, bf, br, ...(vaf > 0 ? { vaf } : {}) } };
}

/** Junction transistor model parameters the simulator has no use for. */
const JFET_IGNORED = [
  'rd',
  'rs',
  'cgs',
  'cgd',
  'is',
  'n',
  'pb',
  'fc',
  'b',
  'kf',
  'af',
  'isr',
  'nr',
];

/** The plugin and the parameters of a JFET from its `.model`. */
function jfetParams(
  el: SpiceElement,
  model: SpiceModel | undefined,
  add: AddFn,
): { type: string; params: Record<string, ParamValue> } | null {
  if (model === undefined) {
    add(
      el.line,
      'unknown-model',
      `${el.name}: the model "${el.model ?? ''}" is not defined (.model)`,
    );
    return null;
  }
  if (model.type !== 'njf' && model.type !== 'pjf') {
    add(
      model.line,
      'unknown-model',
      `${model.name}: a JFET needs a model of type NJF or PJF, not ${model.type.toUpperCase()}`,
    );
    return null;
  }
  const type = model.type === 'njf' ? 'core/njfet' : 'core/pjfet';
  const read = (key: string, fallback: number): number =>
    model.params[key] === undefined ? fallback : parseSpiceNumber(model.params[key]);
  const vto = read('vto', -2);
  const beta = read('beta', 1e-4);
  const lambda = read('lambda', 0);
  if (Number.isNaN(vto) || Number.isNaN(beta) || Number.isNaN(lambda)) {
    add(model.line, 'bad-number', `${model.name}: VTO, BETA and LAMBDA have to be numbers`);
    return null;
  }
  for (const key of Object.keys(model.params)) {
    if (key === 'vto' || key === 'beta' || key === 'lambda') continue;
    add(
      model.line,
      JFET_IGNORED.includes(key) ? 'ignored' : 'unknown-parameter',
      `${model.name}: ${key.toUpperCase()} is not used by the simulator`,
      'warning',
    );
  }
  if (
    !inRange(el, type, 'vto', vto, add) ||
    !inRange(el, type, 'beta', beta, add) ||
    !inRange(el, type, 'lambda', lambda, add)
  )
    return null;
  return { type, params: { model: 'custom', vto, beta, lambda } };
}

/** Level 1 MOSFET model parameters the simulator has no use for. */
const MOSFET_IGNORED = [
  'gamma',
  'phi',
  'rd',
  'rs',
  'rg',
  'rb',
  'rsh',
  'cbd',
  'cbs',
  'cgso',
  'cgdo',
  'cgbo',
  'cj',
  'mj',
  'cjsw',
  'mjsw',
  'pb',
  'fc',
  'is',
  'js',
  'jssw',
  'tox',
  'uo',
  'nsub',
  'nss',
  'ld',
  'kf',
  'af',
  'tpg',
  'xj',
  'delta',
  'theta',
  'eta',
  'kappa',
  'vmax',
  'xqc',
  'nfs',
];

/** The plugin and the parameters of a MOSFET from its `.model` and the `W` and `L` of its card. */
function mosfetParams(
  el: SpiceElement,
  model: SpiceModel | undefined,
  add: AddFn,
): { type: string; params: Record<string, ParamValue> } | null {
  if (model === undefined) {
    add(
      el.line,
      'unknown-model',
      `${el.name}: the model "${el.model ?? ''}" is not defined (.model)`,
    );
    return null;
  }
  if (model.type !== 'nmos' && model.type !== 'pmos') {
    add(
      model.line,
      'unknown-model',
      `${model.name}: a MOSFET needs a model of type NMOS or PMOS, not ${model.type.toUpperCase()}`,
    );
    return null;
  }
  if (el.nodes[3] !== el.nodes[2]) {
    add(
      el.line,
      'unsupported-element',
      `${el.name}: the bulk has to be connected to the source (the simulator has three pins)`,
    );
    return null;
  }
  const n = model.type === 'nmos';
  const read = (key: string, fallback: number): number => {
    const text = el.params[key] ?? model.params[key];
    return text === undefined ? fallback : parseSpiceNumber(text);
  };
  const level = read('level', 1);
  if (level !== 1) {
    add(model.line, 'unknown-model', `${model.name}: only LEVEL=1 is supported (LEVEL=${level})`);
    return null;
  }
  const vto = read('vto', 0);
  const kp = read('kp', 2e-5);
  const lambda = read('lambda', 0);
  const w = read('w', 1e-4);
  const l = read('l', 1e-4);
  if ([vto, kp, lambda, w, l].some((x) => Number.isNaN(x)) || w <= 0 || l <= 0) {
    add(
      model.line,
      'bad-number',
      `${el.name}: VTO, KP, LAMBDA, W and L have to be numbers (W, L > 0)`,
    );
    return null;
  }
  if (n ? vto <= 0 : vto >= 0) {
    add(
      model.line,
      'bad-value',
      `${model.name}: VTO ${vto} V is not an enhancement ${n ? 'N' : 'P'}-channel threshold (depletion parts are not supported)`,
    );
    return null;
  }
  for (const key of Object.keys(model.params)) {
    if (['vto', 'kp', 'lambda', 'w', 'l', 'level'].includes(key)) continue;
    add(
      model.line,
      MOSFET_IGNORED.includes(key) ? 'ignored' : 'unknown-parameter',
      `${model.name}: ${key.toUpperCase()} is not used by the simulator`,
      'warning',
    );
  }
  const type = n ? 'core/nmos' : 'core/pmos';
  const params = { model: 'custom', vto: Math.abs(vto), kp: (kp * w) / l, lambda };
  if (
    !inRange(el, type, 'vto', params.vto, add) ||
    !inRange(el, type, 'kp', params.kp, add) ||
    !inRange(el, type, 'lambda', lambda, add)
  )
    return null;
  return { type, params };
}

/** The type and parameters of a source from the words after its nodes. */
function sourceParams(
  el: SpiceElement,
  add: AddFn,
): { type: string; params: Record<string, ParamValue> } | null {
  const w = el.values.map((v) => v.toLowerCase());
  const num = (text: string | undefined): number =>
    text === undefined ? NaN : parseSpiceNumber(text);
  const isCurrent = el.kind === 'I';
  let dc = 0;
  let sine: { offset: number; amplitude: number; frequency: number } | null = null;
  for (let i = 0; i < w.length; i += 1) {
    const word = w[i] ?? '';
    if (word === 'dc') {
      dc = num(el.values[i + 1]);
      i += 1;
    } else if (word === 'ac') {
      add(el.line, 'ignored', `${el.name}: the AC value is ignored`, 'warning');
      i += 1;
      if (!Number.isNaN(num(el.values[i + 1]))) i += 1; // the phase
    } else if (word === 'sin') {
      const [vo, va, freq, td, theta, phase] = el.values.slice(i + 1).map(num);
      if (
        vo === undefined ||
        va === undefined ||
        freq === undefined ||
        [vo, va, freq].some(Number.isNaN)
      ) {
        add(
          el.line,
          'unsupported-source',
          `${el.name}: SIN needs the offset, the amplitude and the frequency`,
        );
        return null;
      }
      if ((td ?? 0) !== 0 || (theta ?? 0) !== 0 || (phase ?? 0) !== 0) {
        add(
          el.line,
          'unsupported-source',
          `${el.name}: the delay, damping and phase of SIN are not supported`,
        );
        return null;
      }
      sine = { offset: vo, amplitude: va, frequency: freq };
      break;
    } else if (!Number.isNaN(num(el.values[i])) && i === 0) {
      dc = num(el.values[i]);
    } else {
      add(
        el.line,
        'unsupported-source',
        `${el.name}: the source "${el.values[i] ?? ''}" is not supported`,
      );
      return null;
    }
  }
  if (Number.isNaN(dc)) {
    add(el.line, 'bad-value', `${el.name}: the DC value is not a number`);
    return null;
  }
  if (sine !== null) {
    if (isCurrent) {
      add(el.line, 'unsupported-source', `${el.name}: a sine current source is not supported`);
      return null;
    }
    return { type: 'core/sine-source', params: { ...sine } };
  }
  return isCurrent
    ? { type: 'core/current-source', params: { current: dc } }
    : { type: 'core/voltage-source', params: { voltage: dc } };
}

function build(
  elements: readonly SpiceElement[],
  net: SpiceNetlist,
  scope: Scope,
  add: AddFn,
): CircuitDefinition {
  const components: ComponentInstance[] = [];
  const pins = new Map<string, { component: string; pin: string }[]>();
  const connect = (nodeName: string, component: string, pin: string) => {
    const id = node(nodeName);
    const list = pins.get(id) ?? [];
    list.push({ component, pin });
    pins.set(id, list);
  };
  const seen = new Set<string>();

  for (const el of elements) {
    const key = el.name.toLowerCase();
    if (seen.has(key)) {
      add(
        el.line,
        'duplicate-name',
        `${el.name}: the name is used twice (names are not case sensitive)`,
      );
      continue;
    }
    seen.add(key);
    const unknownParams = Object.keys(el.params);
    switch (el.kind) {
      case 'R':
      case 'C':
      case 'L': {
        const [type, param] = PASSIVES[el.kind];
        const v = value(el.values[0], el, param, scope, add);
        if (v === null || !inRange(el, type, param, v, add)) break;
        components.push({ id: el.name, type, params: { [param]: v } });
        connect(el.nodes[0] ?? '', el.name, 'a');
        connect(el.nodes[1] ?? '', el.name, 'b');
        break;
      }
      case 'D': {
        const params = diodeParams(el, net.models[el.model ?? ''], add);
        if (params === null) break;
        components.push({ id: el.name, type: 'core/diode', params });
        connect(el.nodes[0] ?? '', el.name, 'anode');
        connect(el.nodes[1] ?? '', el.name, 'cathode');
        break;
      }
      case 'Q': {
        const bjt = bjtParams(el, net.models[el.model ?? ''], add);
        if (bjt === null) break;
        components.push({ id: el.name, type: bjt.type, params: bjt.params });
        connect(el.nodes[0] ?? '', el.name, 'c');
        connect(el.nodes[1] ?? '', el.name, 'b');
        connect(el.nodes[2] ?? '', el.name, 'e');
        break;
      }
      case 'M': {
        const mos = mosfetParams(el, net.models[el.model ?? ''], add);
        if (mos === null) break;
        components.push({ id: el.name, type: mos.type, params: mos.params });
        connect(el.nodes[0] ?? '', el.name, 'd');
        connect(el.nodes[1] ?? '', el.name, 'g');
        connect(el.nodes[2] ?? '', el.name, 's');
        break;
      }
      case 'J': {
        const jfet = jfetParams(el, net.models[el.model ?? ''], add);
        if (jfet === null) break;
        components.push({ id: el.name, type: jfet.type, params: jfet.params });
        connect(el.nodes[0] ?? '', el.name, 'd');
        connect(el.nodes[1] ?? '', el.name, 'g');
        connect(el.nodes[2] ?? '', el.name, 's');
        break;
      }
      case 'V':
      case 'I': {
        const source = sourceParams(el, add);
        if (source === null) break;
        components.push({ id: el.name, type: source.type, params: source.params });
        connect(el.nodes[0] ?? '', el.name, 'plus');
        connect(el.nodes[1] ?? '', el.name, 'minus');
        break;
      }
      case 'X': {
        const sub = net.subckts[el.model ?? ''];
        if (sub === undefined) break; // reported by checkInstance
        const params: Record<string, ParamValue> = {};
        for (const [name, text] of Object.entries(el.params)) {
          const v = resolveNumber(text, scope.params);
          if (!(name in sub.params))
            add(el.line, 'unknown-parameter', `${el.name}: ${sub.name} has no parameter ${name}`);
          else if (Number.isNaN(v))
            add(el.line, 'bad-value', `${el.name}: ${name} is not a number`);
          else params[name] = v;
        }
        components.push({
          id: el.name,
          type: `${SUBCIRCUIT_TYPE_PREFIX}${sub.name}`,
          ...(Object.keys(params).length === 0 ? {} : { params }),
        });
        sub.ports.forEach((port, i) => connect(el.nodes[i] ?? '', el.name, port));
        unknownParams.length = 0;
        break;
      }
      default:
        add(
          el.line,
          'unsupported-element',
          `${el.name}: the element type ${el.kind} is not supported yet`,
        );
    }
    if (el.kind !== 'X' && unknownParams.length > 0 && el.kind !== 'V' && el.kind !== 'I') {
      add(
        el.line,
        'unknown-parameter',
        `${el.name}: ${unknownParams.join(', ')} not used by the simulator`,
        'warning',
      );
    }
  }
  return {
    components,
    nets: [...pins.entries()].map(([id, list]) => ({ id, pins: list })),
  };
}
