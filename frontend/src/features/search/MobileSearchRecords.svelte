<script lang="ts">
  import type { LabRecord } from '../../design-lab/contract';
  import { language, tr } from '../../app/language';
  import { locationTileWindow } from '../../map/satelliteTiles';
  import { approximateLocationDiameterPercent, APPROXIMATE_LOCATION_FILL, APPROXIMATE_LOCATION_OUTLINE, isApproximateLocation } from '../../map/approximateLocation';
  import { recordCategoryIdentity } from '../locations/classificationSummary';
  import { recordActivityLabel } from '../locations/classificationExplanation';
  import { externalMapLink } from '../locations/externalMapLink';
  import { locationPreviewZoom } from '../locations/locationPreview';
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

  function previewTiles(record: LabRecord) {
    const { latitude, longitude } = record;
    if (latitude === null || longitude === null || !canShowOnMap(record)) return null;
    const approximate = isApproximateLocation(record.precision);
    if (!approximate && !externalMapLink(record)) return null;
    const zoom = locationPreviewZoom(record.precision, true);
    return { ...locationTileWindow(latitude, longitude, zoom, approximate ? 'roads' : 'satellite'), areaDiameter: approximate ? approximateLocationDiameterPercent(latitude, zoom) : null };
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
      {@const imagery = href ? previewTiles(record) : null}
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
        {#if imagery}
          <figure class="result-satellite-preview" aria-label={tr(imagery.satellite ? 'Satellite location preview' : 'Approximate road map preview', $language)}>
            <span class="satellite-tiles" class:detailed={imagery.satellite} aria-hidden="true" style:--tile-columns={imagery.columns} style:--tile-x={`${imagery.offsetX}%`} style:--tile-y={`${imagery.offsetY}%`}>
              {#each imagery.tiles as tile (tile)}
                <img class="satellite-tile" src={tile} alt="" width="256" height="256" loading="lazy" decoding="async" referrerpolicy={imagery.satellite ? 'no-referrer' : 'strict-origin-when-cross-origin'}
                  onerror={event => { (event.currentTarget as HTMLImageElement).style.visibility = 'hidden'; }} />
              {/each}
              {#if imagery.areaDiameter}
                <span class="satellite-area" style:--area-diameter={`${imagery.areaDiameter}%`} style:--area-fill={APPROXIMATE_LOCATION_FILL} style:--area-outline={APPROXIMATE_LOCATION_OUTLINE}></span>
              {/if}
            </span>
            <img class="satellite-pin" src={`${import.meta.env.BASE_URL}v1-pins/${category.pinFile}`} alt="" width="16" height="26" />
            <figcaption>{#if imagery.satellite}Tiles © Esri{:else}<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>{/if}</figcaption>
          </figure>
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
  .result-satellite-preview {
    position: relative; isolation: isolate; overflow: hidden; height: clamp(8.1rem, 27vw, 9.9rem); margin: 0 .72rem .675rem;
    border: 1px solid var(--line); background: #202421;
  }
  .satellite-tiles {
    position: absolute; top: 50%; left: 50%; width: max(200%, 22rem); aspect-ratio: 1;
    transform: translate(var(--tile-x), var(--tile-y)); display: grid; grid-template: repeat(var(--tile-columns), minmax(0, 1fr)) / repeat(var(--tile-columns), minmax(0, 1fr));
  }
  .satellite-tiles.detailed { width: max(150%, 16.5rem); }
  .satellite-tile { display: block; width: 100%; height: 100%; }
  .satellite-area {
    position: absolute; left: calc(-1 * var(--tile-x)); top: calc(-1 * var(--tile-y));
    width: var(--area-diameter); aspect-ratio: 1; transform: translate(-50%, -50%);
    border: 2px solid var(--area-outline); border-radius: 50%; background: color-mix(in srgb, var(--area-fill) 16%, transparent);
  }
  .satellite-pin { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -100%); }
  figcaption { position: absolute; right: .25rem; bottom: .25rem; padding: .1rem .3rem; background: #141414; color: #faf8f1; font-size: .6875rem; }
  figcaption a { color: inherit; }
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
