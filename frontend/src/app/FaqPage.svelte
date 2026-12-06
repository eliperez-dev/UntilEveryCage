<script lang="ts">
  import { language, tr } from './language';
  let { section, returnMapHref = '#/map', embedded = false }: { embedded?: boolean; section?: 'questions' | 'technology' | 'records' | 'contributions' | 'help' | undefined; returnMapHref?: string } = $props();
  const context = $derived(returnMapHref !== '#/map' ? `?map=${encodeURIComponent(returnMapHref)}` : '');
  const route = (path: string) => `#/${path}${context ? `${path.includes('?') ? '&' : '?'}map=${encodeURIComponent(returnMapHref)}` : ''}`;
  $effect(() => {
    const id = section;
    if (id) requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
  });
</script>
<svelte:head>{#if !embedded}<title>{tr('FAQ', $language)} · Until Every Cage</title><meta name="description" content={tr('How the data reaches the map, contributions, and help for Until Every Cage.', $language)} />{/if}</svelte:head>
<section id="questions" class="faq-page" class:embedded aria-labelledby="faq-title">
  {#if embedded}<h2 id="faq-title" class="faq-heading">{tr('Frequently asked questions', $language)}</h2>{:else}<h1 id="faq-title">{tr('Frequently asked questions', $language)}</h1>{/if}
  <section id="technology" aria-labelledby="technology-title">
    <span id="records" aria-hidden="true"></span>
    <h2 id="technology-title">{tr('How the data reaches the map', $language)}</h2>
    <p>{tr('Government datasets are collected, cleaned and standardized, with links back to their sources. Address lookups add coordinates, and matching connects related records. Dated releases supply the map, search and downloads through a Rust API.', $language)}</p>
  </section>
  <section id="contributions" aria-labelledby="contributions-title">
    <h2 id="contributions-title">{tr('Contributions', $language)}</h2>
    <p>{tr('You can suggest a facility, add evidence, suggest a correction, report a possible duplicate, or request a privacy review. Submissions are reviewed separately from the project dataset and do not automatically change a release.', $language)}</p>
    <p>{tr('After submitting, keep the private tracking link shown with your receipt to check its status.', $language)}</p>
    <p><a href={route('contribute')}>{tr('Contribute to the project', $language)}</a></p>
    <h3>{tr('Public evidence', $language)}</h3>
    <p>{tr('The planned public feed brings together approved community posts. With the contributor’s permission, reviewers can publish a version with its sources and review notes and link it to the relevant facility. Private notes stay with the review team.', $language)}</p>
    <p><a href={route('contribute/evidence')}>{tr('Add evidence', $language)}</a></p>
  </section>
  <section id="help" aria-labelledby="help-title">
    <h2 id="help-title">{tr('Help, support, and contact', $language)}</h2>
    <p>{tr('For a website problem,', $language)} <a href={route('contribute/bug')}>{tr('report a bug', $language)}</a> {tr('or', $language)} <a href="mailto:untileverycageproject@protonmail.com">{tr('contact the project', $language)}</a>.</p>
    <p>{tr('Code contributions and issues are on', $language)} <a href="https://github.com/eliperez-dev/UntilEveryCage" target="_blank" rel="noreferrer">GitHub</a>. {tr('You can also join', $language)} <a href="https://discord.gg/wbdTHzAZ4b" target="_blank" rel="noreferrer">{tr('project Discord', $language)}</a> {tr('or', $language)} <a href="https://ko-fi.com/untileverycageisempty" target="_blank" rel="noreferrer">{tr('support the project', $language)}</a>.</p>
  </section>
</section>
<style>
  .faq-page.embedded { width: 100%; margin: 1rem 0 0; padding: .85rem 0 0; border-top: 1px solid var(--ui-line); font-size: inherit; }
  .faq-heading { letter-spacing: -.02em; }
  .faq-page{width:min(100% - 3rem,48rem);margin:auto;padding:1.5rem 0 2.5rem}section{scroll-margin-top:1rem;margin:0 0 1.6rem}h1{margin:0 0 1.2rem}h2{margin:0 0 .55rem}h3{margin:1rem 0 .4rem;font-size:1rem;font-weight:650}p{margin:0 0 .7rem;color:var(--ink-muted)}a{color:var(--link);text-underline-offset:.2em;overflow-wrap:anywhere}@media(max-width:40rem){.faq-page{width:calc(100% - 2rem);padding-top:1.2rem}}
  .embedded section { margin-bottom: 1rem; }
  .embedded h2 { margin-bottom: .35rem; font: 600 var(--about-section-size, 1.2rem)/1.25 var(--ui-font); }
  .embedded h3 { margin-top: .6rem; font-size: .95rem; }
  .embedded p { margin-bottom: .45rem; }
</style>
