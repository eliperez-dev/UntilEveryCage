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
  context: { text: string; href: string; publisher: string; corroboration?: { href: string; publisher: string } } | null;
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

export function editorialContext(id: string, locale: Language): FeaturedFacility['context'] {
  // A story belongs to one reviewed facility identity, never to an activity category.
  switch (id) {
    case '3e02a966-29da-5b7b-995a-2c993f602c1d':
      return {
        text: tr('In 2022, 5.3 million hens were killed here after bird flu was detected. The cull used ventilation shutdown with added heat.', locale),
        href: 'https://www.agriculture.com/news/business/usda-pays-146-million-in-bird-flu-indemnities',
        publisher: 'Successful Farming',
        corroboration: {
          href: 'https://law.justia.com/cases/federal/district-courts/minnesota/mndce/0%3A2022cv01540/201351/74/',
          publisher: 'U.S. District Court',
        },
      };
    case '48f2f42c-e736-5601-81bf-0b030d96df45':
      return {
        text: tr('In 2023, hidden cameras documented pigs being lowered into CO₂ gas here, when the plant was called Diamond Valley Pork. This stunning method is legal in Australia.', locale),
        href: 'https://www.farmtransparency.org/videos/1eluggu1m6',
        publisher: 'Farm Transparency Project',
        corroboration: {
          href: 'https://www.abc.net.au/news/2023-03-27/pork-industry-carbon-dioxide-stunning-hidden-cameras-730/102094548',
          publisher: 'ABC News',
        },
      };
    case 'a5b6ab1f-df28-54f0-8781-3e8cbd397b9d':
      return {
        text: tr('Around 3,400 calves were slaughtered here each week, according to 2020 reporting. That February, France ordered the plant’s approval suspended over failures in slaughter practices.', locale),
        href: 'https://agriculture.gouv.fr/telecharger/108547',
        publisher: 'Ministère de l’Agriculture',
        corroboration: {
          href: 'https://www.leparisien.fr/societe/sobeval-pointe-du-doigt-par-l214-l-abattoir-suspendu-apres-une-enquete-veterinaire-28-02-2020-8268888.php',
          publisher: 'Le Parisien',
        },
      };
    default: return null;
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
      context: editorialContext(id, locale),
      location: { lat, lon, precision, mapHref },
    };
  });
}
