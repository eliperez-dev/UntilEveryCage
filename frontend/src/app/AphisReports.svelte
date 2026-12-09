<script lang="ts">
  import { sourceLinkLabel } from '../features/locations/sourceLinks';
  import { untrack, type Snippet } from 'svelte';
  import { language, tr } from './language';
  import { APHIS_INSPECTION_SEARCH_URL, AphisReportsRepository, canHaveAphisAnnualReports, isAphisRelevant, type AphisReportKind } from '../api/AphisReportsRepository';
  import type { LocalProfile } from '../api/LocalLocationRepository';
  import type { LocationSourceFacts } from '../domain/location';
  import type { PublicAphisReportLink } from '../api/publicGraphSchema';

  let { facilityId, releaseId, profile, sourceId, sourceFacts, children, onreferences }: {
    facilityId: string; releaseId: string; profile: LocalProfile; sourceId?: string | undefined; sourceFacts?: LocationSourceFacts | undefined; children?: Snippet;
    onreferences?: (result: { facilityId: string; releaseId: string; profile: LocalProfile; rows: readonly PublicAphisReportLink[] }) => void;
  } = $props();

  type ReportList = {
    rows: readonly PublicAphisReportLink[];
    cursor: string | null;
    visited: Set<string | null>;
    visibleCount: number;
    loading: boolean;
    error: boolean;
  };

  const repository = new AphisReportsRepository();
  const reportsPerPage = 5;
  const maxAnnualRequestsPerBatch = 6;
  const groups = [
    { kind: 'annual_reports', title: 'Annual reports', empty: 'No annual reports found.' },
    { kind: 'inspections', title: 'Inspection reports', empty: 'No inspection reports found.' },
  ] as const;
  const newList = (): ReportList => ({ rows: [], cursor: null, visited: new Set(), visibleCount: reportsPerPage, loading: true, error: false });
  let lists = $state<Record<AphisReportKind, ReportList>>({ annual_reports: newList(), inspections: newList() });
  const relevant = $derived(isAphisRelevant(sourceId, sourceFacts));
  const annualApplicable = $derived(canHaveAphisAnnualReports(sourceId, sourceFacts));
  let controller: AbortController | undefined;

  async function fetchBatch(kind: AphisReportKind, active: AbortController) {
    if (active.signal.aborted) return;
    const list = lists[kind];
    const annual = kind === 'annual_reports';
    const requestLimit = annual ? maxAnnualRequestsPerBatch : 1;
    try {
      for (let request = 0; request < requestLimit; request += 1) {
        const cursor = list.cursor;
        if (annual && (list.rows.length >= list.visibleCount || list.visited.has(cursor))) break;
        // A released report can fill only part of the first annual page. The
        // cursor then leads into APHIS history at the same upstream page size.
        const page = await repository.page(facilityId, profile, kind, releaseId, reportsPerPage, cursor ?? undefined, active.signal);
        if (active.signal.aborted) return;
        const rows = new Map(list.rows.map(row => [row.reference_id, row]));
        for (const row of page.data) rows.set(row.reference_id, row);
        list.rows = [...rows.values()];
        if (annual) list.visited.add(cursor);
        list.cursor = page.nextCursor === cursor || list.visited.has(page.nextCursor) ? null : page.nextCursor;
        if (!list.cursor) break;
      }
    } catch {
      if (!active.signal.aborted) list.error = true;
    } finally {
      if (!active.signal.aborted) {
        list.loading = false;
        onreferences?.({ facilityId, releaseId, profile, rows: [...lists.annual_reports.rows, ...lists.inspections.rows] });
      }
    }
  }

  function loadMore(kind: AphisReportKind) {
    const list = lists[kind];
    if (!controller || list.loading) return;
    if (kind === 'annual_reports' && !list.error) {
      list.visibleCount = Math.min(list.visibleCount, list.rows.length) + reportsPerPage;
    }
    list.loading = true;
    list.error = false;
    void fetchBatch(kind, controller);
  }

  $effect(() => {
    if (!relevant || !facilityId || !releaseId || !profile) return;
    const active = new AbortController();
    controller = active;
    lists = { annual_reports: newList(), inspections: newList() };
    // Give inspections the shared upstream slot before fetching annual history.
    const includeAnnual = annualApplicable;
    untrack(() => {
      onreferences?.({ facilityId, releaseId, profile, rows: [] });
      void fetchBatch('inspections', active).then(() => {
        if (includeAnnual) return fetchBatch('annual_reports', active);
      });
    });
    return () => { active.abort(); };
  });
</script>

{#if relevant}
  <section class="aphis-reports" aria-labelledby="aphis-reports-heading">
    <h2 id="aphis-reports-heading">{tr('APHIS reports', $language)}</h2>
    {#each groups.filter(group => group.kind === 'inspections' || annualApplicable) as group (group.kind)}
      {@const list = lists[group.kind]}
      {@const visible = group.kind === 'annual_reports' ? list.rows.slice(0, list.visibleCount) : list.rows}
      <section aria-label={tr(group.title, $language)}>
        <h3>{tr(group.title, $language)}</h3>
        {#if visible.length}
          <ul>
            {#each visible as reference (reference.reference_id)}
              <li>
                <span>{reference.evidence_type === 'annual_reports' ? `${tr('Annual report', $language)} · FY${reference.event_period}` : `${tr('Inspection', $language)} · ${reference.event_date}`}</span>
                {#if reference.report_url}<a href={reference.report_url} target="_blank" rel="noopener noreferrer">{sourceLinkLabel(reference.report_url, tr('Open report', $language), tr('Download report', $language))}</a>{/if}
                {#if reference.column_e_url}<a href={reference.column_e_url} target="_blank" rel="noopener noreferrer">{sourceLinkLabel(reference.column_e_url, tr('Column E narrative', $language), tr('Download Column E narrative', $language))}</a>{/if}
                {#if group.kind === 'annual_reports' && !reference.report_url && !reference.column_e_url}<a href={reference.source_url} target="_blank" rel="noopener noreferrer">{tr('Open APHIS source page', $language)}</a>{/if}
              </li>
            {/each}
          </ul>
        {/if}
        {#if list.loading}
          <p role="status">{tr('Loading reports…', $language)}</p>
        {:else if list.error}
          <p role="alert">{tr('Reports could not be loaded.', $language)} <button type="button" onclick={() => loadMore(group.kind)}>{tr('Retry', $language)}</button></p>
        {:else if list.cursor || visible.length < list.rows.length}
          <button type="button" onclick={() => loadMore(group.kind)}>{tr('Load more', $language)} {tr(group.title, $language).toLocaleLowerCase()}</button>
        {:else if !list.rows.length}
          <p>{tr(group.empty, $language)}</p>
        {/if}
        {#if group.kind === 'inspections' && !list.loading && (list.error || !list.rows.length || list.rows.some(row => !row.report_url))}
          <p><a href={APHIS_INSPECTION_SEARCH_URL} target="_blank" rel="noopener noreferrer">{tr('Search USDA inspection reports', $language)}</a></p>
        {/if}
      </section>
    {/each}
    {@render children?.()}
  </section>
{/if}

<style>
  .aphis-reports { padding-block: .9rem; border-top: 1px solid var(--line); color: var(--ink); }
  h2 { margin: 0 0 .65rem; font: 650 1.0625rem/1.4 var(--ui-font); }
  h3 { margin: .65rem 0 .25rem; font: 600 .9375rem/1.4 var(--ui-font); }
  p { margin: .3rem 0; color: var(--ink-secondary); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { display: flex; flex-wrap: wrap; align-items: baseline; gap: .25rem .8rem; padding: .45rem 0; border-bottom: 1px solid var(--line); }
  li span { flex: 1 0 10rem; }
  a, button { color: var(--link); text-decoration: underline; text-underline-offset: .2em; }
  button { min-height: 44px; border: 0; padding: 0 .25rem; background: transparent; font: inherit; cursor: pointer; }
  button:focus-visible, a:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
</style>
