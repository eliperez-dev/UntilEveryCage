<script lang="ts">
  import type { LabRecord } from '../../design-lab/contract';
  import LocationPreview from '../../app/LocationPreview.svelte';
  import { language, tr } from '../../app/language';
  import { recordCategoryIdentity } from '../locations/classificationSummary';
  import { recordActivityLabel } from '../locations/classificationExplanation';
  import { externalMapLink } from '../locations/externalMapLink';
  import { recordNamePresentation } from '../locations/recordNamePresentation';

  let {
    records, selectedId, publicRelease = true, onselect, recordhref, onopenrecord, previewContext = '',
  }: {
    records: readonly LabRecord[];
    selectedId: string | null;
    publicRelease?: boolean;
    onselect(id: string): void;
    recordhref?: (id: string) => string | undefined;
    onopenrecord?: (id: string, event: MouseEvent) => void;
    previewContext?: string;
  } = $props();
  let preview = $state<{ id: string; context: string }>();

  $effect(() => {
    if (preview && (preview.context !== previewContext || !records.some(record => record.id === preview?.id))) {
      preview = undefined;
    }
  });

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

  function previewPoint(record: LabRecord) {
    const { latitude, longitude } = record;
    return latitude !== null && longitude !== null && externalMapLink(record) ? { latitude, longitude } : null;
  }

  function openRecord(id: string, event: MouseEvent) {
    if (event.button === 0 && !event.defaultPrevented && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      onopenrecord?.(id, event);
    }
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
      {@const point = href ? previewPoint(record) : null}
      {@const expanded = preview?.id === record.id && preview.context === previewContext}
      <li>
        <div class="record-row">
          <button type="button" class="select-record" data-record-id={record.id} class:active={record.id === selectedId} onclick={() => onselect(record.id)}>
            <img src={`${import.meta.env.BASE_URL}v1-pins/${category.pinFile}`} alt="" width="16" height="26" />
            <span class="row-copy"><strong>{name}</strong><span class="record-meta">{meta}</span></span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>
          </button>
          {#if point}
            {@const label = tr(expanded ? 'Hide satellite preview' : 'Preview satellite image', $language)}
            <button
              type="button"
              class="preview-toggle"
              aria-label={`${label}: ${name}`}
              aria-expanded={expanded}
              title={label}
              onclick={() => preview = expanded ? undefined : { id: record.id, context: previewContext }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="8" cy="8" r="1.5" />
                <path d="m3 16 5-4 4 3 4-5 5 5" />
              </svg>
            </button>
          {/if}
        </div>
        {#if expanded && point && href}
          <div class="result-satellite-preview">
            <LocationPreview {...point} precision={record.precision} category={category.key} satellite />
            <a class="full-record" {href} onclick={event => openRecord(record.id, event)}>{tr('Open full record', $language)}</a>
          </div>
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
    display: flex; align-items: flex-start; gap: .6rem; flex: 1; min-width: 0;
    min-height: 62px; padding: .6rem .8rem; text-align: left; align-self: stretch;
  }
  button:hover, button.active, .preview-toggle[aria-expanded="true"] { background: var(--panel-hover); }
  img { width: 16px; height: 26px; flex: none; object-fit: contain; margin-top: 1px; }
  .row-copy { flex: 1; min-width: 0; display: block; }
  strong {
    display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font: 600 .875rem/1.35 var(--ui-font); margin: 0 0 .2rem;
  }
  .record-meta { display: block; color: var(--muted); font-size: .8125rem; line-height: 1.35; overflow-wrap: anywhere; }
  svg { flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .select-record svg { width: 12px; height: 12px; color: var(--muted); margin-top: 3px; }
  .preview-toggle { display: grid; place-items: center; width: 44px; height: 44px; flex: none; margin-right: .35rem; padding: 0; color: var(--muted); }
  .preview-toggle:hover, .preview-toggle[aria-expanded="true"] { color: var(--ink); }
  .preview-toggle svg { width: 18px; height: 18px; }
  .result-satellite-preview { padding: 0 .8rem .2rem; background: var(--panel); }
  .result-satellite-preview :global(.location-preview) { height: clamp(9rem, 30vw, 11rem); margin: 0; border-color: var(--line); }
  .full-record { display: inline-flex; align-items: center; min-height: 44px; color: var(--ink); font-size: .875rem; text-underline-offset: .2em; }
  button:focus-visible, .full-record:focus-visible { outline: 2px solid var(--ink); outline-offset: -3px; }
</style>
