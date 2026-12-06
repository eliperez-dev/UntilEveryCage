<script lang="ts">
  import { language, tr } from '../../app/language';
  import { CATEGORY_PIN_COLORS, CATEGORY_PRESENTATIONS, type CategoryPresentationKey } from './categoryPresentation';

  const categories = Object.keys(CATEGORY_PRESENTATIONS) as CategoryPresentationKey[];
  const pin = (color: string) => `${import.meta.env.BASE_URL}v1-pins/marker-icon-2x-${color}.png`;
</script>

<div class="pin-legend">
  <ul class="categories" aria-label={tr('Pin colors', $language)}>
    {#each categories as category}
      <li><img src={pin(CATEGORY_PIN_COLORS[category])} width="16" height="26" alt="" /><span>{tr(CATEGORY_PRESENTATIONS[category].label, $language)}</span></li>
    {/each}
  </ul>
  <ul class="groups">
    <li>
      <span class="cluster" aria-hidden="true">12</span>
      <span><strong>{tr('Clusters', $language)}</strong> {tr('Counts nearby records. Click to zoom in.', $language)}</span>
    </li>
    <li>
      <span class="shared" aria-hidden="true"><img src={pin('shared-point')} width="16" height="26" alt="" /><b>3</b></span>
      <span><strong>{tr('Overlapping records', $language)}</strong> {tr('Lists overlapping facilities at this location.', $language)}</span>
    </li>
  </ul>
</div>

<style>
  .pin-legend, ul { display: grid; gap: .45rem; }
  ul { list-style: none; padding: 0; margin: 0; font-size: var(--pin-legend-font-size, .8125rem); }
  .categories { grid-template-columns: repeat(auto-fit, minmax(min(100%, max(8rem, 29%)), 1fr)); }
  .groups { grid-template-columns: repeat(auto-fit, minmax(min(100%, 21rem), 1fr)); }
  li { display: flex; align-items: center; gap: .55rem; min-height: var(--pin-legend-row-height, 2.75rem); padding: var(--pin-legend-row-padding, .4rem .6rem); border: 1px solid var(--line); border-radius: .4rem; }
  .groups strong { margin-inline-end: .25em; font-weight: 600; }
  img { flex: none; object-fit: contain; }
  .cluster, .shared { width: 1.625rem; flex: none; display: grid; place-items: center; position: relative; }
  .cluster { aspect-ratio: 1; border: 4px solid #f2bd86; border-radius: 50%; background: #ed9a49; color: #171717; font-weight: 700; }
  .shared b { position: absolute; top: .18rem; color: #fff; font-size: .55rem; }
</style>
