<script lang="ts">
  import type { Snippet } from 'svelte';
  import { language, tr } from '../../../app/language';

  let { width, height, searchWidth, hidden = false, element = $bindable(), onclose, children }: {
    width: number;
    height: number;
    searchWidth: number;
    hidden?: boolean;
    element?: HTMLElement | undefined;
    onclose: () => void;
    children: Snippet<[number]>;
  } = $props();

  type Frame = { x: number; y: number; width: number; height: number };
  type Gesture = 'move' | 'resize';
  const inset = 12;
  const gap = 8;
  const searchBottom = inset + 46 + gap;
  const zoomMin = 50;
  const zoomMax = 200;
  const zoomStep = 25;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  let requested = $state<Frame>();
  let gesture = $state<{ type: Gesture; pointer: number; x: number; y: number; frame: Frame }>();
  let zoom = $state(100);

  const searchRight = $derived(inset + searchWidth + gap);
  const usableWidth = $derived(Math.max(0, width - 2 * inset));
  const usableHeight = $derived(Math.max(0, height - 2 * inset));
  const minWidth = $derived(Math.min(348, usableWidth));
  const minHeight = $derived(Math.min(232, usableHeight));
  const belowSearchHeight = $derived(Math.max(0, height - searchBottom - inset));
  const compact = $derived(width - searchRight - inset < minWidth);

  function constrain(next: Frame): Frame {
    const w = Math.round(clamp(next.width, minWidth, usableWidth));
    const h = Math.round(clamp(next.height, minHeight, usableHeight));
    const rightEdge = width - inset;
    const bottomEdge = height - inset;
    const x = Math.round(clamp(next.x, inset, rightEdge - w));
    const y = Math.round(clamp(next.y, inset, bottomEdge - h));
    if (x >= searchRight || y >= searchBottom) return { x, y, width: w, height: h };

    // The window can sit beside or below search. Keep its size when either
    // placement has room, and choose the one closest to the pointer.
    if (searchRight + w <= rightEdge && (h > belowSearchHeight || searchRight - x <= searchBottom - y)) {
      return { x: searchRight, y, width: w, height: h };
    }
    return { x, y: searchBottom, width: w, height: Math.min(h, belowSearchHeight) };
  }

  const frame = $derived.by(() => {
    const initialWidth = Math.min(610, usableWidth, compact ? usableWidth : width - searchRight - inset);
    const initialHeight = compact ? belowSearchHeight : Math.min(700, usableHeight * .83);
    const initialX = compact ? inset : Math.max(searchRight, width - inset - initialWidth - 24);
    return constrain(requested ?? { x: initialX, y: compact ? searchBottom : inset, width: initialWidth, height: initialHeight });
  });
  const paperWidth = $derived(Math.max(0, Math.min(744, frame.width - (frame.width < 420 ? 32 : 56))));

  function start(event: PointerEvent, type: Gesture) {
    if (event.button !== 0 || !event.isPrimary || gesture || !(event.currentTarget instanceof HTMLElement)) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture = { type, pointer: event.pointerId, x: event.clientX, y: event.clientY, frame: { ...frame } };
  }

  function track(event: PointerEvent) {
    if (!gesture || event.pointerId !== gesture.pointer) return;
    update(gesture.frame, gesture.type, event.clientX - gesture.x, event.clientY - gesture.y);
  }

  function finish(event: PointerEvent) {
    if (gesture?.pointer === event.pointerId) gesture = undefined;
  }

  function update(from: Frame, type: Gesture, dx: number, dy: number) {
    requested = constrain(type === 'move'
      ? { ...from, x: from.x + dx, y: from.y + dy }
      : { ...from, width: from.width + dx, height: from.height + dy });
  }

  function keyboard(event: KeyboardEvent, type: Gesture) {
    if (type === 'resize' && (event.key === 'Home' || event.key === 'End')) {
      event.preventDefault();
      event.stopPropagation();
      requested = event.key === 'Home'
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

  function changeZoom(next: number) {
    zoom = clamp(next, zoomMin, zoomMax);
  }
</script>

<section class="map-record-panel" class:dragging={gesture?.type === 'move'} class:resizing={gesture?.type === 'resize'}
  bind:this={element} hidden={hidden || frame.height <= 0} aria-label={tr('Facility record', $language)}
  style:inset-inline-start={`${frame.x}px`} style:inset-block-start={`${frame.y}px`}
  style:width={`${frame.width}px`} style:height={`${frame.height}px`}>
  <div class="viewer-toolbar">
    <button class="move-record" type="button" aria-label={tr('Move record window', $language)} title={tr('Move record window', $language)}
      aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" onkeydown={(event) => keyboard(event, 'move')}
      onpointerdown={(event) => start(event, 'move')} onpointermove={track} onpointerup={finish} onpointercancel={finish} onlostpointercapture={finish}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h.01m5.99 0h.01M9 12h.01m5.99 0h.01M9 18h.01m5.99 0h.01" /></svg>
    </button>
    <div class="record-zoom">
      <button type="button" aria-label={tr('Zoom out', $language)} title={tr('Zoom out', $language)} disabled={zoom <= zoomMin} onclick={() => changeZoom(zoom - zoomStep)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
      </button>
      <button class="zoom-value" type="button" aria-label={`${tr('Reset record zoom', $language)} (${zoom}%)`} title={tr('Reset record zoom', $language)} onclick={() => changeZoom(100)}>{zoom}%</button>
      <button type="button" aria-label={tr('Zoom in', $language)} title={tr('Zoom in', $language)} disabled={zoom >= zoomMax} onclick={() => changeZoom(zoom + zoomStep)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-7-7v14" /></svg>
      </button>
    </div>
    <button class="close-record" data-close-record type="button" onclick={onclose}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
      {tr('Close Record', $language)}
    </button>
  </div>
  <div class="viewer-content" style:--record-paper-width={`${paperWidth}px`}>
    {@render children(zoom)}
  </div>
  <button class="resize-record" type="button" aria-label={tr('Resize record window', $language)} title={tr('Resize record window', $language)}
    aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home End" onkeydown={(event) => keyboard(event, 'resize')}
    onpointerdown={(event) => start(event, 'resize')} onpointermove={track} onpointerup={finish} onpointercancel={finish} onlostpointercapture={finish}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m11 19 8-8m-2 8 2-2" /></svg>
  </button>
</section>

<style>
  .map-record-panel {
    position: absolute;
    z-index: 11;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--search-radius, .85rem);
    background: var(--panel);
    box-shadow: 0 12px 36px #0004, 0 2px 8px #0003;
    color: var(--ink);
  }
  .map-record-panel[hidden] { display: none; }
  .map-record-panel.dragging, .map-record-panel.resizing { user-select: none; }
  .viewer-toolbar {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: .25rem;
    min-block-size: 46px;
    padding: .2rem .35rem;
    border-block-end: 1px solid var(--line);
  }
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
  .move-record { min-inline-size: 44px; color: var(--ink-muted); cursor: grab; touch-action: none; }
  .dragging .move-record { cursor: grabbing; }
  .move-record svg { inline-size: 19px; block-size: 19px; stroke-width: 3; }
  .record-zoom { display: inline-flex; align-items: center; border: 1px solid var(--line); border-radius: .5rem; }
  .record-zoom button { min-block-size: 32px; }
  .zoom-value { min-inline-size: 3.15rem; font-variant-numeric: tabular-nums; }
  .close-record { flex: 0 1 auto; gap: .35rem; min-inline-size: 0; padding-inline: .5rem; line-height: 1.2; white-space: nowrap; }
  .close-record svg { flex: none; }
  .viewer-content { display: flex; flex: 1; flex-direction: column; min-block-size: 0; min-inline-size: 0; }
  .resize-record {
    position: absolute;
    inset: auto 0 0 auto;
    min-inline-size: 30px;
    min-block-size: 30px;
    padding: .15rem;
    background: var(--panel);
    color: var(--ink-muted);
    cursor: nwse-resize;
    touch-action: none;
  }
  @media (max-width: 360px) {
    .move-record { min-inline-size: 36px; }
    .zoom-value { min-inline-size: 2.7rem; }
    .close-record { padding-inline: .25rem; }
  }
  @media (pointer: coarse) {
    button, .record-zoom button { min-block-size: 40px; }
    .resize-record { min-inline-size: 40px; }
  }
</style>
