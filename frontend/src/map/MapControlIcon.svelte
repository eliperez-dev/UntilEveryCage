<script lang="ts">
  let { kind }: { kind: 'filters' | 'legend' } = $props();
</script>

<svg viewBox="0 0 24 24" aria-hidden="true">
  {#if kind === 'legend'}
    <path d="M9 6h11M9 12h11M9 18h11" />
    <circle cx="4.5" cy="6" r="1.15" />
    <circle cx="4.5" cy="12" r="1.15" />
    <circle cx="4.5" cy="18" r="1.15" />
  {:else}
    <path d="M4 7h7m5 0h4M4 17h3m5 0h8M11 4v6M7 14v6" />
  {/if}
</svg>

<style>
  svg { inline-size: var(--map-control-icon-size, 1rem); block-size: var(--map-control-icon-size, 1rem);
    flex: none; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; }
  circle { fill: currentColor; stroke: none; }
</style>
