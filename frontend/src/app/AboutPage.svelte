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
  const guideHref = (path: string) => '#/' + path + (returnMapHref !== '#/map' ? (path.includes('?') ? '&' : '?') + 'map=' + encodeURIComponent(returnMapHref) : '');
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
    <p>{tr('We use public records to show where animals are bred, confined, used in research, and slaughtered.', $language)}</p>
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
    <a href={tabHref('reports')} aria-current={activeTab === 'reports' ? 'page' : undefined}>{tr('Reports', $language)}</a>
    <a href={tabHref('connections')} aria-current={activeTab === 'connections' ? 'page' : undefined}>{tr('Connections', $language)}</a>
    <a href={tabHref('contribute')} aria-current={activeTab === 'contribute' ? 'page' : undefined}>{tr('Contribute', $language)}</a>
    <a href={tabHref('faq')} aria-current={activeTab === 'faq' ? 'page' : undefined}>{tr('FAQ', $language)}</a>
  </nav>

  {#if activeTab === 'how-to-use'}
  <div class="about-guide" aria-label={tr('How to use', $language)}>
    <section aria-labelledby="about-pins">
      <h2 id="about-pins">{tr('What the pins mean', $language)}</h2>
      <MapPinLegend />
    </section>

    <section aria-labelledby="about-start">
      <h2 id="about-start">{tr('How to use the map', $language)}</h2>
      <p>{tr('Search by facility, place, activity or record ID. Use Filters to narrow by activity, country or source.', $language)}</p>
      <div class="guide-pair">
        {@render screenshot(searchExample, 'Search for “slaughterhouses in Ohio”', 'The search field contains “slaughterhouses in Ohio” above the results, with red slaughterhouse pins inside the outlined state.', 960, 720, true)}
        {@render screenshot(filtersExample, 'Animal keeping in Austria', 'Animal keeping and Austria are checked, with yellow pins visible on the map of Austria.', 960, 720, true)}
      </div>
    </section>

    <section aria-labelledby="about-evidence">
      <h2 id="about-evidence">{tr('Open and share a record', $language)}</h2>
      <p>
        {tr('Click a pin for a summary.', $language)}
        <span class="inline-action"><RecordActionIcon kind="pin" /></span>
        {tr('The pin button finds a search result on the map.', $language)}
        <span class="inline-action"><RecordActionIcon kind="preview" /></span>
        {tr('The magnifying glass opens the record.', $language)}
      </p>
      <div class="guide-pair">
        {@render screenshot(popupExample, 'Facility summary on the map', 'A white popup above the Ernest Fuchs KG pin shows a short summary and an Open full record link.', 1280, 730)}
        {@render screenshot(previewExample, 'The same facility in the record panel', 'The Ernest Fuchs KG record appears on the right with Previous, Next, Copy link, Open full page, and Close Record controls.', 1280, 730)}
      </div>
      <p>{tr('Browse with Previous and Next. Copy link shares the record; Open full page opens it separately. Use Close Record, or press Escape while in the panel.', $language)}</p>
    </section>
  </div>
  {:else if activeTab === 'reports'}
  <div class="about-guide" aria-label={tr('Reports', $language)}>
    <section aria-labelledby="about-aphis">
      <h2 id="about-aphis">{tr('APHIS research reports', $language)}</h2>
      <div class="guide-pair report-overview">
        <div class="report-notes">
          <p>{tr('Choose Research in Filters, then open a facility’s Reports tab for USDA Animal and Plant Health Inspection Service (APHIS) documents.', $language)}</p>
          <dl>
            <div><dt>{tr('Annual report', $language)}</dt><dd>{tr('A yearly count of animals held or used, by species and pain or distress category.', $language)}</dd></div>
            <div><dt>{tr('Inspection report', $language)}</dt><dd>{tr('A USDA inspector’s findings, including unmet animal welfare requirements.', $language)}</dd></div>
          </dl>
        </div>
        {@render screenshot(reportsExample, 'Reports for Oklahoma State University', 'The Research filter is active. The record panel is scrolled to show Open report and Column E narrative links under Annual reports, followed by Inspection reports.', 1280, 950)}
      </div>
      <dl>
        <div>
          <dt>{tr('Column E narrative', $language)}</dt>
          <dd class="column-e-example">
            <div>
              <p>{tr('An explanation of pain or distress without appropriate relief because relief would affect the research or its results.', $language)}</p>
              <p>{tr('Merck Sharp and Dohme’s FY2016 narrative describes animals that died before euthanasia was possible, and dogs euthanized after study complications.', $language)}</p>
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

  {:else if activeTab === 'connections'}
  <div class="about-guide" aria-label={tr('Connections', $language)}>
    <section aria-labelledby="about-connections">
      <h2 id="about-connections">{tr('Connections in a record', $language)}</h2>
      <p>{tr('Open a record’s Connections tab when it is available. Facility links open another record; organizations appear as names. If no connections are found, the tab is hidden. That does not mean no real-world relationship exists.', $language)}</p>
      <figure class="guide-figure">
        <div class="guide-placeholder" role="img" aria-label={tr('Placeholder for a connection list illustration. No real records or relationships are shown.', $language)}><span>{tr('Placeholder: connection list', $language)}</span></div>
        <figcaption>{tr('Connection list illustration to be added', $language)}</figcaption>
      </figure>
    </section>
    <section aria-labelledby="about-read-connection">
      <h2 id="about-read-connection">{tr('Read a connection', $language)}</h2>
      <p>{tr('Each row names the relationship and labels it Exact source or Inferred. Exact source means the source states the relationship or supplies an explicit identifier. Inferred means records were matched using fixed rules.', $language)}</p>
      <p>{tr('An inference score describes that match. It is not a measured probability or proof of ownership, identity or supply-chain control.', $language)}</p>
    </section>
    <section aria-labelledby="about-connection-evidence">
      <h2 id="about-connection-evidence">{tr('Check the evidence', $language)}</h2>
      <p>{tr('On the full record, read Method and evidence for the method, source IDs, observed date, matching signals and contradiction count. Check the record’s Source tab for available source links.', $language)}</p>
      <figure class="guide-figure">
        <div class="guide-placeholder" role="img" aria-label={tr('Placeholder for a connection evidence illustration. No real source evidence is shown.', $language)}><span>{tr('Placeholder: method and evidence', $language)}</span></div>
        <figcaption>{tr('Evidence illustration to be added', $language)}</figcaption>
      </figure>
    </section>
  </div>
  {:else if activeTab === 'contribute'}
  <div class="about-guide" aria-label={tr('Contribute', $language)}>
    <section aria-labelledby="about-contribute">
      <h2 id="about-contribute">{tr('What you can share', $language)}</h2>
      <p>{tr('Suggest a facility, add evidence to a record, or share a question, idea or note. Choose Report a problem for corrections, duplicates or privacy concerns.', $language)}</p>
      <p><a href={guideHref('contribute')}>{tr('Contribute', $language)}</a> · <a href={guideHref('community')}>{tr('Community', $language)}</a> · <a href={guideHref('contribute?type=privacy_removal')}>{tr('Report a privacy concern', $language)}</a></p>
    </section>
    <section aria-labelledby="about-contribute-public">
      <h2 id="about-contribute-public">{tr('Choose what’s public', $language)}</h2>
      <p>{tr('Post my contribution to the community board is checked by default. Uncheck it to keep your contribution off the public board. Moderators review public posts and replies before they appear.', $language)}</p>
      <p>{tr('Moderators can read your original submission. Evidence and general posts also offer a private supporting note, which stays out of the public version. Send sensitive details privately to the project.', $language)}</p>
      <p><a href="mailto:untileverycageproject@protonmail.com">{tr('contact the project', $language)}</a></p>
    </section>
    <section aria-labelledby="about-contribute-name">
      <h2 id="about-contribute-name">{tr('Your name and email', $language)}</h2>
      <p>{tr('Leave Public username blank to appear as Anonymous. Email is optional and kept out of your public post; it lets us follow up. Neither field verifies your identity.', $language)}</p>
      <p>{tr('Anonymous posting hides your name from other readers; it does not make your connection anonymous.', $language)}</p>
    </section>
    <section aria-labelledby="about-contribute-next">
      <h2 id="about-contribute-next">{tr('After you submit', $language)}</h2>
      <p>{tr('Keep your tracking link private so you can check the review status. Publishing a post does not automatically change the map. Public posts can remain after private submission details and tracking expire.', $language)}</p>
      <p><a href={guideHref('contribution-status')}>{tr('Track a submission', $language)}</a></p>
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
  .about-tabs { display: flex; flex-wrap: wrap; gap: 0 .8rem; border-bottom: 1px solid var(--line); }
  .about-tabs a { display: inline-flex; align-items: center; min-height: 3.25rem; max-width: 100%; box-sizing: border-box; padding: .45rem .6rem; font-size: 1.125rem; font-weight: 600; color: var(--ink-secondary); text-decoration: none; border-bottom: 3px solid transparent; }
  .about-tabs a[aria-current="page"] { color: var(--ink); border-color: currentColor; }
  .about-tabs a:hover, .about-tabs a:focus-visible { color: var(--ink); background: var(--panel-hover); }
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
  .guide-placeholder { display: grid; place-items: center; box-sizing: border-box; aspect-ratio: 16 / 9; padding: 1.5rem; border: 1px dashed var(--line-strong); border-radius: .45rem; background: var(--page-raised); color: var(--ink-secondary); text-align: center; }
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
