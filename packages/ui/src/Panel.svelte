<script lang="ts">
  /**
   * The front panel: a box with a knob for each potentiometer, a switch for each switch, a
   * button for each pushbutton and a light for each LED, each with its name under it. The controls are placed by
   * `layoutPanel`; the values are the live parameters of the parts, changed through `onchange`.
   */
  import { controlKey, type PanelControl } from './panel';
  import { PLAIN, skinStyle, type PanelSkin } from './panelSkin';
  import { layoutPanel, snapPosition } from './panelLayout';
  import {
    KNOB_MAX_ANGLE,
    KNOB_MIN_ANGLE,
    arcPath,
    dragValue,
    keyValue,
    knobAngle,
    percent,
    polar,
  } from './knob';

  interface Props {
    controls: PanelControl[];
    onchange: (component: string, param: string, value: number | boolean) => void;
    labels: { title: string; on: string; off: string; press: string };
    /** Brightness 0 to 1 of each LED, by component. A missing one is dark. */
    levels?: Record<string, number>;
    /** True while the controls are being moved: dragging a control moves it instead of turning it. */
    editing?: boolean;
    /** A control was moved to a new centre (panel units, on the grid). */
    onmove?: (component: string, position: { x: number; y: number }) => void;
    /** Text for the handles of the controls in editing mode: `Move {name}`. */
    moveLabel?: (name: string) => string;
    /** How the panel is drawn (colors and details). */
    skin?: PanelSkin;
  }

  let {
    controls,
    onchange,
    labels,
    levels = {},
    editing = false,
    onmove,
    moveLabel = (name: string) => name,
    skin = PLAIN,
  }: Props = $props();

  const nameOf = (control: PanelControl): string => control.label ?? control.name ?? controlKey(control);

  let svg = $state<SVGSVGElement | null>(null);
  /** The control being moved, with the gap between the pointer and its centre. */
  let moving = $state<{ component: string; dx: number; dy: number } | null>(null);

  /** Where the pointer is, in panel units. */
  function panelPoint(event: PointerEvent): { x: number; y: number } | null {
    const matrix = svg?.getScreenCTM();
    if (svg === null || matrix === null || matrix === undefined) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const at = point.matrixTransform(matrix.inverse());
    return { x: at.x, y: at.y };
  }

  function moveDown(event: PointerEvent, component: string, centre: { x: number; y: number }) {
    const at = panelPoint(event);
    if (at === null) return;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    moving = { component, dx: centre.x - at.x, dy: centre.y - at.y };
  }

  function moveMove(event: PointerEvent, component: string) {
    if (moving === null || moving.component !== component) return;
    const at = panelPoint(event);
    if (at === null) return;
    const next = snapPosition(at.x + moving.dx, at.y + moving.dy);
    onmove?.(component, next);
  }

  function moveKey(event: KeyboardEvent, component: string, centre: { x: number; y: number }) {
    const step = event.shiftKey ? 32 : 8;
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const d = delta[event.key];
    if (d === undefined) return;
    event.preventDefault();
    onmove?.(component, snapPosition(centre.x + d[0], centre.y + d[1]));
  }

  /** The footswitch of a pedal is its `engaged` switch (the one of `core/footswitch`). */
  const isFootswitch = (control: PanelControl): boolean =>
    control.param === 'engaged' || control.param.endsWith('_engaged');

  const layout = $derived(layoutPanel(controls));
  const detailed = $derived(skin.detailed);
  /** The marks of the scale around a knob: from the minimum to the maximum. */
  const TICKS = Array.from({ length: 11 }, (_, i) => KNOB_MIN_ANGLE + (i * 270) / 10);

  /** The knob being dragged, with where the drag started. */
  let dragging = $state<{ component: string; startY: number; startValue: number } | null>(null);

  function knobDown(event: PointerEvent, control: PanelControl) {
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    dragging = {
      component: controlKey(control),
      startY: event.clientY,
      startValue: Number(control.value),
    };
  }

  function knobMove(event: PointerEvent, control: PanelControl) {
    if (dragging === null || dragging.component !== controlKey(control)) return;
    const dy = event.clientY - dragging.startY;
    onchange(control.component, control.param, dragValue(dragging.startValue, dy));
  }

  /** A rocker is pressed with the toe: dragging down raises the value. */
  function treadleMove(event: PointerEvent, control: PanelControl) {
    if (dragging === null || dragging.component !== controlKey(control)) return;
    const dy = event.clientY - dragging.startY;
    onchange(control.component, control.param, dragValue(dragging.startValue, -dy));
  }

  function knobKey(event: KeyboardEvent, control: PanelControl) {
    const next = keyValue(Number(control.value), event.key, event.shiftKey);
    if (next === null) return;
    event.preventDefault();
    onchange(control.component, control.param, next);
  }

  function toggleKey(event: KeyboardEvent, control: PanelControl) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onchange(control.component, control.param, control.value !== true);
  }

  function buttonKey(event: KeyboardEvent, control: PanelControl, pressed: boolean) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (event.repeat) return;
    onchange(control.component, control.param, pressed);
  }
</script>

<svg
  bind:this={svg}
  class="panel-box"
  class:editing
  class:detailed
  class:plate-black={skin.backplate === 'black-plastic'}
  class:plate-metal={skin.backplate === 'brushed-metal'}
  style={skinStyle(skin)}
  viewBox="0 0 {layout.width} {layout.height}"
  role="group"
  aria-label={labels.title}
>
  <defs>
    <radialGradient id="panel-metal" cx="35%" cy="30%" r="80%">
      <stop offset="0" class="metal-high" />
      <stop offset="1" class="metal-low" />
    </radialGradient>
    <linearGradient id="panel-brushed" x1="0" x2="1" y1="0" y2="0">
      <stop offset="0" stop-color="#d9dde1" />
      <stop offset="0.5" stop-color="#b3b9bf" />
      <stop offset="1" stop-color="#d9dde1" />
    </linearGradient>
  </defs>
  <rect x="1" y="1" width={layout.width - 2} height={layout.height - 2} rx="12" class="box" />
  {#if skin.backplate === 'black-plastic' || skin.backplate === 'brushed-metal'}
    <rect
      x="8"
      y="8"
      width={layout.width - 16}
      height={layout.height - 16}
      rx="8"
      class="plate"
      class:black={skin.backplate === 'black-plastic'}
      class:brushed={skin.backplate === 'brushed-metal'}
    />
  {/if}
  {#if detailed}
    {#each [[12, 12], [layout.width - 12, 12], [12, layout.height - 12], [layout.width - 12, layout.height - 12]] as [sx, sy], index (index)}
      <g transform="translate({sx} {sy}) rotate({index * 50 + 20})" class="screw">
        <circle r="5" class="screw-head" />
        <path d="M-3.5 0H3.5" class="screw-slot" />
      </g>
    {/each}
  {/if}
  {#each layout.items as item (controlKey(item.control))}
    {@const control = item.control}
    <g transform="translate({item.x} {item.y - 12})">
      {#if control.kind === 'knob' && control.display === 'treadle'}
        {@const value = Number(control.value)}
        <g
          class="control treadle"
          role="slider"
          tabindex="0"
          aria-label={nameOf(control)}
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={Math.round(value * 100)}
          aria-valuetext={percent(value)}
          onpointerdown={(event) => knobDown(event, control)}
          onpointermove={(event) => treadleMove(event, control)}
          onpointerup={() => (dragging = null)}
          onpointercancel={() => (dragging = null)}
          onkeydown={(event) => knobKey(event, control)}
        >
          <rect x="-44" y="-34" width="88" height="68" class="hit" />
          <rect x="-40" y="16" width="80" height="10" rx="3" class="t-base" />
          <g transform="rotate({(value - 1) * 18} -34 14)">
            <rect x="-38" y="2" width="76" height="12" rx="4" class="t-plank" />
            {#each [-14, -6, 2, 10, 18, 26] as gx (gx)}
              <line x1={gx} y1="5" x2={gx} y2="11" class="t-grip" />
            {/each}
          </g>
          <circle cx="-34" cy="14" r="4" class="t-hinge" />
        </g>
        <text y="44" class="name">{nameOf(control)}</text>
        <text y="58" class="value">{percent(value)}</text>
      {:else if control.kind === 'knob'}
        {@const value = Number(control.value)}
        {@const angle = knobAngle(value)}
        {@const tip = polar(0, 0, 24, angle)}
        {@const root = polar(0, 0, 9, angle)}
        <g
          class="control knob"
          class:plastic={skin.knobStyle === 'plastic'}
          role="slider"
          tabindex="0"
          aria-label={nameOf(control)}
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={Math.round(value * 100)}
          aria-valuetext={percent(value)}
          onpointerdown={(event) => knobDown(event, control)}
          onpointermove={(event) => knobMove(event, control)}
          onpointerup={() => (dragging = null)}
          onpointercancel={() => (dragging = null)}
          onkeydown={(event) => knobKey(event, control)}
        >
          <circle r="40" class="hit" />
          {#if detailed}
            {#each TICKS as tick (tick)}
              {@const a = polar(0, 0, 33, tick)}
              {@const b = polar(0, 0, 38, tick)}
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} class="tick" />
            {/each}
          {:else}
            <path d={arcPath(0, 0, 34, KNOB_MIN_ANGLE, KNOB_MAX_ANGLE)} class="track" />
            {#if value > 0}
              <path d={arcPath(0, 0, 34, KNOB_MIN_ANGLE, angle)} class="level" />
            {/if}
          {/if}
          {#if skin.knobStyle === 'chickenhead'}
            {@const left = polar(0, 0, 14, angle - 90)}
            {@const right = polar(0, 0, 14, angle + 90)}
            {@const wedge = polar(0, 0, 36, angle)}
            <circle r="19" class="body" />
            <polygon
              points="{left.x},{left.y} {wedge.x},{wedge.y} {right.x},{right.y}"
              class="wedge"
            />
          {:else}
            <circle r="27" class="body" />
            {#if detailed}
              <circle r="19" class="cap-top" />
            {/if}
            <line x1={root.x} y1={root.y} x2={tip.x} y2={tip.y} class="pointer" />
          {/if}
        </g>
        <text y="44" class="name">{nameOf(control)}</text>
        <text y="58" class="value">{percent(value)}</text>
      {:else if control.kind === 'switch'}
        {@const on = control.value === true}
        {@const foot = skin.footswitch !== undefined && isFootswitch(control)}
        <g
          class="control"
          role="switch"
          tabindex="0"
          aria-label={nameOf(control)}
          aria-checked={on}
          onclick={() => onchange(control.component, control.param, !on)}
          onkeydown={(event) => toggleKey(event, control)}
        >
          <rect x="-34" y="-30" width="68" height="60" class="hit" />
          {#if foot && skin.footswitch === 'stomp-large'}
            <circle r="30" class="stomp-ring" />
            <circle r={on ? 25 : 27} class="stomp-cap" />
            <circle r="14" class="stomp-center" class:lit={on} />
          {:else if foot}
            <circle r="17" class="push-ring" />
            <circle r={on ? 11 : 13} class="push-cap" />
            <circle r="3" class="push-dot" class:lit={on} />
          {:else if detailed}
            <polygon points="-15,-9 0,-18 15,-9 15,9 0,18 -15,9" class="nut" />
            <circle r="9" class="collar" />
            <line x1="0" y1="0" x2="0" y2={on ? -24 : 24} class="lever" />
            <circle cx="0" cy={on ? -24 : 24} r="5" class="lever-tip" />
          {:else}
            <rect x="-22" y="-11" width="44" height="22" rx="11" class="slot" class:on />
            <circle cx={on ? 11 : -11} cy="0" r="8" class="thumb" />
          {/if}
        </g>
        <text y="44" class="name">{nameOf(control)}</text>
        <text y="58" class="value">{on ? labels.on : labels.off}</text>
      {:else if control.kind === 'led'}
        {@const level = levels[control.component] ?? 0}
        <g role="img" aria-label="{nameOf(control)}: {level > 0.05 ? labels.on : labels.off}">
          <circle r="22" class="led-halo" style:opacity={level * 0.6} />
          {#if detailed}
            <circle r="16" class="bezel" />
          {/if}
          <circle r="12" class="led-lens" />
          <circle r="12" class="led-glow" style:opacity={level} />
        </g>
        <text y="44" class="name">{nameOf(control)}</text>
        <text y="58" class="value">{level > 0.05 ? labels.on : labels.off}</text>
      {:else}
        {@const pressed = control.value === true}
        <g
          class="control"
          role="button"
          tabindex="0"
          aria-label={nameOf(control)}
          aria-pressed={pressed}
          onpointerdown={() => onchange(control.component, control.param, true)}
          onpointerup={() => onchange(control.component, control.param, false)}
          onpointerleave={() => pressed && onchange(control.component, control.param, false)}
          onkeydown={(event) => buttonKey(event, control, true)}
          onkeyup={(event) => buttonKey(event, control, false)}
        >
          <circle r="30" class="hit" />
          {#if detailed}
            <circle r="26" class="nut" />
          {/if}
          <circle r="18" class="cap" class:pressed />
        </g>
        <text y="44" class="name">{nameOf(control)}</text>
        <text y="58" class="value">{labels.press}</text>
      {/if}
      {#if editing}
        <rect
          x="-46"
          y="-44"
          width="92"
          height="112"
          rx="8"
          class="mover"
          class:dragging={moving?.component === controlKey(control)}
          role="button"
          tabindex="0"
          aria-label={moveLabel(nameOf(control))}
          onpointerdown={(event) => moveDown(event, controlKey(control), item)}
          onpointermove={(event) => moveMove(event, controlKey(control))}
          onpointerup={() => (moving = null)}
          onpointercancel={() => (moving = null)}
          onkeydown={(event) => moveKey(event, controlKey(control), item)}
        />
      {/if}
    </g>
  {/each}
</svg>

<style>
  .panel-box {
    width: 100%;
    max-width: 22rem;
    height: auto;
    touch-action: none;
    user-select: none;
    color: var(--ink);
  }
  .box {
    fill: var(--p-box);
    stroke: var(--p-box-edge);
    stroke-width: 2;
  }
  .plate.black {
    fill: #0f1012;
    stroke: #000;
    stroke-width: 1.5;
  }
  .plate.brushed {
    fill: url(#panel-brushed);
    stroke: #7b838b;
    stroke-width: 1.5;
  }
  .plate-black .name,
  .plate-black .value {
    fill: #eef2f6;
  }
  .plate-metal .name,
  .plate-metal .value {
    fill: #1b1b1b;
  }
  .plate-black .tick {
    stroke: #cfd5db;
  }
  .plate-metal .tick {
    stroke: #2a2f34;
  }
  .plastic .pointer {
    stroke: #f2f5f8;
  }
  .wedge {
    fill: #1b1b1b;
    stroke: none;
  }
  .stomp-ring {
    fill: #0b0b0c;
    stroke: #3a3d42;
    stroke-width: 2;
  }
  .stomp-cap {
    fill: #17181a;
    stroke: #2b2e33;
    stroke-width: 1.5;
  }
  .stomp-center {
    fill: none;
    stroke: #2f3238;
    stroke-width: 2;
  }
  .push-ring {
    fill: var(--p-knob-high);
    stroke: var(--p-box-edge);
    stroke-width: 1.5;
  }
  .push-cap {
    fill: var(--p-knob);
    stroke: var(--p-box-edge);
    stroke-width: 1;
  }
  .push-dot {
    fill: var(--p-box-edge);
  }
  .stomp-center.lit {
    stroke: #7ee08a;
  }
  .push-dot.lit {
    fill: #7ee08a;
  }
  .metal-high {
    stop-color: var(--p-knob-high);
  }
  .metal-low {
    stop-color: var(--p-knob);
  }
  .screw-head {
    fill: var(--p-knob);
    stroke: var(--p-box-edge);
    stroke-width: 1;
  }
  .screw-slot {
    stroke: var(--p-box-edge);
    stroke-width: 1.5;
  }
  .tick {
    stroke: var(--p-pointer);
    stroke-width: 1.5;
    stroke-linecap: round;
  }
  .detailed .body {
    fill: url(#panel-metal);
    stroke: var(--p-box-edge);
  }
  .cap-top {
    fill: none;
    stroke: var(--p-box-edge);
    stroke-opacity: 0.35;
    stroke-width: 1.5;
  }
  .bezel {
    fill: none;
    stroke: var(--p-knob);
    stroke-width: 4;
  }
  .nut {
    fill: var(--p-knob);
    stroke: var(--p-box-edge);
    stroke-width: 1.5;
  }
  .collar {
    fill: url(#panel-metal);
    stroke: var(--p-box-edge);
    stroke-width: 1.5;
  }
  .lever {
    stroke: var(--p-knob-high);
    stroke-width: 7;
    stroke-linecap: round;
    transition: all 0.08s linear;
  }
  .lever-tip {
    fill: url(#panel-metal);
    stroke: var(--p-box-edge);
    stroke-width: 1.5;
  }
  .detailed .cap {
    fill: url(#panel-metal);
    stroke: var(--p-box-edge);
  }
  .detailed .cap.pressed {
    fill: var(--p-knob);
  }
  .mover {
    fill: transparent;
    stroke: var(--accent);
    stroke-width: 1.5;
    stroke-dasharray: 4 3;
    cursor: move;
    outline: none;
  }
  .mover:focus-visible,
  .mover.dragging {
    fill: color-mix(in srgb, var(--accent) 12%, transparent);
    stroke-width: 2.5;
  }
  .editing .control {
    pointer-events: none;
  }
  .control {
    cursor: pointer;
    outline: none;
  }
  .control:focus-visible .body,
  .control:focus-visible .slot,
  .control:focus-visible .collar,
  .control:focus-visible .cap {
    stroke: var(--accent);
    stroke-width: 3;
  }
  .knob {
    cursor: ns-resize;
  }
  .hit {
    fill: transparent;
  }
  .led-lens {
    fill: color-mix(in srgb, var(--led, #e5484d) 25%, var(--paper));
    stroke: var(--p-pointer);
    stroke-width: 1.5;
  }
  .led-glow {
    fill: var(--led, #e5484d);
    transition: opacity 0.15s linear;
  }
  .led-halo {
    fill: var(--led, #e5484d);
    filter: blur(4px);
    transition: opacity 0.15s linear;
  }
  .track {
    fill: none;
    stroke: var(--grid);
    stroke-width: 4;
    stroke-linecap: round;
  }
  .level {
    fill: none;
    stroke: var(--accent);
    stroke-width: 4;
    stroke-linecap: round;
  }
  .body {
    fill: var(--p-knob);
    stroke: var(--p-pointer);
    stroke-width: 1.5;
  }
  .t-base,
  .t-plank {
    fill: var(--p-knob);
    stroke: var(--p-pointer);
    stroke-width: 1.5;
  }
  .t-grip {
    stroke: var(--p-pointer);
    stroke-width: 1.5;
    stroke-linecap: round;
  }
  .t-hinge {
    fill: var(--p-knob-high);
    stroke: var(--p-pointer);
    stroke-width: 1.5;
  }
  .treadle {
    cursor: ns-resize;
  }
  .pointer {
    stroke: var(--p-pointer);
    stroke-width: 3.5;
    stroke-linecap: round;
  }
  .slot {
    fill: var(--p-slot);
    stroke: var(--p-pointer);
    stroke-width: 1.5;
  }
  .slot.on {
    fill: var(--accent);
  }
  .thumb {
    fill: var(--p-knob-high);
    stroke: var(--p-pointer);
    stroke-width: 1.5;
  }
  .cap {
    fill: var(--p-knob);
    stroke: var(--p-pointer);
    stroke-width: 1.5;
  }
  .cap.pressed {
    fill: var(--accent);
  }
  .name {
    fill: var(--p-text);
    font-size: 13px;
    font-weight: 600;
    text-anchor: middle;
  }
  .value {
    fill: var(--p-text);
    opacity: 0.7;
    font-size: 11px;
    text-anchor: middle;
  }
</style>
