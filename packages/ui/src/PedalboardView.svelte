<script lang="ts">
  /**
   * The pedalboard as it is played: the guitar, the pedals, each as a box with only its knobs,
   * switches and lights, and the output, joined by patch cables. Boxes are dragged by their title
   * to where they are wanted; a cable is made by dragging from a jack (the round ends on the sides of
   * a box) to a jack of the other kind, and is taken out by clicking it and then the cross. The
   * circuit of the board is built again by the owner after each change.
   */
  import { printedName, sanitizeAppearance, skinFor } from './appearance';
  import { cablePath } from './cable';
  import type { Point } from './cable';
  import { BOARD_INPUT, BOARD_OUTPUT } from './core';
  import Panel from './Panel.svelte';
  import type { PanelControl } from './panel';
  import type { PanelSkin } from './panelSkin';
  import { boardCables, pedalControls, pedalLeds, unheardPedals } from './pedalboard';
  import type { BoardState } from './pedalboard';

  interface Props {
    board: BoardState;
    /** The controls of the circuit of the board (the pedals' knobs are among them). */
    controls: readonly PanelControl[];
    /** Brightness 0 to 1 of each LED, by component name. */
    levels: Record<string, number>;
    skin: PanelSkin;
    onchange: (component: string, param: string, value: number | boolean) => void;
    /** Move a pedal along the chain by `delta` places. */
    onmove: (id: string, delta: number) => void;
    onremove: (id: string) => void;
    /** Open the circuit of a pedal in the editor. */
    onedit: (id: string) => void;
    /** Ask for a circuit file to put in place of a pedal. */
    onupdate: (id: string) => void;
    /** Put a box (the guitar, the output or a pedal) at a place. */
    onplace: (id: string, at: Point) => void;
    /** Fix the places of all the boxes at once (the first time one is dragged). */
    onplaces: (places: Record<string, Point>) => void;
    /** Plug a cable from the output jack of `from` into the input jack of `to`. */
    onconnect: (from: string, to: string) => void;
    ondisconnect: (from: string, to: string) => void;
    /** Go back to the pedals in a chain, in the order of the list. */
    onchain: () => void;
    /** Go back to the boxes arranged by themselves. */
    onarrange: () => void;
    guitarSummary: string;
    labels: {
      guitar: string;
      output: string;
      empty: string;
      noControls: string;
      up: (id: string) => string;
      down: (id: string) => string;
      remove: (id: string) => string;
      edit: (id: string) => string;
      update: (id: string) => string;
      chain: string;
      arrange: string;
      hint: string;
      removeCable: string;
      silent: string;
      jackOut: (id: string) => string;
      jackIn: (id: string) => string;
      panel: { title: string; on: string; off: string; press: string };
    };
  }
  let {
    board,
    controls,
    levels,
    skin,
    onchange,
    onmove,
    onremove,
    onedit,
    onupdate,
    onplace,
    onplaces,
    onconnect,
    ondisconnect,
    onchain,
    onarrange,
    guitarSummary,
    labels,
  }: Props = $props();

  // The boxes, measured, to draw the cables between their jacks.
  let container = $state<HTMLElement | null>(null);
  let nodes = $state<Record<string, HTMLElement | null>>({});
  let rects = $state<Record<string, { left: number; right: number; top: number; height: number }>>(
    {},
  );

  const ids = $derived([BOARD_INPUT, ...board.entries.map((e) => e.id), BOARD_OUTPUT]);
  const quiet = $derived(unheardPedals(board));
  const wired = $derived(boardCables(board));
  /** True once the boxes have places of their own; before, they flow one after the other. */
  const free = $derived(board.places !== undefined && Object.keys(board.places).length > 0);

  let drag = $state<{ id: string; x: number; y: number } | null>(null);
  let pending = $state<{ from: string | null; to: string | null; at: Point; over: string | null } | null>(null);
  let selected = $state<string | null>(null);

  const cableKey = (c: { from: string; to: string }) => `${c.from}>${c.to}`;

  function measure() {
    if (container === null) return;
    const base = container.getBoundingClientRect();
    const next: typeof rects = {};
    for (const id of ids) {
      const node = nodes[id];
      if (node === null || node === undefined) continue;
      const r = node.getBoundingClientRect();
      next[id] = {
        left: r.left - base.left + container.scrollLeft,
        right: r.right - base.left + container.scrollLeft,
        top: r.top - base.top + container.scrollTop,
        height: r.height,
      };
    }
    rects = next;
  }

  // Measured again when the boxes or the cables change and when anything is resized.
  $effect(() => {
    void ids.join();
    void controls;
    void board.places;
    void board.cables;
    void drag;
    if (container === null) return;
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(container);
    for (const id of ids) {
      const node = nodes[id];
      if (node !== null && node !== undefined) watch.observe(node);
    }
    return () => watch.disconnect();
  });

  const outJack = (id: string): Point | null => {
    const r = rects[id];
    return r === undefined ? null : { x: r.right, y: r.top + r.height / 2 };
  };
  const inJack = (id: string): Point | null => {
    const r = rects[id];
    return r === undefined ? null : { x: r.left, y: r.top + r.height / 2 };
  };

  const drawn = $derived(
    wired.flatMap((c) => {
      const a = outJack(c.from);
      const b = inJack(c.to);
      return a === null || b === null
        ? []
        : [{ from: c.from, to: c.to, key: cableKey(c), a, b, d: cablePath(a, b) }];
    }),
  );

  // Where a box is: its own place, or (before any box was moved) where it flows.
  function placeOf(id: string): Point | null {
    if (drag?.id === id) return { x: drag.x, y: drag.y };
    const own = board.places?.[id];
    if (own !== undefined) return own;
    if (!free) return null;
    // A box that has no place yet (a pedal added after the others were placed) goes below them.
    const bottom = Math.max(0, ...Object.entries(board.places ?? {}).map(([k, p]) => p.y + (rects[k]?.height ?? 0)));
    const missing = ids.filter((k) => board.places?.[k] === undefined);
    return { x: 40 * Math.max(0, missing.indexOf(id)), y: bottom + 24 };
  }

  const height = $derived(
    free
      ? Math.max(
          0,
          ...ids.flatMap((id) => {
            const p = placeOf(id);
            return p === null ? [] : [p.y + (rects[id]?.height ?? 0) + 24];
          }),
        )
      : 0,
  );

  function pointIn(event: PointerEvent): Point {
    const base = container!.getBoundingClientRect();
    return {
      x: event.clientX - base.left + container!.scrollLeft,
      y: event.clientY - base.top + container!.scrollTop,
    };
  }

  /** Fixes the places of all the boxes where they are now, so that one of them can be moved. */
  function freeze() {
    if (free || container === null) return;
    const fixed: Record<string, Point> = {};
    for (const id of ids) {
      const node = nodes[id];
      if (node !== null && node !== undefined) fixed[id] = { x: node.offsetLeft, y: node.offsetTop };
    }
    onplaces(fixed);
  }

  let grab: { id: string; from: Point; origin: Point } | null = null;

  function startMove(event: PointerEvent, id: string) {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
    freeze();
    const node = nodes[id];
    if (node === null || node === undefined) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    grab = { id, from: pointIn(event), origin: { x: node.offsetLeft, y: node.offsetTop } };
    drag = { id, x: grab.origin.x, y: grab.origin.y };
  }

  function moving(event: PointerEvent) {
    if (grab === null) return;
    const now = pointIn(event);
    drag = {
      id: grab.id,
      x: Math.max(0, Math.round(grab.origin.x + now.x - grab.from.x)),
      y: Math.max(0, Math.round(grab.origin.y + now.y - grab.from.y)),
    };
  }

  function endMove() {
    if (grab === null) return;
    const done = drag;
    grab = null;
    drag = null;
    if (done !== null) onplace(done.id, { x: done.x, y: done.y });
  }

  /** The jack under the pointer: its box and whether it receives (`in`) or sends (`out`). */
  function jackAt(event: PointerEvent): { id: string; kind: 'in' | 'out' } | null {
    const element = document.elementFromPoint(event.clientX, event.clientY);
    const jack = element?.closest<HTMLElement>('[data-jack]');
    const id = jack?.dataset['node'];
    const kind = jack?.dataset['jack'];
    return id !== undefined && (kind === 'in' || kind === 'out') ? { id, kind } : null;
  }

  function startCable(event: PointerEvent, id: string, kind: 'in' | 'out') {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    selected = null;
    pending = {
      from: kind === 'out' ? id : null,
      to: kind === 'in' ? id : null,
      at: pointIn(event),
      over: null,
    };
  }

  function pullCable(event: PointerEvent) {
    if (pending === null) return;
    const over = jackAt(event);
    const wantsKind = pending.from !== null ? 'in' : 'out';
    pending = {
      ...pending,
      at: pointIn(event),
      over: over !== null && over.kind === wantsKind ? `${over.kind}:${over.id}` : null,
    };
  }

  function dropCable(event: PointerEvent) {
    if (pending === null) return;
    const over = jackAt(event);
    const start = pending;
    pending = null;
    if (over === null) return;
    if (start.from !== null && over.kind === 'in') onconnect(start.from, over.id);
    else if (start.to !== null && over.kind === 'out') onconnect(over.id, start.to);
  }

  const pendingPath = $derived.by(() => {
    if (pending === null) return null;
    if (pending.from !== null) {
      const from = outJack(pending.from);
      return from === null ? null : cablePath(from, pending.at);
    }
    const to = pending.to === null ? null : inJack(pending.to);
    return to === null ? null : cablePath(pending.at, to);
  });

  function onKey(event: KeyboardEvent) {
    if ((event.key === 'Delete' || event.key === 'Backspace') && selected !== null) {
      const cable = drawn.find((c) => c.key === selected);
      selected = null;
      if (cable !== undefined) ondisconnect(cable.from, cable.to);
      event.preventDefault();
    }
    if (event.key === 'Escape') {
      selected = null;
      pending = null;
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section
  class="board-view"
  class:free
  style:min-height={free ? `${height}px` : undefined}
  aria-label={labels.panel.title}
  tabindex="0"
  onkeydown={onKey}
  onpointerdown={() => (selected = null)}
  bind:this={container}
>
  <svg class="cables" aria-hidden="true">
    {#each drawn as cable (cable.key)}
      <path d={cable.d} class="cable-body" class:selected={selected === cable.key} />
      <path d={cable.d} class="cable-light" />
      <rect x={cable.a.x - 2} y={cable.a.y - 8} width="10" height="16" rx="2" class="plug" />
      <rect x={cable.b.x - 8} y={cable.b.y - 8} width="10" height="16" rx="2" class="plug" />
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <path
        d={cable.d}
        class="cable-hit"
        onpointerdown={(event) => {
          event.stopPropagation();
          selected = cable.key;
          container?.focus();
        }}
      />
      {#if selected === cable.key}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <g
          class="cable-remove"
          transform="translate({(cable.a.x + cable.b.x) / 2} {(cable.a.y + cable.b.y) / 2 + 12})"
          role="button"
          aria-label={labels.removeCable}
          onpointerdown={(event) => event.stopPropagation()}
          onclick={() => {
            selected = null;
            ondisconnect(cable.from, cable.to);
          }}
        >
          <circle r="10" />
          <text text-anchor="middle" dominant-baseline="central">✕</text>
          <title>{labels.removeCable}</title>
        </g>
      {/if}
    {/each}
    {#if pendingPath !== null}
      <path d={pendingPath} class="cable-body pending" />
    {/if}
  </svg>

  {#if board.cables !== undefined || free}
    <div class="tools">
      {#if board.cables !== undefined}
        <button type="button" onclick={onchain}>{labels.chain}</button>
      {/if}
      {#if free}
        <button type="button" onclick={onarrange}>{labels.arrange}</button>
      {/if}
    </div>
  {/if}

  {#snippet jack(id: string, kind: 'in' | 'out', name: string)}
    <button
      type="button"
      class="jack {kind}"
      class:over={pending?.over === `${kind}:${id}`}
      data-jack={kind}
      data-node={id}
      aria-label={name}
      title={name}
      onpointerdown={(event) => startCable(event, id, kind)}
      onpointermove={pullCable}
      onpointerup={dropCable}
      onpointercancel={() => (pending = null)}
    ></button>
  {/snippet}

  <div
    class="end node"
    style:left={free ? `${placeOf(BOARD_INPUT)?.x ?? 0}px` : undefined}
    style:top={free ? `${placeOf(BOARD_INPUT)?.y ?? 0}px` : undefined}
    bind:this={nodes[BOARD_INPUT]}
  >
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="grip"
      onpointerdown={(event) => startMove(event, BOARD_INPUT)}
      onpointermove={moving}
      onpointerup={endMove}
      onpointercancel={endMove}
    >
      <strong>{labels.guitar}</strong>
    </div>
    <span class="detail">{guitarSummary}</span>
    {@render jack(BOARD_INPUT, 'out', labels.jackOut(labels.guitar))}
  </div>

  {#each board.entries as entry, index (entry.id)}
    {@const look = sanitizeAppearance(entry.file.appearance)}
    {@const shown = [...pedalControls(entry, controls), ...pedalLeds(entry)]}
    {@const place = placeOf(entry.id)}
    <article
      class="pedal node"
      class:silent={quiet.has(entry.id)}
      style:left={free ? `${place?.x ?? 0}px` : undefined}
      style:top={free ? `${place?.y ?? 0}px` : undefined}
      bind:this={nodes[entry.id]}
    >
      <header>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <span
          class="title grip"
          title={quiet.has(entry.id) ? labels.silent : undefined}
          onpointerdown={(event) => startMove(event, entry.id)}
          onpointermove={moving}
          onpointerup={endMove}
          onpointercancel={endMove}
          ><strong>{printedName(look, entry.file.meta.name || entry.id)}</strong> <small>{entry.id}</small></span
        >
        <button
          type="button"
          aria-label={labels.edit(entry.id)}
          title={labels.edit(entry.id)}
          onclick={() => onedit(entry.id)}>✎</button
        >
        <button
          type="button"
          aria-label={labels.update(entry.id)}
          title={labels.update(entry.id)}
          onclick={() => onupdate(entry.id)}>↻</button
        >
        {#if board.cables === undefined}
          <button
            type="button"
            aria-label={labels.up(entry.id)}
            title={labels.up(entry.id)}
            disabled={index === 0}
            onclick={() => onmove(entry.id, -1)}>←</button
          >
          <button
            type="button"
            aria-label={labels.down(entry.id)}
            title={labels.down(entry.id)}
            disabled={index === board.entries.length - 1}
            onclick={() => onmove(entry.id, 1)}>→</button
          >
        {/if}
        <button
          type="button"
          aria-label={labels.remove(entry.id)}
          title={labels.remove(entry.id)}
          onclick={() => onremove(entry.id)}>✕</button
        >
      </header>
      {#if shown.length === 0}
        <p class="detail">{labels.noControls}</p>
      {:else}
        <Panel controls={shown} skin={skinFor(skin, look)} {levels} {onchange} labels={labels.panel} />
      {/if}
      {@render jack(entry.id, 'in', labels.jackIn(entry.id))}
      {@render jack(entry.id, 'out', labels.jackOut(entry.id))}
    </article>
  {/each}

  <div
    class="end node"
    style:left={free ? `${placeOf(BOARD_OUTPUT)?.x ?? 0}px` : undefined}
    style:top={free ? `${placeOf(BOARD_OUTPUT)?.y ?? 0}px` : undefined}
    bind:this={nodes[BOARD_OUTPUT]}
  >
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="grip"
      onpointerdown={(event) => startMove(event, BOARD_OUTPUT)}
      onpointermove={moving}
      onpointerup={endMove}
      onpointercancel={endMove}
    >
      <strong>{labels.output}</strong>
    </div>
    {@render jack(BOARD_OUTPUT, 'in', labels.jackIn(labels.output))}
  </div>

  {#if board.entries.length === 0}
    <p class="empty">{labels.empty}</p>
  {/if}
  <p class="hint detail">{labels.hint}</p>
</section>

<style>
  .board-view {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
    padding: 0.5rem 0;
  }

  .end {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.75rem 1rem;
    border: 1px dashed var(--border, currentColor);
    border-radius: 8px;
    max-width: 12rem;
  }

  .detail {
    font-size: 0.85em;
    opacity: 0.75;
  }

  .board-view {
    position: relative;
    gap: 2.5rem 3rem;
  }

  .cables {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
    z-index: 0;
  }

  .cable-body {
    fill: none;
    stroke: color-mix(in srgb, var(--ink, #222) 85%, transparent);
    stroke-width: 5;
    stroke-linecap: round;
  }

  .cable-light {
    fill: none;
    stroke: color-mix(in srgb, var(--paper, #fff) 45%, transparent);
    stroke-width: 1.5;
    stroke-linecap: round;
    transform: translate(0, -1px);
  }

  .plug {
    fill: color-mix(in srgb, var(--ink, #222) 90%, transparent);
    stroke: color-mix(in srgb, var(--paper, #fff) 40%, transparent);
  }

  .board-view.free {
    display: block;
    overflow: auto;
    padding: 0;
  }

  .free .node {
    position: absolute;
  }

  .node {
    position: relative;
  }

  .grip {
    cursor: grab;
    touch-action: none;
    user-select: none;
  }

  .jack {
    position: absolute;
    top: 50%;
    width: 16px;
    height: 16px;
    padding: 0;
    border-radius: 50%;
    border: 2px solid var(--ink, #222);
    background: var(--paper, #fff);
    cursor: crosshair;
    touch-action: none;
  }

  .jack.in {
    left: -9px;
    transform: translateY(-50%);
  }

  .jack.out {
    right: -9px;
    transform: translateY(-50%);
  }

  .jack:hover,
  .jack.over {
    background: var(--accent, #36c);
  }

  .cable-hit {
    fill: none;
    stroke: transparent;
    stroke-width: 14;
    pointer-events: stroke;
    cursor: pointer;
  }

  .cable-body.selected {
    stroke: var(--accent, #36c);
  }

  .cable-body.pending {
    opacity: 0.6;
    stroke-dasharray: 2 8;
  }

  .cable-remove {
    cursor: pointer;
    pointer-events: all;
  }

  .cable-remove circle {
    fill: var(--paper, #fff);
    stroke: var(--ink, #222);
  }

  .cable-remove text {
    fill: var(--ink, #222);
    font-size: 11px;
  }

  .tools {
    flex-basis: 100%;
    display: flex;
    gap: 0.5rem;
    z-index: 1;
  }

  .free .tools {
    position: absolute;
    right: 0.25rem;
    top: 0.25rem;
  }

  .silent {
    opacity: 0.55;
  }

  .hint {
    flex-basis: 100%;
    margin: 0;
  }

  .free .hint {
    position: absolute;
    left: 0.25rem;
    bottom: 0.25rem;
  }

  .pedal {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.5rem;
    border: 1px solid var(--border, currentColor);
    border-radius: 10px;
    width: 18rem;
    max-width: 100%;
  }

  .pedal header {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .pedal .title {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .empty {
    flex-basis: 100%;
  }
</style>
