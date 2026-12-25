<script lang="ts">
  /**
   * The strings of the virtual guitar, drawn across the page: click a string to pluck it, or drag
   * across several to strum them. The faster the pointer moves, the harder the pluck. The fret
   * chosen below (or with the keys) sets the note of every string; the strings shake when they are
   * plucked, with the pointer or with the keyboard.
   */
  import {
    FRET_KEYS,
    MAX_FRET,
    noteAt,
    pluckVelocity,
    stringAt,
    stringsCrossed,
  } from './stringPick';

  interface Props {
    /** Names of the strings, from the lowest. */
    names: readonly string[];
    enabled: boolean;
    onpluck: (string: number, velocity: number) => void;
    /** How many times each string has been plucked (from anywhere): a new count restarts its shaking. */
    plucks: readonly number[];
    /** The fret that is pressed (0 is the open string). */
    fret: number;
    onfret: (fret: number) => void;
    /** Text for the group of fret buttons. */
    fretLabel: string;
    /** Text for the group of strings, for screen readers. */
    label: string;
  }
  let { names, enabled, onpluck, plucks, fret, onfret, fretLabel, label }: Props = $props();

  const WIDTH = 350;
  const NUT = 34;
  const END = 312;
  const SPACING = 22;
  const HEIGHT = SPACING * (6 + 1);
  const ys = $derived(names.map((_, i) => SPACING * (i + 1)));

  /** Where fret `n` is along the string (the frets of a real neck: each one a semitone). */
  const fretX = (n: number) => NUT + ((END - NUT) / 0.5) * (1 - 2 ** (-n / 12));
  const fretsDrawn = Array.from({ length: MAX_FRET }, (_, i) => i + 1);
  const keyLabel = (i: number) => FRET_KEYS[i]?.toUpperCase() ?? '';
  let last: { y: number; time: number } | null = null;
  let svg = $state<SVGSVGElement | null>(null);

  function pluck(string: number, velocity: number) {
    if (!enabled) return;
    onpluck(string, velocity);
  }

  /** The vertical position of a pointer event in the units of the drawing. */
  function yOf(event: PointerEvent): number {
    const box = svg!.getBoundingClientRect();
    return ((event.clientY - box.top) / box.height) * HEIGHT;
  }

  function onDown(event: PointerEvent) {
    if (!enabled || svg === null) return;
    svg.setPointerCapture(event.pointerId);
    const y = yOf(event);
    last = { y, time: event.timeStamp };
    const string = stringAt(y, ys, SPACING / 2);
    if (string >= 0) pluck(string, 0.6);
  }

  function onMove(event: PointerEvent) {
    if (last === null || !enabled) return;
    const y = yOf(event);
    const crossed = stringsCrossed(last.y, y, ys);
    if (crossed.length > 0) {
      const box = svg!.getBoundingClientRect();
      const elapsed = Math.max(event.timeStamp - last.time, 1);
      // Units of the drawing per millisecond, in screen pixels, so that the feel does not depend on the size.
      const speed = (Math.abs(y - last.y) * (box.height / HEIGHT)) / elapsed;
      for (const string of crossed) pluck(string, pluckVelocity(speed));
    }
    last = { y, time: event.timeStamp };
  }

  function onUp() {
    last = null;
  }
</script>

<!-- The keys 1 to 6 and the Strum button are the keyboard way to play the strings. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<svg
  bind:this={svg}
  class="strings"
  class:disabled={!enabled}
  viewBox="0 0 {WIDTH} {HEIGHT}"
  role="group"
  aria-label={label}
  onpointerdown={onDown}
  onpointermove={onMove}
  onpointerup={onUp}
  onpointercancel={onUp}
>
  <rect class="neck" x="0" y="0" width={WIDTH} height={HEIGHT} rx="6" />
  <rect
    class="fret-on"
    x={fret === 0 ? NUT - 8 : fretX(fret - 1) + 1}
    y="4"
    width={fret === 0 ? 8 : fretX(fret) - fretX(fret - 1) - 2}
    height={HEIGHT - 8}
    rx="3"
  />
  <line class="nut" x1={NUT} y1="4" x2={NUT} y2={HEIGHT - 4} />
  {#each fretsDrawn as n (n)}
    <line class="fret" x1={fretX(n)} y1="4" x2={fretX(n)} y2={HEIGHT - 4} />
  {/each}
  {#each names as name, i (name)}
    {@const y = ys[i]!}
    {#key plucks[i] ?? 0}
      <g class="string" class:plucked={(plucks[i] ?? 0) > 0}>
        <line x1={NUT} y1={y} x2={END} y2={y} stroke-width={3 - (i * 2) / 5} />
        <text x={WIDTH - 22} y={y + 4} class="key">{i + 1}</text>
      </g>
    {/key}
    <text x="6" y={y + 4} class="name">{noteAt(name, fret) || name}</text>
  {/each}
</svg>
<div class="frets" role="group" aria-label={fretLabel}>
  {#each Array.from({ length: MAX_FRET + 1 }, (_, n) => n) as n (n)}
    <button
      type="button"
      class="fret-button"
      class:active={n === fret}
      aria-pressed={n === fret}
      onclick={() => onfret(n)}
    >
      <span>{n}</span>
      {#if n < FRET_KEYS.length}<kbd>{keyLabel(n)}</kbd>{/if}
    </button>
  {/each}
</div>

<style>
  .strings {
    width: min(100%, 24rem);
    height: auto;
    touch-action: none;
    cursor: pointer;
    user-select: none;
  }

  .strings.disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .neck {
    fill: var(--surface, transparent);
    stroke: var(--border, currentColor);
  }

  .string line {
    stroke: currentColor;
    stroke-linecap: round;
  }

  .plucked {
    animation: vibrate 0.7s ease-out;
  }

  .fret-on {
    fill: var(--accent, currentColor);
    opacity: 0.22;
    transition: x 0.12s ease-out;
  }

  .nut {
    stroke: currentColor;
    stroke-width: 3;
  }

  .fret {
    stroke: currentColor;
    stroke-width: 1;
    opacity: 0.35;
  }

  .key {
    font-size: 11px;
    fill: currentColor;
    opacity: 0.5;
  }

  .plucked .key {
    animation: flash 0.7s ease-out;
  }

  .frets {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem;
    margin-top: 0.4rem;
  }

  .fret-button {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 1.9rem;
    padding: 0.15rem 0.25rem;
    line-height: 1.1;
  }

  .fret-button kbd {
    font-size: 0.65rem;
    opacity: 0.6;
  }

  .fret-button.active {
    outline: 2px solid var(--accent, currentColor);
  }

  @keyframes flash {
    0% {
      opacity: 1;
      font-weight: 700;
    }
    100% {
      opacity: 0.5;
    }
  }

  .name {
    font-size: 11px;
    fill: currentColor;
    opacity: 0.7;
  }

  @keyframes vibrate {
    0% {
      transform: translateY(-3px);
    }
    15% {
      transform: translateY(3px);
    }
    30% {
      transform: translateY(-2px);
    }
    45% {
      transform: translateY(1.5px);
    }
    60% {
      transform: translateY(-1px);
    }
    80% {
      transform: translateY(0.5px);
    }
    100% {
      transform: translateY(0);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .plucked {
      animation: none;
    }
  }
</style>
