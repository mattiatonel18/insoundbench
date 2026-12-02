<script lang="ts">
  import { coreKinds, corePlugins } from './core';
  import {
    Editor,
    EditorController,
    analyze,
    componentBounds,
    isValidNetName,
    junctionPoints,
    pinPosition,
    type Point,
  } from './editor';
  import {
    LOCALES,
    componentName,
    detectLocale,
    isLocale,
    issueText,
    readStoredLocale,
    storeLocale,
    translate,
    type Locale,
    type MessageKey,
  } from './i18n';

  const version = __APP_VERSION__;
  const languageNames: Record<Locale, string> = { it: 'Italiano', en: 'English' };
  const CANVAS_WIDTH = 1200;
  const CANVAS_HEIGHT = 800;
  const pluginByType = new Map(corePlugins.map((plugin) => [plugin.id, plugin]));

  let locale = $state<Locale>(detectLocale(readStoredLocale(), navigator.languages));
  let labelName = $state('out');
  let svgElement = $state<SVGSVGElement | null>(null);

  const t = (key: MessageKey, params?: Record<string, string>) => translate(locale, key, params);

  const editor = new Editor();
  const controller = new EditorController(editor, coreKinds);

  // The editor and the controller are plain objects: every change bumps `revision`, and the
  // values below are recomputed from it.
  let revision = $state(0);
  controller.subscribe(() => {
    revision++;
  });

  const view = $derived.by(() => {
    void revision;
    const schematic = editor.schematic;
    const analysis = analyze(schematic, coreKinds);
    const unconnected = new Set(
      analysis.issues
        .filter((issue) => issue.code === 'pin-unconnected')
        .map((issue) => `${issue.component}.${issue.pin}`),
    );
    return {
      schematic,
      issues: analysis.issues,
      unconnected,
      junctions: junctionPoints(schematic, coreKinds),
    };
  });

  const state = $derived.by(() => {
    void revision;
    return {
      tool: controller.tool,
      selection: controller.selection,
      wireStart: controller.wireStart,
      cursor: controller.cursor,
      drag: controller.drag,
      canUndo: editor.canUndo,
      canRedo: editor.canRedo,
    };
  });

  $effect(() => {
    document.documentElement.lang = locale;
  });

  function onLanguageChange(event: Event & { currentTarget: HTMLSelectElement }) {
    const value = event.currentTarget.value;
    if (isLocale(value)) {
      locale = value;
      storeLocale(value);
    }
  }

  function toPoint(event: MouseEvent): Point {
    const matrix = svgElement?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    svgElement?.setPointerCapture(event.pointerId);
    controller.pointerDown(toPoint(event));
  }

  function onKeyDown(event: KeyboardEvent) {
    const target = event.target;
    if (target instanceof HTMLElement && target.closest('input, select, textarea')) return;
    if (controller.key(event)) event.preventDefault();
  }

  function symbolTransform(
    placed: { x: number; y: number; rotation: number; mirrored: boolean },
    width: number,
    height: number,
  ): string {
    const flip = placed.mirrored ? -1 : 1;
    return (
      `translate(${placed.x + width / 2} ${placed.y + height / 2}) rotate(${placed.rotation}) ` +
      `scale(${flip} 1) translate(${-width / 2} ${-height / 2})`
    );
  }

  const hasSelectedComponent = $derived(state.selection?.kind === 'component');
</script>

<svelte:window onkeydown={onKeyDown} />

<main>
  <header>
    <h1>{t('app.title')}</h1>
    <label>
      <span>{t('language.label')}</span>
      <select onchange={onLanguageChange}>
        {#each LOCALES as code (code)}
          <option value={code} selected={code === locale}>{languageNames[code]}</option>
        {/each}
      </select>
    </label>
  </header>

  <p class="status">{t('app.status')}</p>

  <div class="toolbar">
    <button
      type="button"
      aria-pressed={state.tool.kind === 'select'}
      onclick={() => controller.setTool({ kind: 'select' })}>{t('tool.select')}</button
    >
    <button
      type="button"
      aria-pressed={state.tool.kind === 'wire'}
      onclick={() => controller.setTool({ kind: 'wire' })}>{t('tool.wire')}</button
    >
    <button
      type="button"
      aria-pressed={state.tool.kind === 'label' && state.tool.name === 'gnd'}
      onclick={() => controller.setTool({ kind: 'label', name: 'gnd' })}>{t('tool.ground')}</button
    >
    <span class="group">
      <input
        type="text"
        aria-label={t('tool.labelName')}
        placeholder={t('tool.labelName')}
        size="8"
        bind:value={labelName}
      />
      <button
        type="button"
        disabled={!isValidNetName(labelName)}
        aria-pressed={state.tool.kind === 'label' && state.tool.name === labelName}
        onclick={() => controller.setTool({ kind: 'label', name: labelName })}
        >{t('tool.label')}</button
      >
    </span>
    <span class="separator"></span>
    <button type="button" disabled={!hasSelectedComponent} onclick={() => controller.rotateSelection()}
      >{t('action.rotate')}</button
    >
    <button type="button" disabled={!hasSelectedComponent} onclick={() => controller.mirrorSelection()}
      >{t('action.mirror')}</button
    >
    <button type="button" disabled={state.selection === null} onclick={() => controller.deleteSelection()}
      >{t('action.delete')}</button
    >
    <span class="separator"></span>
    <button type="button" disabled={!state.canUndo} onclick={() => editor.undo()}
      >{t('action.undo')}</button
    >
    <button type="button" disabled={!state.canRedo} onclick={() => editor.redo()}
      >{t('action.redo')}</button
    >
  </div>

  <div class="workspace">
    <nav class="palette" aria-label={t('palette.title')}>
      <h2>{t('palette.title')}</h2>
      {#each corePlugins as plugin (plugin.id)}
        <button
          type="button"
          aria-pressed={state.tool.kind === 'place' && state.tool.type === plugin.id}
          onclick={() => controller.setTool({ kind: 'place', type: plugin.id })}
          >{componentName(locale, plugin.id, plugin.label)}</button
        >
      {/each}
    </nav>

    <div class="canvas-column">
      <p class="hint">{t(`hint.${state.tool.kind}` as MessageKey)}</p>
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <svg
        bind:this={svgElement}
        class="canvas"
        viewBox="0 0 {CANVAS_WIDTH} {CANVAS_HEIGHT}"
        role="application"
        aria-label={t('canvas.label')}
        onpointerdown={onPointerDown}
        onpointermove={(event) => controller.pointerMove(toPoint(event))}
        onpointerup={(event) => controller.pointerUp(toPoint(event))}
        onpointerleave={() => controller.pointerLeave()}
        ondblclick={() => controller.doubleClick()}
      >
        <defs>
          <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
            <circle cx="0" cy="0" r="0.8" class="grid-dot" />
          </pattern>
        </defs>
        <rect width={CANVAS_WIDTH} height={CANVAS_HEIGHT} class="paper" />
        <rect width={CANVAS_WIDTH} height={CANVAS_HEIGHT} fill="url(#grid)" />

        {#each view.schematic.wires as wire (wire.id)}
          <line
            x1={wire.a.x}
            y1={wire.a.y}
            x2={wire.b.x}
            y2={wire.b.y}
            class="wire"
            class:selected={state.selection?.kind === 'wire' && state.selection.id === wire.id}
          />
        {/each}

        {#each view.schematic.components as c (c.id)}
          {@const kind = coreKinds(c.type)}
          {@const plugin = pluginByType.get(c.type)}
          {#if kind && plugin}
            {@const pos = state.drag?.id === c.id ? { ...c, x: state.drag.x, y: state.drag.y } : c}
            {@const bounds = componentBounds(kind, pos)}
            <g class="component" class:selected={state.selection?.kind === 'component' && state.selection.id === c.id}>
              <g transform={symbolTransform(pos, kind.width, kind.height)}>
                {@html plugin.symbol.svg}
              </g>
              <text x={bounds.x + bounds.width / 2} y={bounds.y - 4} text-anchor="middle" class="name"
                >{c.id}</text
              >
              {#each kind.pins as pin (pin.id)}
                {@const at = pinPosition(kind, pos, pin.id)}
                <circle
                  cx={at.x}
                  cy={at.y}
                  r="3"
                  class="pin"
                  class:unconnected={view.unconnected.has(`${c.id}.${pin.id}`)}
                />
              {/each}
              {#if state.selection?.kind === 'component' && state.selection.id === c.id}
                <rect
                  x={bounds.x - 4}
                  y={bounds.y - 4}
                  width={bounds.width + 8}
                  height={bounds.height + 8}
                  class="selection-box"
                />
              {/if}
            </g>
          {/if}
        {/each}

        {#each view.junctions as at (`${at.x},${at.y}`)}
          <circle cx={at.x} cy={at.y} r="3.5" class="junction" />
        {/each}

        {#each view.schematic.labels as label (label.id)}
          <g
            transform="translate({label.at.x} {label.at.y})"
            class="label"
            class:selected={state.selection?.kind === 'label' && state.selection.id === label.id}
          >
            {#if label.name === 'gnd'}
              <path d="M0 0V8M-9 8H9M-6 12H6M-3 16H3" class="ground" />
            {:else}
              <circle r="3" class="label-dot" />
              <text x="6" y="-6" class="name">{label.name}</text>
            {/if}
          </g>
        {/each}

        {#if state.tool.kind === 'place' && state.cursor}
          {@const ghostKind = coreKinds(state.tool.type)}
          {@const ghostPlugin = pluginByType.get(state.tool.type)}
          {#if ghostKind && ghostPlugin}
            <g
              class="ghost"
              transform={symbolTransform(
                { x: state.cursor.x, y: state.cursor.y, rotation: 0, mirrored: false },
                ghostKind.width,
                ghostKind.height,
              )}
            >
              {@html ghostPlugin.symbol.svg}
            </g>
          {/if}
        {/if}

        {#if state.wireStart && state.cursor}
          <polyline
            class="wire preview"
            fill="none"
            points="{state.wireStart.x},{state.wireStart.y} {state.cursor.x},{state.wireStart.y} {state.cursor
              .x},{state.cursor.y}"
          />
        {/if}
        {#if state.cursor && (state.tool.kind === 'wire' || state.tool.kind === 'label')}
          <circle cx={state.cursor.x} cy={state.cursor.y} r="4" class="cursor" />
        {/if}
      </svg>

      <section class="issues" aria-live="polite">
        <h2>{t('issues.title')}</h2>
        {#if view.issues.length === 0}
          <p>{t('issues.none')}</p>
        {:else}
          <ul>
            {#each view.issues as issue, index (index)}
              <li class={issue.severity}>{issueText(locale, issue)}</li>
            {/each}
          </ul>
        {/if}
      </section>
    </div>
  </div>

  <footer>
    <span>{t('footer.version', { version })}</span>
    <span>{t('footer.license')}</span>
  </footer>
</main>

<style>
  :global(:root) {
    color-scheme: light dark;
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    --paper: #ffffff;
    --ink: #1b1f24;
    --grid: #c4ccd6;
    --accent: #1f6feb;
    --error: #d1242f;
    --warning: #9a6700;
  }

  @media (prefers-color-scheme: dark) {
    :global(:root) {
      --paper: #12161b;
      --ink: #e6edf3;
      --grid: #39424e;
      --accent: #58a6ff;
      --error: #ff7b72;
      --warning: #e3b341;
    }
  }

  :global(body) {
    margin: 0;
  }

  main {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    min-height: 100vh;
    max-width: 90rem;
    margin: 0 auto;
    padding: 1rem;
  }

  header,
  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }

  h1 {
    margin: 0;
    font-size: 1.5rem;
  }

  h2 {
    margin: 0 0 0.5rem;
    font-size: 1rem;
  }

  label {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .status,
  .hint {
    margin: 0;
    font-size: 0.875rem;
    opacity: 0.8;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
  }

  .group {
    display: inline-flex;
    gap: 0.25rem;
  }

  .separator {
    width: 1px;
    align-self: stretch;
    background: var(--grid);
  }

  button {
    padding: 0.4rem 0.75rem;
    font: inherit;
    cursor: pointer;
  }

  button[aria-pressed='true'] {
    outline: 2px solid var(--accent);
  }

  .workspace {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    align-items: flex-start;
  }

  .palette {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 11rem;
  }

  .canvas-column {
    flex: 1;
    min-width: 18rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .canvas {
    width: 100%;
    height: auto;
    border: 1px solid var(--grid);
    touch-action: none;
    user-select: none;
    color: var(--ink);
  }

  .paper {
    fill: var(--paper);
  }

  .grid-dot {
    fill: var(--grid);
  }

  .wire {
    stroke: var(--ink);
    stroke-width: 2;
    stroke-linecap: round;
  }

  .wire.selected,
  .label.selected {
    stroke: var(--accent);
    color: var(--accent);
  }

  .wire.preview {
    stroke: var(--accent);
    stroke-dasharray: 4 3;
  }

  .component.selected {
    color: var(--accent);
  }

  .selection-box {
    fill: none;
    stroke: var(--accent);
    stroke-dasharray: 4 3;
  }

  .pin {
    fill: var(--paper);
    stroke: var(--ink);
  }

  .pin.unconnected {
    stroke: var(--error);
    fill: var(--error);
  }

  .junction,
  .label-dot {
    fill: var(--ink);
  }

  .ground {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
  }

  .name {
    fill: currentColor;
    font-size: 12px;
  }

  .ghost {
    opacity: 0.45;
    pointer-events: none;
  }

  .cursor {
    fill: none;
    stroke: var(--accent);
    pointer-events: none;
  }

  .issues ul {
    margin: 0;
    padding-left: 1.25rem;
  }

  .issues p {
    margin: 0;
  }

  .issues .error {
    color: var(--error);
  }

  .issues .warning {
    color: var(--warning);
  }

  footer {
    font-size: 0.875rem;
    opacity: 0.75;
  }
</style>
