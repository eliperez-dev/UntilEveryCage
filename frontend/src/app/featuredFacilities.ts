import { tr, type Language } from './language';
import { mapHrefFromParams, serializeRoute } from './routeState';
import { locationPreviewZoom } from '../features/locations/locationPreview';

type FeaturedCategory = 'slaughter' | 'animal_keeping_and_production' | 'research_and_animal_use' | 'processing_and_preparation';

export type FeaturedFacility = Readonly<{
  id: string;
  releaseId: string;
  label: string;
  category: FeaturedCategory;
  locality: string;
  recordHref: string;
  context: { text: string; href: string; publisher: string };
  location?: { lat: number; lon: number; precision: string; mapHref: string };
}>;

type Bootstrap = {
  releaseId: string;
  facilities: {
    id: string; category: FeaturedCategory; name: string; city: string | null; country: string | null;
    precision: string; latitude: number; longitude: number;
  }[];
};

function readBootstrap(): Bootstrap | null {
  const payload = document.getElementById('uec-featured-facilities')?.textContent;
  if (!payload) return null;
  try {
    return JSON.parse(payload) as Bootstrap;
  } catch {
    return null;
  }
}

function editorialContext(category: FeaturedCategory, locale: Language): FeaturedFacility['context'] {
  switch (category) {
    case 'slaughter':
      return {
        text: tr('In 2021, North Carolina regulators described this slaughterhouse as the world’s largest packing plant.', locale),
        href: 'https://files.nc.gov/ncdeq/Air%20Quality/permits/2021_public_notice_documents/draft_reviews/20210325_SmithfieldMeats_rev.pdf#page=2',
        publisher: 'NC Department of Environmental Quality',
      };
    case 'animal_keeping_and_production':
      return {
        text: tr('In 2026, a French court ordered a fuller environmental assessment of this pig farm’s expansion.', locale),
        href: 'https://rennes.tribunal-administratif.fr/decisions-de-justice/dernieres-decisions/elevage-porcin-a-landunvez',
        publisher: 'Tribunal administratif de Rennes',
      };
    case 'research_and_animal_use':
      return {
        text: tr('In July 2026, the university approved a plan to reduce its research primate colony and invest in alternatives to animal research.', locale),
        href: 'https://www.opb.org/article/2026/07/27/ohsu-board-greenlights-plan-for-fewer-monkeys-in-research-investments-in-alternatives/',
        publisher: 'Oregon Public Broadcasting',
      };
    case 'processing_and_preparation':
      return {
        text: tr('Cadbury reported that its Burnie plant processed an average of 300,000 litres of milk a day in 2022 for its chocolate supply chain.', locale),
        href: 'https://www.cadbury.com.au/milk-sourcing/index.html',
        publisher: 'Cadbury',
      };
  }
}

// The document carries the entire verified selection. Keep it in memory for
// carousel changes and SPA navigation.
const bootstrap = readBootstrap();

export function featuredFacilities(locale: Language): readonly FeaturedFacility[] {
  if (!bootstrap || !Array.isArray(bootstrap.facilities)) return [];
  const { releaseId, facilities } = bootstrap;
  const regions = new Intl.DisplayNames([locale], { type: 'region' });
  return facilities.map(({ id, category, name, city, country, precision, latitude: lat, longitude: lon }) => {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon), z: String(locationPreviewZoom(precision)) });
    const mapHref = mapHrefFromParams(params, releaseId, id);
    const countryName = country?.length === 2 ? regions.of(country) : country;
    return {
      id, releaseId, label: name, category,
      locality: [city, countryName].filter(Boolean).join(', '),
      recordHref: serializeRoute({ kind: 'record', facilityId: id, profile: 'official', releaseId, returnMapHref: mapHref }),
      context: editorialContext(category, locale),
      location: { lat, lon, precision, mapHref },
    };
  });
}
