<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { CommunityError, createCommunityRepository, type ContributionDraft, type Receipt, type SubmissionKind } from '../../api/CommunityRepository';
  import { language, tr } from '../language';
  import { recordPublicAction } from '../publicAnalytics';
  import { countryOptions } from '../countryOptions';
  import { TAXONOMY_PRIMARY_KEYS } from '../../domain/taxonomy';
  import { CATEGORY_PRESENTATIONS } from '../../features/locations/categoryPresentation';
  import ContributionDraftPreview from './ContributionDraftPreview.svelte';
  import PostComposerSurface from './PostComposerSurface.svelte';
  import ContributionRecordPicker from './ContributionRecordPicker.svelte';
  import { buildIntakePayload, emptyIntakeDraft, intakeTitles, validateIntakeDraft, type IntakeDraft, type IntakeErrors } from './contributionForm';
  let { kind = 'facility', draft = $bindable(emptyIntakeDraft()), targetRecordId = '', returnMapHref = '#/map', emailUpdatesEnabled = false, threadUpdatesEnabled = false, publicationEnabled = true, publicLayout = false, onreceived, onbusychange, submitOverride, moderatorName, submitLabel }: { kind?: SubmissionKind; draft?: IntakeDraft; targetRecordId?: string; returnMapHref?: string; emailUpdatesEnabled?: boolean; threadUpdatesEnabled?: boolean; publicationEnabled?: boolean; publicLayout?: boolean; onreceived?(receipt: Receipt): void; onbusychange?(busy: boolean): void; submitOverride?(payload: ContributionDraft): Promise<void>; moderatorName?:string;submitLabel?:string } = $props();
  let form: HTMLFormElement;
  let busy = $state(false), submitError = $state('');
  let errors = $state<IntakeErrors>({});
  let PinPicker = $state<typeof import('../ContributionPinPicker.svelte').default | null>(null);
  let pickerError = $state(false);
  let detailsOpen = $state(false);
  const repository = createCommunityRepository();
  const countryNames = $derived(new Intl.DisplayNames([$language], { type: 'region' }));
  const releaseId = $derived(new URLSearchParams(returnMapHref.split('?')[1] ?? '').get('release_id') ?? undefined);
  const canPost = $derived(publicationEnabled && ['facility', 'evidence', 'general'].includes(kind));
  const publicPost = $derived(canPost && draft.publicationConsent);
  const coordinateKind = $derived(kind === 'facility' || kind === 'correction');
  const descriptionLabel = $derived(kind === 'general' ? 'Message' : kind === 'correction' ? 'What should be corrected?' : kind === 'privacy_removal' ? 'What should we review?' : kind === 'evidence' ? 'What did you find?' : kind === 'duplicate' ? 'Why do these records look like duplicates?' : kind === 'bug' ? 'What happened?' : 'Additional context');
  const descriptionRequired = $derived(['general','correction','privacy_removal','bug'].includes(kind) || (kind === 'evidence' && publicationEnabled && draft.publicationConsent));
  $effect(() => { kind; targetRecordId; untrack(() => { errors = {}; submitError = ''; detailsOpen = false; if (targetRecordId && !draft.targetReference) draft.targetReference = targetRecordId; }); });
  $effect(() => { if (coordinateKind && (!publicLayout || detailsOpen) && !PinPicker && !pickerError) void loadPicker(); });
  $effect(() => { if (moderatorName) draft.publicUsername = moderatorName; });
  async function loadPicker() {
    pickerError = false;
    try { PinPicker = (await import('../ContributionPinPicker.svelte')).default; }
    catch { pickerError = true; }
  }
  function refreshErrors() {
    if (!Object.keys(errors).length) return;
    const next = validateIntakeDraft(kind, { ...draft, publicationConsent: publicationEnabled && draft.publicationConsent });
    errors = Object.fromEntries(Object.keys(errors).filter(key => next[key as keyof IntakeErrors]).map(key => [key, next[key as keyof IntakeErrors]]));
  }
  function setPoint(latitude: number | undefined, longitude: number | undefined, method: IntakeDraft['locationInputMethod']) {
    draft.latitude = latitude;
    draft.longitude = longitude;
    draft.locationInputMethod = method;
    if (latitude !== undefined && longitude !== undefined && draft.precision === 'unmapped') draft.precision = 'unknown';
  }
  function precisionChanged() { if (draft.precision === 'unmapped') { draft.latitude = undefined; draft.longitude = undefined; draft.locationInputMethod = undefined; } }
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    errors = validateIntakeDraft(kind, { ...draft, publicationConsent: publicationEnabled && draft.publicationConsent }); submitError = '';
    if (Object.keys(errors).length) {
      await tick();
      const invalid = '[aria-invalid="true"], [data-invalid="true"]';
      if (publicLayout && !detailsOpen && form.querySelector('.optional-details')?.querySelector(invalid)) {
        detailsOpen = true;
        await tick();
      }
      form.querySelector<HTMLElement>(invalid)?.focus();
      return;
    }
    const requestKind = kind, requestDraft = draft;
    busy = true; onbusychange?.(true);
    try {
      const payload = buildIntakePayload(requestKind, { ...requestDraft, publicationConsent: publicationEnabled && requestDraft.publicationConsent }, emailUpdatesEnabled, threadUpdatesEnabled, $language);
      if (submitOverride) await submitOverride(payload);
      else {
        const receipt = await repository.submit(payload);
        if (kind === requestKind && draft === requestDraft) {
          if (payload.publication_consent) recordPublicAction('Public contribution sent');
          onreceived?.(receipt);
        }
      }
    }
    catch (error) { if (kind === requestKind && draft === requestDraft) submitError = error instanceof CommunityError ? error.message : 'Your contribution could not be sent. Try again.'; }
    finally { busy = false; onbusychange?.(false); }
  }
</script>

{#snippet identity()}
  <div class="public-identity">
    <label>{tr('Public username', $language)}
      <input name="public_username" readonly={!!moderatorName} bind:value={draft.publicUsername} maxlength="40" autocomplete="nickname"
        aria-invalid={errors.publicUsername ? 'true' : undefined}
        aria-describedby={errors.publicUsername ? 'public-username-help public-username-error' : 'public-username-help'} />
    </label>
    <p class="field-help" id="public-username-help">{tr(moderatorName ? 'Your configured moderator name will be shown with this post.' : 'Shown with your post. Leave blank to post as Anonymous.', $language)}</p>
    {#if errors.publicUsername}<p class="field-error" id="public-username-error" role="alert">{tr(errors.publicUsername, $language)}</p>{/if}
  </div>
{/snippet}

{#snippet titleField(paper: boolean)}
  {@const required = kind === 'general' || (publicationEnabled && draft.publicationConsent)}
  <label class:composer-title={paper}>
    <span>{tr('Contribution title', $language)}{#if required} *{/if}</span>
    <input name="title" bind:value={draft.title} maxlength="160" {required}
      aria-invalid={errors.title ? 'true' : undefined} aria-describedby={errors.title ? 'title-error' : undefined} />
    {#if errors.title}<span id="title-error" class="field-error" role="alert">{tr(errors.title, $language)}</span>{/if}
  </label>
{/snippet}

{#snippet description(paper: boolean)}
  <label class:composer-body={paper}>
    <span>{tr(descriptionLabel, $language)}{#if descriptionRequired} *{/if}</span>
    <textarea name="description" bind:value={draft.description} maxlength="2000" rows={paper ? 4 : 3} required={descriptionRequired}
      aria-invalid={errors.description ? 'true' : undefined} aria-describedby={errors.description ? 'description-error' : undefined}></textarea>
    {#if errors.description}<span class="field-error" id="description-error" role="alert">{tr(errors.description, $language)}</span>{/if}
  </label>
{/snippet}

{#snippet facilityName()}
  <label>{tr('Facility name', $language)} *
    <input name="label" bind:value={draft.label} maxlength="160" required
      aria-invalid={errors.label ? 'true' : undefined} aria-describedby={errors.label ? 'label-error' : undefined} />
    {#if errors.label}<span class="field-error" id="label-error" role="alert">{tr(errors.label, $language)}</span>{/if}
  </label>
{/snippet}

{#snippet activity()}
  <label>{tr('Primary activity', $language)} *
    <select name="claimed_activity" bind:value={draft.claimedActivity} required
      aria-invalid={errors.claimedActivity ? 'true' : undefined} aria-describedby={errors.claimedActivity ? 'activity-error' : undefined}>
      <option value="">{tr('Choose a category', $language)}</option>
      {#each TAXONOMY_PRIMARY_KEYS as category}
        <option value={category}>{tr(category === 'unclassified' ? 'Other / Unknown (unclassified)' : CATEGORY_PRESENTATIONS[category].label, $language)}</option>
      {/each}
    </select>
    {#if errors.claimedActivity}<span class="field-error" id="activity-error" role="alert">{tr(errors.claimedActivity, $language)}</span>{/if}
  </label>
{/snippet}

{#snippet records()}
  <div class="record-fields">
    <ContributionRecordPicker id="intake-target" label="Facility" bind:value={draft.targetReference} error={errors.targetReference ?? ''} {releaseId} />
    {#if kind === 'duplicate'}
      <ContributionRecordPicker id="intake-duplicate" label="Possible duplicate" bind:value={draft.duplicateReference} error={errors.duplicateReference ?? ''} {releaseId} />
    {/if}
  </div>
{/snippet}

{#snippet country()}
  <label>{tr('Country', $language)}
    <select name="country_code" bind:value={draft.countryCode}>
      <option value="">{tr(kind === 'facility' ? 'Unknown / not sure' : 'All countries', $language)}</option>
      {#each countryOptions as option (option.code)}
        <option value={option.code}>{countryNames.of(option.code) ?? option.name}</option>
      {/each}
    </select>
  </label>
{/snippet}

{#snippet geography()}
  <div class="field-row">
    {@render country()}
    <label>{tr('Locality', $language)}<input name="locality" bind:value={draft.locality} maxlength="160" /></label>
  </div>
{/snippet}

{#snippet source()}
  <label>{tr(kind === 'general' ? 'Link' : 'Source link', $language)}
    <input name="source_url" bind:value={draft.sourceUrl} type="url" maxlength="2048" placeholder="https://…"
      aria-invalid={errors.sourceUrl ? 'true' : undefined} aria-describedby={errors.sourceUrl ? 'source-error' : undefined} />
    {#if errors.sourceUrl}<span class="field-error" id="source-error" role="alert">{tr(errors.sourceUrl, $language)}</span>{/if}
  </label>
{/snippet}

{#snippet supportingDetails()}
  <label>{tr(kind === 'general' ? 'Additional links (one per line)' : 'Additional source links (one per line)', $language)}
    <textarea name="additional_sources" bind:value={draft.additionalSources} rows="2" maxlength="14336"
      aria-invalid={errors.additionalSources ? 'true' : undefined} aria-describedby={errors.additionalSources ? 'additional-sources-error' : undefined}></textarea>
    {#if errors.additionalSources}<span class="field-error" id="additional-sources-error" role="alert">{tr(errors.additionalSources, $language)}</span>{/if}
  </label>
  <div class="details-fields">
    <label>{tr('Private note for moderators', $language)}
      <textarea name="private_note" bind:value={draft.privateNote} maxlength="2000" rows="2" aria-describedby="private-note-help"></textarea>
    </label>
    <p id="private-note-help" class="field-help">{tr('This is a private note that only the project moderators will receive.', $language)}</p>
  </div>
{/snippet}

{#snippet observedOn()}
  <label>{tr('When did you observe this?', $language)}<input name="observed_on" bind:value={draft.observedOn} type="date" /></label>
{/snippet}

{#snippet location()}
  <div class="details-fields" role="group" aria-label={tr('Location details', $language)} tabindex="-1"
    data-invalid={errors.latitude || errors.longitude ? 'true' : undefined}
    aria-describedby={errors.latitude || errors.longitude ? 'coordinates-error' : undefined}>
    <label>{tr('Location note', $language)}
      <input name="location_text" bind:value={draft.locationText} maxlength="1000" placeholder={tr('City or broad area', $language)} />
    </label>
    <p class="field-help">{tr('Leave coordinates blank if you’re unsure.', $language)}</p>
    {#if !publicLayout || detailsOpen}
      {#if PinPicker}
        <PinPicker activity={draft.claimedActivity} latitude={draft.latitude} longitude={draft.longitude}
          onpoint={setPoint} onclear={() => { draft.latitude = undefined; draft.longitude = undefined; draft.locationInputMethod = undefined; }} />
      {:else if pickerError}
        <p class="field-help" role="alert">{tr('The location picker could not be opened.', $language)}
          <button class="text-action" type="button" onclick={() => void loadPicker()}>{tr('Retry', $language)}</button>
        </p>
        <div class="field-row">
          <label>{tr('Latitude', $language)}<input type="number" min="-90" max="90" step="any" bind:value={draft.latitude} /></label>
          <label>{tr('Longitude', $language)}<input type="number" min="-180" max="180" step="any" bind:value={draft.longitude} /></label>
        </div>
      {:else}
        <p class="field-help" role="status">{tr('Loading location picker…', $language)}</p>
      {/if}
    {/if}
    {#if errors.latitude || errors.longitude}
      <p id="coordinates-error" class="field-error" role="alert">{tr(errors.latitude ?? errors.longitude ?? '', $language)}</p>
    {/if}
    <label>{tr('Location detail', $language)}
      <select bind:value={draft.precision} onchange={precisionChanged}>
        <option value="unknown">{tr('Not sure', $language)}</option>
        <option value="exact">{tr('Exact point', $language)}</option>
        <option value="coarse">{tr('Around this area', $language)}</option>
        <option value="unmapped">{tr('No point', $language)}</option>
      </select>
    </label>
  </div>
{/snippet}

{#snippet bugSteps()}
  <label>{tr('Steps to reproduce', $language)} *
    <textarea name="steps" bind:value={draft.reproductionSteps} required maxlength="2000" rows="2"
      aria-invalid={errors.reproductionSteps ? 'true' : undefined}
      aria-describedby={errors.reproductionSteps ? 'steps-error' : undefined}></textarea>
    {#if errors.reproductionSteps}<span class="field-error" id="steps-error" role="alert">{tr(errors.reproductionSteps, $language)}</span>{/if}
  </label>
{/snippet}

{#snippet bugDetails()}
  <label>{tr('Page link', $language)}
    <input name="page_url" bind:value={draft.pageUrl} type="url" maxlength="1000" placeholder="https://…"
      aria-invalid={errors.pageUrl ? 'true' : undefined} aria-describedby={errors.pageUrl ? 'page-link-error' : undefined} />
    {#if errors.pageUrl}<span id="page-link-error" class="field-error" role="alert">{tr(errors.pageUrl, $language)}</span>{/if}
  </label>
  <label>{tr('What did you expect?', $language)}<textarea name="expected" bind:value={draft.expectedBehavior} maxlength="1000" rows="2"></textarea></label>
{/snippet}

{#snippet followUp()}
  <div class="follow-up">
    <label>
      <span><strong>{tr('Email for follow-up', $language)}</strong> {tr('(Optional)', $language)}</span>
      <input name="contact_email" bind:value={draft.contactEmail} type="email" maxlength="254" autocomplete="email"
        aria-invalid={errors.contactEmail ? 'true' : undefined} aria-describedby={errors.contactEmail ? 'contact-help contact-error' : 'contact-help'} />
    </label>
    <p id="contact-help" class="field-help">{tr(emailUpdatesEnabled ? 'Get status updates about this submission and private messages from moderators. Your email stays private and is kept until you unsubscribe. Use the link in any email to stop these updates.' : 'Your email stays private and is kept for up to 180 days.', $language)}</p>
    {#if threadUpdatesEnabled && emailUpdatesEnabled && publicPost && draft.contactEmail.trim()}
      <label class="consent"><input name="thread_updates" type="checkbox" bind:checked={draft.threadUpdates} /><span>{tr('Subscribe to public replies to this post', $language)}</span></label>
      <p class="field-help">{tr('Confirm by email to follow this post until you unsubscribe.', $language)}</p>
    {/if}
    {#if errors.contactEmail}<span id="contact-error" class="field-error" role="alert">{tr(errors.contactEmail, $language)}</span>{/if}
  </div>
{/snippet}

{#snippet preview()}
  <ContributionDraftPreview
    paper={publicLayout}
    authorRole={moderatorName ? 'moderator' : 'community'}
    username={draft.publicUsername}
    title={kind === 'facility' ? draft.label : draft.title}
    body={draft.description}
    links={kind === 'general' ? [draft.sourceUrl, ...draft.additionalSources.split(/\r?\n/)] : []}
    country={kind === 'general' ? draft.countryCode : ''}
  />
{/snippet}

<section class="intake" class:public-intake={publicLayout} aria-label={tr('Contribution form', $language)}>
  <header><h2>{tr(intakeTitles[kind], $language)}</h2><span>{tr('* Required', $language)}</span></header>
  {#if kind === 'privacy_removal'}<p class="private-note">{tr('Sent privately to the review team.', $language)}</p>{/if}

  <form bind:this={form} onsubmit={submit} oninput={refreshErrors} novalidate>
    {#if publicLayout}
      {#if kind === 'general'}
        <PostComposerSurface username={moderatorName ?? (publicPost ? draft.publicUsername : '')} authorRole={moderatorName ? 'moderator' : 'community'}>
          {#snippet title()}{@render titleField(true)}{/snippet}
          {#snippet body()}{@render description(true)}{/snippet}
        </PostComposerSurface>
      {:else if kind === 'facility'}
        {@render facilityName()}
        {@render activity()}
        {@render description(false)}
      {:else if kind === 'bug'}
        {@render description(false)}
        {@render bugSteps()}
      {:else}
        {@render records()}
        {#if kind === 'evidence'}{@render titleField(false)}{/if}
        {@render description(false)}
        {#if kind === 'evidence'}{@render source()}{/if}
      {/if}

      <details class="optional-details" bind:open={detailsOpen}>
        <summary>{tr('Additional details (optional)', $language)}</summary>
        <div class="optional-fields">
          {#if kind === 'facility'}{@render geography()}{:else if kind === 'general'}{@render country()}{/if}
          {#if kind !== 'bug' && kind !== 'evidence'}{@render source()}{/if}
          {#if kind === 'general' || kind === 'evidence'}{@render supportingDetails()}{/if}
          {#if kind === 'facility' || kind === 'evidence'}{@render observedOn()}{/if}
          {#if coordinateKind}{@render location()}{/if}
          {#if kind === 'bug'}{@render bugDetails()}{/if}
          {#if publicPost && kind !== 'general'}{@render preview()}{/if}
        </div>
      </details>
    {:else}
      <div class="lead-fields">
        {#if kind === 'evidence' || kind === 'general'}
          {@render titleField(false)}
          <p class="field-help">{tr(kind === 'general' ? 'Questions, ideas and notes for Community.' : 'Approved contributions can appear on the facility record and in Community.', $language)}</p>
        {/if}
        {#if kind === 'facility'}{@render facilityName()}{/if}
        {@render description(false)}
      </div>
      {#if publicPost}{@render preview()}{/if}
      {#if kind !== 'facility' && kind !== 'general' && kind !== 'bug'}{@render records()}{/if}
      {#if kind === 'facility'}
        <h3 class="section-heading">{tr('Facility details', $language)}</h3>
        {@render geography()}
      {:else if kind === 'general'}
        {@render country()}
      {/if}
      {#if kind !== 'bug'}
        <div class="source-fields">
          {@render source()}
          {#if kind === 'evidence' || kind === 'general'}{@render supportingDetails()}{/if}
        </div>
      {:else}
        {@render bugSteps()}
        {@render bugDetails()}
      {/if}
      {#if kind === 'facility'}{@render activity()}{/if}
      {#if kind === 'facility' || kind === 'evidence'}{@render observedOn()}{/if}
      {#if coordinateKind}{@render location()}{/if}
    {/if}

    {#if canPost}
      {@render identity()}
      <div class="publication-consent">
        <label class="consent">
          <input type="checkbox" bind:checked={draft.publicationConsent} aria-describedby="publication-consent-help" />
          <span>{tr('Post my contribution to the community board', $language)}</span>
        </label>
        <p id="publication-consent-help" class="field-help">{tr('A moderator must approve your post before it appears in Community. Leave this unchecked to keep the submission private.', $language)}</p>
      </div>
    {/if}
    {#if kind !== 'bug'}
      <label class="consent sharing-permission">
        <input type="checkbox" bind:checked={draft.consent} required aria-invalid={errors.consent ? 'true' : undefined} aria-describedby={errors.consent ? 'consent-error' : undefined} />
        <span>{tr('I have permission to share this information.', $language)} *</span>
      </label>
      {#if errors.consent}<p class="field-error" id="consent-error" role="alert">{tr(errors.consent, $language)}</p>{/if}
    {/if}
    {@render followUp()}
    {#if submitError}<p class="form-error" role="alert">{tr(submitError, $language)}</p>{/if}
    <div class="form-actions">
      <button class="primary-action" type="submit" disabled={busy}>
        {tr(busy ? 'Sending…' : submitLabel ?? (kind === 'bug' ? 'Send report' : 'Send for review'), $language)} <span aria-hidden="true">→</span>
      </button>
    </div>
  </form>
</section>
<style>
  .public-identity { display:grid; gap:.25rem; margin-bottom:.15rem; }
  .section-heading { font-size:.8125rem; margin:.3rem 0 0; padding-top:.75rem; border-top:1px solid var(--line); font-weight:600; }
  .intake { color:var(--ink); font:.875rem/1.5 var(--ui-font); min-width:0; }
  header { display:flex; align-items:baseline; justify-content:space-between; gap:.65rem; margin-bottom:.75rem; }
  h2 { margin:0; font:400 1.25rem/1.2 var(--ui-font); letter-spacing:-.02em; }
  header>span { font-size:.6875rem; color:var(--ink-muted); white-space:nowrap; }
  .private-note { color:var(--ink-muted); font-size:.75rem; margin:0 0 .6rem; }
  form { display:grid; gap:.8rem; }
  label { display:grid; gap:.2rem; color:var(--ink); font-size:.8125rem; font-weight:500; }
  input:not([type=checkbox]),select,textarea { width:100%; min-height:2.5rem; padding:.45rem .65rem; color:var(--ink); background:var(--panel); border:1px solid var(--line-strong); border-radius:0; font:400 .875rem/1.4 var(--ui-font); }
  textarea { resize:vertical; } input::placeholder { color:var(--ink-muted); }
  .field-row { display:grid; grid-template-columns:1fr 1fr; gap:.6rem; min-width:0; } .field-row>label { min-width:0; }
  .details-fields { display:grid; gap:.55rem; margin:.15rem 0; }
  .details-fields :global(.coordinate-inputs input) { min-height:2.25rem; padding:.35rem .55rem; background:var(--panel); color:var(--ink); border-color:var(--line-strong); border-radius:0; font-size:.8125rem; }
  .details-fields :global(.coordinate-inputs label) { color:var(--ink); font-size:.75rem; }
  .details-fields :global(.clear-point) { min-height:2.25rem; padding:.35rem .55rem; font-size:.75rem; color:var(--ink); background:var(--panel); border-color:var(--line-strong); border-radius:0; }
  .field-help { margin:0; color:var(--ink-muted); font-size:.6875rem; }
  .follow-up { display:grid; gap:.25rem; }
  .consent { display:flex; align-items:flex-start; gap:.5rem; min-height:2.25rem; padding:.35rem 0; font-weight:400; }
  .consent input { margin:.1rem 0 0; min-height:1rem; width:1rem; height:1rem; accent-color:var(--ink); flex:none; }
  .publication-consent .field-help { margin-inline-start: 1.5rem; }
  .sharing-permission:has([aria-invalid=true]) { color:var(--form-error); }
  .field-error { font-size:.75rem; margin:0; font-weight:400; color:var(--form-error); }
  [aria-invalid=true] { border-color:var(--form-error)!important; outline:1px solid var(--form-error); outline-offset:0; background:color-mix(in srgb,var(--form-error) 7%,var(--panel))!important; }
  [data-invalid=true] { outline:1px solid var(--form-error); outline-offset:4px; }
  .form-error { border-left:2px solid var(--form-error); padding:.4rem .6rem; margin:0; color:var(--form-error); font-size:.8rem; }
  .form-actions { display:flex; align-items:center; justify-content:flex-end; padding-top:.15rem; }
  button { min-height:2.5rem; border-radius:0; font:inherit; }
  .primary-action { padding:.4rem .75rem; background:var(--ink); color:var(--page); border:1px solid var(--ink); cursor:pointer; }
  .primary-action:disabled { opacity:.6; cursor:wait; }
  .text-action { padding:0 .4rem; border:0; background:transparent; color:var(--ink); text-decoration:underline; }
  :is(input,select,textarea,button):focus-visible { outline:2px solid var(--focus); outline-offset:2px; }
  :is(input,select,textarea)[aria-invalid=true]:focus-visible { outline-color:var(--form-error); }
  .lead-fields, .record-fields, .source-fields { display: contents; }
  .public-intake > header {
    justify-content: space-between;
    margin-bottom: .7rem;
    padding-bottom: .55rem;
    border-bottom: 1px solid var(--line);
  }
  .public-intake h2 { font-size: 1.16rem; font-weight: 670; }
  .public-intake label { min-width: 0; gap: .29rem; font-weight: 600; }
  .public-intake form { gap: .72rem; }
  .public-intake .lead-fields, .public-intake .record-fields, .public-intake .source-fields {
    display: grid;
    min-width: 0;
    gap: .65rem;
  }
  .public-intake .lead-fields > .field-help { margin-top: -.4rem; }
  .public-intake .record-fields,
  .public-intake .source-fields,
  .public-intake .details-fields[role=group] {
    padding-top: .7rem;
    border-top: 1px solid var(--line);
  }
  .public-intake .field-help { font-size: .77rem; }
  .public-intake :is(input:not([type=checkbox]), select, textarea) {
    min-width: 0;
    min-height: 2.75rem;
    border-radius: .38rem;
    background: var(--page);
  }
  .public-intake textarea { min-height: 3.8rem; }
  .public-intake .follow-up { gap: .3rem; }
  .public-intake .consent {
    min-height: 2.75rem;
    align-items: center;
    padding: .45rem 0;
    font-weight: 560;
  }
  .public-intake .consent:not(.sharing-permission) { border-top: 1px solid var(--line); padding-top: .66rem; }
  .public-intake .consent input { margin: 0; }
  .public-intake .form-actions {
    padding-top: .65rem;
    border-top: 1px solid var(--line);
  }
  .public-intake button { min-height: 2.75rem; }
  .public-intake .primary-action {
    padding: .52rem .85rem;
    border-radius: .38rem;
    font-weight: 650;
  }
  .public-intake .primary-action:hover:not(:disabled) { opacity: .9; }
  .public-intake .details-fields :global(.coordinate-inputs input),
  .public-intake .details-fields :global(.clear-point) {
    min-height: 2.75rem;
    border-radius: .38rem;
    background: var(--page);
  }
  .public-intake .record-fields :global(.record-picker input:not([type=hidden])) {
    min-height: 2.75rem;
    border-radius: .38rem;
    background: var(--page);
  }
  @media(max-width:48rem), (max-width:60rem) and (max-height:32rem) {
    .public-intake > header { margin-bottom: .5rem; padding-bottom: .4rem; }
    .public-intake .record-fields :global(.record-picker input:not([type=hidden])) { font-size: 1rem; }
    header { flex-wrap:wrap; align-items:center; gap:.25rem .6rem; }
    input:not([type=checkbox]),select,textarea { font-size:1rem; min-height:2.75rem; }
    .details-fields :global(.coordinate-inputs input) { font-size:1rem; min-height:2.75rem; }
    .details-fields :global(.clear-point),button,.consent { min-height:2.75rem; }
  }
  @media(max-width:38rem) { .field-row { grid-template-columns:1fr; } .form-actions .primary-action { width:100%; } }
  .optional-details { min-width: 0; border-block: 1px solid var(--line); }
  .optional-details summary {
    min-height: 2.75rem;
    padding: .65rem .32rem;
    color: var(--ink);
    font-size: .88rem;
    font-weight: 650;
    cursor: pointer;
  }
  .optional-details summary:hover { background: var(--panel-hover); }
  .optional-details summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
  .optional-fields { display: grid; gap: .82rem; padding: .6rem .15rem .85rem; border-top: 1px solid var(--line); }
  .public-intake .record-fields { border-top: 0; padding-top: 0; }
  .public-intake .consent:not(.sharing-permission) { border-top: 0; padding-top: .35rem; }
  .public-intake .sharing-permission { padding-top: 0; }
  .public-intake :is(.composer-title, .composer-body) { gap: .18rem; color: var(--ink-muted); font-size: .8rem; }
  .public-intake .composer-title input {
    padding: .3rem .32rem .42rem;
    border-color: var(--line-strong);
    background: var(--panel);
    color: var(--ink);
    font-size: clamp(1.2rem, 3.4vw, 1.75rem);
    font-weight: 680;
    line-height: 1.24;
  }
  .public-intake .composer-body textarea {
    padding: .5rem;
    border-color: var(--line-strong);
    background: var(--panel);
    color: var(--ink);
    font: 400 1rem/1.52 var(--ui-font);
  }
</style>
