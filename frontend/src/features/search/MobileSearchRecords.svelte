<script lang="ts">
  import type { LabRecord } from '../../design-lab/contract';
  import { language, tr } from '../../app/language';
  import { isApproximateLocation } from '../../map/approximateLocation';
  import LocationPreview from '../../app/LocationPreview.svelte';
  import { recordCategoryIdentity } from '../locations/classificationSummary';
  import { recordActivityLabel } from '../locations/classificationExplanation';
  import { externalMapLink } from '../locations/externalMapLink';
  import { recordNamePresentation } from '../locations/recordNamePresentation';

  let {
    records, selectedId, publicRelease = true, onselect, recordhref, onopenrecord,
  }: {
    records: readonly LabRecord[];
    selectedId: string | null;
    publicRelease?: boolean;
    onselect(id: string): void;
    recordhref?: (id: string) => string | undefined;
    onopenrecord?: (id: string, event: MouseEvent) => void;
  } = $props();

  const short: Record<string, string> = {
    slaughter: 'Slaughter', animal_keeping_and_production: 'Animal keeping',
    processing_and_preparation: 'Processing', research_and_animal_use: 'Research',
    other_regulated_premises: 'Other premises', unclassified: 'Unclassified',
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

</script>

<section class="mobile-record-list" aria-label={tr('Records', $language)}>
  <ol>
    {#each records as record (record.id)}
      {@const category = recordCategoryIdentity(record)}
      {@const name = recordNamePresentation(record, label => tr(label, $language))}
      {@const location = [...new Set([record.locality, record.country].filter(Boolean))].join(', ')}
      {@const meta = [tr(recordActivityLabel(record) ?? short[category.key] ?? category.label, $language), location,
        ...(!publicRelease || !['exact', 'source_reported'].includes(record.precision) ? [precision(record)] : [])].filter(Boolean).join(' · ')}
      {@const href = publicRelease ? recordhref?.(record.id) : undefined}
      {@const mapped = canShowOnMap(record)}
      {@const actionLabel = tr('Open full record', $language)}
      <li>
        <div class="record-row" data-record-id={record.id} class:active={record.id === selectedId}>
          <div class="record-label">
            <img src={`${import.meta.env.BASE_URL}v1-pins/${category.pinFile}`} alt="" width="16" height="26" />
            <span class="row-copy"><strong>{name}</strong><span class="record-meta">{meta}</span></span>
          </div>
          <div class="row-actions">
            {#if mapped}
              <button type="button" class="record-action show-on-map" aria-label={`${tr('Show on map', $language)}: ${name}`} title={tr('Show on map', $language)} onclick={() => onselect(record.id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 10c0 4.5-6 9-6 9s-6-4.5-6-9a6 6 0 1 1 12 0Z" /><circle cx="12" cy="10" r="2" /></svg>
              </button>
            {/if}
            {#if href}
              <a class="record-action full-record" {href} aria-label={`${actionLabel}: ${name}`} title={actionLabel} onclick={event => onopenrecord?.(record.id, event)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7" /></svg>
              </a>
            {:else if !mapped}
              <button type="button" class="record-action" aria-label={`${tr('View facility details', $language)}: ${name}`} onclick={() => onselect(record.id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
              </button>
            {/if}
          </div>
        </div>
        {#if href && mapped && record.latitude !== null && record.longitude !== null && (isApproximateLocation(record.precision) || externalMapLink(record))}
          <LocationPreview thumbnail compactPin latitude={record.latitude} longitude={record.longitude} precision={record.precision} category={category.key} />
        {/if}
      </li>
    {/each}
  </ol>
</section>

<style>
  .mobile-record-list { flex: none; }
  ol { list-style: none; margin: 0; padding: 0; }
  li { border-bottom: 1px solid var(--line); }
  .record-row { display: flex; align-items: center; }
  .record-row.active, .record-row:focus-within { background: var(--panel-hover); }
  @media (hover: hover) { .record-row:hover { background: var(--panel-hover); } }
  .record-label {
    display: flex; align-items: flex-start; gap: .54rem; flex: 1; min-width: 0;
    min-height: 56px; padding: .54rem .72rem; text-align: left; align-self: stretch;
  }
  .record-label img { width: 14px; height: 23px; flex: none; object-fit: contain; margin-top: 1px; }
  .row-copy { flex: 1; min-width: 0; display: block; }
  strong {
    display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font: 600 .8rem/1.35 var(--ui-font); margin: 0 0 .18rem;
  }
  .record-meta { display: block; color: var(--muted); font-size: .75rem; line-height: 1.35; overflow-wrap: anywhere; }
  svg { flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .row-actions { display: flex; align-items: center; flex: none; gap: .225rem; margin-right: .72rem; }
  .record-action {
    appearance: none; box-sizing: border-box; display: grid; place-items: center; flex: none;
    width: 2.75rem; height: 2.75rem; min-height: 0; padding: 0; border: 1px solid var(--line); border-radius: .25rem;
    background: transparent; color: var(--ink-secondary); text-decoration: none; cursor: pointer;
  }
  .record-action:hover { border-color: var(--line-strong); color: var(--ink); }
  .record-action svg { width: 1rem; height: 1rem; }
  .record-action:focus-visible { outline: 2px solid var(--focus); outline-offset: -3px; }
  @media (pointer: fine) and (min-width: 40rem) {
    .record-action { width: 2.475rem; height: 2.475rem; }
    .record-action svg { width: .9rem; height: .9rem; }
  }
</style>
