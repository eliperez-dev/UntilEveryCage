<script lang="ts">
  import FaqPage from './FaqPage.svelte';
  import exampleRecord from '../assets/about/example-record.webp';
  import exampleMap from '../assets/about/example-map.webp';
  import { language, tr } from './language';
  import type { AboutSection } from './routeState';

  let { section = 'overview', returnMapHref = '#/map' }: { section?: AboutSection; returnMapHref?: string } = $props();
  const faqSection = $derived(section === 'overview' || section === 'sources' ? undefined : section);
</script>

<svelte:head>
  <title>{tr('About', $language)} · Until Every Cage</title>
  <meta name="description" content={tr('What Until Every Cage maps, how to read a record, and how to help improve the dataset.', $language)} />
</svelte:head>

<article class="about-page" aria-label={tr('About Until Every Cage', $language)}>
  <header id="overview" class="about-intro">
    <h1>{tr('About Until Every Cage is Empty', $language)}</h1>
    <p>{tr('We use public records to show where animals are bred, confined, used in research, and slaughtered. The map brings those records together so you can find a facility, check its sources, and share what you find.', $language)}</p>
  </header>

  <div class="about-guide">
    <section aria-labelledby="about-start">
      <div>
        <h2 id="about-start">{tr('How to use the map', $language)}</h2>
        <ol>
          <li>{tr('Search for a town, facility, or activity. Try “slaughterhouses in Ohio.”', $language)}</li>
          <li>{tr('Narrow your results by activity, country, or source.', $language)}</li>
          <li>{tr('Open a record to see why it’s listed, find its source, and check for reports and connections where available.', $language)}</li>
        </ol>
      </div>
      <figure class="guide-figure">
        <img src={exampleMap} alt={tr('Search map and Filters controls above numbered clusters on an example map', $language)} width="960" height="557" loading="lazy" decoding="async" />
        <figcaption>
          {tr('Example map', $language)}
          <span aria-hidden="true"> · </span>
          <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a>
          <span aria-hidden="true"> · </span>
          <a href="https://www.esri.com/" target="_blank" rel="noreferrer">Transportation © Esri</a>
          <span aria-hidden="true"> · </span>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
          <span aria-hidden="true"> · </span>
          <a href="https://protomaps.com/" target="_blank" rel="noreferrer">Protomaps</a>
        </figcaption>
      </figure>
    </section>

    <section aria-labelledby="about-evidence">
      <div>
        <h2 id="about-evidence">{tr('What a record tells you', $language)}</h2>
        <dl>
          <div>
            <dt>{tr('Why it’s listed', $language)}</dt>
            <dd>{tr('The Source tab identifies where the record came from. Use it to check what activity or registration the source documents. Current operations and specific practices need their own evidence.', $language)}</dd>
          </div>
          <div>
            <dt>{tr('Where it’s mapped', $language)}</dt>
            <dd>{tr('Some pins show an approximate area, such as a town or mailing locality. The Location tab explains the precision of the point.', $language)}</dd>
          </div>
          <div>
            <dt>{tr('What’s covered', $language)}</dt>
            <dd>{tr('Coverage varies by place and activity. A blank area can reflect gaps in the data or records we couldn’t map. Totals count records, and several records may refer to the same site.', $language)}</dd>
          </div>
        </dl>
      </div>
      <figure class="guide-figure">
        <img src={exampleRecord} alt={tr('The Source tab of an example record shows its establishment number, where the data came from, and an Open source button', $language)} width="720" height="611" loading="lazy" decoding="async" />
        <figcaption>{tr('Example facility record', $language)}</figcaption>
      </figure>
    </section>
  </div>

  <section class="about-direction" aria-labelledby="about-cite">
    <h2 id="about-cite">{tr('Cite the data', $language)}</h2>
    <p>{tr('Each download is a dated snapshot of the full published dataset. When sharing a finding, include the record link, original source, and release date so others can check it.', $language)}</p>
  </section>

  <section class="about-direction" aria-labelledby="about-next">
    <h2 id="about-next">{tr('Where we’re heading', $language)}</h2>
    <p>{tr('We aim to add sources, improve location accuracy, and make it easier to follow what changes between releases.', $language)}</p>
  </section>

  <FaqPage embedded {returnMapHref} section={faqSection} />

  <div class="about-support">
    <a href="mailto:untileverycageproject@protonmail.com">{tr('Contact', $language)}</a>
    <a href="https://linktr.ee/veganresource" target="_blank" rel="noreferrer">{tr('Vegan resources', $language)}</a>
  </div>
</article>

<style>
  .about-page { width: min(100% - 3rem, 64rem); margin: 0 auto; padding: clamp(2rem, 5vw, 4rem) 0 3rem; }
  .about-intro { margin: 0 0 clamp(1.75rem, 4vw, 2.75rem); }
  h1 { margin: 0 0 .85rem; font: 650 clamp(1.85rem, 4.5vw, 3.25rem)/1.06 var(--ui-font); letter-spacing: -.04em; }
  h2 { margin: 0 0 .65rem; font: 600 clamp(1.15rem, 2.2vw, 1.45rem)/1.25 var(--ui-font); letter-spacing: -.02em; }
  p, li, dd { color: var(--ink-secondary); }
  p { margin: 0; }
  .about-intro p { font-size: clamp(1rem, 2vw, 1.125rem); line-height: 1.55; }
  .about-support { display: flex; align-items: center; flex-wrap: wrap; gap: .45rem 1.25rem; }
  a { color: var(--link); text-underline-offset: .2em; overflow-wrap: anywhere; }
  .about-guide { display: grid; gap: clamp(1.5rem, 4vw, 2.5rem); padding: clamp(1.25rem, 3vw, 1.75rem) 0; border-block: 1px solid var(--line); }
  .about-guide > section { display: grid; grid-template-columns: minmax(0, .95fr) minmax(0, 1.05fr); gap: 1rem 3rem; align-items: start; }
  ol { margin: 0; padding-inline-start: 1.25rem; }
  li + li { margin-top: .65rem; }
  li::marker { color: var(--ink); }
  dl { display: grid; gap: .75rem; margin: 0; }
  dt { font-weight: 600; }
  dd { margin: .15rem 0 0; }
  .guide-figure { margin: 0; }
  .guide-figure img { display: block; width: 100%; height: auto; border: 1px solid var(--line); }
  .guide-figure figcaption { margin-top: .35rem; color: var(--ink-muted); font-size: .75rem; }
  .guide-figure figcaption a { color: inherit; }
  .about-direction { max-width: 54ch; margin: 1.75rem 0 0; }
  .about-support { margin: 0 0 1.25rem; }
  .about-support a { display: inline-flex; align-items: center; min-height: 2.75rem; }
  @media (max-width: 43rem) {
    .about-page { width: calc(100% - 2rem); padding-top: 1.5rem; }
    .about-guide > section { grid-template-columns: minmax(0, 1fr); }
  }
</style>
