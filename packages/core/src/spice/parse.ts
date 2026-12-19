/**
 * A reader for SPICE netlists (the text format of LTspice, ngspice and others). It turns the text
 * into a description of the elements, `.subckt` blocks and `.model` cards, and says what it could
 * not read. It does not decide what the elements become in Insoundbench: see `import.ts`.
 *
 * Read: comments (`*` at the start of a line, `;` and ` $` after), continuation lines (`+`),
 * numbers with the SPICE suffixes (`4.7k`, `100n`, `1meg`, `5mil`), `.param name=value` and
 * `{name}`, `.subckt` / `.ends`, `.model`, and the elements R C L D V I Q M E G F H and X.
 * Names are not case sensitive: nodes, models and subcircuits are made lower case; the name of an
 * element is kept as it was written.
 */

/** A thing in the netlist that is not understood, or that is understood but not used. */
export interface SpiceIssue {
  /** The line of the netlist, counting from 1 (the first line of a continued card). */
  line: number;
  severity: 'error' | 'warning';
  code:
    | 'bad-number'
    | 'bad-syntax'
    | 'unsupported-element'
    | 'unsupported-directive'
    | 'unknown-parameter'
    | 'unknown-model'
    | 'unknown-subckt'
    | 'bad-value'
    | 'unsupported-source'
    | 'shared-parameter'
    | 'duplicate-name'
    | 'not-flattenable'
    | 'unterminated-subckt'
    | 'unexpected-ends'
    | 'ignored';
  message: string;
}

/** One element card. `nodes` are the nodes it touches, in the order of the card. */
export interface SpiceElement {
  /** The name as written (`R1`, `Cin`). */
  name: string;
  /** The first letter in upper case: `R`, `C`, `D`, `X`... */
  kind: string;
  line: number;
  nodes: string[];
  /** For an `X` card the name of the subcircuit; for `D`, `Q`, `M` the name of the model. */
  model?: string;
  /** The values after the nodes that are not `name=value` (`1k` in `R1 a b 1k`), as written. */
  values: string[];
  /** The `name=value` pairs, names in lower case, values as written. */
  params: Record<string, string>;
}

export interface SpiceModel {
  name: string;
  /** The type in lower case: `d`, `npn`, `pnp`, `nmos`, `pmos`... */
  type: string;
  line: number;
  params: Record<string, string>;
}

export interface SpiceSubckt {
  name: string;
  /** The nodes of the interface, in order. */
  ports: string[];
  /** Parameters of `.subckt name a b params: k=v`, as written. */
  params: Record<string, string>;
  elements: SpiceElement[];
  line: number;
}

export interface SpiceNetlist {
  title: string;
  /** Elements outside any `.subckt`. */
  elements: SpiceElement[];
  subckts: Record<string, SpiceSubckt>;
  models: Record<string, SpiceModel>;
  /** `.param` values that are plain numbers or refer to earlier ones. */
  params: Record<string, number>;
  issues: SpiceIssue[];
}

const SUFFIXES: readonly (readonly [string, number])[] = [
  ['meg', 1e6],
  ['mil', 25.4e-6],
  ['t', 1e12],
  ['g', 1e9],
  ['k', 1e3],
  ['m', 1e-3],
  ['u', 1e-6],
  ['µ', 1e-6],
  ['n', 1e-9],
  ['p', 1e-12],
  ['f', 1e-15],
];

const NUMBER = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-zµ]*)$/i;

/**
 * A SPICE number: `10`, `4.7k`, `1e-9`, `100n`, `1meg`, `10uF` (letters after the suffix are the
 * unit and are ignored). Returns NaN if the text is not a number.
 */
export function parseSpiceNumber(text: string): number {
  const match = NUMBER.exec(text.trim());
  if (match === null) return NaN;
  const value = Number(match[1]);
  const tail = (match[2] ?? '').toLowerCase();
  if (tail === '') return value;
  for (const [suffix, factor] of SUFFIXES) {
    if (tail.startsWith(suffix)) return value * factor;
  }
  return value; // only a unit (`5V`, `1Hz`)
}

/** The number of nodes of an element card, by its letter (`X` is read separately). */
const NODE_COUNT: Readonly<Record<string, number>> = {
  R: 2,
  C: 2,
  L: 2,
  D: 2,
  V: 2,
  I: 2,
  Q: 3,
  J: 3,
  M: 4,
  E: 4,
  G: 4,
  F: 2,
  H: 2,
};

/** Joins continuation lines and removes comments. Each card keeps the line it started on. */
function cards(text: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((raw, index) => {
    const number = index + 1;
    if (raw.trimStart().startsWith('*')) return;
    const cut = raw
      .replace(/;.*$/, '')
      .replace(/\s\$.*$/, '')
      .trimEnd();
    if (cut.trim() === '') return;
    const continued = cut.trimStart().startsWith('+');
    const last = out[out.length - 1];
    if (continued && last !== undefined) {
      last.text += ' ' + cut.trimStart().slice(1).trim();
    } else {
      out.push({ line: number, text: cut.trim() });
    }
  });
  return out;
}

/** Splits a card into words; `(`, `)` and `,` count as spaces and `a = b` is read as `a=b`. */
function words(card: string): string[] {
  return card
    .replace(/[(),]/g, ' ')
    .replace(/\s*=\s*/g, '=')
    .split(/\s+/)
    .filter((w) => w !== '');
}

/** Reads a netlist. It never throws: what is wrong is in `issues`. */
export function parseSpice(text: string): SpiceNetlist {
  const net: SpiceNetlist = {
    title: '',
    elements: [],
    subckts: {},
    models: {},
    params: {},
    issues: [],
  };
  const issue = (
    line: number,
    severity: SpiceIssue['severity'],
    code: SpiceIssue['code'],
    message: string,
  ) => net.issues.push({ line, severity, code, message });

  const all = cards(text);
  // The first line is the title, as in SPICE, unless it is a command or a comment.
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const hasTitle = firstLine.trim() !== '' && !/^[.*;]/.test(firstLine.trim());
  if (hasTitle && all[0] !== undefined && all[0].line === 1) {
    net.title = all[0].text;
    all.shift();
  }

  let open: SpiceSubckt | null = null;
  for (const card of all) {
    const w = words(card.text);
    const head = (w[0] ?? '').toLowerCase();
    if (head.startsWith('.')) {
      open = directive(net, open, head, w.slice(1), card.line, issue);
      if (head === '.end') break;
      continue;
    }
    const element = readElement(w, card.line, net, issue);
    if (element === null) continue;
    (open === null ? net.elements : open.elements).push(element);
  }
  if (open !== null) {
    issue(open.line, 'error', 'unterminated-subckt', `.subckt ${open.name} has no .ends`);
    net.subckts[open.name] = open;
  }
  return net;
}

function splitParams(items: string[]): { plain: string[]; params: Record<string, string> } {
  const plain: string[] = [];
  const params: Record<string, string> = {};
  for (const item of items) {
    const eq = item.indexOf('=');
    if (eq > 0) params[item.slice(0, eq).toLowerCase()] = item.slice(eq + 1);
    else plain.push(item);
  }
  return { plain, params };
}

type IssueFn = (
  line: number,
  severity: SpiceIssue['severity'],
  code: SpiceIssue['code'],
  message: string,
) => void;

function directive(
  net: SpiceNetlist,
  open: SpiceSubckt | null,
  head: string,
  rest: string[],
  line: number,
  issue: IssueFn,
): SpiceSubckt | null {
  switch (head) {
    case '.subckt': {
      if (open !== null) {
        issue(line, 'error', 'bad-syntax', '.subckt inside a .subckt is not supported');
        return open;
      }
      const name = (rest[0] ?? '').toLowerCase();
      if (name === '') {
        issue(line, 'error', 'bad-syntax', '.subckt needs a name');
        return null;
      }
      const list = rest.slice(1).filter((w) => w.toLowerCase() !== 'params:');
      const { plain, params } = splitParams(list);
      return {
        name,
        ports: plain.map((p) => p.toLowerCase()),
        params,
        elements: [],
        line,
      };
    }
    case '.ends': {
      if (open === null) {
        issue(line, 'warning', 'unexpected-ends', '.ends without .subckt');
        return null;
      }
      net.subckts[open.name] = open;
      return null;
    }
    case '.model': {
      const name = (rest[0] ?? '').toLowerCase();
      const type = (rest[1] ?? '').toLowerCase();
      if (name === '' || type === '') {
        issue(line, 'error', 'bad-syntax', '.model needs a name and a type');
        return open;
      }
      net.models[name] = { name, type, line, params: splitParams(rest.slice(2)).params };
      return open;
    }
    case '.param': {
      const { params } = splitParams(rest);
      for (const [key, value] of Object.entries(params)) {
        const number = resolveNumber(value, net.params);
        if (Number.isNaN(number)) {
          issue(
            line,
            'warning',
            'unsupported-directive',
            `.param ${key}: only numbers are supported`,
          );
        } else net.params[key] = number;
      }
      return open;
    }
    case '.end':
      return open;
    case '.tran':
    case '.ac':
    case '.op':
    case '.dc':
    case '.noise':
    case '.options':
    case '.option':
    case '.save':
    case '.print':
    case '.plot':
    case '.probe':
    case '.meas':
    case '.measure':
    case '.ic':
    case '.nodeset':
    case '.temp':
    case '.step':
    case '.backanno':
      issue(line, 'warning', 'ignored', `${head} is ignored (the simulator has its own analyses)`);
      return open;
    default:
      issue(line, 'error', 'unsupported-directive', `${head} is not supported`);
      return open;
  }
}

/** A number, or `{name}` / `name` of a `.param` that is already known. NaN if it is neither. */
export function resolveNumber(text: string, params: Readonly<Record<string, number>>): number {
  const clean = text
    .trim()
    .replace(/^\{(.*)\}$/, '$1')
    .trim();
  const direct = parseSpiceNumber(clean);
  if (!Number.isNaN(direct)) return direct;
  const known = params[clean.toLowerCase()];
  return known === undefined ? NaN : known;
}

function readElement(
  w: string[],
  line: number,
  net: SpiceNetlist,
  issue: IssueFn,
): SpiceElement | null {
  const name = w[0] ?? '';
  const kind = name.charAt(0).toUpperCase();
  const body = w.slice(1);
  if (kind === 'X') {
    // X name node... subckt [name=value...]
    const { plain, params } = splitParams(body);
    const model = plain.pop();
    if (model === undefined || plain.length === 0) {
      issue(line, 'error', 'bad-syntax', `${name}: an X card needs nodes and a subcircuit name`);
      return null;
    }
    return {
      name,
      kind,
      line,
      nodes: plain.map((n) => n.toLowerCase()),
      model: model.toLowerCase(),
      values: [],
      params,
    };
  }
  const count = NODE_COUNT[kind];
  if (count === undefined) {
    issue(
      line,
      'error',
      'unsupported-element',
      `${name}: the element type ${kind || '?'} is not supported`,
    );
    return null;
  }
  const { plain, params } = splitParams(body);
  if (plain.length < count) {
    issue(line, 'error', 'bad-syntax', `${name}: needs ${count} nodes`);
    return null;
  }
  const nodes = plain.slice(0, count).map((n) => n.toLowerCase());
  const values = plain.slice(count);
  let model: string | undefined;
  if (kind === 'D' || kind === 'Q' || kind === 'J' || kind === 'M') {
    model = values.shift()?.toLowerCase();
    if (model === undefined) {
      issue(line, 'error', 'bad-syntax', `${name}: needs a model name`);
      return null;
    }
  }
  void net;
  return { name, kind, line, nodes, ...(model === undefined ? {} : { model }), values, params };
}
