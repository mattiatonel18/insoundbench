<script lang="ts">
  /**
   * The help window: the guide, the short tutorials and the shortcuts. `topic` is the page to show
   * (a topic id of the guide or of the tutorials, or `shortcuts`); the owner sets `open`.
   */
  import { HELP } from './helpContent';
  import type { Locale } from './i18n';

  interface Props {
    open: boolean;
    topic: string;
    locale: Locale;
    shortcuts: string;
    labels: { title: string; guide: string; tutorials: string; shortcuts: string; close: string };
  }

  let { open = $bindable(), topic = $bindable(), locale, shortcuts, labels }: Props = $props();

  let dialog = $state<HTMLDialogElement | null>(null);

  const content = $derived(HELP[locale]);
  const page = $derived(
    topic === 'shortcuts'
      ? null
      : (content.guide.find((p) => p.id === topic) ??
          content.tutorials.find((p) => p.id === topic) ??
          content.guide[0]!),
  );
  const isTutorial = (id: string) => content.tutorials.some((p) => p.id === id);

  $effect(() => {
    if (dialog === null) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  class="help"
  aria-label={labels.title}
  onclose={() => (open = false)}
  onclick={(event) => {
    if (event.target === dialog) open = false;
  }}
>
  <header>
    <h2>{labels.title}</h2>
    <button type="button" onclick={() => (open = false)}>{labels.close}</button>
  </header>
  <div class="body">
    <nav aria-label={labels.title}>
      <h3>{labels.guide}</h3>
      <ul>
        {#each content.guide as entry (entry.id)}
          <li>
            <button type="button" aria-current={topic === entry.id} onclick={() => (topic = entry.id)}
              >{entry.title}</button
            >
          </li>
        {/each}
      </ul>
      <h3>{labels.tutorials}</h3>
      <ul>
        {#each content.tutorials as entry (entry.id)}
          <li>
            <button type="button" aria-current={topic === entry.id} onclick={() => (topic = entry.id)}
              >{entry.title}</button
            >
          </li>
        {/each}
      </ul>
      <h3>
        <button type="button" aria-current={topic === 'shortcuts'} onclick={() => (topic = 'shortcuts')}
          >{labels.shortcuts}</button
        >
      </h3>
    </nav>
    <article>
      {#if page === null}
        <h3>{labels.shortcuts}</h3>
        <p>{shortcuts}</p>
      {:else}
        <h3>{page.title}</h3>
        {#each page.paragraphs as paragraph, index (index)}
          <p>{paragraph}</p>
        {/each}
        {#if page.steps && isTutorial(page.id)}
          <ol>
            {#each page.steps as step, index (index)}
              <li>{step}</li>
            {/each}
          </ol>
        {/if}
      {/if}
    </article>
  </div>
</dialog>

<style>
  .help {
    width: min(52rem, 94vw);
    max-height: 85vh;
    padding: 0;
    color: var(--ink);
    background: var(--paper);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }

  .help::backdrop {
    background: rgb(0 0 0 / 0.45);
  }

  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.6rem 1rem;
    border-bottom: 1px solid var(--border);
  }

  h2,
  h3 {
    margin: 0;
  }

  h2 {
    font-size: 1.1rem;
  }

  .body {
    display: grid;
    grid-template-columns: 15rem 1fr;
    max-height: calc(85vh - 3.5rem);
  }

  nav {
    padding: 0.75rem;
    overflow: auto;
    border-right: 1px solid var(--border);
  }

  nav h3 {
    margin: 0.5rem 0 0.25rem;
    font-size: 0.85rem;
    opacity: 0.7;
  }

  nav ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  nav button {
    width: 100%;
    padding: 0.25rem 0.4rem;
    text-align: left;
    font: inherit;
    color: inherit;
    background: transparent;
    border: 0;
    border-radius: var(--radius);
    cursor: pointer;
  }

  nav button[aria-current='true'] {
    background: var(--accent);
    color: var(--accent-ink);
  }

  article {
    padding: 0.75rem 1.25rem 1.25rem;
    overflow: auto;
    line-height: 1.5;
  }

  ol {
    padding-left: 1.4rem;
  }

  li {
    margin: 0.35rem 0;
  }

  @media (max-width: 40rem) {
    .body {
      grid-template-columns: 1fr;
    }

    nav {
      border-right: 0;
      border-bottom: 1px solid var(--border);
    }
  }
</style>
