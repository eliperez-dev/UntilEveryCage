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
      {@const actionLabel = tr('Open full record', $language)}
      <li>
        <div class="record-row">
          <button type="button" class="select-record" data-record-id={record.id} class:active={record.id === selectedId} onclick={() => onselect(record.id)}>
            <img src={`${import.meta.env.BASE_URL}v1-pins/${category.pinFile}`} alt="" width="16" height="26" />
            <span class="row-copy"><strong>{name}</strong><span class="record-meta">{meta}</span></span>
            {#if !href}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>{/if}
          </button>
          {#if href}
            <div class="row-actions">
              {#if canShowOnMap(record)}
                <button type="button" class="record-action show-on-map" aria-label={`${tr('Show on map', $language)}: ${name}`} title={tr('Show on map', $language)} onclick={() => onselect(record.id)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
                </button>
              {/if}
              <a class="record-action full-record" {href} aria-label={`${actionLabel}: ${name}`} title={actionLabel} onclick={event => onopenrecord?.(record.id, event)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7" /></svg>
              </a>
            </div>
          {/if}
        </div>
        {#if href && record.latitude !== null && record.longitude !== null && canShowOnMap(record) && (isApproximateLocation(record.precision) || externalMapLink(record))}
          <LocationPreview thumbnail latitude={record.latitude} longitude={record.longitude} precision={record.precision} category={category.key} />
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
  button { border: 0; background: none; color: var(--ink); cursor: pointer; font: inherit; }
  .select-record {
    display: flex; align-items: flex-start; gap: .54rem; flex: 1; min-width: 0;
    min-height: 56px; padding: .54rem .72rem; text-align: left; align-self: stretch;
  }
  button:hover, button.active { background: var(--panel-hover); }
  .select-record img { width: 14px; height: 23px; flex: none; object-fit: contain; margin-top: 1px; }
  .row-copy { flex: 1; min-width: 0; display: block; }
  strong {
    display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font: 600 .8rem/1.35 var(--ui-font); margin: 0 0 .18rem;
  }
  .record-meta { display: block; color: var(--muted); font-size: .75rem; line-height: 1.35; overflow-wrap: anywhere; }
  svg { flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .select-record svg { width: 12px; height: 12px; color: var(--muted); margin-top: 3px; }
  .row-actions { display: flex; align-items: center; flex: none; gap: .225rem; margin-right: .72rem; }
  .record-action {
    display: grid; place-items: center; flex: none; width: 2.75rem; height: 2.75rem; padding: 0;
    border: 1px solid var(--line); border-radius: .25rem; background: var(--panel); color: var(--ink-secondary); text-decoration: none;
  }
  .record-action:hover { background: var(--panel-hover); color: var(--ink); }
  .record-action svg { width: 1rem; height: 1rem; }
  button:focus-visible, .record-action:focus-visible { outline: 2px solid var(--focus); outline-offset: -3px; }
  @media (pointer: fine) and (min-width: 40rem) {
    .record-action { width: 2.475rem; height: 2.475rem; }
    .record-action svg { width: .9rem; height: .9rem; }
  }
</style>
