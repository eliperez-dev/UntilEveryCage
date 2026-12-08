import { expect, test, type Page } from '@playwright/test';
import { visibleBasemap } from '../helpers/visibleBasemap';
const release='synthetic-integrated-tools';
const stamp='2026-10-18T00:00:00Z';
const rows=[['Synthetic Northbank','processing_and_preparation','US','source_reported',39.2,-94.5],['Synthetic Meadow','animal_keeping_and_production','DE','approximate',40,-95],['Synthetic Unmapped','processing_and_preparation','US','unmapped',null,null]].map(([name,category,country,precision,lat,lon],i)=>({facility_id:`550e8400-e29b-41d4-a716-44665544000${i}`,canonical_name:name,category,country_code:country,city:'Sample town',display_precision:precision,latitude:lat,longitude:lon,source_type:'official',publication_profile:'official',factual_review_status:'reviewed',privacy_screening_status:'passed',project_approval:'approved',reviewer_role:null,publication_warning:null,first_observed_at:null,last_observed_at:stamp,observation_count:1,lifecycle_status:'active_observed',provenance_source_id:'synthetic-source',provenance_source:null,provenance_source_name:'Example register',provenance_source_url:'https://example.test/register',provenance_retrieved_at:stamp,source_rights_status:'cleared',release_id:release,release_ruleset_version:'synthetic-rules',taxonomy_display_category:category,taxonomy_primary_categories:[category],taxonomy_leaf_activities:[],taxonomy_assignments:[]}));
async function install(page:Page){
  await page.route('https://**/*',r=>r.abort());
  const identity={profile:'official',release_id:release,manifest_sha256:'a'.repeat(64),suppression_generation:1};
  const meta={profile:'official',release_id:release,ruleset_version:'synthetic-rules',release_created_at:stamp};
  const calls:URL[]=[];
  await page.route('**/api/v2/**',route=>{
    const url=new URL(route.request().url()),p=url.pathname;calls.push(url);
    const filtered=rows.filter(r=>(!url.searchParams.has('q')||String(r.canonical_name).toLowerCase().includes(url.searchParams.get('q')!.toLowerCase()))&&(!url.searchParams.has('country_code')||url.searchParams.get('country_code')!.split(',').includes(String(r.country_code)))&&(!url.searchParams.has('category_keys')||url.searchParams.get('category_keys')!.split(',').includes(String(r.category)))&&(!url.searchParams.has('display_precision')||url.searchParams.get('display_precision')!.split(',').includes(String(r.display_precision))));
    let body:unknown;
    if(p==='/api/v2/releases/manifest')body={api_version:'v2',data:{...identity,manifest:{}}};
    else if(p==='/api/v2/locations')body={api_version:'v2',data:filtered,meta:{...meta,total_count:filtered.length,next_cursor:null,coverage_note:'Synthetic interface checks.'}};
    else if(p.startsWith('/api/v2/locations/'))body={api_version:'v2',data:rows.find(r=>r.facility_id===p.split('/').pop()),meta};
    else if(p==='/api/v2/map/feed')body={api_version:'v2',data:{type:'FeatureCollection',features:rows.filter(r=>r.latitude!==null).map(r=>({type:'Feature',id:r.facility_id,geometry:{type:'Point',coordinates:[r.longitude,r.latitude]},properties:{facility_id:r.facility_id,source_id:'synthetic-source',category_key:r.category,category_keys:[r.category],precision:r.display_precision,weight:1}}))},meta:{...identity,feature_count:2,public_record_count:3,unmapped_count:1,release_label:'Synthetic tools fixture',dataset_version:'synthetic'}};
    else if(p==='/api/v2/map/matches')body={api_version:'v2',data:{facility_ids:filtered.filter(r=>r.latitude!==null).map(r=>r.facility_id)},meta:{...identity,total_count:filtered.length,mapped_count:filtered.filter(r=>r.latitude!==null).length}};
    else if(p==='/api/v2/discovery/facets')body={api_version:'v2',dimensions:{country_code:[{value:'US',count:2},{value:'DE',count:1}],source_id:[{value:'synthetic-source',label:'Example register',count:3}]},meta:{...meta,filters:{},coverage_scope:'Synthetic checks',count_semantics:'Matching synthetic records'}};
    else if(p.startsWith('/api/v2/graph/'))body={api_version:'v2-graph-v1',data:[],meta:{...meta,limit:20,page_max:100,next_cursor:null,public_projection:true}};
    else return route.fulfill({status:404,json:{}});
    return route.fulfill({json:body});
  });return calls;
}
async function open(page:Page){await page.goto(`./#/map?release_id=${release}&list=closed&lat=39.2&lon=-94.5&z=5`);await expect(page.locator('.maplibregl-canvas')).toBeVisible({timeout:15_000});}

for (const width of [320, 1440]) test(`Settings controls the basemap at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await install(page);
  const tile = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    canvas.getContext('2d')!.fillRect(0, 0, 256, 256);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  const raster = (route: import('@playwright/test').Route) =>
    route.fulfill({ body: Buffer.from(tile, 'base64'), contentType: 'image/png' });
  await page.route('**/World_Imagery/**', raster);
  await page.route('https://tile.openstreetmap.org/**', raster);
  await open(page);
  const searchIsland = page.locator('.search-island');
  await expect(searchIsland).toHaveCSS('border-top-left-radius', '999px');
  await page.getByRole('button', { name: 'Search map', exact: true }).click();
  await expect(searchIsland).toHaveCSS('border-top-left-radius', '999px');
  await page.getByRole('button', { name: 'Close workspace', exact: true }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const style = page.getByRole('combobox', { name: 'Map layer behavior', exact: true });
  const switchZoom = page.getByRole('slider', { name: 'Switch to satellite at zoom level', exact: true });
  await expect(style).toHaveValue('automatic');
  await expect(switchZoom).toHaveValue('9');
  const start = page.getByRole('slider', { name: 'Start clustering at', exact: true });
  await expect(start).toHaveValue('3000');
  await expect(start).toHaveAttribute('aria-valuetext', '3,000 visible pins');
  if (width === 1440) {
    const isClustering = () => page.evaluate(() => (window as any).__UEC_LOCAL_PREVIEW_MAP__.getSource('locations').getClusterOptions().cluster);
    await start.fill('2');
    await expect.poll(isClustering).toBe(true);
    await start.fill('3');
    await expect.poll(isClustering).toBe(false);
  }
  await page.evaluate(() => {
    const map = (window as any).__UEC_LOCAL_PREVIEW_MAP__;
    map.on('render', () => {
      const layers = ['base', 'alternate-base'].map(id => map.style.getLayer(id));
      if (layers.every(Boolean) && layers.some(layer => {
        const opacity = layer.paint.get('raster-opacity');
        return opacity > 0 && opacity < 1;
      })) document.documentElement.dataset.basemapFade = 'observed';
    });
  });
  await switchZoom.fill('4');
  await expect(page.locator('html')).toHaveAttribute('data-basemap-fade', 'observed');
  await expect.poll(async () => (await page.evaluate(visibleBasemap)).tiles[0]).toContain('World_Imagery');
  await switchZoom.fill('7');
  await expect.poll(async () => (await page.evaluate(visibleBasemap)).tiles[0]).toContain('tile.openstreetmap.org');
  await style.selectOption('satellite');
  await expect(switchZoom).toHaveCount(0);
  await expect.poll(async () => (await page.evaluate(visibleBasemap)).tiles[0]).toContain('World_Imagery');
  await style.selectOption('vector');
  await expect.poll(async () => (await page.evaluate(visibleBasemap)).tiles[0]).toContain('tile.openstreetmap.org');
  await expect(page.getByRole('button', { name: 'Search this area', exact: true })).toHaveCount(0);
  if (width === 1440) {
    await start.fill('1200');
    await page.getByRole('slider', { name: 'Expand clusters at zoom', exact: true }).fill('10.5');
    await page.getByRole('slider', { name: 'Icon size', exact: true }).fill('1.3');
    await page.getByLabel('Clustering', { exact: true }).selectOption('off');
    const map = `./#/map?release_id=${release}&lat=39.2&lon=-94.5&z=5&country=US&list=open`;
    await page.goto(map);
    await page.reload();
    await expect(page.locator('.maplibregl-canvas')).toBeVisible();
    const settings = page.locator('.field-masthead').getByRole('button', { name: 'Settings', exact: true });
    await settings.click();
    await expect(style).toHaveValue('vector');
    await expect(start).toHaveValue('1200');
    await expect(page.getByRole('slider', { name: 'Expand clusters at zoom', exact: true })).toHaveValue('10.5');
    await expect(page.getByRole('slider', { name: 'Icon size', exact: true })).toHaveValue('1.3');
    await expect(page.getByLabel('Clustering', { exact: true })).toHaveValue('off');
    await expect(page.getByRole('list', { name: 'Pin colors', exact: true })).toHaveCount(0);
    await page.evaluate(() => {
      history.replaceState(history.state, '', `${location.pathname}?q=private-search${location.hash}`);
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async (value: string) => { document.documentElement.dataset.copiedMap = value; },
      } });
    });
    await page.getByRole('button', { name: 'Copy link to this map view', exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-copied-map', /#\/map\?/);
    const copied = new URL((await page.locator('html').getAttribute('data-copied-map'))!);
    expect(copied.search).toBe('?lang=en');
    const params = new URLSearchParams(copied.hash.split('?')[1]);
    expect(params.get('country')).toBe('US');
    expect(params.get('list')).toBe('open');
    expect(params.get('basemap')).toBe('vector');
    expect(Number(params.get('z'))).toBeCloseTo(5);

    await page.goto(`${map}&basemap=automatic`);
    await expect(page.locator('.maplibregl-canvas')).toBeVisible();
    await settings.click();
    await expect(style).toHaveValue('automatic');
    await expect(switchZoom).toHaveValue('7');
    await page.goto(map);
    await settings.click();
    await expect(style).toHaveValue('vector');
    await page.getByRole('button', { name: 'Reset settings', exact: true }).click();
    await expect(style).toHaveValue('automatic');
    await expect(switchZoom).toHaveValue('9');
    await expect(start).toHaveValue('3000');
    await expect(page.getByLabel('Clustering', { exact: true })).toHaveValue('auto');
    expect(new URLSearchParams(new URL(page.url()).hash.split('?')[1]).get('country')).toBe('US');
  }
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await page.getByRole('button', { name: 'Pin legend', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Pin colors', exact: true })).toContainText('Slaughter');
  if (width === 320) await page.getByRole('button', { name: 'Search map', exact: true }).click();
  await page.getByRole('link', { name: 'Preview record: Synthetic Northbank', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Pin colors' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Close Record', exact: true })).toBeVisible();
  const legend = page.getByRole('button', { name: 'Pin legend', exact: true });
  if (width === 320) {
    await expect(legend).toHaveCount(0);
    await page.getByRole('button', { name: 'Close Record', exact: true }).click();
    await expect(legend).toBeVisible();
  } else await legend.click();
  await expect(page.getByRole('button', { name: 'Close Record', exact: true })).toHaveCount(0);
});
