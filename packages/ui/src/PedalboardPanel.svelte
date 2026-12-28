<script lang="ts">
  /**
   * The pedalboard: a list of pedals in a chain, chosen from the examples or from a file, and the
   * button that builds the board as one circuit and hands it to the editor (`onopen`).
   */
  import type { CircuitFile, ParamValue } from './core';
  import { parseFile } from './file';
  import type { Example } from './examples';
  import { translate, type Locale, type MessageKey } from './i18n';
  import {
    addPedal,
    starterBoard,
    keepControls,
    parseBoard,
    serializeBoard,
    movePedal,
    removePedal,
    applyGuitarPreset,
    GUITAR_PRESETS,
    setGuitar,
    pedalIssues,
  } from './pedalboard';
  import type { BoardState } from './pedalboard';

  interface Props {
    locale: Locale;
    examples: readonly Example[];
    /** The parameters of the part with an id in the circuit that is open, if it is a pedal. */
    paramsOf: (id: string) => Readonly<Record<string, ParamValue>> | undefined;
    /** The chain and the guitar: the owner shows it as a board and builds its circuit. */
    board: BoardState;
    /** Build the board and show it; gives the text of the problem if it cannot. */
    onopen: () => string | null;
    /**
     * The chain or the guitar was changed. `keep` is false when the controls of the pedals are the
     * ones in `board` (a board that was loaded) and not those of the circuit that is open.
     */
    onedit: (keep: boolean) => void;
  }
  let { locale, examples, paramsOf, board = $bindable(), onopen, onedit }: Props = $props();
  const t = (key: MessageKey, params?: Record<string, string>) => translate(locale, key, params);

  let message = $state<{ kind: 'error' | 'info'; text: string } | null>(null);
  let fileInput = $state<HTMLInputElement | null>(null);
  let boardInput = $state<HTMLInputElement | null>(null);

  // Only the examples that have an audio input and an audio output can be pedals.
  const pedals = $derived(examples.filter((e) => pedalIssues(e.file).length === 0));
  let chosen = $state('');
  const selected = $derived(chosen !== '' ? chosen : (pedals[0]?.id ?? ''));

  function nameOf(file: CircuitFile, fallback: string): string {
    return file.meta.name !== '' ? file.meta.name : fallback;
  }

  function add(file: CircuitFile, fallback: string) {
    const added = addPedal(board, file);
    if (!added.ok) {
      message = {
        kind: 'error',
        text: t('board.notPedal', {
          name: nameOf(file, fallback),
          problems: added.issues.slice(0, 2).join(' · '),
        }),
      };
      return;
    }
    board = added.value;
    message = null;
    onedit(true);
  }

  function addExample() {
    const example = pedals.find((e) => e.id === selected);
    if (example) add(example.file, example.id);
  }

  async function onFileChosen(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const chosenFile = input.files?.[0];
    input.value = '';
    if (!chosenFile) return;
    try {
      add(parseFile(await chosenFile.text()), chosenFile.name);
    } catch {
      message = { kind: 'error', text: t('board.unreadable') };
    }
  }

  /** Takes the new state and tells the owner. */
  function edit(next: BoardState) {
    board = next;
    onedit(true);
  }

  function save() {
    board = keepControls(board, paramsOf);
    const blob = new Blob([serializeBoard(board)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'pedalboard.board.json';
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function onBoardChosen(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget;
    const chosenFile = input.files?.[0];
    input.value = '';
    if (!chosenFile) return;
    const read = parseBoard(await chosenFile.text());
    if (!read.ok) {
      message = {
        kind: 'error',
        text: t('board.loadFailed', { problems: read.issues.slice(0, 2).join(' · ') }),
      };
      return;
    }
    board = read.value;
    message = null;
    onedit(false);
  }

  function loadStarter() {
    board = starterBoard(examples);
    message = null;
    onedit(false);
  }

  function open() {
    const problem = onopen();
    message = problem === null ? null : { kind: 'error', text: problem };
  }

  /** The number in a field, or nothing while it is empty or wrong. */
  function numberOf(event: Event & { currentTarget: HTMLInputElement }): number | undefined {
    const v = Number(event.currentTarget.value);
    return event.currentTarget.value !== '' && Number.isFinite(v) && v >= 0 ? v : undefined;
  }

  function onPreset(event: Event & { currentTarget: HTMLSelectElement }) {
    const id = event.currentTarget.value;
    const preset = GUITAR_PRESETS.find((p) => p.id === id);
    if (preset) edit(applyGuitarPreset(board, preset.id));
    event.currentTarget.value = '';
  }
</script>

<section class="board">
  <h2>{t('board.title')}</h2>
  <p class="note">{t('board.intro')}</p>

  {#if board.entries.length === 0}
    <p>{t('board.empty')}</p>
  {:else}
    <ol class="chain">
      {#each board.entries as entry, index (entry.id)}
        {@const name = `${entry.id} · ${nameOf(entry.file, entry.id)}`}
        <li>
          <span class="name">{name}</span>
          <button
            type="button"
            aria-label={t('board.up', { name: entry.id })}
            title={t('board.up', { name: entry.id })}
            disabled={index === 0 || board.cables !== undefined}
            onclick={() => edit(movePedal(board, entry.id, -1))}>↑</button
          >
          <button
            type="button"
            aria-label={t('board.down', { name: entry.id })}
            title={t('board.down', { name: entry.id })}
            disabled={index === board.entries.length - 1 || board.cables !== undefined}
            onclick={() => edit(movePedal(board, entry.id, 1))}>↓</button
          >
          <button
            type="button"
            aria-label={t('board.remove', { name: entry.id })}
            title={t('board.remove', { name: entry.id })}
            onclick={() => edit(removePedal(board, entry.id))}>✕</button
          >
        </li>
      {/each}
    </ol>
  {/if}

  <div class="add">
    {#if pedals.length > 0}
      <label>
        {t('board.addExample')}
        <select value={selected} onchange={(e) => (chosen = e.currentTarget.value)}>
          {#each pedals as example (example.id)}
            <option value={example.id}>{nameOf(example.file, example.id)}</option>
          {/each}
        </select>
      </label>
      <button type="button" onclick={addExample}>{t('board.add')}</button>
    {/if}
    <button type="button" onclick={() => fileInput?.click()}>{t('board.addFile')}</button>
    <input
      bind:this={fileInput}
      type="file"
      accept=".json,application/json"
      hidden
      onchange={onFileChosen}
    />
  </div>

  <fieldset class="guitar">
    <legend>{t('board.guitar')}</legend>
    <label>
      {t('board.preset')}
      <select value="" onchange={onPreset}>
        <option value="">—</option>
        {#each GUITAR_PRESETS as preset (preset.id)}
          <option value={preset.id}>{t(`board.preset.${preset.id}`)}</option>
        {/each}
      </select>
    </label>
    <label>
      {t('board.resistance')}
      <input
        type="number"
        min="0"
        step="100"
        value={board.guitarResistance}
        onchange={(e) => edit(setGuitar(board, { guitarResistance: numberOf(e) }))}
      />
    </label>
    <label class="part">
      <input
        type="checkbox"
        checked={board.coilOn}
        onchange={(e) => edit(setGuitar(board, { coilOn: e.currentTarget.checked }))}
      />
      {t('board.inductance')}
      <input
        type="number"
        min="0"
        step="0.1"
        value={board.guitarInductance}
        disabled={!board.coilOn}
        onchange={(e) => edit(setGuitar(board, { guitarInductance: numberOf(e) }))}
      />
    </label>
    <label class="part">
      <input
        type="checkbox"
        checked={board.cableOn}
        onchange={(e) => edit(setGuitar(board, { cableOn: e.currentTarget.checked }))}
      />
      {t('board.capacitance')}
      <input
        type="number"
        min="0"
        step="50"
        value={Math.round(board.guitarCapacitance * 1e12)}
        disabled={!board.cableOn}
        onchange={(e) => {
          const pf = numberOf(e);
          edit(setGuitar(board, { guitarCapacitance: pf === undefined ? undefined : pf * 1e-12 }));
        }}
      />
    </label>
  </fieldset>

  <div class="add">
    <button type="button" onclick={open}>{t('board.open')}</button>
    <button type="button" disabled={board.entries.length === 0} onclick={save}
      >{t('board.save')}</button
    >
    <button type="button" onclick={() => boardInput?.click()}>{t('board.load')}</button>
    <button type="button" onclick={loadStarter}>{t('board.starter')}</button>
    <input
      bind:this={boardInput}
      type="file"
      accept=".json,application/json"
      hidden
      onchange={onBoardChosen}
    />
  </div>
  {#if message}
    <p class="message {message.kind}" role="status">{message.text}</p>
  {/if}
</section>

<style>
  .chain {
    margin: 0 0 0.5rem;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .chain li {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .add,
  .guitar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
    margin: 0.5rem 0;
  }

  .guitar {
    border: 1px solid var(--border, currentColor);
    border-radius: 4px;
    flex-direction: column;
    align-items: flex-start;
  }

  .guitar input[type='number'] {
    width: 6rem;
  }

  .message.error {
    color: var(--error);
  }

  .note {
    font-size: 0.85em;
  }
</style>
