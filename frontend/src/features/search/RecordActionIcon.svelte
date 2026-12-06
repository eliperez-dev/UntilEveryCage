<script lang="ts">
  let { kind }: { kind: 'pin' | 'preview' | 'details' } = $props();
</script>

<svg viewBox="0 0 24 24" aria-hidden="true">
  {#if kind === 'pin'}
    <path d="M18 10c0 4.5-6 9-6 9s-6-4.5-6-9a6 6 0 1 1 12 0Z" />
    <circle cx="12" cy="10" r="2" />
  {:else if kind === 'preview'}
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="m15.5 15.5 5 5" />
  {:else}
    <path d="m9 5 7 7-7 7" />
  {/if}
</svg>

<style>
  svg {
    inline-size: var(--record-action-icon-size, 1rem);
    block-size: var(--record-action-icon-size, 1rem);
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
