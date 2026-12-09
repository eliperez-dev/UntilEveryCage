import { describe, expect, it } from 'vitest';
import { sourceFileType, sourceLinkLabel, sourcePageUrl } from '../../src/features/locations/sourceLinks';

describe('source links', () => {
  it('uses the readable official source page without replacing record-specific evidence', () => {
    expect(sourcePageUrl('https://www.georisques.gouv.fr/api/v1/installations_classees', 'fr.georisques.icpe.animal'))
      .toBe('https://www.georisques.gouv.fr/risques/installations/donnees');
    expect(sourcePageUrl('https://www.bvl.bund.de/bltu', 'de.locations')).toBe('https://gis.bvl.bund.de/datenportal/');
    expect(sourcePageUrl('https://direct.aphis.usda.gov/awa/search/inspection-reports')).toBe('https://aphis.my.site.com/PublicSearchTool/s/inspection-reports');
    expect(sourcePageUrl('https://data.sa.gov.au/data/dataset/8fdb86ff-d3d1-4f9e-85a5-bed4080d5ee1', 'au.sa.epa.licensed-activities')).toBe('https://data.gov.au/data/dataset/https-www-waterconnect-sa-gov-au-content-downloads-dewnr-topo-epa-activities-sag-shp-zip');
    expect(sourcePageUrl('https://air.discomap.eea.europa.eu/arcgis/rest/services/Air/IED_SiteMap/MapServer/0', 'eu.eea.intensive-livestock')).toBe('https://data.europa.eu/data/datasets/657ac3cb-affa-4295-a4a9-27b4f539adab');
    expect(sourcePageUrl('https://www.inegi.org.mx/app/api/denue/v1/consulta/', 'mx.locations')).toBe('https://www.inegi.org.mx/servicios/api-denue/');
    const detail = 'https://www.georisques.gouv.fr/risques/installations/donnees?code_aiot=synthetic';
    expect(sourcePageUrl(detail, 'fr.georisques.icpe.animal')).toBe(detail);
    expect(sourcePageUrl('https://example.test/evidence', 'fr.georisques.icpe.animal')).toBe('https://example.test/evidence');
    expect(sourcePageUrl(null, 'fr.georisques.icpe.animal')).toBeNull();
  });

  it.each([
    ['https://example.test/source.CSV?version=2#data', 'CSV'],
    ['https://example.test/download?filename=source.xlsx', 'XLSX'],
    ['https://example.test/export?format=geojson', 'GEOJSON'],
    ['https://example.test/report.pdf?__blob=publicationFile&v=7', 'PDF'],
    ['https://www.nvwa.nl/site/binaries/content/assets/site-content/webapp-data/lijsten-erkende-bedrijven/stuurbestand-lijsten-erkende-bedrijven', 'XML'],
    ['https://aphis.my.site.com/sfc/servlet.shepherd/version/download/synthetic', 'file'],
    ['https://example.test/dataset/source.csv/details', null],
    ['https://example.test/page?redirect=https://example.test/source.csv', null],
    ['https://example.test/page#report.pdf', null],
    ['javascript:source.csv', null],
    ['https://user:secret@example.test/source.csv', null],
    ['https://example.test/%invalid', null],
  ])('identifies file destinations without mistaking a web page for a download: %s', (url, type) => {
    expect(sourceFileType(url)).toBe(type);
  });

  it('makes downloads explicit using the active language and preserves ordinary link labels', () => {
    expect(sourceLinkLabel('https://example.test/source.xlsx', 'Open source', 'Download source')).toBe('Download source (XLSX)');
    expect(sourceLinkLabel('https://example.test/report.pdf', 'Ouvrir le rapport', 'Télécharger le rapport')).toBe('Télécharger le rapport (PDF)');
    expect(sourceLinkLabel('https://example.test/source', 'Open source', 'Download source')).toBe('Open source');
  });
});
