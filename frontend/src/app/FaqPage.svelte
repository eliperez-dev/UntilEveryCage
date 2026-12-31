<script lang="ts">
  import { tick } from 'svelte';
  import { language, tr } from './language';
  let { section, returnMapHref = '#/map', latestReleaseId }: {
    section?: 'questions' | 'technology' | 'records' | 'contributions' | 'help' | undefined;
    returnMapHref?: string;
    latestReleaseId?: string | null | undefined;
  } = $props();
  const releaseDate = $derived(/^release-(\d{4}-\d{2}-\d{2})(?:$|-)/.exec(latestReleaseId ?? '')?.[1]);
  const releaseTime = $derived(releaseDate ? Date.parse(releaseDate) : NaN);
  const releaseLabel = $derived(Number.isFinite(releaseTime)
    ? new Intl.DateTimeFormat($language, { year: '2-digit', month: 'numeric', day: 'numeric', timeZone: 'UTC' }).format(releaseTime)
    : latestReleaseId ?? tr(latestReleaseId === null ? 'Unavailable' : 'Loading…', $language));
  const route = (path: string) => '#/' + path + (returnMapHref !== '#/map' ? (path.includes('?') ? '&' : '?') + 'map=' + encodeURIComponent(returnMapHref) : '');
  type Answer = { question: string; paragraphs: string[]; links?: { href: string; label: string }[]; release?: boolean };
  type Group = { id: string; title: string; alias?: string; answers: Answer[] };
  const groups: Group[] = $derived([
    { id: 'using-the-map', title: tr('Using the map', $language), answers: [
      { question: tr('Does the map include every facility?', $language), paragraphs: [tr('No. We’re still adding sources, and coverage varies by country and activity.', $language)] },
      { question: tr('Why can’t I find a facility I know about?', $language), paragraphs: [tr('Try fewer words or check your filters. Still missing? It may be listed differently or absent from our sources. You can suggest it in Community.', $language)] },
      { question: tr('Does a record mean a facility is operating now?', $language), paragraphs: [tr('No. A record reflects what its source reported at the time. You can check its dates and reported status. Some listed addresses are registered offices.', $language)] },
      { question: tr('How precise are the pins?', $language), paragraphs: [tr('You’ll find the method and precision in the record’s Location tab. Pins may use source coordinates, address matches or approximate locations. Records without a publishable location remain searchable.', $language)] },
    ] },
    { id: 'record-questions', title: tr('Records and data', $language), answers: [
      { question: tr('Where do the records come from?', $language), paragraphs: [tr('Our sources include government registers, licensing lists and inspection records. You’ll find the source, links and available dates in each record’s Source tab.', $language)] },
      { question: tr('How current are the records?', $language), paragraphs: [tr('A release is a dated version of the dataset and can include older records. You can check the available dates in each record’s Source tab.', $language)], release: true },
      { question: tr('Can I download and reuse the data?', $language), paragraphs: [tr('You’ll find CSV downloads and a public API in Data. Its Reuse and citation section covers credit, licensing and source-specific terms.', $language)], links: [{ href: route('database/downloads'), label: tr('Downloads', $language) }, { href: route('database/api'), label: tr('API', $language) }] },
    ] },
    { id: 'technology', alias: 'records', title: tr('Technology', $language), answers: [
      { question: tr('How do you source the data?', $language), paragraphs: [
        tr('We collect records from public registers, licensing lists and inspection reports. We save where each file came from and when we downloaded it.', $language),
        tr('Each file gets a checksum: a digital fingerprint that helps us identify the exact version we used and detect changes.', $language),
        tr('Different sources organize their records differently. We convert names, addresses and activities into a common format, check for missing information and formatting problems, and prepare eligible locations for the map.', $language),
        tr('We then publish a dated version of the dataset for searching, mapping and downloading. Each record keeps its source references so you can follow the evidence.', $language),
        tr('Our code and processing methods are open source. You can explore the steps on GitHub and check the available original sources yourself.', $language),
      ], links: [{ href: 'https://github.com/eliperez-dev/UntilEveryCage/tree/eli/v2', label: tr('Explore the code and methods', $language) }] },
      { question: tr('Technologies used', $language), paragraphs: [
        tr('We use Python to collect and process data. PostgreSQL, with PostGIS, stores the records and supports searches by location.', $language),
        tr('Rust and Axum run the API that supplies data to the website. The interface is built with Svelte, and MapLibre displays the map, pins and clusters.', $language),
      ], links: [{ href: 'https://github.com/eliperez-dev/UntilEveryCage/tree/eli/v2', label: tr('You can explore the code on GitHub.', $language) }] },
      { question: tr('Do you use visitor analytics?', $language), paragraphs: [
        tr('When enabled, Plausible receives public page types, basic action counts and the referring website. We do not send searches, map coordinates, record IDs, private links or form contents.', $language),
        tr('Plausible receives your IP address and browser information to estimate visits and location. We add no analytics cookies or persistent visitor ID, and respect Do Not Track and Global Privacy Control.', $language),
      ], links: [{ href: 'https://plausible.io/data-policy', label: tr('Plausible data policy', $language) }] },
    ] },
    { id: 'contributions', title: tr('Contributions', $language), answers: [
      { question: tr('When will my contribution appear?', $language), paragraphs: [tr('A moderator reviews posts and replies before they appear. Updates to facility records go through a separate evidence review.', $language)] },
    ] },
    { id: 'help', title: tr('Help, support and connect', $language), answers: [
      { question: tr('How do I report a correction or privacy concern?', $language), paragraphs: [tr('Choose Report a problem and include the record or post link and what needs changing. Please send sensitive details privately by email.', $language)], links: [{ href: route('contribute?type=correction'), label: tr('Report a problem', $language) }, { href: route('contribute?type=privacy_removal'), label: tr('Report a privacy concern', $language) }, { href: route('contribute/bug'), label: tr('report a bug', $language) }, { href: 'mailto:untileverycageproject@protonmail.com', label: tr('contact the project', $language) }] },
      { question: tr('How can I help or contact the project?', $language), paragraphs: [tr('You can help with evidence or code, or just get in touch.', $language)], links: [{ href: 'https://github.com/eliperez-dev/UntilEveryCage', label: 'GitHub' }, { href: 'https://discord.gg/wbdTHzAZ4b', label: tr('project Discord', $language) }, { href: 'https://ko-fi.com/untileverycageisempty', label: tr('support the project', $language) }, { href: 'mailto:untileverycageproject@protonmail.com', label: tr('contact the project', $language) }] },
    ] },
  ]);
  let content = $state<HTMLElement>();
  $effect(() => {
    const id = section;
    if (!id) return;
    void tick().then(() => {
      const target = id === 'questions' ? content : content?.querySelector<HTMLElement>('#' + (id === 'records' ? 'technology' : id));
      if (!target) return;
      if (id !== 'questions') for (const answer of target.querySelectorAll('details')) answer.open = true;
      target.scrollIntoView({ block: 'start' });
    });
  });
</script>

<section id="questions" class="faq-page" aria-labelledby="faq-title" bind:this={content}>
  <header>
    <h2 id="faq-title">{tr('FAQ', $language)}</h2>
  </header>
  {#each groups as group (group.id)}
    <section id={group.id} aria-labelledby={group.id + '-title'}>
      {#if group.alias}<span id={group.alias} aria-hidden="true"></span>{/if}
      <h3 id={group.id + '-title'}>{group.title}</h3>
      {#each group.answers as answer, index (index)}
        <details>
          <summary>{answer.question}</summary>
          {#each answer.paragraphs as paragraph}<p>{paragraph}</p>{/each}
          {#if answer.release}
            <p><strong>{tr('Newest release', $language)}:</strong> {#if releaseDate && Number.isFinite(releaseTime)}<time datetime={releaseDate}>{releaseLabel}</time>{:else}{releaseLabel}{/if}</p>
          {/if}
          {#if answer.links}
            <p class="answer-links">{#each answer.links as link, index}{#if index} · {/if}<a href={link.href} target={link.href.startsWith('https://') ? '_blank' : undefined} rel={link.href.startsWith('https://') ? 'noreferrer' : undefined}>{link.label}</a>{/each}</p>
          {/if}
        </details>
      {/each}
    </section>
  {/each}
</section>

<style>
  .faq-page { display: grid; gap: 1.75rem; padding-top: 1.35rem; }
  section, #records { scroll-margin-top: 1rem; }
  h2 { margin: 0 0 .45rem; font: 650 var(--about-section-size)/1.25 var(--ui-font); letter-spacing: -.02em; }
  h3 { margin: 0 0 .4rem; font: 600 1rem/1.3 var(--ui-font); }
  details { border-bottom: 1px solid var(--line); }
  summary { min-height: 2.75rem; padding: .65rem 0; box-sizing: border-box; color: var(--ink); font-weight: 500; cursor: pointer; }
  summary::marker { color: var(--ink-muted); }
  summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 3px; }
  p { margin: 0; color: var(--ink-secondary); }
  details > p { margin: 0 0 .75rem 1rem; }
  p + p { margin-top: .45rem; }
  a { color: var(--link); text-underline-offset: .2em; overflow-wrap: anywhere; }
</style>
