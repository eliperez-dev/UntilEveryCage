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
      { question: tr('Does the map include every facility?', $language), paragraphs: [tr('No. Coverage depends on the sources available for each country and activity. An empty area is not evidence that no facilities exist there. The coverage statistics describe the selected public dataset.', $language)] },
      { question: tr('Why can’t I find a facility I know about?', $language), paragraphs: [tr('It may be missing from our sources, listed under another name, excluded by your filters, or recorded without a publishable location. Try fewer words and check the country, activity and source filters. You can suggest a missing facility through Community.', $language)] },
      { question: tr('Does a record mean a facility is operating now?', $language), paragraphs: [tr('A record shows what a source reported at a particular time. It does not by itself confirm that a facility is still operating, that a listed address is an operating site, or that every activity still takes place there. Check the source, dates and status shown in the record.', $language)] },
      { question: tr('How precise are the pins?', $language), paragraphs: [tr('Location precision varies. A record may have source-reported coordinates, a geocoded point, or an approximate location. Read its location details before interpreting a pin as a precise site. Records without an eligible location remain searchable without a pin.', $language)] },
      { question: tr('What do the numbers in map clusters count?', $language), paragraphs: [tr('They count mapped records grouped together at that zoom level, not animals. Zoom in to separate the cluster. Different source records can refer to the same physical site.', $language)] },
      { question: tr('What can I type into search?', $language), paragraphs: [tr('Try a facility name, place, activity or record ID. Text search can match several words in a different order, partial words and unaccented spellings. Similar matches are labeled. Record IDs remain exact, and selected filters still apply.', $language)] },
      { question: tr('Why is a search slow or unable to finish?', $language), paragraphs: [tr('Broad searches, especially searches for similar spellings, can take longer. Use a longer name or add a country, activity or source filter. Results can appear before the complete count and map matching finish. Use Retry if a request fails.', $language)] },
      { question: tr('Why do the list and map show different numbers?', $language), paragraphs: [tr('The list can include records without a publishable pin. It also loads in pages, while map matching may still be running. Check the displayed counts and active filters before comparing the visible list with the map.', $language)] },
      { question: tr('Do I have to share my device location?', $language), paragraphs: [tr('No. You can pan the map or search for a place without sharing your device location.', $language)], links: [{ href: route('about?tab=how-to-use'), label: tr('Open the map guide', $language) }] },
    ] },
    { id: 'record-questions', title: tr('Records and data', $language), answers: [
      { question: tr('Where do the records come from?', $language), paragraphs: [tr('Open a record’s Source tab to see the named source and the available links and dates. Government origin, project review and publication are separate properties. A public source can still contain incomplete, outdated or incorrect information.', $language)] },
      { question: tr('What do the activity labels mean?', $language), paragraphs: [tr('Activity labels help organize different source classifications into searchable categories. They are interpretations of the available source information. Check the record’s classification and Source tab for the underlying wording and codes where available.', $language)] },
      { question: tr('Can more than one record describe the same site?', $language), paragraphs: [tr('Yes. Different sources, registrations or reporting periods can describe the same physical site. Record totals are not a globally deduplicated count of premises. Report a suspected duplicate with the relevant record links.', $language)] },
      { question: tr('How do I share the evidence behind a record?', $language), paragraphs: [tr('Use Copy link in the record panel or open its full page and share that address. Include the source and dates when discussing a finding. A record link and a link to a map view serve different purposes.', $language)] },
      { question: tr('Where can I find APHIS research reports?', $language), paragraphs: [tr('For records with available APHIS documents, open the facility’s Reports tab. The Records guide explains annual reports, inspection reports and Column E narratives, with examples.', $language)], links: [{ href: route('about?tab=records'), label: tr('Open the records guide', $language) }] },
      { question: tr('Can I download records or use them from a script?', $language), paragraphs: [tr('Open Data for CSV downloads and the public API reference. Check the selected release, profile, available filters and source context before using the results.', $language)], links: [{ href: route('database/downloads'), label: tr('Downloads', $language) }, { href: route('database/api'), label: tr('API', $language) }] },
    ] },
    { id: 'contributions', title: tr('Contributions', $language), answers: [
      { question: tr('What can I contribute?', $language), paragraphs: [tr('In Community, choose Contribute to suggest a new facility, add evidence to an existing record, or start a general discussion. General posts can be questions, ideas or notes. Use Report a problem for corrections, duplicates, privacy or removal requests, and website bugs.', $language)], links: [{ href: route('community'), label: tr('Community', $language) }] },
      { question: tr('Will my post or reply appear immediately?', $language), paragraphs: [tr('No. Posts and replies are reviewed before appearing publicly. If public posting is enabled for your contribution, a moderator can approve a public version. Keep a copy of your submission and save its private tracking link.', $language)] },
      { question: tr('Does an approved Community post change the map?', $language), paragraphs: [tr('Publishing a Community contribution and changing the curated facility dataset are separate decisions. A published post or reply does not automatically add or update a map record.', $language)] },
      { question: tr('How do I track a submission, and is email required?', $language), paragraphs: [tr('Save the private tracking link after submitting, then open it directly or use Track a submission in Community. Email is optional and is not displayed in your public post. It allows project follow-up; submission-status emails are available when email updates are enabled.', $language)], links: [{ href: route('contribution-status'), label: tr('Track a submission', $language) }] },
      { question: tr('Are public usernames verified?', $language), paragraphs: [tr('Ordinary public usernames are display names, not verified identities. A moderator badge identifies a post or reply made through an authorized project operator credential.', $language)] },
    ] },
    { id: 'technology', alias: 'records', title: tr('Technology', $language), answers: [
      { question: tr('How does the website work?', $language), paragraphs: [
        tr('We use Python to collect public datasets. We keep the original files, their links, the dates we got them, and a SHA-256 checksum to identify each file. Every source organizes its data differently, so we put the fields into a common format and check them before import.', $language),
        tr('PostgreSQL and PostGIS store the records and map locations. If a source lacks usable coordinates, we can look up an address or town and record how precise the result is. You can still search for records that don’t have a pin.', $language),
        tr('The Rust API serves the records and MapLibre draws the pins and clusters. To see where a record came from, open its Source tab.', $language),
      ] },
      { question: tr('What are releases?', $language), paragraphs: [tr('A release is a dated edition of the public dataset. It gives the map, search, and downloads a shared version. When we publish a new edition, it gets its own release ID.', $language)], release: true },
      { question: tr('Do shared links keep my language choice?', $language), paragraphs: [tr('Yes. The language in a shared link takes priority. Without a language in the link, the site uses your saved choice or a supported browser language. You can change it with the Language button in the header.', $language)] },
    ] },
    { id: 'help', title: tr('Help, support and connect', $language), answers: [
      { question: tr('How do I report a correction or privacy concern?', $language), paragraphs: [tr('Use Report a problem and include the relevant record or contribution link. Do not post private addresses, personal contact details or sensitive supporting evidence in a public discussion. You can contact the project privately for a location-removal concern.', $language)], links: [{ href: route('contribute?type=privacy_removal'), label: tr('Report a privacy concern', $language) }, { href: 'mailto:untileverycageproject@protonmail.com', label: tr('contact the project', $language) }] },
      { question: tr('How long does review take?', $language), paragraphs: [tr('Review time varies with the submission and moderator availability. Check your private tracking link for its current status. If the intake limit is reached, keep a copy of your text and try again later.', $language)] },
      { question: tr('How do I report a website problem?', $language), paragraphs: [tr('Include what you were trying to do, what happened and the relevant page link. Keep private tracking links, email addresses and other sensitive details out of public issue reports.', $language)], links: [{ href: route('contribute/bug'), label: tr('report a bug', $language) }, { href: 'mailto:untileverycageproject@protonmail.com', label: tr('contact the project', $language) }] },
      { question: tr('How can I help or contact the project?', $language), paragraphs: [tr('You can help with code, report an issue, contribute evidence, or get in touch with the project.', $language)], links: [{ href: 'https://github.com/eliperez-dev/UntilEveryCage', label: 'GitHub' }, { href: 'https://discord.gg/wbdTHzAZ4b', label: tr('project Discord', $language) }, { href: 'https://ko-fi.com/untileverycageisempty', label: tr('support the project', $language) }, { href: 'mailto:untileverycageproject@protonmail.com', label: tr('contact the project', $language) }] },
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
    <p>{tr('Find answers about searching the map, reading records, and taking part in the project.', $language)}</p>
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
