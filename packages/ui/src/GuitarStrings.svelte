<script lang="ts">
  /**
   * The strings of the virtual guitar, drawn across the page: click a string to pluck it, or drag
   * across several to strum them. The faster the pointer moves, the harder the pluck.
   */
  import { pluckVelocity, stringAt, stringsCrossed } from './stringPick';

  interface Props {
    /** Names of the strings, from the lowest. */
    names: readonly string[];
    enabled: boolean;
    onpluck: (string: number, velocity: number) => void;
    /** Text for the group of strings, for screen readers. */
    label: string;
  }
  let { names, enabled, onpluck, label }: Props = $props();

  const WIDTH = 320;
  const SPACING = 22;
  const HEIGHT = SPACING * (6 + 1);
  const ys = $derived(names.map((_, i) => SPACING * (i + 1)));

  // How many times each string has been plucked: a new count restarts its vibration.
  let plucks = $state<number[]>([]);
  let last: { y: number; time: number } | null = null;
  let svg = $state<SVGSVGElement | null>(null);

  function pluck(string: number, velocity: number) {
    if (!enabled) return;
    plucks[string] = (plucks[string] ?? 0) + 1;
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
  {#each names as name, i (name)}
    {@const y = ys[i]!}
    {#key plucks[i] ?? 0}
      <g class="string" class:plucked={(plucks[i] ?? 0) > 0}>
        <line x1="34" y1={y} x2={WIDTH - 8} y2={y} stroke-width={3 - (i * 2) / 5} />
      </g>
    {/key}
    <text x="6" y={y + 4} class="name">{name}</text>
  {/each}
</svg>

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
