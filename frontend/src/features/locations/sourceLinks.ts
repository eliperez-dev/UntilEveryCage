/** Presentation only: retained acquisition URLs and source facts stay unchanged. */
const sourcePages: Readonly<Record<string, { from: string; to: string }>> = {
  'mx.locations': {
    from: 'https://www.inegi.org.mx/app/api/denue/v1/consulta/',
    to: 'https://www.inegi.org.mx/servicios/api-denue/',
  },
  'eu.eea.intensive-livestock': {
    from: 'https://air.discomap.eea.europa.eu/arcgis/rest/services/Air/IED_SiteMap/MapServer/0',
    to: 'https://data.europa.eu/data/datasets/657ac3cb-affa-4295-a4a9-27b4f539adab',
  },
  'au.sa.epa.licensed-activities': {
    from: 'https://data.sa.gov.au/data/dataset/8fdb86ff-d3d1-4f9e-85a5-bed4080d5ee1',
    to: 'https://data.gov.au/data/dataset/https-www-waterconnect-sa-gov-au-content-downloads-dewnr-topo-epa-activities-sag-shp-zip',
  },
  'de.locations': {
    from: 'https://www.bvl.bund.de/bltu',
    to: 'https://gis.bvl.bund.de/datenportal/',
  },
  'fr.georisques.icpe.animal': {
    from: 'https://www.georisques.gouv.fr/api/v1/installations_classees',
    to: 'https://www.georisques.gouv.fr/risques/installations/donnees',
  },
};

/** Replace only exact general source entry points, never record-specific evidence. */
export function sourcePageUrl(href: string | null, sourceId?: string | null): string | null {
  if (href === 'https://direct.aphis.usda.gov/awa/search/inspection-reports')
    return 'https://aphis.my.site.com/PublicSearchTool/s/inspection-reports';
  const page = sourceId ? sourcePages[sourceId] : undefined;
  return page && href === page.from ? page.to : href;
}

const fileTypes = new Set(['csv', 'tsv', 'xls', 'xlsx', 'ods', 'xml', 'json', 'geojson', 'zip', 'gz', '7z', 'pdf', 'doc', 'docx', 'txt', 'kml', 'kmz', 'gpkg']);
export function sourceFileType(href: string | null | undefined): string | null {
  if (!href) return null;
  try {
    const url = new URL(href);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    // NVWA serves its source XML without a file extension or attachment header.
    if (url.hostname === 'www.nvwa.nl' && url.pathname === '/site/binaries/content/assets/site-content/webapp-data/lijsten-erkende-bedrijven/stuurbestand-lijsten-erkende-bedrijven') return 'XML';
    const candidates = [decodeURIComponent(url.pathname), ...['filename', 'file', 'download', 'format', 'output'].map(key => url.searchParams.get(key) ?? '')];
    for (const candidate of candidates) {
      const extension = candidate.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() ?? candidate.toLowerCase();
      if (fileTypes.has(extension)) return extension.toUpperCase();
    }
    // Salesforce document downloads use opaque IDs instead of filenames.
    if (/\/sfc\/servlet\.shepherd\/(?:document|version)\/download\//i.test(url.pathname)) return 'file';
  } catch { /* Invalid links are handled by each caller's existing URL validation. */ }
  return null;
}

export function sourceLinkLabel(href: string | null | undefined, openLabel: string, downloadLabel: string): string {
  const type = sourceFileType(href);
  return type ? `${downloadLabel}${type === 'file' ? '' : ` (${type})`}` : openLabel;
}
