<!--
  The logo: a sine wave that goes in (thin, yellow) and comes out clipped (thick, accent), the
  same colors as the traces of the oscilloscope. The colors of the wave are fixed; the plate
  uses the theme. `public/favicon.svg` is the same drawing with fixed colors.
-->
<script lang="ts">
  const { size = 32 }: { size?: number } = $props();

  function wave(shape: (t: number) => number): string {
    const steps = 48;
    let path = '';
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      path += `${i === 0 ? 'M' : 'L'}${(10 + 44 * t).toFixed(2)} ${(32 - shape(t)).toFixed(2)}`;
    }
    return path;
  }

  const input = wave((t) => 17 * Math.sin(2 * Math.PI * t));
  const output = wave((t) => Math.max(-9.5, Math.min(9.5, 27.2 * Math.sin(2 * Math.PI * t))));
</script>

<svg
  class="logo"
  viewBox="0 0 64 64"
  width={size}
  height={size}
  role="img"
  aria-label="Insoundbench"
>
  <rect width="64" height="64" rx="14" fill="#0d1117" />
  <path d="M10 32H54" stroke="#2f3a48" stroke-width="1.2" />
  <path
    d={input}
    fill="none"
    stroke="#f9c74f"
    stroke-opacity=".5"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
  <path
    d={output}
    fill="none"
    stroke="#4cc9f0"
    stroke-width="3.2"
    stroke-linecap="round"
    stroke-linejoin="round"
  />
</svg>

<style>
  .logo {
    flex: none;
    display: block;
  }
</style>
