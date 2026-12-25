<script lang="ts">
  /**
   * A menu bar with drop-down menus, opened by the pointer or the keyboard: the arrows move between
   * the menus and the items, Right opens a submenu and Left closes it, Enter or Space chooses,
   * Escape closes. What is in the menus is given by `menus` (see `menu.ts`).
   */
  import type { Menu, MenuItem } from './menu';

  interface Props {
    menus: readonly Menu[];
    label: string;
  }

  let { menus, label }: Props = $props();

  let open = $state<number | null>(null);
  let sub = $state<string | null>(null);
  let bar = $state<HTMLElement | null>(null);

  function close(returnFocus = false) {
    const was = open;
    open = null;
    sub = null;
    if (returnFocus && was !== null) {
      bar?.querySelectorAll<HTMLElement>(':scope > .menu > button')[was]?.focus();
    }
  }

  function choose(item: MenuItem) {
    if (item.kind === 'action' || item.kind === 'check') {
      close(true);
      item.onselect();
    }
  }

  function focusIn(list: Element | null | undefined, which: 'first' | 'last') {
    const buttons = Array.from(
      list?.querySelectorAll<HTMLElement>(':scope > li > button:not([disabled])') ?? [],
    );
    (which === 'first' ? buttons[0] : buttons[buttons.length - 1])?.focus();
  }

  function openMenu(index: number, focus: 'first' | 'last' | null) {
    open = index;
    sub = null;
    if (focus !== null) {
      queueMicrotask(() =>
        focusIn(bar?.querySelectorAll(':scope > .menu')[index]?.querySelector(':scope > ul'), focus),
      );
    }
  }

  function onkeydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    const button = target?.closest('button');
    if (!button || !bar?.contains(button)) return;
    const top = button.parentElement?.classList.contains('menu') === true;
    const key = event.key;

    if (key === 'Escape') {
      if (open === null) return;
      event.preventDefault();
      if (!top && sub !== null) {
        const parent = button.closest('li.has-sub')?.querySelector(':scope > button');
        sub = null;
        (parent as HTMLElement | null)?.focus();
      } else {
        close(true);
      }
      return;
    }
    if (top) {
      const index = Array.from(bar.querySelectorAll(':scope > .menu > button')).indexOf(button);
      if (key === 'ArrowDown' || key === 'Enter' || key === ' ') {
        event.preventDefault();
        openMenu(index, 'first');
      } else if (key === 'ArrowUp') {
        event.preventDefault();
        openMenu(index, 'last');
      } else if (key === 'ArrowRight' || key === 'ArrowLeft') {
        event.preventDefault();
        const next = (index + (key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length;
        const nextButton = bar.querySelectorAll<HTMLElement>(':scope > .menu > button')[next];
        nextButton?.focus();
        if (open !== null) openMenu(next, null);
      }
      return;
    }
    const list = button.closest('ul');
    const buttons = Array.from(
      list?.querySelectorAll<HTMLElement>(':scope > li > button:not([disabled])') ?? [],
    );
    const at = buttons.indexOf(button);
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      const delta = key === 'ArrowDown' ? 1 : -1;
      buttons[(at + delta + buttons.length) % buttons.length]?.focus();
    } else if (key === 'Home' || key === 'End') {
      event.preventDefault();
      buttons[key === 'Home' ? 0 : buttons.length - 1]?.focus();
    } else if (key === 'ArrowRight') {
      event.preventDefault();
      if (button.getAttribute('aria-haspopup') === 'menu') {
        sub = button.dataset['id'] ?? null;
        queueMicrotask(() => focusIn(button.parentElement?.querySelector(':scope > ul'), 'first'));
      } else if (open !== null) {
        const next = (open + 1) % menus.length;
        openMenu(next, 'first');
        bar.querySelectorAll<HTMLElement>(':scope > .menu > button')[next]?.focus();
      }
    } else if (key === 'ArrowLeft') {
      event.preventDefault();
      if (list?.classList.contains('sub')) {
        const parent = list.parentElement?.querySelector(':scope > button');
        sub = null;
        (parent as HTMLElement | null)?.focus();
      } else if (open !== null) {
        const next = (open - 1 + menus.length) % menus.length;
        openMenu(next, 'first');
        bar.querySelectorAll<HTMLElement>(':scope > .menu > button')[next]?.focus();
      }
    }
  }

  // A click anywhere else closes the menu.
  $effect(() => {
    if (open === null) return;
    const away = (event: PointerEvent) => {
      if (!bar?.contains(event.target as Node)) close();
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  });
</script>

{#snippet list(items: readonly MenuItem[], depth: number, parent: string | null)}
  <ul role="menu" class="dropdown" class:sub={depth > 0}>
    {#each items as item, index (index)}
      {#if item.kind === 'separator'}
        <li role="separator"></li>
      {:else if item.kind === 'heading'}
        <li role="presentation" class="heading">{item.label}</li>
      {:else if item.kind === 'submenu'}
        <li role="none" class="has-sub">
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={sub === item.id}
            data-id={item.id}
            disabled={item.disabled}
            onclick={() => (sub = sub === item.id ? null : item.id)}
            onpointerenter={() => (sub = item.id)}
          >
            <span>{item.label}</span><span class="arrow" aria-hidden="true">▸</span>
          </button>
          {#if sub === item.id}
            {@render list(item.items, depth + 1, item.id)}
          {/if}
        </li>
      {:else}
        <li role="none">
          <button
            type="button"
            role={item.kind === 'check' ? (item.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem'}
            aria-checked={item.kind === 'check' ? item.checked : undefined}
            data-id={item.id}
            disabled={item.disabled}
            onclick={() => choose(item)}
            onpointerenter={() => (sub = parent)}
          >
            <span class="mark" aria-hidden="true"
              >{item.kind === 'check' && item.checked ? (item.radio ? '●' : '✓') : ''}</span
            >
            <span>{item.label}</span>
            {#if item.kind === 'action' && item.hint}<kbd>{item.hint}</kbd>{/if}
          </button>
        </li>
      {/if}
    {/each}
  </ul>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<nav class="menubar" role="menubar" aria-label={label} bind:this={bar} {onkeydown}>
  {#each menus as menu, index (menu.id)}
    <div class="menu">
      <button
        type="button"
        role="menuitem"
        aria-haspopup="menu"
        aria-expanded={open === index}
        data-id={menu.id}
        onclick={() => (open === index ? close() : openMenu(index, null))}
        onpointerenter={() => {
          if (open !== null && open !== index) openMenu(index, null);
        }}>{menu.label}</button
      >
      {#if open === index}
        {@render list(menu.items, 0, null)}
      {/if}
    </div>
  {/each}
</nav>

<style>
  .menubar {
    display: flex;
    gap: 0.1rem;
    align-items: stretch;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    position: relative;
    z-index: 30;
  }

  .menu {
    position: relative;
  }

  .menubar button {
    font: inherit;
    color: inherit;
    background: transparent;
    border: 0;
    border-radius: 0;
    cursor: pointer;
  }

  .menu > button {
    padding: 0.35rem 0.8rem;
  }

  .menu > button:hover,
  .menu > button[aria-expanded='true'] {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .dropdown {
    position: absolute;
    top: 100%;
    left: 0;
    min-width: 14rem;
    margin: 0;
    padding: 0.25rem 0;
    list-style: none;
    background: var(--paper);
    color: var(--ink);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: 0 6px 18px rgb(0 0 0 / 0.25);
  }

  .dropdown.sub {
    top: -0.3rem;
    left: 100%;
  }

  .dropdown li {
    position: relative;
  }

  .dropdown li button {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    padding: 0.3rem 0.8rem 0.3rem 0.4rem;
    text-align: left;
    white-space: nowrap;
  }

  .dropdown li button:hover:not(:disabled),
  .dropdown li button:focus-visible {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .dropdown li button:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .mark {
    width: 1.1rem;
    text-align: center;
  }

  kbd,
  .arrow {
    margin-left: auto;
    padding-left: 1.5rem;
    font: inherit;
    font-size: 0.85em;
    opacity: 0.7;
  }

  [role='separator'] {
    height: 1px;
    margin: 0.25rem 0;
    background: var(--border);
  }

  .heading {
    padding: 0.2rem 0.8rem;
    font-size: 0.8rem;
    opacity: 0.7;
  }
</style>
