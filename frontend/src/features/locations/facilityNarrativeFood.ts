import type { ClassificationExplanationKey } from './classificationExplanation';
import type { FacilityNarrativeEntry, NarrativeReference } from './facilityNarrativeTypes';

// Reviewed editorial descriptions of industry processes, not observations about
// an individual establishment. A species flag selects relevant context only;
// it never establishes which stunning, killing or preparation method is used.
const references = {
  products: { label: 'Animal-product processing and hygiene', href: 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32004R0853' },
  redSlaughter: { label: 'Livestock stunning and bleeding methods', href: 'https://www.gov.uk/guidance/red-meat-slaughterhouses-restraining-stunning-killing-animals' },
  poultrySlaughter: { label: 'Poultry stunning and bleeding methods', href: 'https://www.gov.uk/guidance/white-meat-slaughterhouses-unloading-handling-and-holding-restraining-stunning-killing' },
  captiveBolt: { label: 'How captive-bolt stunning works', href: 'https://www.hsa.org.uk/equipment/mode-of-action' },
  pigWelfare: { label: 'Pig welfare during slaughter', href: 'https://doi.org/10.2903/j.efsa.2020.6148' },
  meatPreparation: { label: 'Meat preparation and hygiene', href: 'https://www.fao.org/4/y5454e/y5454e09.pdf' },
  fishPreparation: { label: 'Fish processing activities', href: 'https://www.fda.gov/regulatory-information/search-fda-guidance-documents/guidance-industry-questions-and-answers-haccp-regulation-fish-and-fishery-products' },
  fishEvisceration: { label: 'Fish gutting and preparation', href: 'https://www.ontario.ca/document/fish-plant-guidelines/fb1413-eviscerating' },
  eggs: { label: 'Egg products and pasteurization', href: 'https://ask.fsis.usda.gov/article/Why-and-How-Are-Egg-Products-Pasteurized' },
  byProducts: { label: 'Animal by-product processing methods', href: 'https://www.gov.uk/guidance/how-to-operate-an-animal-by-product-abp-processing-facility' },
  byProductCategories: { label: 'Animal by-product uses and disposal', href: 'https://www.gov.uk/guidance/animal-by-product-categories-site-approval-hygiene-and-disposal' },
  exports: { label: 'Trade in animal products', href: 'https://www.gov.uk/guidance/export-or-move-food-drink-and-agricultural-products' },
  packaging: { label: 'Food-contact materials', href: 'https://www.foodstandards.gov.scot/business-guidance/industry-specific-advice/food-contact-materials' },
  foodHygiene: { label: 'Food preparation and handling', href: 'https://www.food.gov.uk/business-guidance/food-hygiene-for-your-business' },
} as const satisfies Record<string, NarrativeReference>;

type ThreeSentences = readonly [string, string, string];
const entry = (narratives: FacilityNarrativeEntry['narratives'], practices: ThreeSentences, ...sources: NarrativeReference[]): FacilityNarrativeEntry => ({ narratives, practices, references: sources });

export const FOOD_NARRATIVES = {
  slaughter: entry([
    'Slaughter connects the raising of animals with meat production. After animals are killed, their bodies are prepared for cutting, processing or distribution.',
    'Slaughter is the killing stage of meat production. The resulting carcasses move into the processes that prepare animals’ bodies for sale as food.',
    'The meat supply depends on places where living animals are killed and their carcasses prepared. Slaughter sits between raising those animals and processing their bodies into food products.',
    "An animal raised for meat passes from being handled alive to having its body prepared as a carcass. Slaughter is the point in that sequence when it is killed.",
    "Meat production includes keeping living animals and preparing their bodies after death. Slaughterhouses carry out the killing and initial carcass preparation between those stages.",
  ], [
    'Slaughter methods include stunning followed by cutting major blood vessels, causing the animal to die from blood loss.',
    'Carcass preparation can include removing the animal’s internal organs before its body is divided for meat production.',
    'Stunning and killing are separate stages in some slaughter methods: the animal is made unconscious and then killed by bleeding.',
  ], references.redSlaughter, references.poultrySlaughter, references.meatPreparation),

  processing_and_preparation: entry([
    'Processing connects animal production with the manufacture of food. It changes animal products into forms that can be distributed, sold or used in other foods.',
    'Animal products pass through several stages before becoming finished foods. Processing carries out the preparation between production and later manufacture or sale.',
    'Food manufacture uses animal products in many different forms. Processing prepares those products for the businesses that make or sell the final food.',
  ], [
    'Animal-product processing can involve cutting, heating, mixing or packaging, with the operations depending on the material and intended food.',
    'Processing methods can change a product’s size, texture or storage life through activities such as cutting, cooking, chilling and freezing.',
    'Food manufacture can prepare animal products as separate foods or combine them with other ingredients in finished products.',
  ], references.products, references.foodHygiene),

  poultry_slaughter: entry([
    'Poultry slaughter connects the raising of birds with the production of meat. Their bodies are prepared for further cutting, processing or sale after they are killed.',
    'Birds raised for meat enter the food supply through slaughter. Their carcasses then become the material used by cutting plants, processors and food businesses.',
    'Slaughter is the stage where live birds become carcasses for food production. Later processing divides and prepares their bodies for sale.',
  ], [
    'Poultry slaughter methods include electrical waterbath stunning, in which birds hang upside down by their legs, their heads pass through electrified water and their neck arteries are then cut.',
    'Poultry slaughter can use gas systems to render birds unconscious or kill them, while other systems stun birds electrically before their neck arteries are cut for bleeding.',
    'Poultry carcass preparation includes removing feathers and internal organs from the bodies of slaughtered birds.',
  ], references.poultrySlaughter, references.products),

  meat_slaughter: entry([
    'Livestock slaughter is the stage between raising animals and processing their bodies into meat. Carcasses then move into cutting, preparation or distribution.',
    'Animals raised for meat are killed before their bodies are divided into food products. Slaughter supplies the carcasses used in that next stage of production.',
    'Slaughter forms the connection between live-animal production and the meat trade. The animals’ bodies are prepared for the businesses that cut, process or sell them.',
  ], [
    'Livestock slaughter methods include stunning followed by cutting major blood vessels so that the animal dies from blood loss.',
    'Penetrative captive-bolt stunning drives a bolt through an animal’s skull into its brain; a further killing step, such as bleeding, ensures death.',
    'Carcass dressing can include removing the skin and internal organs before an animal’s body is divided for further processing.',
  ], references.redSlaughter, references.captiveBolt, references.meatPreparation),

  meat_processing: entry([
    'Meat processing follows slaughter, turning animals’ bodies into cuts, preparations and manufactured foods.',
    'By this stage, the animals have already been killed. Processing changes the form in which their bodies enter the food supply.',
    'Processing takes meat from slaughter into further preparation. It supplies portions and products for other manufacturers, food businesses and customers.',
  ], [
    'Meat manufacture can include grinding muscle and fat into mince or using them in sausages and other prepared products.',
    'Meat preparation can separate flesh from bone, trim fat and connective tissue, and divide the remaining meat into portions.',
    'Meat-processing methods include cutting, mincing, curing and heat treatment, depending on the product being made.',
  ], references.products, references.meatPreparation),

  poultry_processing: entry([
    'Poultry processing prepares meat from birds already slaughtered. Their bodies become portions and products for further manufacture or sale.',
    'After slaughter, poultry meat passes into preparation for the food supply. Processing changes whole carcasses and larger pieces into the forms sold by food businesses.',
    'This part of poultry production handles meat after the birds have been killed. It connects slaughter with further food manufacture and distribution.',
    "Birds’ bodies can pass through several preparation stages after slaughter. Poultry processing supplies the meat in forms used by manufacturers, food businesses and customers.",
    "The poultry industry sells meat as whole carcasses, cuts and prepared products. Processing carries out the preparation between slaughter and those later uses.",
  ], [
    'Poultry preparation can divide birds’ bodies into breasts, legs, wings and other cuts, with meat also removed from the bones for further products.',
    'Poultry manufacture can include deboning carcasses and cutting or mincing the meat for prepared foods.',
    'Poultry-processing methods include separating flesh from bone and skin before the meat is portioned, mixed or cooked for particular products.',
  ], references.products, references.meatPreparation),

  fish_processing: entry([
    'Fish processing connects the capture or farming of aquatic animals with their sale as food. Their bodies and products are prepared for distribution or further manufacture.',
    'Aquatic animals enter the food supply in several forms, from whole fish to fillets and prepared products. Processing carries out the work between their production and sale.',
    'Processing changes the form in which fish and shellfish reach food businesses. The operations depend on the animal and the product being prepared.',
  ], [
    'Fish preparation can involve opening the body cavity and removing the internal organs before the fish is cut into fillets or other portions.',
    'Fish-processing methods include removing heads, gutting, filleting, cooking and freezing, depending on the product.',
    'Filleting removes flesh from a fish’s frame, while other preparation methods remove the head, skin or internal organs.',
  ], references.fishPreparation, references.fishEvisceration),

  dairy_processing: entry([
    'Dairy processing connects milk production with the manufacture of foods such as drinking milk and cheese.',
    'Milk passes from animal production into processing, where it is prepared for sale or made into other dairy foods.',
    'The dairy industry uses processing to turn milk into products with different textures, uses and storage lives. This work follows the production of milk by animals.',
  ], [
    'Dairy-processing methods include pasteurization, which heats milk to reduce harmful microorganisms before it is cooled for further handling.',
    'Cheese-making separates milk into curds and whey, while other dairy processes prepare milk for drinking or separate its fat as cream.',
    'Dairy manufacture can use heating, fermentation and separation to turn milk into products such as cheese, cream and cultured foods.',
  ], references.products),

  egg_processing: entry([
    'Egg processing takes eggs into further food manufacture. Whole eggs or their contents are prepared for use in other products.',
    'The egg industry supplies both shell eggs and processed egg products. Processing prepares their contents for food businesses and manufacturers.',
    'Egg contents enter many foods as a manufactured ingredient. Processing changes how those contents are separated, preserved and supplied.',
  ], [
    'Egg-product manufacture can break eggs out of their shells, separate yolks from whites and heat-treat the contents before further use.',
    'Liquid egg processing can combine the contents of many eggs into batches that are filtered, pasteurized and cooled.',
    'Processed eggs can be supplied as liquid, frozen or dried products after the shells have been removed and the contents treated.',
  ], references.eggs, references.products),

  cutting: entry([
    'Cutting takes place after slaughter. Animals’ carcasses are divided into smaller cuts of meat for sale or further preparation.',
    'This stage breaks down the bodies of slaughtered animals into meat portions. Those portions can then move into processing, distribution or retail.',
    'Between slaughter and later food preparation, cutting plants divide and debone meat. Their work changes carcasses or larger pieces into smaller cuts.',
    "A carcass contains muscle, bone, fat and connective tissue. Cutting plants divide and prepare that material as meat for the next stages of sale or processing.",
    "Whole carcasses or larger sections of animals’ bodies enter cutting as material for smaller meat portions. The resulting cuts can be supplied to other processors or sold through food businesses.",
  ], [
    'Meat cutting separates muscle from bones and can trim away fat and connective tissue before the flesh is divided into portions.',
    'Carcass cutting uses knives and other cutting equipment to divide animals’ bodies along bones, joints and muscle groups.',
    'Deboning removes meat from the animal’s skeletal frame, leaving portions that can be packed or processed further.',
  ], references.products, references.meatPreparation),

  processing: entry([
    'Processing connects animal production with the manufacture of food, preparing animal products for sale or further use.',
    'This stage turns animal products into forms that can be handled, distributed or used in other foods.',
    'Food businesses use animal products in many forms. Processing carries out the preparation that turns those products into foods or manufacturing ingredients.',
    "Animal products become materials for further food production. Processing prepares those materials for distribution, manufacture or sale.",
    "The food supply uses animal products as finished foods and as ingredients. Processing provides the preparation needed between their production and those uses.",
  ], [
    'Animal-product processing can include cutting, cooking, mixing, chilling or packaging, depending on the material being handled.',
    'Food-processing methods change a product’s form or storage life through operations such as heating, cooling and dividing it into portions.',
    'Processing can prepare an animal product for direct sale or combine it with other ingredients for further manufacture.',
  ], references.products, references.foodHygiene),

  animal_by_products: entry([
    'Animal bodies, parts and products also move through systems outside the human food supply. By-product premises handle that material.',
    'The use of animal material extends beyond food for people. Separate handling chains collect bodies, parts and products for other uses or disposal.',
    'Material left outside the human food supply still enters regulated systems of collection and treatment. Animal by-product premises form part of that chain.',
  ], [
    'Animal by-product processing can crush bodies or body parts into smaller pieces before heat treatment or pressure sterilization.',
    'Rendering methods can combine size reduction and heating to process animal material, with treatment depending on its category and intended destination.',
    'Animal by-product routes include treatment for permitted uses and destruction by incineration, depending on the material and applicable controls.',
  ], references.byProducts, references.byProductCategories),

  logistics_and_storage: entry([
    'Transport and storage connect the businesses that produce, process and sell animal products. They provide the movement and holding stages between those activities.',
    'Animal products can pass through several businesses before reaching a customer. Logistics and storage carry the goods between production, preparation and sale.',
    'The animal-product supply chain depends on goods being moved and held between stages. Logistics businesses provide that part of distribution.',
    "Goods move between the businesses responsible for producing, preparing and selling animal products. Logistics and storage provide the transport and waiting stages along that route.",
    "Animal-product businesses can receive goods from one stage and send them on to another. Storage holds those goods, while transport carries them between locations.",
  ], [
    'Animal-product logistics can move and store chilled or frozen goods in temperature-controlled vehicles, rooms and containers.',
    'Distribution can involve receiving consignments, holding them under appropriate storage conditions and dispatching them to another business.',
    'Storage and transport systems manage packaged or otherwise protected animal products while they wait for the next stage of handling.',
  ], references.products),

  cold_store: entry([
    'Cold storage holds animal products between production and distribution. Refrigeration and freezing allow them to be kept before the next stage of handling or sale.',
    'Animal products can pass through refrigerated storage before reaching another processor or food business. Cold stores provide that holding stage in the supply chain.',
    'Cold stores keep goods available between production and later use. Chilled or frozen animal products remain in storage until they are dispatched for further handling.',
    "Animal products may need to be held between the time they are produced and the time another business uses them. Cold storage maintains chilled or frozen goods through that interval.",
    "Cold stores are holding points for chilled or frozen animal products. They allow goods to remain in storage before distribution, processing or sale.",
  ], [
    'Cold storage uses refrigeration or freezing to hold animal products at controlled temperatures before they are transported or processed.',
    'Refrigerated warehouses can hold carcasses, cuts or packaged animal products, with storage conditions depending on the goods.',
    'Cold-chain handling keeps chilled or frozen products under temperature control during storage and their transfer to transport.',
  ], references.products),

  export: entry([
    'Export businesses connect animal-product production with markets in other countries. Their role is part of the trade and distribution of those products.',
    'Animal products can cross national borders between production and consumption. Export registration records a business’s role in that international trade.',
    'International trade connects the production of animal products with buyers abroad. Export businesses form one part of that movement.',
  ], [
    'Animal-product export can involve documenting consignments, identifying their origin and meeting the destination’s import conditions.',
    'International consignments of animal products can require health certification and other checks, depending on the product and trade route.',
    'Export handling can combine product identification, traceability documents and transport arrangements for goods sent to another country.',
  ], references.exports, references.products),

  general_food_business: entry([
    'Food businesses connect the preparation, distribution and sale of food. This broad classification covers several possible roles in that supply chain.',
    'Food can pass through different businesses before it reaches a customer. A general food-business classification records a role in that handling and sale.',
    'The food supply includes businesses that prepare products and others that distribute or sell them. The particular activity depends on the source record.',
  ], [
    'Food-business activities can include receiving ingredients, storing food, preparing portions and supplying finished products to customers or other businesses.',
    'Food handling can involve temperature-controlled storage, preparation and packaging, with the process depending on what is being supplied.',
    'Food preparation can combine ingredients, cooking and portioning before products are served or sent for sale.',
  ], references.foodHygiene),

  mixed_food_processing: entry([
    'Mixed food manufacture combines ingredients into prepared products. Animal products may form one part of a food alongside other ingredients.',
    'Prepared foods bring together materials from different production chains. Mixed processing carries out the work of combining and preparing those ingredients.',
    'Food manufacture can turn separate ingredients into a single product. This part of processing supplies prepared foods for later sale or further handling.',
  ], [
    'Mixed-food manufacture can combine animal products with other ingredients through operations such as mixing, cooking and assembling portions.',
    'Prepared-food processes can use ingredients such as meat, milk or eggs alongside plant ingredients, depending on the product being made.',
    'Manufacture of mixed foods can involve preparing ingredients separately before combining, heating or packaging the finished food.',
  ], references.foodHygiene, references.products),

  butcher_retail: entry([
    'Butchery connects the bodies of slaughtered animals with the meat sold to customers. It prepares cuts and portions for direct sale.',
    'Retail butchers handle meat after slaughter, preparing it in the forms customers buy. Their work sits near the final stage of the meat supply.',
    'The meat trade includes preparation close to the point of sale. Butchers divide and prepare animals’ bodies as portions and other meat products.',
  ], [
    'Butchery can remove meat from bones, trim fat and connective tissue, and divide larger pieces of an animal’s body into smaller cuts.',
    'Retail meat preparation can include cutting steaks or joints and grinding muscle and fat into mince for sale.',
    'Butchers can prepare meat by cutting, deboning and mincing it, with the particular operations depending on the business.',
  ], references.products, references.meatPreparation),

  fish_retail: entry([
    'Fish retail connects the capture or farming of aquatic animals with customers buying them as food. Products can be sold whole or after preparation.',
    'Fish and shellfish reach customers in several forms. Retailers provide the stage where those animals or their products are prepared and offered for sale.',
    'The seafood supply includes businesses selling directly to customers. Fish retail sits between earlier handling and the food’s final preparation or consumption.',
  ], [
    'Retail fish preparation can include removing a fish’s scales and internal organs, cutting off its head or separating flesh into fillets.',
    'Fish can be supplied whole or cut into portions after preparation such as gutting, skinning and filleting.',
    'Seafood retail can involve preparing fish or shellfish and keeping the products chilled, frozen or otherwise appropriately stored before sale.',
  ], references.fishPreparation, references.fishEvisceration, references.products),

  retail_and_prepared_food: entry([
    'Food retail and preparation bring products to the point where customers buy or eat them. They connect earlier production and processing with consumption.',
    'The food supply ends in businesses that sell products or prepare them for customers. These activities turn ingredients and packaged goods into purchases or meals.',
    'Retail and prepared-food businesses handle the later stages of the food supply. Their work links producers and manufacturers with the people buying the food.',
  ], [
    'Food retail and preparation can involve storage, cooking, portioning and service, depending on whether products are sold ready to eat or for later preparation.',
    'Prepared-food businesses can handle raw and cooked ingredients before assembling them into portions for customers.',
    'Retail food handling can include displaying packaged products or preparing food on the premises before it is served or sold.',
  ], references.foodHygiene),

  commercial_food_business: entry([
    'Commercial food businesses connect the preparation and distribution of food with its sale. Their particular role depends on the recorded activity.',
    'Food production relies on businesses handling products between their origin and final customer. Commercial food operations carry out parts of that preparation, distribution or sale.',
    'The commercial food supply includes manufacturing, distribution and sales. Businesses in this category may take part in one or several of those stages.',
  ], [
    'Commercial food handling can include receiving ingredients, keeping products under appropriate storage conditions and preparing them for supply.',
    'Food-business processes can include cooking, cooling, packaging or distribution, according to the goods and activities involved.',
    'Food businesses can supply other businesses or final customers after storing, preparing or packaging the products.',
  ], references.foodHygiene),

  catering_and_institutional_kitchens: entry([
    'Catering turns ingredients into meals for customers, organizations or institutions. It is one of the final preparation stages in the food supply.',
    'Institutional kitchens and catering businesses prepare food for groups of people. Ingredients from earlier production and processing become meals for service.',
    'Food supplied to organizations passes through kitchens as well as manufacturers and distributors. Catering carries out the preparation immediately before service or delivery.',
  ], [
    'Catering can involve storing ingredients, preparing and cooking food, and holding portions at appropriate temperatures before service.',
    'Kitchen preparation can turn raw or pre-prepared ingredients into meals through cutting, mixing, cooking and portioning.',
    'Meal production can involve separate preparation, cooking and service stages, with food kept under appropriate conditions between them.',
  ], references.foodHygiene),

  food_contact_and_packaging: entry([
    'Food supply depends on containers, wrapping and other materials that come into contact with products. Packaging businesses provide part of that supporting infrastructure.',
    'Packaging connects food manufacture with later storage and sale. It provides the materials used to contain and handle products as they move through the supply chain.',
    'The food industry uses materials beyond the food itself. Food-contact and packaging businesses supply items used during preparation, transport and sale.',
  ], [
    'Food-contact materials include packaging, containers and other items intended to touch food during its manufacture, storage or sale.',
    'Food packaging can contain products, protect them during handling and carry information used in their identification and sale.',
    'Materials used with food can include plastic, paper, metal, glass and other substances selected for the intended contact and use.',
  ], references.packaging),

  animal_products_adjacent: entry([
    'The animal-product supply includes supporting businesses as well as producers and processors. These activities help products move through handling, supply and sale.',
    'Animal products depend on services and materials around their production and distribution. Supporting businesses form part of that wider commercial system.',
    'Production and sale rely on businesses connecting the stages between them. This category records supporting work associated with animal products.',
  ], [
    'Supporting activities can include handling, storing or supplying products and materials used by other animal-product businesses.',
    'Animal-product supply chains can involve separate businesses responsible for goods, materials and services between production and sale.',
    'The handling of animal products can involve transfers between businesses providing preparation, storage, transport or supply services.',
  ], references.products),
} satisfies Partial<Record<ClassificationExplanationKey, FacilityNarrativeEntry>>;

type SlaughterPracticeEntry = Readonly<{ practices: ThreeSentences; references: readonly NarrativeReference[] }>;

/** Match only explicit affirmative slaughter-species fields. Mixed species use
 * a general slaughter entry rather than implying one method covers them all. */
export const SLAUGHTER_SPECIES_PRACTICES = {
  poultry: {
    practices: [
      'Poultry slaughter methods include electrical waterbath stunning, in which birds hang upside down by their legs, their heads pass through electrified water and their neck arteries are then cut.',
      'Poultry slaughter can use gas systems to render birds unconscious or kill them, while other systems stun birds electrically before their neck arteries are cut for bleeding.',
      'Poultry carcass preparation includes removing feathers and internal organs from the bodies of slaughtered birds.',
    ],
    references: [references.poultrySlaughter, references.products],
  },
  pigs: {
    practices: [
      'Pig slaughter methods include high-concentration carbon dioxide stunning, which can cause pain, fear and difficulty breathing before the pigs lose consciousness.',
      'Electrical stunning followed by bleeding uses an electric current to make pigs unconscious before major blood vessels are cut so that they die from blood loss.',
      'Preparing pig carcasses for meat production includes removing internal organs before the bodies are divided for further handling.',
    ],
    references: [references.redSlaughter, references.pigWelfare, references.meatPreparation],
  },
  cattle: {
    practices: [
      'Cattle slaughter methods include penetrative captive-bolt stunning, which drives a bolt through the skull into the brain before a further killing step such as bleeding.',
      'Cattle slaughter using stunning followed by bleeding kills animals by cutting major blood vessels while they are unconscious.',
      'Cattle carcass preparation includes removing the hide and internal organs before the body is divided into larger sections for cutting.',
    ],
    references: [references.redSlaughter, references.captiveBolt, references.meatPreparation],
  },
  sheep_goats: {
    practices: [
      'Sheep and goat slaughter methods include captive-bolt stunning followed by cutting major blood vessels so that the animals die from blood loss.',
      'Penetrative captive-bolt stunning used for sheep and goats drives a bolt into the brain before bleeding or another step ensures death.',
      'Preparing sheep and goat carcasses for meat includes removing the skin and internal organs before cutting the bodies into portions.',
    ],
    references: [references.redSlaughter, references.captiveBolt, references.meatPreparation],
  },
} as const satisfies Record<string, SlaughterPracticeEntry>;
