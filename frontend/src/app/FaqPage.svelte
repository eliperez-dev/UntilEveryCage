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
      { question: tr('Does the map include every facility?', $language), paragraphs: [tr('Not yet. We map what the available sources cover, so a blank area doesn’t mean there are no facilities.', $language)] },
      { question: tr('Why can’t I find a facility I know about?', $language), paragraphs: [tr('Try fewer words or check your filters. Still missing? It may be listed differently or absent from our sources. You can suggest it in Community.', $language)] },
      { question: tr('Does a record mean a facility is operating now?', $language), paragraphs: [tr('Not necessarily. Check the record’s source, dates and status to see what was reported. A listed address may be an office rather than an operating site.', $language)] },
      { question: tr('How precise are the pins?', $language), paragraphs: [tr('You’ll find the precision in each record’s location details. Pins may use source coordinates, address matches or approximate locations. Records without a publishable location are still searchable.', $language)] },
    ] },
    { id: 'record-questions', title: tr('Records and data', $language), answers: [
      { question: tr('Where do the records come from?', $language), paragraphs: [tr('You can check a record’s Source tab for its source, links and dates. Government records can be outdated or wrong. Source origin, project review and publication are separate; publishing a record doesn’t verify every claim.', $language)] },
      { question: tr('Can I download records or use them from a script?', $language), paragraphs: [tr('Yes, you can. Head to Data for CSV downloads and the public API. Both use a selected dataset release.', $language)], links: [{ href: route('database/downloads'), label: tr('Downloads', $language) }, { href: route('database/api'), label: tr('API', $language) }] },
    ] },
    { id: 'contributions', title: tr('Contributions', $language), answers: [
      { question: tr('What can I contribute?', $language), paragraphs: [tr('You can suggest a facility, add evidence, or share a question, idea or note in Community.', $language)], links: [{ href: route('community'), label: tr('Community', $language) }] },
      { question: tr('Will my post or reply appear immediately?', $language), paragraphs: [tr('A moderator will review your post or reply before it appears. Approval to post still doesn’t mean every claim has been verified.', $language)] },
      { question: tr('Does an approved Community post change the map?', $language), paragraphs: [tr('Not automatically. We review updates to facility records separately from publishing Community posts.', $language)] },
      { question: tr('How do I track a submission, and is email required?', $language), paragraphs: [tr('Keep your private tracking link so you can check back. Email is optional and stays off your public post; it lets us follow up.', $language)], links: [{ href: route('contribution-status'), label: tr('Track a submission', $language) }] },
    ] },
    { id: 'technology', alias: 'records', title: tr('Technology', $language), answers: [
      { question: tr('How does the website work?', $language), paragraphs: [
        tr('We use Python to collect and standardize public datasets, keeping source links, retrieval dates and SHA-256 file checksums.', $language),
        tr('We store records and locations in PostgreSQL and PostGIS. A Rust API serves them; MapLibre draws the map. Address-based coordinates carry a precision label, and you can search records without a pin.', $language),
      ] },
      { question: tr('What are releases?', $language), paragraphs: [tr('You can think of a release as a dated dataset version. The map, search and downloads use the same one.', $language)], release: true },
      { question: tr('Do shared links keep my language choice?', $language), paragraphs: [tr('Yes, your links keep their language. A link’s language takes priority over your saved choice and supported browser language.', $language)] },
    ] },
    { id: 'help', title: tr('Help, support and connect', $language), answers: [
      { question: tr('How do I report a correction or privacy concern?', $language), paragraphs: [tr('You can choose Report a problem and include the record or post link. For sensitive details, please contact us privately.', $language)], links: [{ href: route('contribute?type=correction'), label: tr('Report a problem', $language) }, { href: route('contribute?type=privacy_removal'), label: tr('Report a privacy concern', $language) }, { href: route('contribute/bug'), label: tr('report a bug', $language) }, { href: 'mailto:untileverycageproject@protonmail.com', label: tr('contact the project', $language) }] },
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
