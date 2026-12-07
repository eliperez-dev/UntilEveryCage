<script lang="ts">
  import FaqPage from './FaqPage.svelte';
  import MapCoverage from './MapCoverage.svelte';
  import searchExample from '../assets/about/map-search.webp';
  import filtersExample from '../assets/about/map-filters.webp';
  import popupExample from '../assets/about/facility-popup.webp';
  import previewExample from '../assets/about/facility-preview.webp';
  import reportsExample from '../assets/about/aphis-reports.webp';
  import columnEExample from '../assets/about/column-e-fy2016.webp';
  import MapPinLegend from '../features/locations/MapPinLegend.svelte';
  import RecordActionIcon from '../features/search/RecordActionIcon.svelte';
  import { language, tr } from './language';
  import { serializeRoute, type AboutSection, type AboutTab } from './routeState';

  let { section = 'overview', tab, returnMapHref = '#/map' }: { section?: AboutSection; tab?: AboutTab | undefined; returnMapHref?: string } = $props();
  const activeTab = $derived(tab ?? (section === 'overview' || section === 'sources' ? 'how-to-use' : 'faq'));
  const tabHref = (nextTab: AboutTab) => serializeRoute({ kind: 'about', section: 'overview', tab: nextTab, ...(returnMapHref !== '#/map' ? { returnMapHref } : {}) });
  const faqSection = $derived(section === 'overview' || section === 'sources' ? undefined : section);
  let latestReleaseId = $state<string | null>();
  const columnERecord = '#/records/a03d8f95-3743-5de3-9a91-09947a3bfdb2?profile=official&release_id=release-2026-10-31';
</script>

{#snippet screenshot(src: string, label: string, description: string, width: number, height: number, focusSearch = false)}
  <figure class="guide-figure">
    <a class="screenshot" class:focus-search={focusSearch} href={src} target="_blank" rel="noopener noreferrer">
      <img {src} alt={tr(description, $language)} {width} {height} loading="lazy" decoding="async" />
    </a>
    <figcaption>{tr(label, $language)}</figcaption>
  </figure>
{/snippet}

<svelte:head>
  <title>{tr('About', $language)} · Until Every Cage</title>
  <meta name="description" content={tr('What Until Every Cage maps, how to read a record, and how to help improve the dataset.', $language)} />
</svelte:head>

<article class="about-page" aria-label={tr('About Until Every Cage', $language)}>
  <header id="overview" class="about-intro">
    <h1>{tr('About Until Every Cage is Empty', $language)}</h1>
    <p>{tr('We use public records to show where animals are bred, confined, used in research, and slaughtered. The map brings those records together so you can find a facility, check its sources, and share what you find.', $language)}</p>
    <p class="about-principles">
      <strong>{tr('Traceability and credibility come first.', $language)}</strong>
      {tr('Every record names its source and links to it where available.', $language)}
      <a href="https://github.com/eliperez-dev/UntilEveryCage" target="_blank" rel="noreferrer">{tr('Our code is fully open source', $language)}</a>
    </p>
  </header>

  <section class="about-coverage" aria-label={tr('What the map covers', $language)}>
    <MapCoverage mapHref={returnMapHref} compact onrelease={releaseId => latestReleaseId = releaseId} />
  </section>

  <nav class="about-tabs" aria-label={tr('About sections', $language)}>
    <a href={tabHref('how-to-use')} aria-current={activeTab === 'how-to-use' ? 'page' : undefined}>{tr('How to use', $language)}</a>
    <a href={tabHref('records')} aria-current={activeTab === 'records' ? 'page' : undefined}>{tr('Records', $language)}</a>
    <a href={tabHref('faq')} aria-current={activeTab === 'faq' ? 'page' : undefined}>{tr('FAQ', $language)}</a>
  </nav>

  {#if activeTab === 'how-to-use'}
  <div class="about-guide" aria-label={tr('How to use', $language)}>
    <section aria-labelledby="about-start">
      <h2 id="about-start">{tr('How to use the map', $language)}</h2>
      <p>{tr('Search for a facility, place, activity, or record ID. Open Filters to narrow the list by activity, country, or source. Filters apply as soon as you select them.', $language)}</p>
      <div class="guide-pair">
        {@render screenshot(searchExample, 'Search for “slaughterhouses in Ohio”', 'The search field contains “slaughterhouses in Ohio” above the results, with red slaughterhouse pins inside the outlined state.', 960, 720, true)}
        {@render screenshot(filtersExample, 'Animal keeping in Austria', 'Animal keeping and Austria are checked, with yellow pins visible on the map of Austria.', 960, 720, true)}
      </div>
    </section>

    <section aria-labelledby="about-share-map">
      <h2 id="about-share-map">{tr('Share a map view', $language)}</h2>
      <p>{tr('Copy the address from your browser or choose Copy link to this map view in Settings. The link opens the map at the same position and zoom with the same filters.', $language)}</p>
    </section>

    <section aria-labelledby="about-pins">
      <h2 id="about-pins">{tr('What the pins mean', $language)}</h2>
      <MapPinLegend />
    </section>
  </div>
  {:else if activeTab === 'records'}
  <div class="about-guide" aria-label={tr('Records', $language)}>

    <section aria-labelledby="about-evidence">
      <h2 id="about-evidence">{tr('Open and share a record', $language)}</h2>
      <p>
        {tr('Select a map pin for a short summary.', $language)}
        <span class="inline-action"><RecordActionIcon kind="pin" /></span>
        {tr('The pin button in a search result shows that facility on the map.', $language)}
        <span class="inline-action"><RecordActionIcon kind="preview" /></span>
        {tr('The magnifying glass opens the full record in a panel on the right.', $language)}
      </p>
      <div class="guide-pair">
        {@render screenshot(popupExample, 'Facility summary on the map', 'A white popup above the Ernest Fuchs KG pin shows a short summary and an Open full record link.', 1280, 730)}
        {@render screenshot(previewExample, 'The same facility in the record panel', 'The Ernest Fuchs KG record appears on the right with Previous, Next, Copy link, Open full page, and Close Record controls.', 1280, 730)}
      </div>
      <p>{tr('Use Previous and Next to browse the search results. In a narrow panel they appear as arrow buttons. Select Close Record or press Escape while focused in the panel to close it. Copy link shares this record, and Open full page opens it on its own page.', $language)}</p>
    </section>

    <section aria-labelledby="about-aphis">
      <h2 id="about-aphis">{tr('APHIS research reports', $language)}</h2>
      <div class="guide-pair report-overview">
        <div class="report-notes">
          <p>{tr('Select Research in Filters and open a facility’s Reports tab to see the available USDA Animal and Plant Health Inspection Service (APHIS) documents.', $language)}</p>
          <dl>
            <div><dt>{tr('Annual report', $language)}</dt><dd>{tr('The facility’s yearly account of how many animals it held or used, broken down by species and pain or distress category.', $language)}</dd></div>
            <div><dt>{tr('Inspection report', $language)}</dt><dd>{tr('A USDA inspector’s findings from a visit, including any animal welfare requirements the inspector found were unmet.', $language)}</dd></div>
          </dl>
        </div>
        {@render screenshot(reportsExample, 'Reports for Oklahoma State University', 'The Research filter is active. The record panel is scrolled to show Open report and Column E narrative links under Annual reports, followed by Inspection reports.', 1280, 950)}
      </div>
      <dl>
        <div>
          <dt>{tr('Column E narrative', $language)}</dt>
          <dd class="column-e-example">
            <div>
              <p>{tr('An attachment explaining what caused pain or distress and why appropriate pain relief would have affected the research or its results. It can also describe when animals died or were euthanized.', $language)}</p>
              <p>{tr('The 2016 narrative for the Merck Sharp and Dohme facility describes animals that died before euthanasia was possible and dogs that were euthanized after complications in a study.', $language)}</p>
              <p>{tr('In Reports, select Load more annual reports until FY2016 appears, then select Column E narrative.', $language)}</p>
              <p><a href={columnERecord}>{tr('Open the Merck Sharp and Dohme facility record', $language)}</a></p>
            </div>
            <img class="report-excerpt" src={columnEExample} alt={tr('Excerpt from the redacted FY2016 Column E narrative for the Merck Sharp and Dohme facility', $language)} width="960" height="560" loading="lazy" decoding="async" />
          </dd>
        </div>
      </dl>
      <p><a href="https://www.aphis.usda.gov/awa/annual-inspection-reports" target="_blank" rel="noreferrer">{tr('USDA guide to annual and inspection reports', $language)}</a> · <a href="https://www.aphis.usda.gov/sites/default/files/ar-guidance.pdf" target="_blank" rel="noreferrer">{tr('USDA Column E guidance', $language)}</a></p>
    </section>
  </div>

  {:else}
    <FaqPage {returnMapHref} section={faqSection} {latestReleaseId} />
  {/if}

</article>

<style>
  .about-page {
    --about-section-size: clamp(1.3rem, 2.35vw, 1.55rem);
    width: min(100% - 2.5rem, 56rem);
    margin: 0 auto;
    padding: clamp(1.25rem, 3vw, 2.25rem) 0 1.75rem;
    font-size: .875rem;
    line-height: 1.5;
  }
  .about-intro { margin: 0 0 1.35rem; }
  .about-coverage { margin-bottom: 1rem; }
  h1 { margin: 0 0 .55rem; font: 650 clamp(1.6rem, 3.5vw, 2.4rem)/1.12 var(--ui-font); letter-spacing: -.035em; }
  h2 { margin: 0 0 .45rem; font: 600 var(--about-section-size)/1.25 var(--ui-font); letter-spacing: -.02em; }
  p, dd { color: var(--ink-secondary); }
  p { margin: 0; }
  .about-intro .about-principles { margin-top: .45rem; }
  .about-principles strong { color: var(--ink); font-weight: 650; }
  a { color: var(--link); text-underline-offset: .2em; overflow-wrap: anywhere; }
  .about-tabs { display: flex; flex-wrap: wrap; gap: 0 1.4rem; border-bottom: 1px solid var(--line); }
  .about-tabs a { display: inline-flex; align-items: center; min-height: 2.75rem; color: var(--ink-secondary); text-decoration: none; border-bottom: 2px solid transparent; }
  .about-tabs a[aria-current="page"] { color: var(--ink); border-color: currentColor; }
  .about-tabs a:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  .about-guide { display: grid; gap: 1.35rem; padding-top: 1.35rem; }
  .about-guide > section { display: grid; gap: .6rem; align-items: start; }
  .about-guide h2 { margin: 0; }
  .guide-pair, .column-e-example { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .75rem; }
  .report-overview { align-items: start; }
  .report-notes { display: grid; gap: .6rem; }
  .column-e-example { align-items: start; }
  .column-e-example p + p { margin-top: .45rem; }
  dl { display: grid; gap: .55rem; margin: 0; }
  dt { font-weight: 600; }
  dd { margin: .15rem 0 0; }
  .guide-figure { margin: 0; }
  .screenshot { display: block; overflow: hidden; border: 1px solid var(--line); border-radius: .45rem; cursor: zoom-in; }
  .screenshot img { display: block; width: 100%; height: auto; }
  .focus-search { aspect-ratio: 6 / 5; }
  .focus-search img { width: 120%; max-width: none; }
  .report-excerpt { display: block; width: 100%; height: auto; border: 1px solid var(--line); border-radius: .45rem; }
  .inline-action { --record-action-icon-size: .95em; display: inline-flex; padding: .16em; vertical-align: -.22em; color: var(--ink); border: 1px solid var(--line); border-radius: .2em; }
  .guide-figure figcaption { margin-top: .35rem; color: var(--ink-muted); font-size: .75rem; }
  @media (max-width: 43rem) {
    .about-page { width: calc(100% - 1.5rem); padding-top: 1rem; }
    .guide-pair, .column-e-example { grid-template-columns: minmax(0, 1fr); }
  }
</style>
