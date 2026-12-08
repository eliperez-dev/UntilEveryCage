import type { ClassificationExplanationKey } from './classificationExplanation';
import type { FacilityNarrativeEntry, NarrativeReference } from './facilityNarrativeTypes';

// Activity explanations are editorial context, not findings about the mapped
// establishment. Registration classes do not establish current operations,
// particular species, experiments, destinations or conditions at a map point.
const definitions: NarrativeReference = {
  label: 'Animal Welfare Act definitions',
  href: 'https://www.ecfr.gov/current/title-9/chapter-I/subchapter-A/part-1/section-1.1',
};
const licensing: NarrativeReference = {
  label: 'APHIS licensing and registration guide',
  href: 'https://www.aphis.usda.gov/sites/default/files/graybook.pdf',
};
const researchMethods: NarrativeReference = {
  label: 'How animals are used in research',
  href: 'https://nc3rs.org.uk/3rs-public/how-are-animals-used-research',
};
const researchReports: NarrativeReference = {
  label: 'APHIS annual-report instructions',
  href: 'https://www.aphis.usda.gov/sites/default/files/fy25-annual-report-packet-ac.pdf',
};
const farmHusbandry: NarrativeReference = {
  label: 'Farm animal care and husbandry',
  href: 'https://www.gov.uk/guidance/farm-animals-looking-after-their-welfare',
};
const breedingAndKeeping: NarrativeReference = {
  label: 'Farm animal breeding and keeping',
  href: 'https://www.legislation.gov.uk/uksi/2007/2078/schedule/1',
};
const aquaculture: NarrativeReference = {
  label: 'FAO aquaculture definition and practices',
  href: 'https://www.fao.org/4/x6941e/x6941e04.htm',
};
const transport: NarrativeReference = {
  label: 'Animal transport and handling',
  href: 'https://www.ecfr.gov/current/title-9/chapter-I/subchapter-A/part-3/subpart-A/section-3.14',
};
const exhibition: NarrativeReference = {
  label: 'Handling animals for exhibition',
  href: 'https://www.ecfr.gov/current/title-9/chapter-I/subchapter-A/part-2/subpart-I/section-2.131',
};
const farmResearch: NarrativeReference = {
  label: 'USDA animal-production research',
  href: 'https://www.ars.usda.gov/animal-production-and-protection/food-animal-production/',
};
const veteransResearch: NarrativeReference = {
  label: 'Veterans Affairs animal-research program',
  href: 'https://www.research.va.gov/programs/animal_research/default.cfm',
};

const entry = (
  narratives: FacilityNarrativeEntry['narratives'],
  practices: FacilityNarrativeEntry['practices'],
  references: readonly NarrativeReference[],
): FacilityNarrativeEntry => ({ narratives, practices, references });

const keepingPractices: FacilityNarrativeEntry['practices'] = [
  'Commercial husbandry includes managing animals’ feeding, water, accommodation and handling throughout the period they are kept.',
  'Animal-keeping practices include controlling access to food and water, managing the living environment and handling animals for care or movement.',
  'Keeping animals involves decisions about their accommodation, social grouping, feeding and movement, each of which affects their daily lives.',
];
const productionPractices: FacilityNarrativeEntry['practices'] = [
  'Animal-production methods include managing breeding, raising offspring and controlling feeding to support the production of animals or animal products.',
  'Commercial farming involves managing animals through stages such as breeding, birth and growth, with different handling and feeding needs at each stage.',
  'Production systems manage living animals’ reproduction, nutrition and housing as part of obtaining animals or products for sale.',
];
const researchPractices: FacilityNarrativeEntry['practices'] = [
  'Animal experiments can involve surgery under general anaesthesia, with animals killed at the end of a study so their tissues and organs can be examined.',
  'Experimental methods can include injections, blood collection, physical restraint or small electric shocks to study an animal’s responses.',
  'US research reporting includes procedures involving pain or distress without appropriate pain-relieving drugs where those drugs would interfere with the experiment.',
];
const researchEntry = (
  narratives: FacilityNarrativeEntry['narratives'],
  extraReferences: readonly NarrativeReference[] = [],
): FacilityNarrativeEntry => entry(narratives, researchPractices, [researchMethods, researchReports, definitions, ...extraReferences]);

const researchContext: FacilityNarrativeEntry['narratives'] = [
  'Animal experiments use living animals as subjects, studying their bodies and responses to procedures, substances or disease.',
  'Research involving animals investigates biological processes through tests, experiments and observation of living subjects.',
  'Animal research places living animals within an experimental process, where their bodily functions and responses provide information for a study.',
];

export const ANIMAL_NARRATIVES = {
  animal_keeping_and_production: entry([
    'Keeping and raising animals provides the living population used by animal industries. Depending on the activity, animals may be sold or kept to produce animal products.',
    'Animal industries depend on places where animals are bred, raised or housed. Keeping and production cover these stages of their commercial use.',
    'Before animals or animal products are sold, living animals are kept and managed. This part of production includes their breeding, growth and day-to-day husbandry.',
  ], keepingPractices, [farmHusbandry, breedingAndKeeping]),
  animal_keeping: entry([
    'Animal keeping provides the premises and management for animals held for commercial use. The activity can include housing, rearing or breeding.',
    'Keeping animals is part of the infrastructure behind their sale and use. Their surroundings and daily care are managed for the period they are held.',
    'Commercial animal keeping involves maintaining living animals before a sale or during another use. Their accommodation and care form part of that activity.',
    "Commercial keeping provides accommodation and daily care while animals remain in a business’s custody. It can occur before sale or alongside another recorded use.",
    "Keeping animals requires premises, feeding and ongoing management. These activities support the period between acquiring an animal and its later sale, transfer or use.",
  ], keepingPractices, [farmHusbandry, breedingAndKeeping]),
  animal_production: entry([
    'Animal production uses the breeding and raising of animals to supply live animals and animal products. It is an early stage in a wider commercial system.',
    'Farming animals produces both animals for sale and products such as milk and eggs. Different production systems manage different stages of their lives.',
    'Animal production connects the keeping of living animals with the supply of animal products. Breeding and rearing maintain the animals used in that production.',
    "Animal production supplies live animals and products obtained from them. Breeding and rearing provide the animals that enter production or replace existing stock.",
    "The production of animals and animal products begins with living animals being managed over time. Their growth and reproduction form part of the production process.",
  ], productionPractices, [farmHusbandry, breedingAndKeeping]),
  aquaculture: entry([
    'Aquaculture brings aquatic animals into a managed farming system. It produces animals for sale and for the supply of animal products.',
    'Aquatic farming involves raising organisms in water with human intervention in their growth. The farming of aquatic animals forms part of animal production.',
    'Aquaculture extends farming into freshwater and coastal environments. Aquatic animals are reared as stock through managed stages of production.',
  ], [
    'Aquaculture practices include stocking, feeding and protection from predators to influence the survival and growth of the animals being farmed.',
    'Aquatic farming can involve adding young animals to a production area and managing their feeding or protection as they grow towards harvest.',
    'Aquaculture production intervenes in animals’ rearing, for example through repeated stocking, supplementary feeding or protection from predators.',
  ], [aquaculture]),
  research_and_animal_use: researchEntry(researchContext),
  research: researchEntry(researchContext),
  aphis_r: researchEntry([
    'Research registration covers the use or intended use of live animals as experimental subjects. The work can involve studying their bodies, behaviour or responses to a treatment.',
    'Registered animal research forms part of the infrastructure used for experiments on living subjects. Animals can be held for future studies as well as used during a reporting year.',
    'Animal-research facilities provide animals and premises for scientific work involving living subjects. Annual reporting records categories of animals held or used.',
  ]),
  aphis_f: researchEntry([
    'Federal animal-research facilities are part of government research infrastructure. Their classification covers experiments and other research involving living animals.',
    'Government research can use live animals as experimental subjects. Federal facilities provide the setting for that work and its associated animal care.',
    'Federal research includes work performed on living animals. Their bodies and responses can form part of the evidence collected during an experiment.',
  ]),
  aphis_g: researchEntry([
    'Agricultural animal research studies animals within systems of production and management. Research in this field can examine breeding, growth, nutrition or animal products.',
    'Animal-production research investigates how animals are bred, fed and managed. Its findings can be used to change agricultural production practices.',
    'Agricultural research involving animals connects experimental work with the production of animals and animal products. Studies can investigate biological traits and management methods.',
  ], [farmResearch]),
  aphis_v: researchEntry([
    'Veterans Affairs animal research forms part of biomedical research associated with veterans’ health. Living animals can be used as subjects in studies of biological processes or treatments.',
    'The Veterans Affairs research system includes studies involving animals. These studies use animal models as part of investigating questions about health and disease.',
    'Animal studies are one part of Veterans Affairs medical research. Experiments investigate animal responses as a way of studying biological questions relevant to health.',
  ], [veteransResearch]),
  aphis_a: entry([
    'Commercial breeding supplies live animals for sale. Breeders raise animals on their own premises before selling them to other people or organizations.',
    'Breeding is the production stage of the live-animal trade. Animals are born and raised before being sold for subsequent keeping or use.',
    'Breeders maintain animals for reproduction and raise their offspring for sale. This activity supplies the animals entering later stages of the animal trade.',
    "The live-animal trade needs animals to be born and raised before sale. Breeders provide that supply by maintaining breeding animals and rearing their offspring.",
    "Breeding combines the management of parent animals with the rearing of their offspring. This license class covers sales of animals bred and raised on the licensee’s premises.",
  ], [
    'Commercial breeding involves choosing breeding animals, managing reproduction and raising offspring before they are sold.',
    'Breeding operations manage parents and offspring through reproduction and early growth, including their feeding, accommodation and handling.',
    'Breeding produces successive generations of animals, with adults kept for reproduction and their offspring raised for sale.',
  ], [licensing, definitions]),
  aphis_b: entry([
    'Dealers connect sellers and buyers in the live-animal trade. Their work includes purchasing, reselling or arranging sales of animals.',
    'Animals can pass through dealers between an earlier seller and a later owner. This part of the trade handles transactions involving animals obtained from other sources.',
    'The animal trade includes businesses that arrange sales as well as those that breed animals. Dealers purchase, resell or broker those transactions.',
  ], [
    'Animal dealing can involve purchasing animals from another seller, offering them for resale or brokering their transfer to a buyer.',
    'The dealer stage can change an animal’s ownership through resale or an arranged transaction before its subsequent keeping or use.',
    'Dealing practices include buying and reselling animals or negotiating their sale, including transactions arranged without breeding the animals.',
  ], [licensing, definitions]),
  aphis_c: entry([
    'Exhibition keeps animals for public display. Their housing, handling and presentation form part of that use.',
    'Public display is a commercial use of living animals. Exhibitors arrange the settings in which visitors can view them.',
    'Animal exhibition brings animals into public-facing collections, shows and other displays. The animals remain under the exhibitor’s management while presented to visitors.',
  ], [
    'Exhibition practices include managing animals’ proximity to visitors, with barriers, supervision and handling arrangements used to control encounters.',
    'Public animal display involves controlling where animals and visitors can move and how any contact between them is managed.',
    'Exhibitors manage animals’ housing and presentation to the public, including the handling and separation needed during visitor encounters.',
  ], [exhibition, definitions]),
  aphis_h: entry([
    'Intermediate handlers take custody of animals during commercial transport. Their work is part of the journey between the sender and the recipient.',
    'Live-animal transport can involve temporary custody between stages of a journey. Intermediate handlers provide that handling stage.',
    'Animals moving commercially may pass through handlers before reaching their destination. These businesses take responsibility for animals during part of that movement.',
  ], [
    'Intermediate handling includes receiving transport enclosures, holding animals during a transfer and handing them over for the next stage of a journey.',
    'Animal-transfer practices include checking consignments and caring for animals while they wait between transport stages.',
    'Transport handlers take custody of living animals during a journey, managing their holding and transfer before onward movement.',
  ], [transport, definitions]),
  aphis_t: entry([
    'Carriers move living animals between locations for hire. They connect the people and facilities sending animals with those receiving them.',
    'The live-animal trade depends on transport as well as breeding and sale. Registered carriers provide the journeys between locations.',
    'Commercial animal transport moves animals by road, air, rail or sea. Carriers provide the movement between the sender and the destination.',
    "Moving animals for hire is a service within the live-animal trade. Carriers transport animals between the locations sending and receiving them.",
    "Animals can be transported between breeding, keeping, sale and other uses. Commercial carriers undertake the journeys connecting those locations.",
  ], [
    'Live-animal transport involves loading animals or their enclosures, moving them through the journey and unloading them at a destination.',
    'Transport practices manage living animals inside vehicles or containers, including the ventilation, handling and care needed during a journey.',
    'Commercial journeys place animals under transport conditions, where container design, temperature and access to care affect their welfare.',
  ], [transport, definitions]),
  other_regulated_premises: entry([
    'Supporting premises connect the production, handling and sale of animals or animal products. Their role depends on the recorded activity.',
    'Animal industries include storage, transport and trade alongside production. Supporting businesses provide these links between other stages.',
    'The movement and sale of animals and animal products relies on businesses beyond farms and processors. This category covers those supporting activities.',
  ], [
    'Supporting operations can involve holding goods, arranging their sale or organizing movement between suppliers and recipients.',
    'Activities in this part of the supply chain include receiving, storing, trading or dispatching animals or products, according to the business type.',
    'Supporting premises provide handling and commercial services between stages of production, distribution and sale.',
  ], [licensing, definitions]),
  unclassified: entry(['', '', ''], ['', '', ''], []),
} as const satisfies Partial<Record<ClassificationExplanationKey, FacilityNarrativeEntry>>;
