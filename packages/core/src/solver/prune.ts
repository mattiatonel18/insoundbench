import type { CircuitDefinition, ComponentInstance, Net } from '../format';
import { GROUND_NET } from '../format';

const FOOTSWITCH = 'core/footswitch';
const AUDIO_INPUT = 'core/audio-input';
const AUDIO_OUTPUT = 'core/audio-output';

/** The pairs of pins that a footswitch connects: engaged, bypassed, and both together. */
const ENGAGED_LINKS: readonly (readonly [string, string])[] = [
  ['in', 'send'],
  ['ret', 'out'],
  ['lamp_a', 'lamp_b'],
];
const BYPASSED_LINKS: readonly (readonly [string, string])[] = [['in', 'out']];

function engaged(c: ComponentInstance): boolean {
  return c.params?.['engaged'] !== false;
}

/** Disjoint sets of nets. */
class Groups {
  private readonly parent = new Map<string, string>();

  find(net: string): string {
    let root = net;
    for (let p = this.parent.get(root); p !== undefined; p = this.parent.get(root)) root = p;
    return root;
  }

  join(a: string, b: string): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(ra, rb);
  }
}

/**
 * The components that are joined to the audio input or output by nets other than ground (which is
 * an ideal node, so it joins nothing), with the footswitches wired as they are. With every contact
 * of every footswitch closed, the nets of the footswitches count as roots too. A footswitch is never in the set by itself; its nets are.
 */
function reachable(
  circuit: CircuitDefinition,
  pins: Map<string, Map<string, string>>,
  asWired: boolean,
): Set<string> {
  const groups = new Groups();
  const live = (net: string | undefined): net is string => net !== undefined && net !== GROUND_NET;
  for (const c of circuit.components) {
    const own = pins.get(c.id) ?? new Map<string, string>();
    if (c.type === FOOTSWITCH) {
      const links = !asWired
        ? [...ENGAGED_LINKS, ...BYPASSED_LINKS]
        : engaged(c)
          ? ENGAGED_LINKS
          : BYPASSED_LINKS;
      for (const [a, b] of links) {
        const na = own.get(a);
        const nb = own.get(b);
        if (live(na) && live(nb)) groups.join(na, nb);
      }
      continue;
    }
    const nets = [...own.values()].filter(live);
    for (let k = 1; k < nets.length; k++) groups.join(nets[0]!, nets[k]!);
  }
  const roots = new Set<string>();
  for (const c of circuit.components) {
    if (c.type !== AUDIO_INPUT && c.type !== AUDIO_OUTPUT) continue;
    for (const net of pins.get(c.id)?.values() ?? []) if (live(net)) roots.add(groups.find(net));
  }
  if (!asWired) {
    // With every contact closed the footswitch itself is a root too: its lamp pole, for one, feeds
    // a circuit that the audio does not reach, and that goes when the pole opens.
    for (const c of circuit.components) {
      if (c.type !== FOOTSWITCH) continue;
      for (const net of pins.get(c.id)?.values() ?? []) if (live(net)) roots.add(groups.find(net));
    }
  }
  const alive = new Set<string>();
  for (const c of circuit.components) {
    if (c.type === FOOTSWITCH) continue;
    const nets = [...(pins.get(c.id)?.values() ?? [])];
    if (nets.some((net) => live(net) && roots.has(groups.find(net)))) alive.add(c.id);
  }
  return alive;
}

/**
 * Takes out of a flat circuit the parts that a bypassed footswitch cuts off, so the solver does
 * not spend time on them. A part is cut off if the audio input or output reaches it with every
 * footswitch engaged, but not with the footswitches as they are: it is joined to the rest only
 * through the open contacts of a footswitch and through ground, which is an ideal node, so taking
 * it out does not change the rest. The pins of a footswitch that are left without a net get a net
 * of their own (an open contact). A part that the audio never reaches is left alone.
 *
 * Gives the same object if nothing is cut off. It does not change `circuit`.
 */
export function pruneBypassed(circuit: CircuitDefinition): CircuitDefinition {
  if (!circuit.components.some((c) => c.type === FOOTSWITCH && !engaged(c))) return circuit;

  const pins = new Map<string, Map<string, string>>();
  for (const net of circuit.nets) {
    for (const p of net.pins) {
      let own = pins.get(p.component);
      if (own === undefined) pins.set(p.component, (own = new Map()));
      own.set(p.pin, net.id);
    }
  }

  const all = reachable(circuit, pins, false);
  const now = reachable(circuit, pins, true);
  const dead = new Set<string>();
  for (const id of all) if (!now.has(id)) dead.add(id);
  if (dead.size === 0) return circuit;

  const nets: Net[] = [];
  for (const net of circuit.nets) {
    const pins = net.pins.filter((p) => !dead.has(p.component));
    if (pins.length > 0 || net.id === GROUND_NET) nets.push({ ...net, pins });
  }
  const connected = new Set<string>();
  for (const net of nets) for (const p of net.pins) connected.add(`${p.component}.${p.pin}`);
  for (const c of circuit.components) {
    if (c.type !== FOOTSWITCH) continue;
    for (const pin of pins.get(c.id)?.keys() ?? []) {
      if (connected.has(`${c.id}.${pin}`)) continue;
      nets.push({ id: `${c.id}.${pin}~open`, pins: [{ component: c.id, pin }] });
    }
  }
  return { ...circuit, components: circuit.components.filter((c) => !dead.has(c.id)), nets };
}
