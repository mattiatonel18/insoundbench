<script lang="ts">
  /**
   * The pedalboard as it is played: the guitar, the pedals in order, each as a box with only its
   * knobs, switches and lights, and the output. The order is changed here; the circuit of the board
   * is built again by the owner (`onmove`, `onremove`).
   */
  import { printedName, sanitizeAppearance, skinFor } from './appearance';
  import Panel from './Panel.svelte';
  import type { PanelControl } from './panel';
  import type { PanelSkin } from './panelSkin';
  import { pedalControls, pedalLeds } from './pedalboard';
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
    guitarSummary,
    labels,
  }: Props = $props();
</script>

<section class="board-view" aria-label={labels.panel.title}>
  <div class="end">
    <strong>{labels.guitar}</strong>
    <span class="detail">{guitarSummary}</span>
  </div>

  {#each board.entries as entry, index (entry.id)}
    {@const look = sanitizeAppearance(entry.file.appearance)}
    {@const shown = [...pedalControls(entry, controls), ...pedalLeds(entry)]}
    <span class="cable" aria-hidden="true">→</span>
    <article class="pedal">
      <header>
        <span class="title"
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
    </article>
  {/each}

  <span class="cable" aria-hidden="true">→</span>
  <div class="end">
    <strong>{labels.output}</strong>
  </div>

  {#if board.entries.length === 0}
    <p class="empty">{labels.empty}</p>
  {/if}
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

  .cable {
    font-size: 1.5rem;
    opacity: 0.6;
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
