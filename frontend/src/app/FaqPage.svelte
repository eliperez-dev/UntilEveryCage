<script lang="ts">
  import { language, tr } from './language';
  let { section, returnMapHref = '#/map' }: {
    section?: 'questions' | 'technology' | 'records' | 'contributions' | 'help' | undefined;
    returnMapHref?: string;
  } = $props();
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
    <p>{tr('Python importers retrieve public datasets and preserve the original files with their source URLs, retrieval dates and SHA-256 checksums. Source-specific adapters convert the fields into a common schema and validate the results before import.', $language)}</p>
    <p>{tr('PostgreSQL and PostGIS store the records and their locations. When a source has no usable coordinates, the pipeline can look up an address or locality and record how precise the match is. Records without a public map point remain searchable.', $language)}</p>
    <p>{tr('The Rust API serves dated releases for search, record pages and downloads. MapLibre draws the pins and clusters from the same release. The Source tab points to the original publisher where a link is available.', $language)}</p>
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
