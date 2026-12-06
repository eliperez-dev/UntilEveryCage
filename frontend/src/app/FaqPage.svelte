<script lang="ts">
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
  const context = $derived(returnMapHref !== '#/map' ? `?map=${encodeURIComponent(returnMapHref)}` : '');
  const route = (path: string) => `#/${path}${context ? `${path.includes('?') ? '&' : '?'}map=${encodeURIComponent(returnMapHref)}` : ''}`;
  $effect(() => {
    const id = section;
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
  });
</script>
<section id="questions" class="faq-page" aria-labelledby="faq-title">
  <h2 id="faq-title">{tr('FAQ', $language)}</h2>
  <section id="contributions" aria-labelledby="contributions-title">
    <h3 id="contributions-title">{tr('Contributions', $language)}</h3>
    <p>{tr('In Community, choose Contribute. Use New facility to suggest a site or Evidence to add material to an existing record. Use Report a problem for corrections, duplicates, privacy or removal requests, and website bugs.', $language)}</p>
    <p>{tr('If you leave public posting enabled, a moderator can approve your facility suggestion or evidence as a Community topic. Replies also go through moderation before they appear. Changes to the map go through a separate review.', $language)}</p>
    <p>{tr('Save the private tracking link you receive after submitting. You can open it directly or paste it into Track a submission. Leave an email if you want follow-up.', $language)}</p>
  </section>
  <section id="technology" aria-labelledby="technology-title">
    <span id="records" aria-hidden="true"></span>
    <h3 id="technology-title">{tr('Technology', $language)}</h3>
    <p>{tr('We use Python to collect public datasets. We keep the original files, their links, the dates we got them, and a SHA-256 checksum to identify each file. Every source organizes its data differently, so we put the fields into a common format and check them before import.', $language)}</p>
    <p>{tr('PostgreSQL and PostGIS store the records and map locations. If a source lacks usable coordinates, we can look up an address or town and record how precise the result is. You can still search for records that don’t have a pin.', $language)}</p>
    <p>{tr('The Rust API serves the records and MapLibre draws the pins and clusters. To see where a record came from, open its Source tab.', $language)}</p>
  </section>
  <section aria-labelledby="releases-title">
    <h3 id="releases-title">{tr('What are releases?', $language)}</h3>
    <p>{tr('A release is a dated edition of the public dataset. It gives the map, search, and downloads a shared version. When we publish a new edition, it gets its own release ID.', $language)}</p>
    <p><strong>{tr('Newest release', $language)}:</strong> {#if releaseDate && Number.isFinite(releaseTime)}<time datetime={releaseDate}>{releaseLabel}</time>{:else}{releaseLabel}{/if}</p>
  </section>
  <section id="help" aria-labelledby="help-title">
    <h3 id="help-title">{tr('Help, support and connect', $language)}</h3>
    <p>{tr('For a website problem,', $language)} <a href={route('contribute/bug')}>{tr('report a bug', $language)}</a> {tr('or', $language)} <a href="mailto:untileverycageproject@protonmail.com">{tr('contact the project', $language)}</a>.</p>
    <p>{tr('Code contributions and issues are on', $language)} <a href="https://github.com/eliperez-dev/UntilEveryCage" target="_blank" rel="noreferrer">GitHub</a>. {tr('You can also join', $language)} <a href="https://discord.gg/wbdTHzAZ4b" target="_blank" rel="noreferrer">{tr('project Discord', $language)}</a> {tr('or', $language)} <a href="https://ko-fi.com/untileverycageisempty" target="_blank" rel="noreferrer">{tr('support the project', $language)}</a>.</p>
  </section>
</section>
<style>
  .faq-page { display: grid; gap: 1rem; margin-top: 1.35rem; padding-top: 1rem; border-top: 1px solid var(--line); }
  section, #records { scroll-margin-top: 1rem; }
  h2 { margin: 0; font: 650 var(--about-section-size)/1.25 var(--ui-font); letter-spacing: -.02em; }
  h3 { margin: 0 0 .4rem; font: 600 1rem/1.3 var(--ui-font); }
  p { margin: 0; color: var(--ink-secondary); }
  p + p { margin-top: .45rem; }
  a { color: var(--link); text-underline-offset: .2em; overflow-wrap: anywhere; }
</style>
