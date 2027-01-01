# Current V2 frontend instructions

**Owner:** project maintainer. This is the single current frontend specification.
The [product roadmap](../PRODUCT-READINESS.md) owns scope/readiness; this guide
owns approved behavior and copy. Do not rebuild from deleted wireframes or old
Git versions. The V1 contract is a migration reference, not V2 design authority.

## Implementation and references

The public map follows:

```text
frontend/src/app/App.svelte
  -> design-lab/DesignLab.svelte (public-release)
    -> design-lab/variants/field/Field.svelte
      -> design-lab/components/MapSurface.svelte
```

`DesignLab.svelte` serves the public map and the local preview modes. Search and
filters live in `Field.svelte`. The Data page uses `app/ApiPage.svelte` and full
facility pages use `app/PublicRecord.svelte`. `app/DatabaseResearch.svelte` serves
the private preview table.
Technical setup/tests: [frontend/README.md](../../frontend/README.md).
Wire contracts: [API index](../api/README.md), not duplicate frontend DTO docs.
[V1 behavior inventory](v1-behavioral-contract.md) and its JSON retain tested
migration requirements. The [capability matrix](capability-matrix.json) and
[UI-state matrix](ui-state-matrix.json) are legacy design/test references:
where their prose differs, this guide owns current UI instructions and current
API schemas own supported fields. They are not additional roadmaps.

## Layout and navigation

Optional Plausible measurement is manual and off without the public build's
`VITE_PLAUSIBLE_DOMAIN`. It runs only on that HTTPS hostname (and its `www`
alias), with fixed page-type labels and two allowlisted action counts. Raw
URLs, searches, coordinates, facility/post IDs, form contents and private
review/tracking/email routes are excluded. Camera/filter changes do not create
pageviews. Referrers are hostname-only; Do Not Track/GPC disable requests.
No automatic third-party tracker or browser visitor identifier is added. About's
Technology FAQ explains the provider's network data and links to its data policy.
Setup and limitations belong in [production operations](../deployment/production-operations.md#optional-basic-analytics).

- Compact, serious, data-driven interface. No unsolicited redesign, oversized
  cards, decorative labels, glow, filler or large empty spaces.
- The interface uses a fixed palette. The header, map controls, menus, filters,
  and landing shell use neutral near-black. The landing record caption and full
  curated records use warm paper. Map imagery, pins and clusters keep their own colors.
- Ordinary public pages share map-inspired typography and controls through the
  opt-in `public-pages-ui` host and `styles/publicPages.css`: titles are at most
  32px (about 27px on phones), section headings 20px, reading text 15px,
  controls and form help 14px, and secondary metadata 13px. Mobile native form
  inputs remain at least 16px and interactive controls retain 44px targets.
  About uses a compact section chooser; full-record tabs use horizontally accessible strips;
  record keyboard navigation and labels/counts remain available.
  Muted teal is reserved for selected content tabs, dataset context, evidence
  links and successful copy/confirmation feedback. Swagger uses neutral
  surfaces with quiet method badges. Warning/error and focus meanings remain
  distinct. This page styling excludes the landing page, its embedded/example
  records, the map, private tools and shared header/footer.
- One centered navigation group: `Map Community | Data About`.
  Brand and logo are on the left. The Language and Settings icons are on every
  page. All four destinations remain usable on mobile.
  Primary links use 16px text and at least 44px touch targets on desktop and
  mobile; narrow layouts wrap navigation instead of shrinking the text.
  No old hover-subpage navigation, disabled account placeholder or extra header strip.
- Release selection/history and diagnostics belong in Settings, not a separate
  header Release button. Display dataset dates; retain immutable IDs internally.
  Application semver comes from the backend Rust crate, not a frontend constant.
  Debug expands inline in map Settings. Opening Debug from another page goes
  to the map and expands it in Settings.
- The default landing page leads with the map and data downloads. Three curated
  examples show Rembrandt's 2022 bird-flu cull, the 2023 gas-stunning investigation
  at the former Diamond Valley Pork plant, and Sobeval's 2020 slaughter suspension. Each
  includes a dated, attributed fact, locality, and links to the map and full record.
  Source-reported points can show satellite imagery; approximate points use a
  street map marked approximate. Editorial stories bind to reviewed facility IDs,
  never categories. Unknown identities receive no editorial claim.
  The selection manifest holds only public IDs and classifications; names and
  coordinates remain release-resolved. The maintainer requested these replacement
  stories and the stronger mission copy. Identity checks connect the Rembrandt
  FSIS record to its egg-production campus and the Laverton NPI record to the
  former Diamond Valley Pork plant; company-wide stories must not be attached
  to another site. Linked reporting and the court decision support the Rembrandt
  cull; the French ministry and contemporary reporting support Sobeval's dated
  suspension and throughput; the investigation and ABC reporting distinguish
  Australia's legal gas-stunning practice from an allegation of illegality.
  The document embeds only the featured records still eligible in the current
  official release. The server caches the selection by release manifest and
  suppression generation. The browser keeps the cards in memory and makes no
  facility requests until the visitor opens a record. The carousel provides
  Pause and Next, pauses offscreen or during interaction, and respects reduced
  motion. The landing page leaves the four shared destinations inactive.
  The headline is “See the system animals live and die in. Follow the evidence.” The
  short manifesto states the project's moral position explicitly as a belief,
  welcomes learners, researchers and activists, and explains traceable evidence
  and visible location limits without claiming independent verification of every
  record. The landing page omits the introductory guide link, contribution/ambition
  section, separate evidence-principles block, Source code links, and visible
  South America caption. Keep the collage's descriptive alt text and map attribution.
  Use the shared project footer with contact/resource links, licence/reuse terms,
  credits and application version, as on the other public pages.
  An uncropped collage of individual
  pins in North America, Europe, and Oceania and municipality references in
  South America appears above “What the map covers,” which lists compact
  coverage totals and activity filters.
  Use the shared system sans-serif across the public site.
- The “What a record shows” and “Scale of Animal Use” sections are disabled on
  the landing page. Keep their code for future placement. The retained record
  showcase includes a release-pinned example and its evidence tabs. The retained
  scale comparison opens with the U.S. slaughter-line claim and two bold running totals.
  Every counter shows its total, a label saying what was counted since opening
  the page, and a smaller per-second estimate written with “about.” The dots
  illustrate worldwide all-cause human mortality
  and one chicken slaughter line. Source details and the 140-chickens-per-minute
  calculation are in the shared methods disclosure. The comparison leads into
  the land and fish funnels, then documented map coverage.
  Land-animal slaughter (2024), estimated finfish capture/slaughter (2019) and
  the human mortality benchmark (January 2025) retain their distinct scopes and
  dates. They are not a single contemporary total, release totals or counts
  attributed to mapped facilities. The fish counter labels its upper estimate,
  with the estimated per-second range beneath it. The land annual figure and
  the sources are in the shared methods disclosure.
  Show full locale-formatted integers without compact K/M abbreviations.
  The counters use the existing dated rates and one document clock,
  update at 30 Hz, retain elapsed time across SPA
  navigation, and reset on document refresh. Hidden tabs stop rendering updates
  and catch up on return. These estimates do not use the animation's active clock
  or combine the separately dated land/fish populations.
  Both funnels always use particle physics, without a public toggle. The
  red outflow uses seeded trajectories, gravity, drag and bounded local pressure/
  velocity interactions, preserving every crossing identity at the full rate.
  The white source remains unchanged. This is visual particle
  physics, with bounded recent-state reconstruction on seeks and resize.
  Each visible animation uses active time: hidden tabs and offscreen sections do
  not accumulate animation time. Story canvases acquire contexts, measure their
  frames, allocate particle/pixel buffers and initialize physics only when visible.
  First-page totals must not wait for offscreen graphic setup. Visibility and
  resize observers activate or resize each graphic when needed; hidden-tab and
  offscreen resizes do no drawing or simulation work. Reduced
  motion shows a static equivalent. Funnel remains the default: evenly spaced
  source rows feed a broad white grid, individual dots peel from its lower edge,
  and the same dots turn red at the widened throat before dispersing. The guide
  walls follow the actual particle opening on desktop and phone. Geometry
  and source-window duration adapt to the viewport and dated rate without
  subsampling individuals. Funnel is the sole public throughput visualization;
  there is no separate Grid view or visualization mode picker.
  Sources, conversion assumptions and ranges are available in the collapsed
  methodology. Keep it brief: four source-linked notes identify the people,
  poultry-line, land and fish figures, their dates and simple rate calculations.
  Retain the fish range and weight conversion, the relevant exclusions, and a
  short explanation of the since-open counters. Put each source beside its note;
  omit the redundant reference list, proposal commentary and stale local-preview
  notice. The time/pool comparisons follow with concise assumptions and links.
  Apply the same treatment in every supported locale. Each comparison is a complete direct statement with its key
  duration or count in bold, with natural capitalization, within the sentence. Localized templates
  place the emphasized phrase naturally; avoid quiz questions and detached
  answer figures. The five-week human-population benchmark sits beside land;
  attention-duration and conditional drip/pool comparisons stay available inside
  the collapsed methodology, so they do not restart the visible story after fish.
  These comparisons illustrate counts; the water analogy does not describe resource use.
  This locally implemented story uses a private-validated statistics edition;
  publication approval remains governed by the
  [aggregate statistics specification](../statistics/aggregate-statistics-spec.md).
- Keep the Open the map action primary.
  The discovery section shows current release totals, mapped records and public
  source counts from validated public aggregates, with activity links into map
  results. Discovery copy names documented source-country coverage; initial
  search summaries explicitly count matching/loaded records rather than animals.
  Distinguish unavailable totals from zero; do not add animal-death or
  other unsupported estimates to this section.
  Fetch one fresh unfiltered facet snapshot for landing totals. Its authoritative
  metadata carries the canonical manifest digest and current suppression generation
  from the same server transaction as the counts; validate both fields together,
  plus profile, requested release, filter scope and count consistency. The global facets
  include exhaustive `mapped_country_code` counts from the same selected facility
  rows as the precision totals. Validate unique country codes and that their counts
  sum to the mapped total, then publish all four statistics. The authoritative path
  uses no separate manifest or precision queries, including on refresh.
  Older APIs without the identity fields discard that first unverified response and
  retain manifest bookends; APIs without the mapped-country dimension also retain
  the partition fallback: publish base
  totals first, finish countries separately and recheck identity after those queries.
  A present but inconsistent country dimension leaves countries unavailable without
  extra scans. Discard the summary on an identity mismatch. Do not reuse unchecked totals from storage.
  One aggregate-only localStorage entry (at most 2 KiB, 24-hour lifetime) stores
  complete checked totals. The modern path always waits for the fresh authoritative
  response and never paints that entry early or offline. In the legacy fallback,
  a fresh no-store manifest may confirm the
  same official profile, release, manifest hash and restriction generation.
  Never display it offline or before validation. Identity changes, unavailable
  releases, errors and invalid entries clear it; blocked storage falls back to
  live aggregates. Only legacy cache hits skip the heavier facet/country queries.
  Countries mapped counts countries represented by source-reported, approximate and
  exact locations, excluding unmapped-only countries. In the older-API fallback,
  each release/ruleset-bound country facet must sum
  to that precision's complete count; truncated, duplicate, invalid or failed
  partitions make this stat unavailable without removing other totals. Never
  count unmapped-only countries or fetch the full map or records for these stats.
  The map stays lazy until opened. Cold loading preserves header link gestures;
  late module completion cannot replace a different destination. Map search replaces the separate Database page;
  old public Database links open map results. About keeps its introduction and
  coverage above Data-style How to use, Records and FAQ navigation. Old FAQ
  links retain their section and map context. The main navigation is
  Map, Community, About, and Data. Data opens Downloads with a release-pinned
  CSV action, a picker for published releases, and optional Country and Source
  selectors that both default to All. When both are set, verify the export has
  matching records with the release-pinned HEAD check before enabling the
  download. The footer’s Data reuse terms link opens Reuse and citation. The API tab shows a short example and
  loads the full explorer when opened. Map search has no CSV shortcut.
  Existing informational/download routes remain compatible aliases.
- The public map has a floating search field and a separate rounded results
  panel below it. The search panels have a fixed width that fits narrow screens.
  The lower panel shows the matching record count with a Results prefix.
  Filters replace the list and show Clear filters beside Back to results.
  The focused phone search sits above the header and disables browser autofill.
  Opening or closing search and filters leaves the facility viewer in place.
  Once the release identity is verified, preload the first 20 result rows and
  filter data while search is closed. Keep the current results in memory:
  opening, closing or reopening search shares any pending preload and renders
  the retained rows without another list, match or map-feed request. Query,
  filter and release/restriction identity changes still refresh those results.
  Shareable map links keep allowlisted U.S. state codes. Browser Back and
  Forward restore committed queries and filters while the app is open. The browser history entry contains a key to an in-memory query.
  Basemap controls live in Settings. Automatic basemap shows Street below
  zoom 9 and Satellite at zoom 9 and above. Advanced holds clustering, pin
  appearance, release selection, and diagnostics.
- The map fills the space below the header, including when navigation wraps.
  The floating facility viewer opens at the available height and can be moved
  from its non-interactive surfaces or resized from any edge. It stays clear of the search field and retains its
  size and position when reopened in the same map session. The map canvas
  retains its size underneath.
  Temporary record-search failures never unmount the map or replace its basemap with an
  error screen. Show the compact translated warning bar. Retry keeps camera,
  filters and sheet position and retries failed matching pins only when needed.
  Search timeouts instead ask for more specific wording or filters; they do not
  repeat the same expensive request. Retained rows stay identified as previous results.
  Existing release,
  suppression and invalid-contract revalidation remains effective; failed or
  pending scope matches do not show stale pins as current results.
  Back to results restores the list and its scroll position. On phones the
  results sheet opens at middle height and expands through its Expand action.
  Closing it returns to Search map. The
  existing result scroller owns records and pagination.
  Selecting a public pin or using a result's pin button opens a compact summary over the map.
  Mapped summaries sit above the selected point and disappear when it leaves
  the camera view. Unmapped
  results use the same summary without a pin. Show the name, locality,
  activity and generated description using the public record data. Map pin
  clicks animate at the current zoom and place the selected point below center,
  leaving room for the popup and search bar. Popup content and map resizing
  update that space; terrain settling retains it. Manually panning releases
  this focus. Facility jumps use zoom 16 for precise
  points and zoom 13 for approximate points.
  Open full record is a slim, dark button with a magnifying-glass icon in the
  white pin popup, with a larger touch target on touch devices. It opens the release-pinned page for
  location methods and coordinates, source evidence, and connections.
  On desktop, a smaller white Open in panel action shares the same row and opens the existing
  floating record viewer. It preserves the current search visibility and supports
  pins outside the loaded result page without borrowing unrelated result pagination.
  Each search result shows its name, locality, activity and actions. Hover
  highlights the row. The pin button closes the record panel, keeps the results
  open and shows the pin summary. Preview record (the magnifying glass)
  opens the floating record viewer and jumps the map to the record on desktop.
  On phones (at most 40rem wide), both the result name and magnifying glass open
  the full record page. Back restores the search, filters, list scroll and map
  camera. The separate pin button still opens the map summary. Phone pin popups
  offer only Open full record; omit Open in panel. The desktop viewer
  puts the drag grip, Close Record, Open full page, Copy link and any available
  Previous and Next actions in one toolbar. Open full page keeps its text label
  at narrow widths. The paper fills the viewer. The
  full page uses the same record layout with square edges and Back to map.
  Previous and Next align the search list and jump the map after the record
  and its imagery have been shown together. Next can load a further results
  page from the map panel. After the current record loads, the view warms up
  to three records in either direction, nearest first. The view retains decoded
  tiles for imagery it opens so returning to a record can reuse them directly.
  A standalone curated record offers Previous and Next (Random Record). Next
  follows the existing forward history before picking a new record from the same
  release. The browser stores visited record IDs by release without an expiry.
  It keeps record details and viewed imagery in memory.
  Search text, result order and list position stay in memory.
  Show a specific activity for Other premises summaries where one is available.
  The broad category still governs pin colors and filtering. Filters include
  Activity category, Country, and Source. Each section starts expanded and can
  be collapsed. Each checkbox applies immediately.
  Clear filters resets the selections, and closing keeps the applied filters.
  Opening search shows the current filters and a paginated first set of records,
  even without search text. Eligible search text runs after a 500 ms pause. The Search button and Enter submit immediately.

## Map

- Individual pins open the summary on selection. Verified list rows and
  recently loaded summaries can render immediately. For a new record, the
  summary waits for the release-pinned detail response. The small in-memory
  display cache clears when the release, restrictions or search context changes.
- Facility icons default to 92% size. Settings and Debug share clustering,
  cluster cutoff and icon size controls. Changes retain camera, filters and
  selection for the current map session.
- Use MapLibre, the existing V1 PNG pin family and V2 taxonomy mappings.
  Do not substitute the six legacy type names for the V2 classification model.
  Processing uses subdued graphite (`#515B60`), Animal keeping uses ochre yellow
  (`#D5B84A`), and Unclassified retains pale grey (`#B8B8B8`). Apply the same
  category mapping to PNG pins, optimized dots, native renderers, filters,
  results and facility panels. Preserve all other category colors, category
  meanings and precision cues.
- Default cluster radius is 50 px and the camera-zoom cutoff is 9.0. Preserve
  explicit debug overrides. **Total matching facilities** sets the minimum
  matching mapped population for Automatic clustering (default 3,000).
  **Pins in current view** additionally expands sparse views (default 200;
  range 0–3,000, with 0 disabling this rule). Count coordinate points projected
  inside the map canvas; pin artwork extending past an edge does not affect it.
  A shared-location badge or weighted approximate reference counts once, and
  each visible wrapped-world copy counts separately. Manual On/Off takes
  priority; the zoom cutoff still expands pins independently.
  Panning can change viewport expansion without resetting the zoom quiet timer.
  Require a density decision to remain consistent for 180 ms before switching.
  Refresh a sparse view's drawing buffer directly; leaving the old buffer or
  moving during a worker reply must never cause an intermediate recluster.
  Arm the animation mask before changing the worker's display, and hold the
  original zoom scene until the viewport decision is ready. Crossing the native
  cutoff keeps the raw display and does not shrink its valid buffer. Settings-only
  index rebuilds retain that display only for the same source input and validated
  render fields. Dataset/filter
  invalidation drops old display state without reloading the previous data.
  Bounded worker queries reuse the original leaf KD tree, with a buffered
  selection in the same source. Emit selected leaves with the native tree's
  traversal order, extent, quantization and wrap padding; rebuilding them through
  a separate tiler changes overlapping pin order and anchor positions. A compact
  leaf-order array belongs to the active index, outside its persisted snapshot.
  Camera movement never rebuilds or replaces
  the complete hierarchy or its protected persistent snapshot. Incomplete dense
  queries retain clustering. Clusters group geographically, not into a
  visible square grid. Exact and approximate records participate in clustering;
  do not make areas disappear between zoom levels or clear valid markers while
  replacement data/index work settles.
- A single approximate record uses the regular category pin, an accessible
  approximation cue and no cluster-style `1`. Do not flash fallback dots.
  On selection/inspection and in street-map previews, show a red geographic
  area 1.5 kilometres across (750-metre radius) for the approximate point.
  Use supported source extent where available. No permanent approximation legend.
- Shared public points use the standard pin shape in teal with a count in its head.
  Shared, approximate and individual pins use one native symbol layer and the
  same front-to-back order by screen position. Teal pins follow the icon-size
  control too. Collapse shared members only in the tile's display projection;
  retain every member and its ancestry in the full native/persisted hierarchy.
  There is no separate unclustered badge source. Animation checkpoints in an
  expanded viewport must use only its buffered selection, including during a
  rapid zoom-out to wider bounds. It opens an anchored member list on desktop and a bottom
  list on mobile without moving the camera.
  Each row opens the full record. Back to map restores the view and member list.
  Visible rows load names from the verified public detail projection using
  bounded requests. The list follows the selected point during camera movement.
  It hides while the point is outside the visible map and reappears when it
  comes back into view. Escape, background clicks and context changes dismiss
  the list. Membership uses the current filtered public feed.
  Shared locations retain the same teal count pin and standard shadow at every
  zoom, including inside the native hierarchy. Only different geographic
  locations form cluster bubbles, which expand instead of opening the list.
- The Settings header has Copy link to this map view. Map layer behavior
  offers Transition Automatically, Street view only and Satellite view only.
  When transitioning automatically, the satellite switch zoom defaults to 9.
  An explicit map link style takes precedence over the saved preference for
  that view. The copy action shares the
  camera, release, style and filters through the existing public map route.
  The browser saves map layer behavior, the satellite transition zoom,
  clustering, pin size, and terrain preferences. Reset settings restores their
  defaults and retains the current view, release, filters, and Debug-only tuning.
  The pin legend opens from the bulleted-list button near the map attribution.
  Contextual map tips and their Debug reset are disabled. Keep the onboarding
  implementation in source for future review.
  Map credits start collapsed on every screen size, including record previews
  and the contribution pin picker. The native attribution toggle still opens
  the provider credits and links on demand.
  On phones, the legend button stays hidden while the record viewer is open.
  On larger screens, opening the legend closes the floating record viewer.
  Selecting a U.S. state outlines the same Natural Earth geometry used by
  the API to filter public map points. Country filters have no outline.
  Disable locks the map flat and north-up. Always enabled keeps elevation
  active at any pitch. Automatic loads elevation on tilt and releases it
  when the map returns to flat. Terrain failures leave a usable flat map. Keep provider attribution
  and preserve the facility data and geographic focus when changing map style.
- Municipality references join ordinary records in the same native `locations`
  source, geographic clusters and existing teal shared-point pin renderer.
  Co-located records use that renderer's count pin and shared member list;
  singletons use the existing category pin.
  Shared-point counts use unique facility identities, excluding wrapped-world
  display copies. Their list heading reads “5 facilities at this location”.
  Selection highlights the IBGE administrative boundary, including
  rural territory, with the approximation fill/red outline and a 3px border below
  every pin and cluster. The display anchor uses the largest polygon component's
  centroid, falling back to an interior point for holes/concavity. The original
  IBGE city reference remains unchanged in the artifact. The display point represents the municipality; it does not assign
  facility coordinates or change the record's unmapped location state.
  `/api/v2/map/municipality-references` checks live public eligibility, exact
  source-record/public-locality binding, current taxonomy and literal text
  search. Records with an eligible mapped location are omitted. Visible list
  rows resolve names through the existing public detail projection.
  The member heading reads `6 Records in Manaus AM`, without an extra attribution
  caption. Geography attribution stays in the API/artifact evidence.
  Coarse member lists and their boundary stay open through scrolling, zooming,
  panning, background clicks and Escape; the popup's X dismisses them. Its desktop
  anchor follows the area point and stays within the viewport. Release/filter
  changes still invalidate stale membership and geometry.
  Native geographic clusters combine these records with nearby ordinary pins,
  expand normally and preserve municipality membership at higher zoom. Camera movement does not
  refetch the source or rebuild its index. The existing clustering settings and
  cutoff apply; automatic clustering uses the combined represented record count.
  Area/radius scopes hide references because their points cannot establish
  exact facility membership. Identity changes and failed checks hide these pins.
  Public data requires a reviewed artifact in the immutable release manifest.
  An unpublished candidate is available only through the authenticated loopback
  development proxy; the renderer and API are part of the normal application.
  Candidate reference indexes are not persisted. Existing approximate points
  without administrative-boundary evidence retain their current selection area;
  do not infer a municipality or country polygon from a point alone.
  A coarse record's street-map preview fits the whole verified locality and
  highlights that same red polygon beneath its representative pin. A bounded
  `facility_id` reference lookup requires the requested member to remain public
  and eligible, with manifest/restriction checks before and after the read.
- Clicking a real pin, PNG, cluster or search result must work on cold load.
  Pin selection, detail opening and camera focus must work with Search map
  collapsed as well as expanded, using the same existing selection behavior.
  Show on map keeps the results visible and places the summary below the pin
  when there is more room there.
  Closing detail with X, Escape or Back leaves the focused camera in place.
  Preserve allowlisted camera, style, selection and release context on navigation.
  Public URLs omit fixture parameters such as `scenario=default`.
- Unmapped records stay searchable without invented map points. Do not turn an
  approximate location into exact directions or a street-address claim.

## Search and Database

- Search the released database, not only the visible viewport or loaded page.
  Use only fields supported by the actual public endpoint; all-record-family
  search is a future contract, not an implied feature.
- Country, source and activity/category filters use the same scope as results.
  Provide Clear filters, query totals distinct from loaded-page counts, and
  usable loading/error states without a map-covering loading popup.
- Debounce/cancel stale requests; preserve input and pagination semantics.
  OR within a filter dimension, AND between dimensions.
- Free-text search commits after one 500 ms pause, or immediately on submission.
  Preserve IME composition and selectable suggestions. Suggestions sit above
  records in the same scrolling list. Suggestions stay available while regular
  text matches load. Recognized categories, states and countries become
  filters on submission. Selecting a city suggestion centers the map. An
  empty filtered list can clear filters while keeping the query.
  Ranked words-mode pages
  arrive before full counting/map matching. Sparse exhausted first pages may
  expand to clearly labeled similar matches, preserving the ordered strong
  cohort and adopting the expanded cursor. Never show a final empty state while
  expansion is pending. A failed expansion preserves strong results. Query
  timeouts do not show a narrowing warning; other failures retain Retry.
  Match highlights preserve original names and render as escaped text.
  Map/count requests use the resolved matching mode and complete match set;
  they never represent only the loaded page. Query, filter, mode and public
  identity guards discard outdated responses, including pagination and counts.
- Public map pins follow the complete query/filter match set, not the loaded
  results page. The release-pinned `/api/v2/map/matches` read-only route shares
  list predicates and returns mapped facility IDs with manifest/restriction
  identity. Pending or failed matching requests never show unfiltered pins;
  failed requests offer Retry, except query timeouts, which stay silent while
  preserving verified results. Unmapped matches remain in the results.
  A filter that crosses the clustering threshold replaces the pins and cluster
  mode together, so the previous collection never expands into individual pins.
  Unchanged map features within the same verified release keep the current
  native source. The native index is ready to draw before its disk save starts.
- Search supports removable filter chips, keyboard facet suggestions, phrases
  such as `slaughterhouses in Spain`, U.S. state suggestions and named city
  searches. A full record ID searches for that exact record in the selected
  release. Suggestions appear from two characters. Facility text search starts
  after a 500 ms typing pause at three characters. Results identify the
  committed query once they are current.
  A city centre is never presented as a facility location.
  Suggestions show up to two rows. When place and filter suggestions both
  match, show the best of each. If only one group matches, show up to two
  from that group. Structured phrases apply the same filters when submitted
  automatically and keep the typed text visible. Active chips live under
  Currently Active in Filters.
  Country choices wrap in two columns. USDA Filters uses FSIS directory
  volume bands and affirmative species flags. The map and list use the same filters, and
  map links retain the selected bands and species. Ranked results underline
  the winning displayed field or show one line explaining a source-field match.
  Free text and state scope stay in memory. Filters show readable source names
  and scroll inside the available panel height. On phones, focused search keeps
  the same two panels within the visible area above the keyboard.
- Browse-record links open the full facility page directly. Do not restore
  the intermediate database preview panel.
- API offers full-release CSV, explicitly bounded exports, paginated JSON and
  the self-hosted Swagger explorer. Do not silently crawl the whole database
  in the browser to render a map or open a facility.

## Facility details and connections

- Generated record biographies render as plain text without an inline source-link
  row. Evidence links remain in the dedicated Source, Classification and Reports
  sections where available.
- Search result cards show category, locality, precision and source without a
  redundant Recorded activities summary. Detailed facility classification stays
  available in the facility panel and full record.
- A verified source-codebook slaughter range appears in the full-page bio when
  supported, including for a processing-classified record with slaughter
  evidence. Preserve exclusive upper and unbounded lower values and the exact
  `last 360 days` period. Monthly product volume keeps its pounds/month units.
  A volume line remains below the summary only when that range was not included
  in the bio. Link the HTTPS codebooks in Source facts.

- Full pages start with the facility name, location, text category, generated
  summary, available volume estimates and satellite preview. The paper fits
  the tallest available tab. Both views show the full record ID at the bottom
  right. The standalone sheet has A4 portrait proportions at minimum and a
  copyable page link. Copy link also appears in the embedded record toolbar.
  Back to map restores the originating map view. Open in Map closes the record
  panel and shows the facility's map popup in the same release.
  Location, Classification, and Source have separate tabs. Each section's
  contents are visible under regular headings within the selected tab.
  Reports appears for applicable APHIS facilities, and Connections appears
  when available.
  The full page keeps released annual counts and dated inspection evidence in
  Report details within APHIS reports.
  Source and review shows the source and its origin. The source name links to
  the validated HTTPS source URL when available. Missing links stay plain text.
  Source files use explicit download labels with their format (including the
  extensionless NVWA XML feed). The same labels apply in map summaries, source
  facts, classification references, reports, codebooks and community post links.
  Known general endpoints may open their verified, source-specific official
  browsing page: Géorisques installations, the BVL portal's BLtU data, South
  Australia's matching Data.gov.au catalog, EEA version 16 in the EU data
  catalog, the INEGI DENUE documentation, and the current APHIS inspection search. Record-specific evidence links and retained acquisition provenance are preserved. Links are not probed from visitors'
  browsers; an upstream outage is not evidence that a dataset moved.
  The facility heading shows the name.
- Public source-reported and exact facility points also offer `Get directions`
  in the full record's Location tab. It sends only the public destination to the external map, never
  the visitor's origin. Approximate, city, coarse, mailing-locality and unmapped
  records have no external-map action. Existing Show on map remains available
  according to its normal mapped-location behavior.
- Map summaries have an `Open full record` link with the selected release and a
  close control.
- Full mapped records have `Open in Map`, centering/selecting that facility
  in the same release. Unmapped records have no location map/action.
- Single-record previews use the existing providers/pins: source/exact
  satellite zoom 15; approximate satellite zoom 9. Do not fetch the global point
  projection for these previews or invent an address from a locality.
- Show the category pin and short text label in search rows and expanded detail.
  Keep explanatory prose in facility details rather than repeating it in result cards.
  Map popups retain the source-referenced catalogue of 41 concise definitions,
  including six broad fallbacks and specific activities and APHIS classes.
  Select specific definitions only from
  recognised structured keys, source-native classes or affirmative facts.
  Where supplied, name the slaughter species and processed products together,
  or explain a second supported activity. Narrative flags accept only explicit
  true/yes/y/1; unknown values and conflicting or candidate classifications do
  not establish an activity. Product processing does not imply on-site slaughter.
  Category-level process descriptions must not assert a facility's particular
  slaughter method. Preserve exact source classification and all supporting
  activities in labeled detail. APHIS registration classes take precedence
  over generic fallback taxonomy in summaries; do not turn registration into
  an assertion about operations at the displayed location. Class T describes
  animal carriers, not laboratory-only transport. Legacy G/V explanations require
  their full source-native designation. A valid exact-matched research report
  may add its fiscal year, total and up to three named species counts with an
  accurate remainder, never a death count. Mixed research classes may add this
  dated fact as a third sentence. Ambiguous reports and duplicate species aliases
  cannot supply a narrative total. Keep existing verified 360-day volume ranges
  in their original units and periods; do not annualise them.
  Full facility pages show a short category description, useful facility facts
  when available, then one concise industry practice description. Omit the
  repeated general introduction from the industry paragraph. Practice
  wording has three stable variations per supported activity. Practice
  descriptions appear for every classified record; unclassified records do not
  acquire an invented activity. Descriptions stay scoped to the industry,
  species or named method, rather than assert a practice at the mapped site.
  Use direct, restrained wording about the animals and what happens to them;
  keep the discomfort without adding graphic detail or site-specific allegations.
  Species-specific slaughter descriptions require affirmative slaughter facts;
  processing flags do not establish animals kept, slaughter methods or on-site
  killing. Frequency words such as `commonly` require supporting prevalence
  evidence. Source links stay in the dedicated record tabs, outside the bio.
  Full-page details use plain wording for supported secondary activities,
  estimated volume ranges, alternate names, grant dates and exact source-reported operator
  relationships. Inferred or conflicting connections do not name an operator.
  Vary the first facility reference deterministically between its actual name
  and “this facility,” then use pronouns for follow-on details. Preserve names
  literally. Keep estimates explicit and preserve range bounds and periods;
  grant dates do not become opening dates. Map popup wording stays unchanged.
  Released report years, inspection dates and document links reuse the existing
  report requests. Dates do not establish inspection findings, and a Column E
  document link does not supply pain counts or procedure descriptions. The
  public record builder currently does not populate the preview DTO's annual
  species-count arrays; richer count prose requires eligible returned data.
  Avoid repeating facts already present in the short summary, and keep
  identifiers, coordinates and retrieval timestamps in their existing sections.
  Public Classification details shows category, activity and source classifications when available.
  Format underscores and
  technical activity labels; retain original values in data. Show all
  affirmative species/activities and supported slaughter/product estimates.
  Use `animals`, not `head`, in presentation.
- Keep available address/locality, basic precision and relevant outside-map or
  mailing-locality context visible in Location. Coordinates, source precision,
  coordinate review, method/provider and provider scores stay inspectable inside
  a collapsed Location details disclosure in rail and full pages. Label native points
  `Source-provided coordinates`; do not invent confidence or validation.
- Hide unknown lifecycle and internal taxonomy/crosswalk versions from UI.
  Do not hide useful original classifications or source evidence.
- Exact and inferred connections appear together in the record at every
  available confidence band. Use `Exact source`, `Inferred`, and `Source` for the
  source-assertion method. Keep real evidence/signals accessible, not repeated
  general disclaimer paragraphs. No human-confirmed connection state.
- A successful, unfiltered empty connection lookup omits the Connections section
  on the full page. The existing rail disclosure retains `None` without filters.
  The public facility view waits for the first connection page, including
  linked facility names, before showing the record. A failed lookup offers Retry.
- Use only public graph routes and supported entity mappings. An organization
  summary does not gain a fabricated facility page. A canvas limit or API page
  bound is not a graph storage cap.
- APHIS reports appear for relevant APHIS records. Opening a record loads
  up to five inspection reports automatically. For research and unrecognized
  certificate classes, it fills the first five annual report slots when history
  is available, following short pages with a bounded number of requests. Each list has its own retry
  and pagination controls. The release-scoped lookup combines released
  evidence references with additional official historical document links for
  that same source identifier. Keep those origins structured and distinct.
  Successful empty searches are not errors; source pages are not report files.
  Verified sample history includes pre-2025 annual and inspection PDFs, not a
  claim that every facility has a complete archive.

## Contribution behavior

Community opens `#/community` as a compact topic index. Each topic has a
separate rounded card in the same warm paper as the thread. Each card shows
the title, then the public author, then an excerpt. Contribution type,
country when available, and date appear below the excerpt. The reply count
sits beside this information. Source links belong in eligible posts.
Topic links use the stable public contribution UUID across published versions.
Start a discussion opens the General post editor. Contribute opens facility
intake and gives access to the other submission forms.
A thread opens in a warm-paper reader with the original post, related record
context where available, approved source links on Evidence and General posts,
and approved replies in chronological order. Replies use text-only intake and private tracking after submission.
Name icons in the thread reader use the first grapheme of each of the first three whitespace-delimited
words. The approved display name determines a named author's color. An anonymous
post uses a question mark and a color derived from its public contribution UUID,
which keeps that post's icon consistent across views. Draft and moderator
previews use the same initials rule.
Reply sits directly below the conversation; the Join the conversation composer
is hidden until Reply is clicked. Root feeds contain
only facility/evidence/general topics, with
all types and countries shown by default and newest-first publication order.
An explicit Filters control opens type/country checkboxes, with Clear filters
and Show results; there is no source filter. Sorting offers newest to oldest
and oldest to newest across paginated results. On phones, Filter & sort opens
sorting and the type and country filters in one panel. Keep Start a discussion,
Contribute and the shorter Track button together above Topics. Tracking uses the
same dark button treatment as Contribute's tracking action and retains the full
accessible name and return-map context. Keep the Topics/filter/sort toolbar on
one compact type scale, with controls and text aligned and its active scope
clearly separated from the filter button.
Approved evidence contributions also appear in the full
facility page's Contributions tab, scoped to that record and dataset. The first
page loads before the record opens so the tab can show the count and an empty
state can link directly to the facility's evidence form. Public
usernames are optional display labels, not accounts or verified identities, and
are editable/removable in moderator publication preview. Public posts and replies omit review/source disclosures; moderation records and
publication approval remain in the private review workflow.
Every reply must pass privacy screening and publication approval; pending replies
never appear optimistically in the public thread. Publication approval and facility-database approval remain
separate. Empty, loading and retry states must be explicit.

The Moderator badge identifies server-recorded operator authorship, separately
from publication approval. Show it beside the author on topic rows, thread
headers, full posts, replies and staff previews, including on phones. Never infer
it from a displayed username or reviewer role. Missing legacy authorship fields
default to a community contributor; unknown roles fail closed. The public badge
contains no private operator ID, email or credential.

Operators with a configured public posting name have Review submissions and
Write a post or reply workspace controls. Reuse the ordinary General, New
facility, Evidence and text-reply forms, with the configured public name read-only
and an explicit Posting as identity plus Moderator badge. Replies first load the
root thread's title and author; closed or unavailable threads cannot be selected.
Review moderator post/reply creates a private draft, then selects its original
submission in the existing preview and approval workflow. Creation alone does
not publish or return a visitor tracking receipt. Retain text on failure and reuse
the request ID for an exact retry; changed text starts a new request. Composer
drafts and credentials stay in page memory. Non-posting and maintenance operator
credentials have no authoring controls. Accounts and thread subscriptions remain
outside this scope.
For a moderator-authored draft, a non-posting credential sees the submitted
version read-only and an explanation of the posting permission requirement;
hide/decline/delete controls remain available, while public editing and approval
are withheld. Visitor submissions retain their ordinary review controls.

The operator panel at `#/contribution-review` opens on a graphite queue with
search and a separate Filters disclosure. Choosing a submission opens a focused
review screen. Returning to the queue keeps the applied scope and draft.
Other decisions contains hold, decline, private email when available, and
history. Permanent deletion has its own confirmation.
Submitted version is always visible with immutable author/text, source links,
observation date, facility/context fields and clearly marked moderator-only
supporting notes. Replies show one parent context card followed by the full
submitted reply. Original material is never hidden in a disclosure.
Public version opens only through the Edit public version button; Done editing
retains edits. Complete submissions can proceed unchanged without opening it.
Incomplete public text explains the missing field and offers explicit editing,
without opening the editor automatically. Every entry loads authenticated private
publication context before approval. Retained approved versions are used even
when held, declined or screened, preserving redacted title, text, author, links,
date and location. Unavailable, malformed or missing expected projections block
approval with Retry publication context; raw intake is never the fallback.
Never-published submissions use intake fields only after the context confirms
there is no retained approved version.

Evidence review groups the outcome, required review note, privacy check and
required I approve this submission for public posting checkbox. General posts use Content review with a `not_applicable` factual outcome, optional
country and no facility/date fields. Approved optional links appear as ordinary
links within the post, mirrored in draft/moderator previews, with no Sources and
Review disclosure. Replies use
Content review and an inconclusive backend outcome without a factual-assessment
selector. Edits invalidate preview and approval of earlier wording. Preview post
or Preview reply shows the exact allowlisted draft; Approve and publish is a
separate final action. Back to review leaves preview predictably. Original
content remains visible throughout. Final approval atomically records privacy
checks and publication, with no separate screening request or temporary hiding
of a currently public version. An ambiguous failure preserves the exact approval
payload and request ID in page memory; retry sends the same request without
adding another version. Editing content, review details or either checkbox clears
that attempt and invalidates preview. Busy controls prevent in-flight edits.

Every queue row carries a mandatory review token and approved-version number.
Publication, ordinary decisions, report resolve/hide and thread controls send the
reviewed token. A changed context, refreshed queue or server conflict preserves
the draft but blocks approval. Reload latest review explicitly discards that
draft and its checks before loading fresh context; refresh never stamps a newer
token onto an old review. Report/thread failures require a queue refresh before
another decision. Protective permanent deletion remains separately confirmed.

Queue tools are compact, use ordinary document scrolling and retain search,
filters, sort and cursor pagination. Desktop choices stack at full width;
phones use a native Review submission chooser before the selected content.
No sticky or nested-scroll panes. Unsaved editor/review state stays in page
memory across selection and pagination, never browser storage. Private reports
and submissions without posting permission cannot publish. Keep for later and
Decline are secondary; irreversible deletion is under a More actions button
and requires explicit confirmation of content/reply/tracking consequences.
Private email stays distinct from public replies. History and Advanced tools
remain optional, while source/date material is always visible (date optional).

Private queue tools show the signed-in moderator label, status/type filters,
explicit title/public-username search, oldest/newest sorting and cursor-based
Previous/Next pages. Search runs only when submitted; filter or sort changes
start again at the first page. Matching results and the global pending count
are distinct. Applied query context stays visible, and failed requests retain
the previous page with a clear retry message. Tokens, search terms and drafts
stay out of URLs and browser storage; named moderator identity is private.
Each submission has a private Decision history disclosure with actions, actor,
reason and UTC time, newest first, plus Load more and retry. Historical events
without recorded identity say Unknown operator (legacy); system actions say
System. History refreshes after decisions, publication and private email, and
remains available after submitted content is deleted.

Each public post/reply has a Report control when reporting is enabled. It opens
a private reason/explanation form with optional follow-up email and a private
tracking receipt. Reports never become public posts or copy the target body
into the explanation. The moderator queue shows report reason/context, highlights
unresolved privacy reports and offers Privacy reports first sorting. Mark resolved
and Reopen report change the report only. Hide reported post for review is a
separate explicit, reversible action; it does not resolve the report.

Published root topics have Close thread/Reopen thread controls. Closing pauses
new reply intake while preserving approved replies and their count; pending
replies can still be reviewed. Public closed state replaces the reply prompt.
A stale composer handles a closure conflict without claiming the reply was sent.

Operations health is an explicit operator button showing aggregate queue,
retained email-outbox and cleanup information. Its loading/error/retry states
preserve the selected review. Missing cleanup timestamps say no run is recorded;
intake cleanup is not proof of a scheduled caller. Email-disabled and unknown
historical outcomes are explicit; outbox counts are neither lifetime totals nor
confirmed delivery. This view installs no cleanup schedule and performs no writes.
Missing oldest-pending timestamps with nonzero pending counts say Not recorded,
not None queued. Expiration counts describe the last explicit cleanup run and
display Not recorded until that run has a recorded completion timestamp.

Evidence intake adds a title and additional source links. Both evidence and
new-facility intake show `Post my contribution to the community board`, checked
by default and allowing opt-out. Store the submitted choice; never infer
permission for older submissions. Optional private supporting notes stay outside
the public payload. Moderators prepare a public version after privacy screening
and must preview it before approval. Preserve old private-only submissions;
permission cannot be inferred from the original sharing checkbox. New-facility
posts use moderator-previewed name, country and locality, with no record link
until a separate curated record workflow exists. Publishing a post never creates
a facility, source row, map pin or release membership.

Contribute uses a single form surface with the category and task controls above
the current form. The two categories are Contribute and Report a problem.
Contribute offers General post, New facility and Evidence. Report a problem offers Correction,
Duplicate, Privacy/removal and Website bug. Preserve direct old task URLs and
independent drafts, target/return-map context, tracking and privacy fallback.
Use the same two category tabs on phones with a compact grouped subtype chooser.
Mobile forms use the normal page scroll; submit and receipt actions remain fully
readable without nested frames or fixed overlays. Preserve older task URLs and
target/return-map context. Bug reports
save into the system and return confirmation/tracking, never an email draft.
General posts and replies are composed directly in the warm-paper post layout.
Evidence starts with the existing record and the finding. New facility intake
places the name and primary activity in the main form. Reports lead with the
record or issue being reported. Secondary fields stay available under
Additional details (optional). Keep draft values when it closes and reopen it
to show and focus an invalid secondary field. The optional public username stays
outside that disclosure, directly above the community-board posting checkbox.
Supporting notes are labeled Private note for moderators, with the explanation
“This is a private note that only the project moderators will receive.”
Public posting and sharing
permission stay visible beside submission. Explain that public posting requires
moderator approval and clearing its checkbox keeps the submission private.
Optional follow-up email stays visible at the bottom of the form. When email
delivery is enabled, explain that it covers the submission’s status and private
messages from moderators. Preview content includes only public fields. Follow-up
email and supporting notes stay private. Required fields and errors remain
explicit, with 16px mobile inputs and usable touch targets.
The suggested location pin follows the selected primary activity's shared map
artwork and updates without moving the point. Omit the partial tile-failure banner;
retain coordinate entry and the map-initialization fallback. Preserve the existing structured fields, category pins,
precision choices and location picker. Existing-record actions preselect their
target; allow bounded public facility search or a pasted record link/ID.
Selecting a search result moves keyboard focus to the selected record.
An unavailable public record must not prevent a valid privacy request.

Keep unfinished drafts in page memory across task switches and in-app navigation,
scoped to the chosen record. Keep drafts out of browser storage, query
strings and logs. Successful submission replaces the form with
its actual receipt, private tracking link and a copy action with accurate
success/failure feedback. A submission reference alone does not grant access.
Tracking shows only returned states and facts: privacy screening is not factual
approval, and removing intake does not establish removal of its public target.
Do not show simulated decisions, unsupported reply/email controls or an E2EE
claim. New messaging and notification features require the actual backend
capability and verified transport before appearing in the public flow.
Beside Copy tracking link, show: `Save this link. You cannot access your submission again without it.`

Accept the private tracking link directly or pasted into Track a submission.
Show where to find the link before a visitor enters anything. Community country
filters support typing a country name, and the facility problem form links to
the separate website bug report.
The capability stays in the fragment and status credentials are sent in a
POST body. Accounts, uploads and receipt recovery are
not implemented. The optional follow-up email is visible near the send button.
With email delivery enabled, entering an address opts the contributor into a
confirmation with their private tracking link, status
updates and reviewer replies. The private review queue offers Reply only for a
currently opted-in contact. The legacy unreviewed community browser requires an
eligible published community release; reviewed evidence browsing uses separately
approved public versions. Intake never automatically changes the
curated map, graph or counts. The [contribution contract](../governance/user-submitted-data.md)
and [production runbook](../deployment/production-operations.md) own operational details.
Email preference links use `#/email-preferences` with a private fragment capability.

When capabilities enable post subscriptions, public-post and reply forms reveal
“Subscribe to public replies to this post” below a nonempty follow-up email. It is
checked for a new draft; hiding/revealing it while editing preserves an explicit
opt-out. Clearing the email or public-posting consent excludes subscription fields
from submission. Private reports never offer it. Explain mailbox confirmation
and that follows continue until unsubscribe beside the option and on the received
confirmation. New status/follow-up email disclosures also say until opt-out and
send the explicit `until-opt-out-v1` consent version. Private content and tracking
keep their separate 180-day deadline; earlier email permissions are not renewed.
Preference links render explicit Confirm post updates / Stop post updates actions;
opening the link alone never mutates consent. After success remove its secret
from the address bar. Email and thread links preserve the selected language.
Opening the page does not unsubscribe; an explicit action POSTs it in the body.
Stopping email deletes that submission contact and queued recipient jobs, while
preserving the contribution and tracking. Status/follow-up email contains no
promotional content. Thread follows use separate confirmation and unsubscribe
capabilities and remain disabled unless the server explicitly enables them.

Maintainers access `#/contribution-review` with the contribution service's
operator token. In split-service local previews, public intake/status and
private review requests must use the same contribution service; the normal
public data API remains separate.

### Local encrypted inbox

The encrypted intake and two-way reviewer inbox are an opt-in development
experiment. `VITE_SECURE_INBOX_EXPERIMENT=true` requires Vite development mode;
production builds exclude the SDK and encrypted API client. Pin the full public
reviewer fingerprint independently through `VITE_SECURE_REVIEWER_FINGERPRINT`.
`UEC_SECURE_COMMUNITY_API_ORIGIN` can proxy only the secure endpoints to a
loopback HTTP API, ahead of the normal contribution/data proxies. This option
is local to the Vite process. The backend capability must also be enabled and
match the configured key; failure does not fall back to plaintext intake.

The local Contribute flow encrypts the structured draft and signs it with a
per-case contributor key. OpenPGP.js 6.3.2 encrypts each message for the contributor
and reviewer. Only ciphertext, public keys and relay metadata reach the service.
Both public keys are parsed and their full fingerprints checked locally. Signed
message context binds the protocol, case, message, author, classification and
both fingerprints. Decryption is buffered and bounded; all messages must pass
signature/context checks before the view receives submission text.

`#/secure-inbox` supports verified messages, encrypted replies and processing
status. `#/secure-review` supports metadata queue access, local reviewer-key
unlock, verified messages, encrypted replies and explicit status/removal actions.
Operator tokens, private keys, drafts and decrypted text stay in memory. Inbox
access secrets travel in POST bodies and private URL fragments, never query
parameters sent to the server. Removing an inbox revokes intake access; it does
not remove its public map target or publish a decision into the dataset.

The receipt downloads a local encrypted `.asc` recovery file and supplies a
separate random recovery key. Both are needed to reopen on another device.
The file contains the contributor private key, case access and observed-history
checkpoint under SDK password encryption and a self-signature. It is never
uploaded by the interface. The reviewer key uses the same local encrypted-file
pattern. Browser storage does not retain keys or recovery secrets. API retries
reuse the exact prepared identifiers and ciphertext.

Identical authenticated history rereads are allowed. Acknowledged outgoing
replies are pinned before refreshing. Missing previously observed or acknowledged
messages, reordered history or a conflicting message ID fail verification and
clear displayed text. This checkpoint does not prove freshness across an older
recovery backup or authenticate relay status/timestamps. There are no attachment,
automatic publication or email-alert controls. This local implementation is not
a production E2EE guarantee; activation and operational requirements belong to
the contribution contract and production runbook linked above.

Focused checks are `secureInbox.test.ts`, `secureCommunityRepository.test.ts`
and the secure cases in `communityProxy.test.ts`. The real relay and browser
journeys are opt-in through `UEC_SECURE_RELAY_INTEGRATION=true` and
`UEC_SECURE_RELAY_BROWSER=true`, using an owned disposable database and synthetic
submissions. Local fixture material belongs only in ignored `target/` paths.

## Exact copy and informational pages

Use supplied wording verbatim. No em dashes in authored visitor copy, internal
candidate/projection jargon, repeated category summaries, unsolicited warning
blocks or polite filler. Preserve source-native evidence, provider attribution
and required public unreviewed-community context.

- About opens with the current project introduction, traceability statement and
  shared coverage statistics. The scale/counter narrative belongs on the landing
  page; do not duplicate it in the About guides.
- Rates/source notes remain in the model. Do not restore counter Source and
  method or About Sources and methods sections, or relocate them as replacement copy.
- The closing `Until Every Cage is Empty` heading is followed by the existing logo.
- Footer opens `An independent, open-source, ad-free project.` No feedback invitation.
  Credit `Counter Adapted from ADAPTT.`, linking ADAPTT to
  `https://www.adaptt.org/`. Retain project/support/code links and distinct
  software/data licences; do not restore obsolete country/version claims.
- About places a labeled “Choose a section” navigation directly beneath coverage.
  Four bordered controls show How to use, Reports, Contribute and FAQ, with a
  filled teal active state, 14px semibold labels and 44px touch targets. On phones
  they form two rows so every section is visible without horizontal scrolling.
  Keep its prose short and direct; retain specific source, review
  and technology details where they explain credibility or how the site works.
  How to use starts with the pin legend, followed by map search and opening or
  sharing a record. The focused screenshots open at full size and the search
  examples link to the corresponding map views. Reports holds the APHIS annual, inspection and Column E
  guidance. There is no Connections guide or placeholder content on About.
  Contribute explains Community posting,
  public visibility, optional anonymous display, private follow-up and tracking.
  Lead Choose what’s public with anonymous posting, a public username and an
  optional email used privately by the project team for follow-up. Keep these
  choices in one section. Avoid repeated contrast-based explanations.
  FAQ keeps twelve friendly answers, explains the sourcing pipeline and checksums
  in plain language, and has a separate Technologies used entry. It links to the
  open-source code and independently inspectable
  original sources. Keep source dates distinct from dataset release dates.
  Submission/tracking instructions live in Contribute; shared-language guidance
  lives in the language menu.
  It groups practical questions about discovery,
  records/data, contributions and help. Keep the release explanation and runtime
  newest release date, project links and existing report examples.
  Only the selected panel is mounted. An explicit `tab` URL parameter selects
  How to use, Reports, Contribute or FAQ. Its short “Where we’re heading” section
  describes goals and invites public-source research, corrections, testing and code.
  The old `tab=connections` opens How to use; `tab=records`
  opens Reports; existing `section` links retain their earlier FAQ
  meanings, including the legacy `records` alias for Technology. Tab links retain
  language and safe return-map context and support native Back/Forward.
  About and the landing page share coverage totals. Only the figures show
  Loading while totals are fetched.

## Boundaries and acceptance

Release/profile eligibility and current restrictions apply to UI, APIs, caches,
history and exports. Never expose private routes/tokens/raw evidence in the
public bundle. Keep community submissions separate from curated records.
The map does not request device location. Visitors can search by city or U.S. state.

Debug controls operate in memory with Reset defaults. Show current renderer,
release identity, aggregate list/map matching state, meaningful timings and
layout dimensions; hide inactive renderer controls and label unavailable
metrics. Clustering supports Auto/On/Off. Layout width, result spacing/type and
pin scale tune the actual current UI. Diagnostic copying uses an explicit
allowlist of aggregate/version/timing/settings data, excluding raw queries,
facility IDs/names, coordinates, request URLs, tokens and payloads.

Maintain keyboard access, visible focus, reduced motion, screen-reader labels
and usable narrow/zoomed layouts. Test the actual public built route and real
approved data where available; synthetic unit/negative tests supplement, not
replace, real-data acceptance.

English, Spanish, French, German, Dutch, Danish, Italian, Polish, Brazilian
Portuguese, European Portuguese and Simplified Chinese (简体中文)
are available from the
language button in the shared header. The popover shows native
language names, closes with Escape or an outside click, and returns keyboard
focus to its button. Opening it closes Tools and vice versa. English is the
default; missing translations fall back to English. Additional catalogs load on
demand, keeping the current language until loading succeeds. Reloading restores
a saved language without overwriting its preference during loading.
Language switching preserves map camera,
release, filters and selection. Public About and methodology, filter labels and
normalized options, Data/download copy, records and contribution flows use the
shared dictionaries. Country display names and formatted dates/numbers use the
selected locale. Source names, identifiers, unknown source facts and user content
retain their original language. Missing-name placeholders and unmapped result
labels are localized. Client-only name-presence metadata distinguishes a generated
placeholder from an identical source-provided name; cached map summaries retain
that metadata and translate only when rendered. Generated Swagger references and operator/debug
strings may remain English. Extend the existing dictionary rather than
creating another localization path or rewriting approved English copy.
The Portuguese variants share the complete Brazilian Portuguese catalog, with
European Portuguese wording loaded as a checked set of regional overrides.
Both assets must load successfully before selecting European Portuguese.
The selected language is also recorded in the page's top-level query string,
for example `?lang=fr#/map`. A supported language in an incoming link takes
precedence over the saved choice, then the browser's ordered preferred languages,
then English. Browser regional tags use their supported base language; Portuguese
selects Portugal for `pt-PT` and Brazil otherwise. Chinese selects only a Simplified
script preference, skipping Traditional Chinese for the next supported preference.
Detection runs locally and needs no location lookup or extra service.
Language changes replace the current URL without changing the
map/route or creating extra history entries. Hash navigation, shared map/record
links, reloads and browser history retain or restore the URL's language. A failed
catalog download leaves the active choice and incoming requested language intact
for retry. Copied map links retain `lang` while dropping unrelated top-level query
parameters, as before.
All translated catalogs share the full source-key set, including Community,
email, About guide captions/alt text and map-list controls. `npm run check:locales`
also runs as part of `npm run check` and production builds. It checks key parity,
nonempty translations and interpolation fields, then scans public `tr()` calls,
static conditional/derived labels and translated snippet arguments for source
keys missing from the Spanish source-key catalog. Register new public messages
there and translate them in every full catalog before merging. Regional overrides
may only replace registered base keys. Operator/debug and local research-preview
renderers remain outside the public source scan; dynamic source/user content is
not treated as interface copy. Story catalogs retain their separate typed and
placeholder checks. These checks do not replace native-speaker proofreading.
Dynamic interface statuses such as terrain notices use the `TranslationKey` type
so new status messages must also be registered before the type check passes.

The map search entry opens the results workspace and uses the interface focus color to mark
keyboard focus. Public geometry
provider metadata accepts source-reference attributions up to 500 characters;
all other provenance bounds and the closed field allowlist remain in force.

Check translated controls at narrow widths. The persistent map-projection cache retains
one release/profile/manifest/restriction identity, replacing older copies after
successful validation. IndexedDB retains a protected unfiltered default hierarchy and up to three
recent filtered hierarchies for one release identity across reloads, sharing a
64 MiB default total budget. Filtered writes cannot evict the default. Changed
release, manifest, suppression, input content or hierarchy settings still
invalidate reuse. A filtered first visit warms the standard default hierarchy
after the visible source is ready, reusing the verified feed, then releases its
extra worker source. Browser storage remains best effort and can be cleared. The first render waits up to five seconds after the feed is
ready to include a pending, verified municipality supplement in the same index.
The cache hash
includes release/profile/manifest/restriction identity, complete matched point
content, clustering options and pinned engine/codec versions. Restoring
reattaches validated KD trees to a native empty shell without reclustering.
Snapshots reference point properties in the validated current input and pack
projected coordinates and KD/numeric data as binary buffers, avoiding a second
copy of the full facility object graph. The complete input-content hash must
match before these references can be restored. Incompatible inputs retain the
JSON/lossless-gzip fallback within the same 64 MiB budget; decoding is bounded
before parsing and native-tree validation. Compatible existing gzip snapshots
remain reusable; the encoding upgrade does not force a rebuild. Debug diagnostics include the stored size
and a bounded failure reason. Restoring still incurs storage,
parsing and validation work; skipping the build does not guarantee lower total
startup time on every dataset or device.
Large validated public point collections cross the native worker boundary as
a JSON-string envelope. The worker reuses the serialized features for hashing,
and the original main-thread source data and native queries remain intact.
This adapter is guarded against the pinned engine version and source-parameter
method; unsupported values and private/device views use native transport.
Storage failure, corrupt data or an incompatible snapshot falls back to a new
build. The public map uses a foreground loading and warning bars. Cache and index
states remain in the debug menu. Projection-cache status and byte
metrics come from public feed metadata. Projection byte measurements are saved
with newly cached feeds; older entries may show an unmeasured value rather than
serializing the entire feed again just for a diagnostic. Cache Storage failures use validated
network data rather than preventing the map from loading. Private preview and
device-derived search views do not persist indexes, raw queries or camera data.
Public in-app navigation keeps one hidden, inert map and its built worker index in memory.
Returning rechecks the selected release's manifest and restriction identity
before revealing it. A network failure or temporary HTTP 408/500/502/503/504
response gets one fresh no-store retry after 350 ms, cancelled on navigation.
Unavailable, invalid and wrongly pinned manifests never get this retry. Changed
identities replace the projection; exhausted or invalid verification clears the
retained data, unmounts the map and offers Retry. Private preview maps
are not retained. If the lazy public-map module fails to download, a fresh
same-origin document check can reload the page once, including an unchanged
build. For a same-build failure, the generated `map-recovery.json` identifies
the public map modules and stylesheet for a bounded, same-origin HTTP cache
refresh before reloading; this also clears WebKit's cached failed downloads.
A session guard prevents reload loops, navigation cancels recovery, and
application exceptions alone do not trigger a same-build reload. Changed matching membership or clustering options rebuild
clusters so counts and membership match the search. Do not reopen
map-engine selection or redesign approved visual behavior.

Viewed raster tiles use a shared provider-URL-hashed Cache Storage LRU, capped
at 1,024 entries/32 MiB by default, with a 2,048-entry debug ceiling. Reuse
honors provider expiry and a seven-day
maximum age cap. Initial metadata reads run in bounded background batches;
visible tiles read their own verified entry without waiting for the inventory.
New tile writes queue behind unfinished inventory using a separate byte copy,
bounded by the entry and byte budgets. A verified cache hit returns immediately
and updates recency in memory. Recency is saved
in the background at most once per minute per tile.
If CORS does not expose an absolute freshness deadline, as
with the current Esri response headers, the browser's HTTP cache remains
responsible for reuse; do not invent a renewed TTL or prefetch worldwide tiles.
Private preview/device-camera views bypass this extra persistence, including
late writes. Native decoded-tile retention defaults to 128 tiles per source.
This is an upper bound on unused tiles, further limited by MapLibre's
viewport-sized cache; active visible tiles are separate. Exported diagnostics
include actual per-source RAM cache usage/capacity and disk-pruning counts by
entry, byte and expiry limit. The 64 MiB index limit and existing RAM/world
budgets remain unchanged.
Visible provider-tile requests use high fetch priority. World-bundle warming
uses low priority after startup and idle scheduling. Warming pauses during
camera movement and while the tab is hidden, then resumes through the idle
queue. The native tile-cover order remains center-first. A compact bottom-center
pill leaves the basemap visible throughout startup. Independently tracked tasks
cover dataset verification, locations, search results, selected-record details,
filters, pin-index build/restore, visible tiles and terrain. One task stays selected
until it completes; short tasks wait 800 ms before appearing. The smaller pill
uses one line: a fixed percentage column with room for `100%`, followed by the action
and bold subject, for example `67% Building **cluster index** · Pass 1/2`. Observed
index preparation phases are numbered, not labeled as separate zoom builds: one index
contains the clustering levels. Worker handoff says “Preparing map data”, cache
lookup says “Checking index cache”;
“Restoring” is reserved for a confirmed cache restore. Other tasks identify their
request or verification check as an observed step/total in the current batch.
Totals include known work only and can grow when another operation starts;
they reset when the batch settles. Tile and terrain labels show the actual
camera zoom (`At zoom 11`), rather than a viewport counter. Street/satellite
provider handoffs say “Loading street imagery” or “Loading satellite imagery”,
track the incoming tiles, and finish after the visual handoff completes. Their
old top-of-map loading and error notices are removed on the public map. There is no spinner or unit
count. Cached search opening does not create work or a pill.
Background world warming and cache fullness do not affect foreground status.

The loading counter has a logical one-percentage-point tick clock (200 Hz by
default), rendered separately at 30 Hz. Measured tile targets are interpolated
at that same rate. Unmeasured work follows an estimated timeline, capped at
90% until actual completion; its tooltip identifies estimated progress. Actual
completion advances the remaining distance at the configured rate, displays
100% for at least 50 ms, then selects the next active task or hides. At 200 Hz,
0–100 takes 500 ms and 50–100 takes 250 ms. Unseen tasks advance independently;
completed unseen tasks are skipped. No animation delays API data, rendering or
interaction. Warnings/errors appear immediately in their own bar. Navigation, changed request
context and failures cancel stale success animations. Hidden tabs suspend the
display clock. One hosted status stack spans module startup, release checks and the
retained map, avoiding duplicate pills at component handoffs.

Debug → Loading animation controls tick rate, rendering rate, completion hold,
estimate ceiling, conservative margin and expected duration for each stage.
Overrides are temporary; reset restores measured defaults. Diagnostics contain
these settings and per-stage aggregate session timings, without queries or task
contexts. OS reduced motion bypasses estimation, interpolation and completion
holds: unmeasured stages show 0%, measured percentages update immediately, and
completed stages disappear immediately.

Initial durations use three cold/warm browser pairs against the live Render
website/database on 2026-12-07 UTC, rounded up to 50 ms plus a 35% default margin:

| Stage | Samples | Mean ms | Observed range ms |
| --- | ---: | ---: | ---: |
| Dataset verification request | 12 | 538 | 76–2095 |
| Record-list request | 6 | 285 | 122–446 |
| Filter request | 6 | 144 | 104–290 |
| Locations, end to end | 6 | 1036 | 420–1814 |
| Record-detail request | 6 | 105 | 78–160 |
| Native index preparation | 6 | 5225 | 4284–6084 |
| Terrain viewport | 1 | 1173 | 1173 |

These are bounded measurements on one desktop/network, not a latency guarantee.
No independent successful restore or module-startup sample was available;
restore uses the index baseline and module startup the verification baseline.
Tiles use measured readiness, with the terrain baseline only as a fallback when
counts are unavailable. No record contents were retained in this timing sample.

A separate compact bar shows one prioritized warning or error above loading.
Both bars share a neutral border, fixed height and one-line layout; only the
severity icon changes color. Retry fits inside that height. A warning that
appears without loading starts at the bottom. If loading appears later, it
slides up and stays raised for that visible warning episode, even after loading
finishes. Cleared warnings fade out over 140 ms. Public search and map-matching
failures use this bar instead of duplicate inline recovery panels.
Settings → Debug contains timing, cache and loading-animation controls; there
is no separate optional performance mini-panel.
Slow-loading bases are five seconds for data, fifteen for pin preparation, and
eight seconds without progress for settled visible tiles. The default 35%
margin makes these warning thresholds 6.75, 20.25 and 10.8 seconds. Camera health samples only
visible movement, warning after a three-second window with p90 frame gaps over
67 ms; idle and hidden-tab frame rates are not treated as failures. Request,
verification, renderer, imagery, terrain and filter failures have localized
messages; retryable requests offer Retry for their current context.
Automatic busy retries get a two-second grace period before showing a warning.
`search_timed_out` remains distinct from connection/admission errors internally,
but its narrowing warning is disabled. Do not replace it with another popup.
A timed-out similar-match expansion keeps only its verified strong cohort and
does not show a duplicate generic refinement notice or a false final empty state. Errors take
precedence, with stable selection among equal-priority warnings. Success,
changed request context and map deactivation clear obsolete status. Short work
is debounced and announcements exclude changing percentages. Short warning labels
keep full recovery messages available to assistive technology and on hover.
Release verification continues to gate access to retained pins. Reduced-motion
users get no exit fade. Ordinary searches can show foreground status
without covering the map or reopening a startup overlay.
Detailed raster tiles, cached world satellite imagery and transport raster
tiles share a 240 ms native fade on flat maps. Debug tunes this
from 0–1000 ms. MapLibre disables the native tile fade with terrain, and the
control shows that limitation; exported diagnostics report effective world and
detail fade values alongside terrain state. Street overview vectors do not use
raster tile fading. The separate street and satellite transition
defaults to 800 ms and has a 0–1000 ms control. The map reuses its two
raster layers during that transition and hides the inactive provider.
Street and satellite keep more previously viewed tiles in RAM for zoom-outs,
within the per-source tile limit.
World preview opacity
defaults to 100%.

A bundled Natural Earth v5.1.2 1:110m land outline renders beneath raster tiles.
This small public-domain reference asset contains no facility or personal data;
its source URL and original checksum are recorded in `baseMapStyle.ts`.
It remains the final world-outline fallback. A separate self-hosted overview
provides real worldwide roads, boundaries and place labels from Protomaps,
plus NASA Blue Marble satellite imagery, at zooms 0–5. Local per-zoom bundles
total about 16.12 MiB through zoom 5 or 6.41 MiB through zoom 4, excluding the
small manifest files. Labels use local system fonts. These are overview baselines; the existing OSM
and Esri providers continue to supply detailed/current map tiles above them.
Sources, licenses, checksums and reproduction scripts are recorded in
`frontend/public/world-baseline/NOTICE.txt` and the local manifests. Provider,
OpenStreetMap, NASA and Natural Earth attribution remain accessible from the
map credit toggle.

World bundles use a separate content-addressed cache with a 30-day lifetime.
Background warming begins after the map is ready and idle: desktop defaults
to zoom 5 within 24 MiB; mobile preloads streets through zoom 4 and satellite
through zoom 5 (about 7.51 MiB combined) within the same 12 MiB budget. Data Saver
skips automatic warming. Navigation, deactivation and settings changes cancel
pending warming; private/device-camera views do not initiate it. Demand tile
requests can read small local byte ranges before a whole bundle is ready.
Street overview layers stop at zoom 6. Satellite imagery stays underneath
detail at higher camera zooms while its source remains capped at zoom 5,
providing a coarse image during detailed-tile gaps in both flat and terrain
views. A separate zoom-0 satellite underlay keeps global imagery beneath zoom-5
requests too. Basemap sources retain adaptive distance-based tile detail at
pitched angles; only facility symbols use a fixed camera-zoom hierarchy. Opening a detailed map uses small demand byte ranges rather than
downloading complete world bundles. Missing storage still permits normal
map loading. Cache settings and diagnostics stay aggregate and coordinate-free.

Debug Cache controls tune index/tile persistence, byte/entry budgets, tile TTL
cap, native RAM retention and the world-outline opacity. Changes are in memory
with Reset defaults and separate Clear built index/Clear viewed tiles actions.
World overview controls separately tune preload, maximum zoom and byte budget,
and clear/reset its cache. The preview-opacity slider affects all overview layers.
The TTL control can shorten provider freshness, never extend it. Metrics
distinguish source updates from actual cache builds/restores and report tile
hits, misses, evictions and HTTP-cache delegation.
Satellite requests delegated to the browser are not application cache hits.
When provider freshness headers are hidden by CORS, an application hit count of
zero can coexist with browser disk-cache reuse. The browser-managed counter
records delegation, not verified cache hits or transferred bytes.

Facility clusters and basemap raster LOD use camera zoom rather than bearing or
distance to individual tiles. Rotation at a fixed center and zoom keeps the
same cluster hierarchy and raster resolution; newly visible tiles may still
load. Terrain retains adaptive LOD. Selection flights settle the camera at the
target's terrain elevation once its DEM is ready, preserving zoom, bearing and
pitch. Manual movement cancels this pending selection adjustment.
Raster handoffs and terrain activation check their own source after native
render updates as well as source events. Street and Satellite use separate
raster sources during the handoff. The current style stays visible until the
camera settles and the replacement tiles are ready. The replacement fades in
over 800 ms by default before the previous provider is removed. Debug controls
set this fade separately from the 2D tile fade. Raster handoffs allow 30 seconds for
readiness, and terrain activation allows ten. A source error or cancellation
ends the wait immediately and leaves the current imagery visible.

Native cluster animation keeps non-overlapping unchanged identities visible in
the native renderer and holds vanished originals on a bounded, geographically anchored
canvas during a zoom gesture. Permanent feature-state paint expressions mask
changing identities and their connected overlapping symbols; gestures do not
rewrite layer paint or reload source tiles. Promote the existing point key to preserve full UUID feature identities.
When zoom-in settles, children travel from their parent cluster to their new
positions. With the default zero idle delay, zoom-out merges advance through
placed scenes while the camera moves, coalescing further changes until the
current short cue finishes. Adopt each newly revealed region's first native
scene immediately, including arrivals during a worker read or another cue.
Identify related branches by native ancestor IDs carried in tile-local
properties, rather than treating a viewport rectangle as evidence of a prior
child. Late first arrivals inside that rectangle must also remain visible.
Derive numeric parent links once per native tree generation; clone tile tags
so the added ancestry never changes source data or persisted index snapshots.
Each observed region's subsequent changes use the same hold and parent-origin animation
as the original region. Never blanket-hide space before observing its first scene. Keep
unpaired arrivals through intermediate checkpoints and hold vanished marks
even while a different branch animates. Retire them only when their matching
parents replace them; do not discard them with an older worker snapshot.
If only a new region arrives, retain the scene and keep tracking until its
parent hierarchy arrives; remember the new identities to avoid repeated reads.
After an empty lookup, coalesce unrelated arrivals at the same native zoom
rather than querying each partially arrived tile scene. A new parent inside
the observed region retries immediately; it must not wait for another zoom level.
Changed branches inside the held viewport fade in on the same clock,
so the original viewport cannot remain a dense island inside a coarser map.
A custom nonzero idle delay still waits for the camera to stop.
Keep native bottom-to-top stacking on the canvas and retain the
held scene through rapid zoom reversals. The overlay remains until replacement
native paint is ready. Reuse existing pin/cluster artwork and read-only native
hierarchy reads, without bounce or repeated restarts.
Draw every visible wrapped world copy of a masked identity, and align parent and
child longitudes across the short antimeridian path. Reproject held marks while
worker pairing is pending. Resolve lineage once per merge scene or settled
expansion using the links in the placed tiles. Missing links fall back to
the existing native index, with at most one request in flight. Use a one-use worker message port so tile
message queues cannot delay the animation reply; close it after completion or
timeout. The existing native query channel remains a compatibility fallback. Return
identity pairs only; do not recursively fetch descendants, warm a second cache,
or issue hierarchy requests on every camera frame. Skipping several
zoom levels uses the same lookup. Prepare visibility in a custom layer's
`prerender`, after native symbol placement and before symbols draw. Flush only
the locations source's paint attributes; never repaint the whole scene or run
camera tasks, source selection or symbol placement a second time. Worker
replies and animation timers queue the next native frame. Start each cue when
that frame can paint its mask, rather than when a worker reply arrives.
Clear the canvas only after
the restoring native paint returns, including held scenes whose identities
are temporarily absent from the native query. Source readiness alone is not
confirmation that replacement pixels have painted.
This also applies to each in-flight zoom-out merge checkpoint: a cue can finish
in a canvas RAF between native paints. Retain its final pixels until the next
native paint has drawn the unmasked destination, then resume the held scene.
Reuse projected positions between native camera paints; invalidate them on
each native render, zoom start and cancellation so movement and terrain updates
still reproject correctly.
Cache the original artwork and draw shadows, pin bodies and labels in their
native layer order, preserving the placed feature order within each layer.
Composite stationary symbols only when their artwork or shadow overlaps an
animated symbol's full travel path, including connected shadow neighbors.
Mask that bounded group before native paint; all other symbols stay native.
The combined playing group shares the configured animation mark cap; held
scenes retain their existing 2,000-mark allowance during checkpoint reads. Apply the native
camera-distance size adjustment at pitch and refresh stacking after camera paints.
Reuse bounded count-label sprites so fractional pitched sizes do not rerasterize
text on every frame; shadow, icon and label passes share each mark's projection.
Shared-location pins and shadows participate in the same hold,
settled animation and native-paint handoff as ordinary pins. Their native
IDs and representative leaf ancestry connect them to the existing cluster tree
across the cluster cutoff; neither the badge nor its parent may appear early.
Use CPU-backed canvases for the short overlay and its small artwork so drawing
them does not synchronize additional graphics contexts with the WebGL map.
Initialize the overlay and its label font during map startup.
Chromium browser checks use its full compositor (`channel: chromium`), matching
the normal browser rather than the separate headless shell. Firefox and WebKit
remain part of the configured browser coverage.
Animation timing fixtures keep the real pitched camera over a controlled flat
surface. The camera/terrain journey and the elevation fixtures retain terrain
rendering; animation frame and freeze limits remain explicit.
Freeze checks compare the last painted overlay's camera pose with the current
camera, and include a deliberately stale overlay as a negative control.
If a new zoom starts during a short playing cue, finish that cue without resetting
its progress. Both directions hold their starting arrangement until zooming
has been quiet for 150 ms; continued panning does not restart that wait.
When the camera passes three zoom levels beyond the held scene, advance the
cluster hierarchy by exactly three levels in that direction without waiting
for zoom quiet or changing the camera. Repeat checkpoints for longer journeys.
Checkpoint scenes come from bounded reads of the existing native index, without
rebuilding it or reloading the feed. The same read avoids waiting for moving
viewport tiles when a pan continues after zooming stops.
The 800 ms pause between ordinary settled cues does not delay checkpoints.
Direction reversals discard stale worker replies. Stationary readiness waits
only for the location source and native placement, so unrelated imagery
requests cannot delay the batch.
Newly visible, unrelated marks still paint natively. Debug controls
tune the pause from 0–2,000 ms. Cluster-click zoom and cluster animations
both default to 300 ms, with at most 1,200 animated marks in total. Debug
controls tune animation duration from 0–400 ms (0 disables it), the mark cap from
50–2,000, and camera idle delay from 0–500 ms (default 150). The bounded worker
fallback returns at most the selected number of identity pairs.
Both directions share the 500 ms native-paint
deadline so a busy browser frame does not incorrectly classify a fast reply
as a stalled worker. Allow up to two seconds for source tile readiness after
rapid zoom reversals, retaining the visible scene while input stays live.
Neither wait blocks input. Dense destination scenes skip decorative motion
when a transition exceeds the selected mark limit. Slow-loading warning thresholds include the configured
margin (35% by default); errors remain immediate. Data, index and style changes cancel stale lookups.
Local pin artwork loads in parallel. Pan and
bearing-only rotation remain native. Reduced motion, views beyond the selected
mark limit, slow lookups and camera/style/data changes may skip or cancel a
transition; Debug exposes the current state or skip reason. Animation never changes source data or
rebuilds the cluster index; native marks retain selection behavior.
