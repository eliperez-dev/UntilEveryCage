<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { LabRecord } from '../../design-lab/contract';
  import { language, tr } from '../../app/language';
  import { recordCategoryIdentity } from '../locations/classificationSummary';
  import { recordActivityLabel } from '../locations/classificationExplanation';
  import { recordNamePresentation } from '../locations/recordNamePresentation';
  import RecordActionIcon from './RecordActionIcon.svelte';
  import { highlightSearchText } from './rankedSearch';

  let {
    records, selectedId, publicRelease = true, fullPage = false, onselect, recordhref, onopenrecord, query = '', beforeRecords,
  }: {
    records: readonly LabRecord[];
    selectedId: string | null;
    publicRelease?: boolean;
    fullPage?: boolean;
    onselect(id: string): void;
    recordhref?: (id: string) => string | undefined;
    onopenrecord?: (id: string, event: MouseEvent) => void;
    query?: string;
    beforeRecords?: Snippet | undefined;
  } = $props();

  const short: Record<string, string> = {
    slaughter: 'Slaughter', animal_keeping_and_production: 'Animal keeping',
    processing_and_preparation: 'Processing', research_and_animal_use: 'Research',
    other_regulated_premises: 'Other premises', unclassified: 'Unclassified',
  };
  const matchLabels: Partial<Record<NonNullable<LabRecord['searchMatchDetail']>['kind'], string>> = {
    alternate_name: 'Also known as',
    establishment_id: 'Establishment ID',
    source_classification: 'Source classification',
    source: 'Source',
    location: 'Location',
    category: 'Activity category',
  };

  function precision(record: LabRecord) {
    return tr(!publicRelease && record.sourceId === 'us.fsis' && record.coordinatePrecision === 'source-provided'
      ? 'Source-provided coordinate · precision unverified · private rehearsal, not approved'
      : record.precision === 'unmapped' ? 'Unmapped'
      : record.precision === 'city' ? 'Approximate city location · not a facility point'
      : record.precision === 'coarse' ? 'City or postal · no approved map geometry'
      : record.precision === 'source_reported' ? 'Source-reported' : record.precision === 'exact' ? 'Exact' : 'Approximate', $language);
  }

  function canShowOnMap(record: LabRecord): boolean {
    const { latitude, longitude } = record;
    return typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90
      && typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180;
  }

  function keepSuggestionsUntilClick(event: MouseEvent) {
    // Blurring the input here would remove suggestions and move the pressed row.
    if (event.button === 0) event.preventDefault();
  }

</script>

<section class="mobile-record-list" aria-label={tr('Records', $language)}>
  <ol>
    {#if beforeRecords}<li role="presentation">{@render beforeRecords()}</li>{/if}
    {#each records as record (record.id)}
      {@const category = recordCategoryIdentity(record)}
      {@const name = recordNamePresentation(record, label => tr(label, $language))}
      {@const location = [...new Set([record.locality, record.country].filter(Boolean))].join(', ')}
      {@const meta = [tr(recordActivityLabel(record) ?? short[category.key] ?? category.label, $language), location,
        ...(!publicRelease || !['exact', 'source_reported'].includes(record.precision) ? [precision(record)] : [])].filter(Boolean).join(' · ')}
      {@const href = publicRelease ? recordhref?.(record.id) : undefined}
      {@const mapped = canShowOnMap(record)}
      {@const actionLabel = tr(onopenrecord && !fullPage ? 'Preview record' : 'Open full record', $language)}
      {@const match = record.searchMatchDetail}
      {@const matchInMeta = (match?.kind === 'location' || match?.kind === 'category')
        && highlightSearchText(meta, query).some(part => part.matched)}
      {@const matchLabel = match && !matchInMeta ? matchLabels[match.kind] : undefined}
      {#snippet recordLabel()}
        <img src={`${import.meta.env.BASE_URL}v1-pins/${category.pinFile}`} alt="" width="16" height="26" />
        <span class="row-copy">
          <strong>{@render highlighted(name, !match || match.kind === 'name' ? query : '')}</strong>
          <span class="record-meta">{@render highlighted(meta, matchInMeta ? query : '')}</span>
          {#if match && matchLabel}
            <span class="match-detail" title={match.value}>{tr(matchLabel, $language)} · {@render highlighted(match.value, query)}</span>
          {:else if record.searchMatch === 'similar'}
            <span class="similar-match">{tr('Similar match', $language)}</span>
          {/if}
        </span>
      {/snippet}
      <li>
        <div class="record-row" data-record-id={record.id} class:active={record.id === selectedId}>
          {#if fullPage && href}
            <a class="record-label" {href} onmousedown={keepSuggestionsUntilClick} onclick={event => onopenrecord?.(record.id, event)}>{@render recordLabel()}</a>
          {:else}
            <div class="record-label">{@render recordLabel()}</div>
          {/if}
          <div class="row-actions">
            {#if mapped}
              <button type="button" class="record-action show-on-map" aria-label={`${tr('Show on map', $language)}: ${name}`} title={tr('Show on map', $language)} onmousedown={keepSuggestionsUntilClick} onclick={() => onselect(record.id)}>
                <RecordActionIcon kind="pin" />
              </button>
            {/if}
            {#if href}
              <a class="record-action full-record" {href} aria-label={`${actionLabel}: ${name}`} title={actionLabel} onmousedown={keepSuggestionsUntilClick} onclick={event => onopenrecord?.(record.id, event)}>
                <RecordActionIcon kind="preview" />
              </a>
            {:else if !mapped}
              <button type="button" class="record-action" aria-label={`${tr('View facility details', $language)}: ${name}`} onmousedown={keepSuggestionsUntilClick} onclick={() => onselect(record.id)}>
                <RecordActionIcon kind="details" />
              </button>
            {/if}
          </div>
        </div>
      </li>
    {/each}
  </ol>
</section>

{#snippet highlighted(value: string, term: string)}
  {#each highlightSearchText(value, term) as part}{#if part.matched}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}
{/snippet}

<style>
  .match-detail { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); font-size: .75rem; }
  .mobile-record-list { flex: none; }
  ol { list-style: none; margin: 0; padding: 0; }
  li { border-bottom: 1px solid var(--line); }
  .record-row { display: flex; align-items: center; }
  .record-row.active, .record-row:focus-within { background: var(--panel-hover); }
  @media (hover: hover) { .record-row:hover { background: var(--panel-hover); } }
  .record-label {
    display: flex; align-items: flex-start; gap: .54rem; flex: 1; min-width: 0;
    min-height: 56px; padding: calc(var(--result-row-padding, 16px) - 7px) .72rem; text-align: left; align-self: stretch; color: inherit; text-decoration: none;
  }
  .record-label img { width: 14px; height: 23px; flex: none; object-fit: contain; margin-top: 1px; }
  .row-copy { flex: 1; min-width: 0; display: block; }
  strong {
    display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font: 600 calc(.8rem * var(--result-type-scale, 1))/1.35 var(--ui-font); margin: 0 0 .18rem;
  }
  .record-meta { display: block; color: var(--muted); font-size: calc(.75rem * var(--result-type-scale, 1)); line-height: 1.35; overflow-wrap: anywhere; }
  mark { background: transparent; color: inherit; text-decoration: underline; text-decoration-color: var(--ink-secondary); text-underline-offset: .15em; }
  .similar-match { display: block; color: var(--muted); font-size: .7rem; line-height: 1.4; }
  .row-actions { display: flex; align-items: center; flex: none; gap: .225rem; margin-right: .72rem; }
  .record-action {
    appearance: none; box-sizing: border-box; display: grid; place-items: center; flex: none;
    width: 2.75rem; height: 2.75rem; min-height: 0; padding: 0; border: 1px solid var(--line); border-radius: .25rem;
    background: transparent; color: var(--ink-secondary); text-decoration: none; cursor: pointer;
  }
  .record-action:hover { border-color: var(--line-strong); color: var(--ink); }
  .record-action:focus-visible, .record-label:focus-visible { outline: 2px solid var(--focus); outline-offset: -3px; }
  @media (pointer: fine) and (min-width: 40rem) {
    .record-action { width: 2.475rem; height: 2.475rem; --record-action-icon-size: .9rem; }
  }
</style>
