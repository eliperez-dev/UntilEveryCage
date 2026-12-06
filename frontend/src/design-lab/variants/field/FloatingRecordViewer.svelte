<script module lang="ts">
  export type ViewerFrame = { x: number; y: number; width: number; height: number };
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import { language, tr } from '../../../app/language';

  let { width, height, searchWidth, hidden = false, preferredFrame = $bindable(), element = $bindable(), onclose, children }: {
    width: number;
    height: number;
    searchWidth: number;
    hidden?: boolean;
    preferredFrame?: ViewerFrame | undefined;
    element?: HTMLElement | undefined;
    onclose: () => void;
    children: Snippet<[Snippet, Snippet]>;
  } = $props();

  const resizeEdges = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
  type Gesture = 'move' | typeof resizeEdges[number];
  const inset = 12;
  const gap = 8;
  const searchBottom = inset + 46 + gap;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  let gesture = $state<{ type: Gesture; pointer: number; x: number; y: number; frame: ViewerFrame }>();

  const searchRight = $derived(inset + searchWidth + gap);
  const usableWidth = $derived(Math.max(0, width - 2 * inset));
  const usableHeight = $derived(Math.max(0, height - 2 * inset));
  const minWidth = $derived(Math.min(348, usableWidth * .95));
  const minHeight = $derived(Math.min(232, usableHeight));
  const belowSearchHeight = $derived(Math.max(0, height - searchBottom - inset));
  const compact = $derived(width - searchRight - inset < minWidth);

  function constrain(next: ViewerFrame): ViewerFrame {
    const w = Math.round(clamp(next.width, minWidth, usableWidth));
    const h = Math.round(clamp(next.height, minHeight, usableHeight));
    const rightEdge = width - inset;
    const bottomEdge = height - inset;
    const x = Math.round(clamp(next.x, inset, rightEdge - w));
    const y = Math.round(clamp(next.y, inset, bottomEdge - h));
    if (x >= searchRight || y >= searchBottom) return { x, y, width: w, height: h };

    // The window can sit beside or below search. Keep its size when either
    // placement has room, and choose the one closest to the pointer.
    if (searchRight + w <= rightEdge && searchRight - x <= searchBottom - y) {
      return { x: searchRight, y, width: w, height: h };
    }
    return { x, y: searchBottom, width: w, height: Math.min(h, belowSearchHeight) };
  }

  const frame = $derived.by(() => {
    const initialWidth = Math.min(610, usableWidth, compact ? usableWidth : width - searchRight - inset) * .95;
    const initialHeight = compact ? belowSearchHeight : usableHeight;
    const initialX = compact ? (width - initialWidth) / 2 : Math.max(searchRight, width - inset - initialWidth - 24);
    return constrain(preferredFrame ?? { x: initialX, y: compact ? searchBottom : inset, width: initialWidth, height: initialHeight });
  });

  function start(event: PointerEvent, type: Gesture) {
    if (event.button !== 0 || !event.isPrimary || gesture || !(event.currentTarget instanceof HTMLElement)) return;
    event.preventDefault();
    if (event.currentTarget instanceof HTMLButtonElement && (type === 'move' || type === 'se')) {
      event.currentTarget.focus({ preventScroll: true });
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture = { type, pointer: event.pointerId, x: event.clientX, y: event.clientY, frame: { ...frame } };
  }

  function startSurfaceDrag(event: PointerEvent) {
    if (!(event.target instanceof Element) || event.target.closest(
      'button, a, input, select, textarea, label, summary, [role="button"], [role="tab"], [contenteditable="true"]',
    )) return;
    start(event, 'move');
  }

  function track(event: PointerEvent) {
    if (!gesture || event.pointerId !== gesture.pointer) return;
    update(gesture.frame, gesture.type, event.clientX - gesture.x, event.clientY - gesture.y);
  }

  function finish(event: PointerEvent) {
    if (gesture?.pointer === event.pointerId) gesture = undefined;
  }

  function update(from: ViewerFrame, type: Gesture, dx: number, dy: number) {
    if (type === 'move') {
      preferredFrame = constrain({ ...from, x: from.x + dx, y: from.y + dy });
      return;
    }
    // Keep the opposite edge fixed. West and north also stop at the search field.
    const right = from.x + from.width;
    const bottom = from.y + from.height;
    const topLimit = from.x < searchRight ? searchBottom : inset;
    const y = type.includes('n') ? clamp(from.y + dy, topLimit, bottom - Math.min(minHeight, bottom - topLimit)) : from.y;
    const leftLimit = y < searchBottom ? searchRight : inset;
    const x = type.includes('w') ? clamp(from.x + dx, leftLimit, right - minWidth) : from.x;
    preferredFrame = {
      x, y,
      width: type.includes('e') ? clamp(from.width + dx, minWidth, width - inset - x) : right - x,
      height: type.includes('s') ? clamp(from.height + dy, Math.min(minHeight, height - inset - y), height - inset - y) : bottom - y,
    };
  }

  function keyboard(event: KeyboardEvent, type: Gesture) {
    if (type === 'se' && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      event.stopPropagation();
      preferredFrame = event.key === 'Home'
        ? constrain({ ...frame, width: minWidth, height: minHeight })
        : constrain({ x: inset, y: searchBottom, width: usableWidth, height: belowSearchHeight });
      return;
    }
    const step = event.shiftKey ? 64 : 16;
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
    if (!dx && !dy) return;
    event.preventDefault();
    event.stopPropagation();
    update(frame, type, dx, dy);
  }

</script>

{#snippet moveControl()}
  <button class="move-record" class:grabbing={gesture?.type === 'move'} type="button" aria-label={tr('Move record window', $language)} title={tr('Move record window', $language)}
    aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" onkeydown={(event) => keyboard(event, 'move')}
    onpointerdown={(event) => start(event, 'move')}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h.01m5.99 0h.01M9 12h.01m5.99 0h.01M9 18h.01m5.99 0h.01" /></svg>
  </button>
{/snippet}

{#snippet closeControl()}
  <button class="close-record" data-close-record type="button" aria-label={tr('Close Record', $language)} title={tr('Close Record', $language)} onclick={onclose}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
    <span>{tr('Close Record', $language)}</span>
  </button>
{/snippet}

<section class="map-record-panel" class:dragging={gesture?.type === 'move'} class:resizing={gesture && gesture.type !== 'move'}
  bind:this={element} hidden={hidden || frame.height <= 0} aria-label={tr('Facility record', $language)}
  onpointerdown={startSurfaceDrag} onpointermove={track} onpointerup={finish}
  onpointercancel={finish} onlostpointercapture={finish}
  style:inset-inline-start={`${frame.x}px`} style:inset-block-start={`${frame.y}px`}
  style:width={`${frame.width}px`} style:height={`${frame.height}px`}>
  <div class="viewer-content">
    {@render children(moveControl, closeControl)}
  </div>
  {#each resizeEdges as edge}
    <button class="resize-edge" data-resize-edge={edge} type="button"
      tabindex={edge === 'se' ? 0 : -1} aria-hidden={edge !== 'se' || undefined}
      aria-label={edge === 'se' ? tr('Resize record window', $language) : undefined}
      aria-keyshortcuts={edge === 'se' ? 'ArrowUp ArrowDown ArrowLeft ArrowRight Home End' : undefined}
      onkeydown={(event) => keyboard(event, edge)}
      onpointerdown={(event) => start(event, edge)}>
      {#if edge === 'se'}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m11 19 8-8m-2 8 2-2" /></svg>{/if}
    </button>
  {/each}
</section>

<style>
  .map-record-panel {
    position: absolute;
    z-index: 11;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 3px;
    border: 1px solid var(--line);
    border-radius: var(--search-radius, .85rem);
    background: var(--panel);
    box-shadow: 0 12px 36px #0004, 0 2px 8px #0003;
    color: var(--ink);
    cursor: grab;
  }
  .map-record-panel[hidden] { display: none; }
  .map-record-panel.dragging, .map-record-panel.resizing { user-select: none; }
  .map-record-panel.dragging { cursor: grabbing; }
  button {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    min-inline-size: 34px;
    min-block-size: 36px;
    padding: 0 .35rem;
    border: 0;
    border-radius: .4rem;
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: .8125rem;
    cursor: pointer;
  }
  button:hover:not(:disabled) { background: var(--panel-hover); }
  button:disabled { opacity: .4; cursor: default; }
  button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
  svg { inline-size: 16px; block-size: 16px; fill: none; stroke: currentColor; stroke-width: 1.75; stroke-linecap: round; }
  .move-record { min-inline-size: 32px; color: var(--ink-muted); cursor: grab; touch-action: none; }
  .move-record.grabbing { cursor: grabbing; }
  .move-record svg { inline-size: 19px; block-size: 19px; stroke-width: 3; }
  .close-record {
    flex: 0 1 auto;
    gap: .3rem;
    min-inline-size: 0;
    min-block-size: 1.875rem;
    padding: .2rem .45rem;
    border: 1px solid var(--line);
    border-radius: .35rem;
    background: var(--panel);
    font: 550 .6875rem/1.2 ui-monospace, "Cascadia Mono", Consolas, monospace;
    letter-spacing: .01em;
  }
  .close-record svg { flex: none; }
  .viewer-content { display: flex; flex: 1; flex-direction: column; min-block-size: 0; min-inline-size: 0; }
  .viewer-content :global(.record-navigation) { touch-action: none; }
  .viewer-content :global(.map-record-scroll) { touch-action: pan-y; }
  .resize-edge {
    position: absolute;
    z-index: 3;
    min-inline-size: 0;
    min-block-size: 0;
    padding: 0;
    border-radius: 0;
    touch-action: none;
  }
  .resize-edge[data-resize-edge="n"], .resize-edge[data-resize-edge="s"] { inset-inline: 14px; height: 7px; cursor: ns-resize; }
  .resize-edge[data-resize-edge="n"] { top: 0; }
  .resize-edge[data-resize-edge="s"] { bottom: 0; }
  .resize-edge[data-resize-edge="w"], .resize-edge[data-resize-edge="e"] { inset-block: 14px; width: 7px; cursor: ew-resize; }
  .resize-edge[data-resize-edge="w"] { left: 0; }
  .resize-edge[data-resize-edge="e"] { right: 0; }
  .resize-edge:is([data-resize-edge="nw"], [data-resize-edge="ne"], [data-resize-edge="sw"], [data-resize-edge="se"]) { width: 14px; height: 14px; }
  .resize-edge[data-resize-edge="nw"] { top: 0; left: 0; cursor: nwse-resize; }
  .resize-edge[data-resize-edge="ne"] { top: 0; right: 0; cursor: nesw-resize; }
  .resize-edge[data-resize-edge="sw"] { bottom: 0; left: 0; cursor: nesw-resize; }
  .resize-edge[data-resize-edge="se"] { bottom: 0; right: 0; cursor: nwse-resize; color: var(--ink-muted); background: var(--panel); }
  .resize-edge svg { width: 12px; height: 12px; }
  @container (max-width: 35rem) {
    .move-record { min-inline-size: 1.75rem; padding-inline: 0; }
    .close-record { padding-inline: .35rem; }
  }
  @media (pointer: coarse) {
    button:not(.resize-edge) { min-block-size: 40px; }
    .resize-edge[data-resize-edge="se"] { width: 22px; height: 22px; }
  }
</style>
