<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import type { MapDisplaySettings } from '../design-lab/contract';
  import { MAX_CLUSTER_START_COUNT } from '../design-lab/components/mapWorkspace';
  import { mapDiagnosticsRequested } from './mapDiagnostics';
  import OverlayCloseIcon from './OverlayCloseIcon.svelte';
  import { language, tr, LANGUAGE_OPTIONS, languageLoadState, selectLanguage, languageShareHref, type Language } from './language';
  let {
    current,
    mapHref,
    copyMapHref,
    privateTools = false,
    publicReleaseLabel = null,
    releaseDescription = null,
    releaseOptions = [],
    selectedReleaseId = null,
    onreleasechange,
    debugPanel,
    ondebugchange,
    onmenuopenchange,
    mapControlsReady = false,
    mapDisplaySettings = null,
    onmapdisplaychange,
    onresetmapsettings,
    onresetmaptips,
    mapTools,
  }: {
    current: "landing" | "map" | "database" | "api" | "methodology" | "about" | "faq" | "contribute";
    mapHref: string;
    copyMapHref?: string | undefined;
    databaseHref?: string;
    privateTools?: boolean;
    publicReleaseLabel?: string | null;
    releaseDescription?: string | null;
    releaseOptions?: readonly { id: string; label: string }[];
    selectedReleaseId?: string | null;
    onreleasechange?(releaseId: string): void;
    debugPanel?: Snippet<[() => void]> | undefined;
    ondebugchange?(enabled: boolean): void;
    onmenuopenchange?(open: boolean): void;
    mapControlsReady?: boolean;
    mapDisplaySettings?: MapDisplaySettings | null;
    onmapdisplaychange?(patch: Partial<MapDisplaySettings>): void;
    onresetmapsettings?(): void;
    onresetmaptips?: (() => void) | undefined;
    mapTools?: Snippet;
  } = $props();

  const logo = `${import.meta.env.BASE_URL}assets/icon.png`;
  let stackedNavigation = $state(false);
  function fitNavigation(node: HTMLDivElement) {
    const brand = node.querySelector<HTMLElement>('.wordmark')!;
    const navigation = node.querySelector<HTMLElement>('nav')!;
    const actions = node.querySelector<HTMLElement>('.masthead-actions')!;
    const narrow = matchMedia('(max-width: 38rem)');
    function measure() {
      if (narrow.matches) {
        stackedNavigation = true;
        return;
      }
      const { paddingLeft, paddingRight, columnGap } = getComputedStyle(node);
      const usableWidth = node.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      const neededWidth = navigation.offsetWidth + 2 * (Math.max(brand.offsetWidth, actions.offsetWidth) + parseFloat(columnGap));
      stackedNavigation = neededWidth > usableWidth;
    }
    const observer = new ResizeObserver(measure);
    for (const part of [node, brand, navigation, actions]) observer.observe(part);
    narrow.addEventListener('change', measure);
    measure();
    return { destroy() { observer.disconnect(); narrow.removeEventListener('change', measure); } };
  }
  const context = $derived(mapHref === '#/map' ? '' : `map=${encodeURIComponent(mapHref)}`);
  const aboutHref = $derived(`#/about${context ? `?${context}` : ''}`);
  const contributeHref = $derived(`#/community${context ? `?${context}` : ''}`);
  const menuHref = (path: string) => `#/${path}${context ? `?${context}` : ''}`;
  const mapSettingsAvailable = $derived(current === 'map' && Boolean(mapDisplaySettings || onreleasechange));
  let toolsOpen = $state(false);
  let debugOpen = $state(false);
  let debugSummary = $state<HTMLElement>();
  let copyStatus = $state('');
  let languageOpen = $state(false);
  let languageButton = $state<HTMLButtonElement>();
  let languageMenu = $state<HTMLElement>();
  const displayReleaseLabel = (label: string) => label.replaceAll('—', ':');
  const displayedReleaseLabel = $derived(publicReleaseLabel ? displayReleaseLabel(publicReleaseLabel) : 'No verified public release loaded');
  let actionArea = $state<HTMLDivElement>();
  let toolsButton = $state<HTMLButtonElement>();
  $effect(() => { ondebugchange?.(debugOpen); });
  $effect(() => { onmenuopenchange?.(toolsOpen || languageOpen); });
  $effect(() => {
    if (!debugPanel || !$mapDiagnosticsRequested) return;
    mapDiagnosticsRequested.set(false);
    toolsOpen = true;
    debugOpen = true;
    void tick().then(() => debugSummary?.focus());
  });
  function closeDebug() {
    debugOpen = false;
    debugSummary?.focus();
  }
  function closeTools(returnFocus = false) {
    toolsOpen = false;
    debugOpen = false;
    copyStatus = '';
    if (returnFocus) void tick().then(() => toolsButton?.focus());
  }
  function toggleTools(event: MouseEvent) {
    event.stopPropagation();
    languageOpen = false;
    if (toolsOpen) closeTools();
    else toolsOpen = true;
  }
  async function copyMapLink() {
    if (!copyMapHref) return;
    try {
      await navigator.clipboard.writeText(languageShareHref(copyMapHref, $language));
      if (toolsOpen) copyStatus = 'Copied';
    } catch {
      if (toolsOpen) copyStatus = 'Copy failed';
    }
  }
  function openDiagnostics() {
    mapDiagnosticsRequested.set(true);
    closeTools(true);
  }
  function closeLanguages(returnFocus = false) {
    languageOpen = false;
    if (returnFocus) void tick().then(() => languageButton?.focus());
  }
  function toggleLanguages(event: MouseEvent) {
    event.stopPropagation();
    closeTools();
    languageOpen = !languageOpen;
    if (languageOpen) void tick().then(() => languageMenu?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus());
  }
  async function chooseLanguage(value: Language) {
    if (await selectLanguage(value) && languageOpen) closeLanguages(true);
  }
</script>

<svelte:window
  onhashchange={() => { closeTools(); closeLanguages(); }}
  onkeydown={(event) => {
    if (event.key !== 'Escape') return;
    if (languageOpen) { event.preventDefault(); closeLanguages(true); }
    else if (toolsOpen) { event.preventDefault(); closeTools(true); }
  }}
  onclick={(event) => {
    const path = event.composedPath();
    if (!actionArea || !path.includes(actionArea)) closeTools();
    if ((!languageMenu || !path.includes(languageMenu)) && (!languageButton || !path.includes(languageButton))) closeLanguages();
  }}
/>
<div class="masthead" class:stacked-navigation={stackedNavigation} use:fitNavigation role="banner" style:z-index={toolsOpen || languageOpen ? 30 : undefined}>
  <a class="wordmark" href="#/" aria-label={tr('Until Every Cage is Empty home', $language)}>
    <img src={logo} alt="" />
    <span>Until Every Cage is Empty</span>
  </a>
  <nav aria-label={tr('Primary', $language)}>
    <a href={mapHref} aria-current={current === "map" ? "page" : undefined}>{tr('Map', $language)}</a>
    <a href={contributeHref} aria-current={current === "contribute" ? "page" : undefined}>{tr('Community', $language)}</a>
    <a href={aboutHref} aria-current={current === 'about' || current === 'methodology' ? 'page' : undefined}>{tr('About', $language)}</a>
    <span class="nav-separator" aria-hidden="true"></span>
    <a href={menuHref('database/downloads')} aria-current={current === 'api' ? 'page' : undefined}>{tr('Data', $language)}</a>
  </nav>
  <div class="masthead-actions" bind:this={actionArea}>
    <button bind:this={languageButton} type="button" class="header-action language-action" aria-label={tr('Language', $language)} aria-expanded={languageOpen} aria-controls="shared-language-menu" onclick={toggleLanguages}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 8 6 6M4 5h12M10 3v2M13 5c-1 6-5 10-9 12m11 4 4-10 4 10m-7-3h6" /></svg>
    </button>
    <button bind:this={toolsButton} type="button" class="header-action" aria-label={tr('Settings', $language)} title={tr('Settings', $language)} aria-expanded={toolsOpen} aria-controls="shared-tools-menu" onclick={toggleTools}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 3-.6 2.5-1.5.9-2.5-.7-2 3.5 1.8 1.8v2l-1.8 1.8 2 3.5 2.5-.7 1.5.9.6 2.5h4l.6-2.5 1.5-.9 2.5.7 2-3.5-1.8-1.8v-2l1.8-1.8-2-3.5-2.5.7-1.5-.9L14 3z"/><circle cx="12" cy="12" r="3"/></svg>
    </button>
    {#if languageOpen}<div bind:this={languageMenu} id="shared-language-menu" class="header-menu language-menu" role="dialog" tabindex="-1" aria-label={tr('Language', $language)} aria-busy={$languageLoadState.state === 'loading'}>
      <header><strong>{tr('Language', $language)}</strong><button type="button" aria-label={tr('Close', $language)} onclick={() => closeLanguages(true)}>×</button></header>
      <div class="language-options">{#each LANGUAGE_OPTIONS as option}<button type="button" lang={option.code} aria-pressed={$language === option.code} onclick={() => void chooseLanguage(option.code)}><span>{option.name}</span><span aria-hidden="true">{$language === option.code ? '✓' : ''}</span></button>{/each}</div>
      <p>{tr('Shared links keep your selected language. A link’s language takes priority over your saved choice and browser language.', $language)}</p>
      {#if $languageLoadState.state === 'loading'}<p role="status">{tr('Loading…', $language)}</p>{:else if $languageLoadState.state === 'failed'}<div class="language-error"><p role="alert">{tr('Language could not be loaded.', $language)}</p><button type="button" onclick={() => void chooseLanguage($languageLoadState.requested)}>{tr('Retry', $language)}</button></div>{/if}
    </div>{/if}
    {#if toolsOpen}<aside id="shared-tools-menu" class="header-menu tools-menu" class:map-settings={mapSettingsAvailable} aria-label={tr('Settings', $language)}>
      <header>
        <strong>{tr('Settings', $language)}</strong>
        <div class="settings-header-actions">
          {#if copyMapHref}
            <button class="copy-map" type="button" onclick={copyMapLink}>{tr('Copy link to this map view', $language)}</button>
          {/if}
          <button class="settings-close" type="button" aria-label={tr('Close settings', $language)} onclick={() => closeTools(true)}><OverlayCloseIcon /></button>
        </div>
      </header>
      {#if copyStatus}<small class="copy-status" role="status">{tr(copyStatus, $language)}</small>{/if}
      {@render mapTools?.()}
      {#if mapSettingsAvailable}
      {#if mapDisplaySettings && onmapdisplaychange}
      {@const startCount = mapDisplaySettings.clusterStartCount.toLocaleString($language)}
      <section class="map-display-tools" role="group" aria-label={tr('Map display', $language)}>
        <label for="map-clustering-choice">{tr('Clustering', $language)}</label>
        <select id="map-clustering-choice" disabled={!mapControlsReady} value={mapDisplaySettings.clusterMode} onchange={event => onmapdisplaychange?.({ clusterMode: event.currentTarget.value as MapDisplaySettings['clusterMode'] })}><option value="auto">{tr('Automatic', $language)}</option><option value="on">{tr('On', $language)}</option><option value="off">{tr('Off', $language)}</option></select>
        <label class="size-label" for="map-cluster-start"><span>{tr('Total matching facilities', $language)}</span><output for="map-cluster-start">{startCount}</output></label>
        <input id="map-cluster-start" type="range" aria-label={tr('Total matching facilities', $language)} aria-valuetext={startCount} disabled={!mapControlsReady || mapDisplaySettings.clusterMode !== 'auto'} min="1" max={MAX_CLUSTER_START_COUNT} step="1" value={mapDisplaySettings.clusterStartCount} oninput={event => onmapdisplaychange?.({ clusterStartCount: event.currentTarget.valueAsNumber })} />
        <label class="size-label" for="map-cluster-viewport"><span>{tr('Pins in current view', $language)}</span><output for="map-cluster-viewport">{mapDisplaySettings.clusterViewportCount === 0 ? tr('Off', $language) : mapDisplaySettings.clusterViewportCount.toLocaleString($language)}</output></label>
        <input id="map-cluster-viewport" type="range" aria-label={tr('Pins in current view', $language)} aria-describedby="map-cluster-viewport-help" disabled={!mapControlsReady || mapDisplaySettings.clusterMode !== 'auto'} min="0" max="3000" step="100" value={mapDisplaySettings.clusterViewportCount} oninput={event => onmapdisplaychange?.({ clusterViewportCount: event.currentTarget.valueAsNumber })} />
        <p id="map-cluster-viewport-help">{tr('Show individual pins at or below this count. 0 disables this rule.', $language)}</p>
        <label class="size-label" for="map-cluster-cutoff"><span>{tr('Expand clusters at zoom', $language)}</span><output for="map-cluster-cutoff">{mapDisplaySettings.clusterMaxZoom}</output></label>
        <input id="map-cluster-cutoff" type="range" aria-label={tr('Expand clusters at zoom', $language)} disabled={!mapControlsReady || mapDisplaySettings.clusterMode === 'off'} min="4" max="14" step="0.5" value={mapDisplaySettings.clusterMaxZoom} oninput={event => onmapdisplaychange?.({ clusterMaxZoom: event.currentTarget.valueAsNumber })} />
      </section>{/if}
      <section><label for="release-choice">{tr('Current release', $language)}</label><select id="release-choice" aria-label={tr('Current release', $language)} title={displayedReleaseLabel} value={selectedReleaseId ?? ''} disabled={!releaseOptions.length || !onreleasechange} onchange={event => onreleasechange?.(event.currentTarget.value)}>{#if selectedReleaseId && !releaseOptions.some(release => release.id === selectedReleaseId)}<option value={selectedReleaseId} disabled>{tr('Selected release unavailable', $language)}</option>{/if}{#if releaseOptions.length}{#each releaseOptions as release}<option value={release.id}>{displayReleaseLabel(release.label)}</option>{/each}{:else}<option value="">{tr(displayedReleaseLabel, $language)}</option>{/if}</select></section>
      {/if}
      {#if onresetmapsettings}
        <section class="map-settings-actions reset-settings">
          <button type="button" disabled={!mapControlsReady} onclick={onresetmapsettings}>{tr('Reset settings', $language)}</button>
        </section>
      {/if}
      {#if debugPanel}
        <details class="debug-tools" bind:open={debugOpen}>
          <summary bind:this={debugSummary}>{tr('Debug menu', $language)}</summary>
          {#if debugOpen}
            {#if onresetmaptips}
              <section class="map-settings-actions">
                <button type="button" onclick={() => { onresetmaptips?.(); closeTools(true); }}>{tr('Reset map tips', $language)}</button>
              </section>
            {/if}
            {@render debugPanel(closeDebug)}
          {/if}
        </details>
      {:else if !mapSettingsAvailable}
        <section class="map-settings-actions">
          <a href={mapHref}>{tr('Open the map', $language)}</a>
          <a href={mapHref} onclick={openDiagnostics}>{tr('Debug menu', $language)}</a>
        </section>
      {/if}
    </aside>{/if}
  </div>
</div>

<style>
  .masthead {
    position: relative;
    z-index: 20;
    display: grid;
    grid-template-columns: minmax(0, 1fr) max-content minmax(0, 1fr);
    align-items: center;
    flex: none;
    gap: 1.375rem;
    min-height: 3rem;
    padding: .125rem 1.5rem;
    border-bottom: 1px solid var(--ui-line);
    background: var(--ui-surface);
    color: var(--ui-ink);
  }
  .wordmark {
    display: flex;
    align-items: center;
    gap: .5625rem;
    min-width: 0;
    width: max-content;
    color: inherit;
    font-family: var(--ui-font);
    font-size: 1.125rem;
    font-weight: 500;
    line-height: 1.1;
    letter-spacing: -.025em;
    text-decoration: none;
    white-space: nowrap;
  }
  .wordmark img { width: 1.625rem; height: 1.625rem; flex: none; object-fit: contain; }
  nav { display: flex; align-items:center; justify-content:center; justify-self:center; gap: 1.25rem; font: 1rem/1.4 var(--ui-font); }
  nav a { display:flex; align-items:center; justify-content:center; min-width:2.75rem; min-height:2.75rem; color:var(--ui-muted); text-decoration:none; white-space:nowrap; }
  nav a:hover { color:var(--ui-ink); }
  nav .nav-separator { width:1px; height:.75rem; margin:0 -.5rem; background:var(--ui-line); }
  nav a[aria-current] { color:var(--ui-ink); font-weight:500; text-decoration:underline; text-decoration-thickness:1px; text-underline-offset:.35rem; }
  .masthead-actions { position:relative; justify-self:end; display:flex; align-items:center; gap:.125rem; width:max-content; }
  .header-action { display:grid; place-items:center; width:2.75rem; min-height:2.75rem; padding:.5rem; border:0; border-radius:.5rem; background:transparent; color:inherit; cursor:pointer; }
  .header-action:hover, .header-action[aria-expanded="true"] { background:var(--ui-hover); }
  .language-menu { width:min(15rem,calc(100vw - 1.5rem)); }
  .language-options { display:grid; padding:.35rem; }
  .language-options button { min-height:2.75rem; display:flex; align-items:center; justify-content:space-between; gap:.75rem; width:100%; padding:.6rem .75rem; border:1px solid transparent; border-radius:0; color:inherit; background:transparent; font:400 .875rem/1.4 var(--ui-font); text-align:left; cursor:pointer; }
  .language-options button:hover { background:var(--ui-hover); }
  .language-options button[aria-pressed=true] { background:var(--ui-selected); border-color:var(--ui-line); }
  .language-menu>p,.language-error { margin:0; padding:.6rem 1rem; font-size:.8rem; }
  .language-error p { margin:0 0 .4rem; }
  .language-error button { min-height:2.75rem; padding:.5rem .75rem; background:transparent; color:inherit; border:1px solid var(--ui-line); font:inherit; cursor:pointer; }
  .header-action svg { width:1.0625rem; height:1.0625rem; fill:none; stroke:currentColor; stroke-width:1.5; stroke-linecap:round; stroke-linejoin:round; }
  .header-menu { position:absolute; z-index:30; top:calc(100% + .5rem); right:0; width:min(19rem, calc(100vw - 1.5rem)); max-height:calc(100dvh - 5.5rem); overflow:auto; overscroll-behavior:contain; border:1px solid var(--ui-line); background:var(--ui-raised); color:var(--ui-ink); box-shadow:0 .5rem 1.25rem #0002; }
  .header-menu header { display:flex; align-items:center; justify-content:space-between; min-height:3rem; padding:.25rem .75rem .25rem 1rem; border-bottom:1px solid var(--ui-line); }
  .header-menu header strong { font-size:.875rem; font-weight:600; }
  .header-menu header button { display:grid; place-items:center; min-width:2.75rem; min-height:2.75rem; padding:0; border:0; border-radius:0; background:transparent; color:inherit; cursor:pointer; font:400 1.35rem/1 var(--ui-font); }
  .header-menu header button:hover { background:var(--ui-hover); }
  .header-menu section { display:grid; gap:.5rem; padding:1rem; border-bottom:1px solid var(--ui-line); }
  .header-menu section:last-child { border-bottom:0; }
  .debug-tools > summary { padding: .6rem .8rem; min-height: 44px; cursor: pointer; font-size: .8125rem; }
  .tools-menu { border-radius: var(--map-overlay-radius); }
  .tools-menu.map-settings { width: min(28.5rem, calc(100vw - 2rem)); }
  .tools-menu > header { position: sticky; top: 0; z-index: 1; min-height: 44px; padding: 0 .35rem 0 .8rem; background: var(--ui-raised); }
  .settings-header-actions { display: flex; align-items: center; gap: .2rem; }
  .settings-header-actions .settings-close { border-radius: 50%; }
  .settings-header-actions .copy-map { padding-inline: .35rem; font: .75rem/1.3 var(--ui-font); text-decoration: underline; text-underline-offset: .2em; }
  .tools-menu .copy-status { display: block; padding: .25rem .8rem 0; }
  .tools-menu > section { padding: .6rem .8rem; gap: .3rem; }
  .map-settings-actions { border-top: 1px solid var(--ui-line); }
  .reset-settings { border-top: 0; }
  .map-settings-actions :is(button, a) {
    display: flex;
    align-items: center;
    min-height: 44px;
    padding: .5rem .75rem;
    border: 1px solid var(--ui-line);
    border-radius: .45rem;
    background: var(--ui-surface);
    color: inherit;
    font: .8125rem/1.4 var(--ui-font);
    text-align: start;
    text-decoration: none;
    cursor: pointer;
  }
  .map-settings-actions :is(button, a):hover { background: var(--ui-hover); }
  .tools-menu :global(.map-tool-settings) { display: grid; gap: .3rem; padding: .6rem .8rem; border-bottom: 1px solid var(--ui-line); }
  .tools-menu :global(.map-tool-settings label) { display: grid; gap: .35rem; font-size: .8125rem; }
  .header-menu label { margin:0; font-size:.75rem; line-height:1.4; font-weight:500; }
  .header-menu small { margin:0; color:var(--ui-muted); font-size:.6875rem; line-height:1.5; }
  .tools-menu select, .tools-menu :global(.map-tool-settings select) { width:100%; max-width:100%; min-height:44px; padding:.5rem .625rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; border:1px solid var(--ui-line); border-radius:.45rem; background:var(--ui-surface); color:var(--ui-ink); font:.8125rem/1.4 var(--ui-font); }
  .map-display-tools .size-label, .tools-menu :global(.map-tool-settings .size-label) { display:flex; justify-content:space-between; align-items:center; gap:1rem; }
  .size-label output, .tools-menu :global(.map-tool-settings output) { font-variant-numeric:tabular-nums; color:var(--ui-muted); }
  .map-display-tools input[type=range], .tools-menu :global(.map-tool-settings input[type=range]) { width:100%; min-width:0; min-height:44px; margin:0; accent-color:var(--ui-ink); cursor:pointer; }
  .tools-menu :is(button,select,input):disabled { opacity:.58; cursor:default; }
  @media (pointer: fine) and (min-width: 39rem) {
    .tools-menu select, .tools-menu :global(.map-tool-settings select), .map-display-tools input[type=range], .tools-menu :global(.map-tool-settings input[type=range]) { min-height:36px; }
  }
  a:focus-visible, button:focus-visible, select:focus-visible, input:focus-visible { outline:2px solid var(--focus); outline-offset:2px; }
  .stacked-navigation { grid-template-columns:minmax(0,1fr) auto; row-gap:0; padding-block:0; }
  .stacked-navigation .wordmark { max-width:100%; white-space:normal; }
  .stacked-navigation nav { grid-column:1 / -1; grid-row:2; }
  .stacked-navigation nav a { min-height:2.75rem; }
  .stacked-navigation .masthead-actions { grid-column:2; grid-row:1; }
  .stacked-navigation .header-menu { max-height:calc(100dvh - 4.75rem); }
  @media (max-width: 38rem) {
    .masthead { padding-inline:1rem; }
    nav { gap:clamp(.5rem, 4vw, 1.25rem); }
    .wordmark { font-size:1.125rem; max-width:100%; }
    .tools-menu select, .tools-menu :global(.map-tool-settings select) { font-size:1rem; }
  }
  @media (max-width: 25rem) {
    .masthead { gap:0 .5rem; padding-inline:.75rem; }
    .wordmark { font-size:clamp(.875rem, 3.9vw, 1.125rem); white-space:normal; }
    .masthead-actions { gap:.25rem; }
    nav { gap:.375rem; }
    nav .nav-separator { margin:0; }
  }
  @media (max-width: 22rem) {
    .masthead { column-gap:.25rem; }
    .wordmark { font-size:.875rem; gap:.375rem; }
    .wordmark img { width:1.375rem; height:1.375rem; }
    .masthead-actions { gap:0; }
    nav { width:100%; flex-wrap:wrap; gap:0 .375rem; }
    nav .nav-separator { display:none; }
  }
</style>
