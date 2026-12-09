<script lang="ts">
 import { language, tr } from '../language';
 import { sourceFileType, sourceLinkLabel } from '../../features/locations/sourceLinks';
 let {links=[]}:{links?:readonly string[]}=$props();
 function safe(value:string){try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&!/\s/.test(value);}catch{return false;}}
 const visible=$derived([...new Set(links.map(value=>value.trim()).filter(safe))].slice(0,8));
</script>
{#if visible.length}<ul class="post-links">{#each visible as link}<li><a href={link} target="_blank" rel="noopener noreferrer">{#if sourceFileType(link)}{sourceLinkLabel(link, link, tr('Download source', $language))} — {/if}{link}</a></li>{/each}</ul>{/if}
<style>.post-links{margin:.7rem 0;padding-left:1.1rem;font-size:.8125rem;line-height:1.6}a{color:var(--ink);overflow-wrap:anywhere;text-underline-offset:.2em}</style>
