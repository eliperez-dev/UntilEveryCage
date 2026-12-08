<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { communityCapabilities, type Receipt } from '../api/CommunityRepository';
  import { PublicReleaseRepository } from '../api/PublicReleaseRepository';
  import { language, tr } from './language';
  import { serializeRoute, type ContributionType } from './routeState';
  import ContributionReceipt from './contributions/ContributionReceipt.svelte';
  import { createIntakeDrafts, emptyIntakeDraft, intakeTitles } from './contributions/contributionForm';
  import { SECURE_INBOX_LOCAL } from '../features/contributions/secureInboxMode';
  let { formKind = 'facility', targetRecordId = '', returnMapHref = '#/map', draftMemory }: {
    formKind?: ContributionType; targetRecordId?: string; returnMapHref?: string;
    draftMemory: Map<string, ReturnType<typeof createIntakeDrafts>>;
  } = $props();
  let Form = $state<typeof import('./contributions/ContributionForm.svelte').default | null>(null);
  let SecureFlow = $state<typeof import('./contributions/secure/SecureContributionFlow.svelte').default | null>(null);
  let loadError = $state(''), receipt = $state<Receipt | null>(null), submitting = $state(false);
  let heading = $state<HTMLHeadingElement>();
  function draftsForTarget(target: string) {
    const existing = draftMemory.get(target);
    if (existing) return existing;
    const draftSet = $state(createIntakeDrafts());
    draftMemory.set(target, draftSet);
    return draftSet;
  }
  const drafts = $derived(draftsForTarget(targetRecordId));
  const fixtureEnabled = import.meta.env.VITE_COMMUNITY_ENABLED === 'true' || import.meta.env.VITE_COMMUNITY_PILOT === 'true';
  let capability = $state<'loading' | 'enabled' | 'disabled'>(fixtureEnabled ? 'enabled' : 'loading');
  let emailUpdatesEnabled = $state(false);
  let threadUpdatesEnabled = $state(false);
  let communityReleasePublished = $state(false);
  const contributing = $derived(formKind === 'facility' || formKind === 'evidence' || formKind === 'general');
  const subtypes = $derived(contributing ? [...(!SECURE_INBOX_LOCAL?[{kind:'general',label:'General post'}]:[]),{kind:'facility',label:'New facility'},{kind:'evidence',label:'Evidence'}] : [{kind:'correction',label:'Correction'},{kind:'duplicate',label:'Duplicate'},{kind:'privacy_removal',label:'Privacy / removal'},{kind:'bug',label:'Website bug'}]);
  const taskHref = (kind: ContributionType) => serializeRoute({ kind: 'contribute', formKind: kind, ...(targetRecordId ? { targetRecordId } : {}), ...(returnMapHref !== '#/map' ? { returnMapHref } : {}) });
  const utilityHref = (path: string) => `#/${path}${returnMapHref !== '#/map' ? `?map=${encodeURIComponent(returnMapHref)}` : ''}`;
  async function loadForm() {
    loadError = '';
    try { Form = (await import('./contributions/ContributionForm.svelte')).default; }
    catch { loadError = 'The form could not be opened.'; }
  }
  async function loadSecureFlow() {
    loadError = '';
    try { SecureFlow = (await import('./contributions/secure/SecureContributionFlow.svelte')).default; }
    catch { loadError = 'The form could not be opened.'; }
  }
  async function loadCapability() {
    capability = 'loading';
    const result = await communityCapabilities(fetch, true);
    capability = result.enabled ? 'enabled' : 'disabled';
    emailUpdatesEnabled = result.emailUpdatesEnabled === true;
    threadUpdatesEnabled = result.threadUpdatesEnabled === true;
  }
  $effect(() => { if (!SECURE_INBOX_LOCAL && (capability === 'enabled' || formKind === 'bug') && !Form && !loadError) void loadForm(); });
  $effect(() => { if (SECURE_INBOX_LOCAL && !SecureFlow && !loadError) void loadSecureFlow(); });
  $effect(() => { formKind; targetRecordId; untrack(() => { receipt = null; submitting = false; }); });
  function received(value: Receipt) { receipt = value; drafts[formKind] = emptyIntakeDraft(); }
  async function another() {
    receipt = null;
    await tick();
    heading?.focus();
  }
  function preventWhileSending(event: MouseEvent) { if (submitting) event.preventDefault(); }
  function chooseTask(event: Event) {
    if (submitting) return;
    window.location.hash = taskHref((event.currentTarget as HTMLSelectElement).value as ContributionType);
  }
  onMount(() => {
    if (!SECURE_INBOX_LOCAL && !fixtureEnabled) void loadCapability();
    void new PublicReleaseRepository().current('community').then(value => communityReleasePublished = value !== null).catch(() => communityReleasePublished = false);
  });
</script>
<svelte:head><title>{tr(intakeTitles[formKind], $language)} · Until Every Cage</title></svelte:head>
<section class="contribute-page" aria-labelledby={receipt ? 'receipt-heading' : 'contribute-title'}>
  <a class="forum-back" href={utilityHref('community')}>← {tr('Community', $language)}</a>
  {#if receipt}<ContributionReceipt {receipt} {returnMapHref} bug={formKind === 'bug'} onanother={another} />
  {:else}
    <header class="page-heading">
      <h1 id="contribute-title" bind:this={heading} tabindex="-1">{tr('Contribute', $language)}</h1>
      <a class="track-action" href={SECURE_INBOX_LOCAL ? '#/secure-inbox' : utilityHref('contribution-status')}>{tr('Track a submission', $language)}</a>
    </header>
    <div class="contribution-workspace">
      <nav class="task-nav" aria-label={tr('Contribution categories', $language)}>
        <a href={taskHref('facility')} aria-current={contributing ? 'page' : undefined} aria-disabled={submitting} onclick={preventWhileSending}>{tr('Contribute', $language)}</a>
        <a href={taskHref('correction')} aria-current={!contributing ? 'page' : undefined} aria-disabled={submitting} onclick={preventWhileSending}>{tr('Report a problem', $language)}</a>
      </nav>
      <nav class="update-nav" aria-label={tr(contributing ? 'Contribution type' : 'Problem type', $language)}>
        {#each subtypes as subtype}<a href={taskHref(subtype.kind as ContributionType)} aria-current={formKind === subtype.kind ? 'page' : undefined} aria-disabled={submitting} onclick={preventWhileSending}>{tr(subtype.label, $language)}</a>{/each}
      </nav>
      <div class="mobile-task-chooser">
        <label for="contribution-task">{tr(contributing ? 'Contribution type' : 'Problem type', $language)}</label>
        {#if !contributing && formKind !== 'bug'}
          <a class="website-bug-link" href={taskHref('bug')} aria-disabled={submitting} onclick={preventWhileSending}>{tr('Report a website bug', $language)}</a>
        {/if}
        <select id="contribution-task" value={formKind} disabled={submitting} onchange={chooseTask}>
          <optgroup label={tr('Contribute',$language)}>{#if !SECURE_INBOX_LOCAL}<option value="general">{tr('General post',$language)}</option>{/if}<option value="facility">{tr('New facility',$language)}</option><option value="evidence">{tr('Evidence',$language)}</option></optgroup>
          <optgroup label={tr('Report a problem',$language)}><option value="correction">{tr('Correction',$language)}</option><option value="duplicate">{tr('Duplicate',$language)}</option><option value="privacy_removal">{tr('Privacy / removal',$language)}</option><option value="bug">{tr('Website bug',$language)}</option></optgroup>
        </select>
      </div>
      <div class="form-pane">
        {#if SECURE_INBOX_LOCAL}
          {#if formKind==='general'}<p>{tr('General posts are not supported by the local encrypted inbox experiment.',$language)}</p>
          {:else if loadError}<p role="alert">{tr(loadError, $language)}</p><button type="button" onclick={() => window.location.reload()}>{tr('Retry', $language)}</button>
          {:else if SecureFlow}<SecureFlow kind={formKind} bind:draft={drafts[formKind]} {targetRecordId} {returnMapHref} onbusychange={value => submitting = value} />
          {:else}<p role="status">{tr('Opening local encrypted intake…', $language)}</p>{/if}
        {:else if capability === 'loading' && formKind !== 'bug'}<p role="status">{tr('Opening contribution form…', $language)}</p>
        {:else if capability === 'disabled' && formKind !== 'bug'}<section class="unavailable"><h2>{tr('Submissions are unavailable', $language)}</h2><p>{tr('For corrections or privacy requests, contact', $language)} <a href="mailto:untileverycageproject@protonmail.com">untileverycageproject@protonmail.com</a>.</p><button type="button" onclick={() => void loadCapability()}>{tr('Retry', $language)}</button></section>
        {:else if loadError}<p role="alert">{tr(loadError, $language)}</p><button type="button" onclick={() => window.location.reload()}>{tr('Retry', $language)}</button>
        {:else if Form}
          <Form kind={formKind} bind:draft={drafts[formKind]} {targetRecordId} {returnMapHref} {emailUpdatesEnabled} {threadUpdatesEnabled} publicLayout onreceived={received} onbusychange={value => submitting = value} />
        {:else}<p role="status">{tr('Loading form…', $language)}</p>{/if}
      </div>
    </div>
  {/if}
  <footer class="contribute-footer">{#if formKind === 'bug'}<a href="https://github.com/eliperez-dev/UntilEveryCage/issues/new" target="_blank" rel="noreferrer">{tr('Report a public issue on GitHub', $language)} <span aria-hidden="true">↗</span></a>{/if}<a href="https://github.com/eliperez-dev/UntilEveryCage" target="_blank" rel="noreferrer">{tr('Contribute code on GitHub', $language)} <span aria-hidden="true">↗</span></a>{#if communityReleasePublished}<a href={utilityHref('community')}>{tr('Community submissions', $language)}</a>{/if}<a href={returnMapHref}>{tr('Back to map', $language)}</a></footer>
</section>
<style>
  .contribute-page {
    width: min(calc(100% - 2.75rem), 46rem);
    margin: 0 auto;
    padding: .75rem 0 2rem;
    color: var(--ink);
    font: .875rem/1.5 var(--ui-font);
  }
  .forum-back {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    margin-bottom: .2rem;
    font-weight: 620;
    text-decoration: none;
  }
  .forum-back:hover { text-decoration: underline; }
  .page-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: .45rem .75rem;
    margin-bottom: .85rem;
  }
  h1 {
    margin: 0;
    font-size: clamp(1.9rem, 4vw, 2.6rem);
    font-weight: 690;
    line-height: 1.12;
    letter-spacing: -.04em;
    overflow-wrap: anywhere;
  }
  a { color: var(--ink); text-underline-offset: .2em; }
  .track-action, .form-pane > button, .unavailable button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.75rem;
    padding: .5rem .75rem;
    border: 1px solid var(--line-strong);
    border-radius: .38rem;
    background: var(--page);
    color: var(--ink);
    font: inherit;
    font-weight: 620;
    text-align: center;
    text-decoration: none;
  }
  .track-action:hover, .form-pane > button:hover, .unavailable button:hover { background: var(--panel-hover); }
  .contribution-workspace {
    border: 1px solid var(--line);
    background: var(--panel);
  }
  .task-nav, .update-nav {
    display: flex;
    flex-wrap: wrap;
    gap: .3rem;
  }
  .task-nav {
    padding: 0 .65rem;
    border-bottom: 1px solid var(--line);
    background: var(--panel-hover);
  }
  .task-nav a, .update-nav a {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 2.75rem;
    min-width: 0;
    padding: .5rem .7rem;
    color: var(--ink-secondary);
    font-size: .84rem;
    font-weight: 580;
    text-align: center;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .task-nav a {
    position: relative;
    border-bottom: 2px solid transparent;
  }
  .task-nav a[aria-current] {
    border-bottom-color: var(--ink);
    color: var(--ink);
    font-weight: 660;
  }
  .task-nav a:hover { color: var(--ink); background: var(--panel-selected); }
  .update-nav { padding: .62rem .95rem; border-bottom: 1px solid var(--line); }
  .update-nav a { border: 1px solid var(--line-strong); border-radius: .38rem; }
  .update-nav a:not([aria-current]):hover { color: var(--ink); background: var(--panel-hover); }
  .update-nav a[aria-current] { background: var(--ink); color: var(--page); border-color: var(--ink); }
  a[aria-disabled=true], .mobile-task-chooser select:disabled { opacity: .55; cursor: wait; }
  .mobile-task-chooser { display: none; }
  .form-pane { min-width: 0; padding: 1rem; }
  .form-pane > p { margin-top: 0; color: var(--ink-secondary); }
  .unavailable h2 { margin: 0; font-size: 1.2rem; font-weight: 660; }
  .unavailable p { overflow-wrap: anywhere; color: var(--ink-secondary); }
  .contribute-footer {
    display: flex;
    flex-wrap: wrap;
    gap: 0 1rem;
    margin-top: 1.25rem;
    padding-top: .2rem;
    border-top: 1px solid var(--line);
  }
  .contribute-footer a {
    display: inline-flex;
    align-items: center;
    gap: .35rem;
    min-height: 2.75rem;
    color: var(--ink-muted);
    font-size: .8rem;
  }
  :is(a, button, select):focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  @media (max-width: 48rem), (max-width: 60rem) and (max-height: 32rem) {
    .contribute-page { width: min(calc(100% - 1.75rem), 40rem); padding-top: .25rem; }
    .forum-back { margin-bottom: 0; }
    .page-heading { margin-bottom: .4rem; }
    .task-nav { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0; padding: 0; }
    .task-nav a { padding-inline: .4rem; }
    .update-nav { display: none; }
    .mobile-task-chooser {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, auto);
      align-items: center;
      gap: .25rem .5rem;
      padding: .35rem .65rem .42rem;
      border-bottom: 1px solid var(--line);
    }
    .mobile-task-chooser label { font-size: .8rem; font-weight: 620; }
    .website-bug-link {
      display: flex;
      align-items: center;
      justify-self: end;
      min-height: 2.75rem;
      font-size: .8rem;
      font-weight: 620;
      overflow-wrap: anywhere;
    }
    .mobile-task-chooser select {
      grid-column: 1 / -1;
      width: 100%;
      min-width: 0;
      min-height: 2.75rem;
      padding: .47rem .55rem;
      border: 1px solid var(--line-strong);
      border-radius: .38rem;
      background: var(--page);
      color: var(--ink);
      font: 400 1rem/1.4 var(--ui-font);
    }
    .form-pane { padding: .55rem .65rem .85rem; }
  }
</style>
