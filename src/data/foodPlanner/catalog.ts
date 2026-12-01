import type { Allergen, DietTag, GroceryCategory, Ingredient, IngredientUnit, NutrientsPer100 } from '../../types/project73';
import type { InventoryLocation } from '../../types/foodPlanner';

/**
 * Extra ingredients for the food planner: more proteins, vegetables, grains, sauces, dried
 * spices, drinks and household products. Nutrition values are rounded reference estimates per
 * 100 g/ml of the raw product (Dutch NEVO-style averages); they are replaced by the label of the
 * matched Picnic product when one is available, exactly like the original catalogue.
 */

interface Spec {
  name: string;
  category: GroceryCategory;
  unit?: IngredientUnit;
  per100?: [kcal: number, protein: number, carbs: number, fat: number, fiber: number];
  allergens?: Allergen[];
  diet?: DietTag[];
  gramsPerPiece?: number;
  densityGPerMl?: number;
  packageYield?: number;
  staple?: boolean;
  roundTo?: number;
  shelfLifeDays: number;
  search: string[];
  matchAny?: string[];
  rejectAny?: string[];
  veg?: boolean;
  countAsPackages?: boolean;
}

const ZERO: Spec['per100'] = [0, 0, 0, 0, 0];
const SPICE: Spec['per100'] = [300, 11, 40, 8, 25];
const VEGAN: DietTag[] = ['vegetarisch', 'veganistisch'];
const DAIRY: DietTag[] = ['zuivel', 'vegetarisch'];

const specs: Record<string, Spec> = {
  // ── Proteins ──
  biefstuk: { name: 'Biefstuk', category: 'vlees_vis', per100: [125, 22.5, 0, 4, 0], diet: ['vlees', 'rund'], roundTo: 10, shelfLifeDays: 3, search: ['biefstuk', 'kogelbiefstuk'], matchAny: ['biefstuk', 'steak', 'entrecote', 'bavette', 'kogelbiefstuk', 'rib-eye', 'ribeye'], rejectAny: ['gemarineerd', 'tartaar', 'gekruid', 'hamburger', 'carpaccio', 'rookvlees', 'reepjes gekruid', 'vega', 'plantaardig'] },
  kippendij: { name: 'Kippendijfilet', category: 'vlees_vis', per100: [150, 19, 0, 8.3, 0], diet: ['vlees', 'gevogelte'], roundTo: 10, shelfLifeDays: 3, search: ['kippendijfilet', 'kippendij'], matchAny: ['dijfilet', 'kippendij', 'dij'], rejectAny: ['gekruid', 'gemarineerd', 'spies', 'gerookt', 'saté', 'sate', 'drumstick', 'poot', 'vega'] },
  garnalen: { name: 'Garnalen (rauw)', category: 'diepvries', per100: [72, 16, 0.5, 0.8, 0], allergens: ['schaaldieren'], diet: ['vis'], packageYield: 0.85, roundTo: 10, shelfLifeDays: 90, search: ['garnalen rauw', 'gamba'], matchAny: ['garnalen', 'gamba', 'gamba\'s', 'scampi'], rejectAny: ['cocktail', 'salade', 'hollandse', 'noordzee', 'gekookt', 'kroepoek', 'saus', 'tempura'] },
  kabeljauw: { name: 'Kabeljauwfilet', category: 'vlees_vis', per100: [77, 18, 0, 0.6, 0], allergens: ['vis'], diet: ['vis'], roundTo: 10, shelfLifeDays: 2, search: ['kabeljauwfilet', 'kabeljauw'], matchAny: ['kabeljauw', 'witvis', 'koolvis'], rejectAny: ['gepaneerd', 'lekkerbek', 'kibbeling', 'saus', 'gerookt', 'stick'] },
  chorizo: { name: 'Chorizo', category: 'vlees_vis', per100: [440, 24, 2, 38, 0], diet: ['vlees', 'varken'], roundTo: 5, shelfLifeDays: 21, search: ['chorizo'], matchAny: ['chorizo'], rejectAny: ['kaas', 'chips', 'pizza', 'vega'] },
  gerookte_zalm: { name: 'Gerookte zalm', category: 'vlees_vis', per100: [180, 22, 0, 10, 0], allergens: ['vis'], diet: ['vis'], roundTo: 10, shelfLifeDays: 4, search: ['gerookte zalm'], matchAny: ['gerookte zalm', 'zalm gerookt'], rejectAny: ['salade', 'spread', 'sushi', 'snippers kaas'] },
  feta: { name: 'Feta', category: 'zuivel', per100: [265, 16.5, 0.6, 21.5, 0], allergens: ['melk', 'lactose'], diet: DAIRY, roundTo: 5, shelfLifeDays: 7, search: ['feta'], matchAny: ['feta'], rejectAny: ['kruiden olie', 'salade', 'spread', 'olijven'] },
  mozzarella_light: { name: 'Mozzarella light', category: 'zuivel', per100: [165, 19, 1, 9.5, 0], allergens: ['melk', 'lactose'], diet: DAIRY, roundTo: 10, shelfLifeDays: 4, search: ['mozzarella light', 'mozzarella'], matchAny: ['mozzarella'], rejectAny: ['geraspt', 'pizza', 'sticks', 'tomaat'] },
  griekse_yoghurt: { name: 'Griekse yoghurt 0%', category: 'zuivel', per100: [58, 10, 3.6, 0.2, 0], allergens: ['melk', 'lactose'], diet: DAIRY, roundTo: 10, shelfLifeDays: 7, search: ['griekse yoghurt 0%', 'griekse yoghurt'], matchAny: ['griekse', 'griekse stijl', 'turkse'], rejectAny: ['honing', 'aardbei', 'vanille', 'perzik', 'kers', '10%'] },
  creme_fraiche_light: { name: 'Crème fraîche light', category: 'zuivel', per100: [165, 2.8, 3.6, 15, 0], allergens: ['melk', 'lactose'], diet: DAIRY, roundTo: 10, shelfLifeDays: 6, search: ['creme fraiche light', 'creme fraiche'], matchAny: ['creme fraiche', 'crème fraîche', 'creme fraîche'], rejectAny: ['bieslook', 'knoflook', 'saus'] },
  parmezaan: { name: 'Parmezaan', category: 'zuivel', per100: [400, 33, 0, 29, 0], allergens: ['melk'], diet: DAIRY, roundTo: 5, shelfLifeDays: 30, search: ['parmigiano reggiano', 'parmezaanse kaas'], matchAny: ['parmigiano', 'parmezaan', 'grana padano'], rejectAny: ['chips', 'crackers', 'saus'] },
  halloumi: { name: 'Halloumi', category: 'zuivel', per100: [315, 21, 2, 25, 0], allergens: ['melk'], diet: DAIRY, roundTo: 10, shelfLifeDays: 14, search: ['halloumi'], matchAny: ['halloumi', 'grillkaas'], rejectAny: ['fries', 'friet'] },
  cheddar: { name: 'Cheddar plakken', category: 'zuivel', per100: [400, 25, 0.1, 33, 0], allergens: ['melk'], diet: DAIRY, roundTo: 5, shelfLifeDays: 14, search: ['cheddar plakken', 'cheddar'], matchAny: ['cheddar'], rejectAny: ['chips', 'crackers', 'saus'] },
  // ── Grains, starches, legumes ──
  couscous: { name: 'Volkoren couscous', category: 'houdbaar', per100: [350, 12, 64, 2, 6], allergens: ['gluten'], diet: VEGAN, roundTo: 5, shelfLifeDays: 180, search: ['volkoren couscous', 'couscous'], matchAny: ['couscous'], rejectAny: ['salade', 'kant-en-klaar', 'parelcouscous mix'] },
  bulgur: { name: 'Bulgur', category: 'houdbaar', per100: [345, 12, 63, 1.5, 9], allergens: ['gluten'], diet: VEGAN, roundTo: 5, shelfLifeDays: 180, search: ['bulgur'], matchAny: ['bulgur', 'bulghur'], rejectAny: ['salade'] },
  orzo: { name: 'Orzo (risoni)', category: 'houdbaar', per100: [355, 12.5, 71, 1.5, 3], allergens: ['gluten'], diet: VEGAN, roundTo: 5, shelfLifeDays: 180, search: ['orzo', 'risoni'], matchAny: ['orzo', 'risoni'], rejectAny: ['salade'] },
  gnocchi: { name: 'Gnocchi', category: 'houdbaar', per100: [150, 3.5, 32, 0.3, 1.5], allergens: ['gluten'], diet: VEGAN, roundTo: 10, shelfLifeDays: 30, search: ['gnocchi'], matchAny: ['gnocchi'], rejectAny: ['saus', 'pesto gnocchi kant'] },
  quinoa: { name: 'Quinoa', category: 'houdbaar', per100: [365, 14, 57, 6, 7], diet: VEGAN, roundTo: 5, shelfLifeDays: 180, search: ['quinoa'], matchAny: ['quinoa'], rejectAny: ['salade', 'crackers', 'wafels'] },
  aardappelen: { name: 'Aardappelen', category: 'groente', per100: [77, 2, 16, 0.1, 1.8], diet: VEGAN, roundTo: 25, shelfLifeDays: 21, search: ['aardappelen vastkokend', 'aardappelen'], matchAny: ['aardappel', 'aardappelen'], rejectAny: ['zoete', 'puree', 'chips', 'friet', 'schijfjes', 'kroket', 'rosti', 'gratin', 'parten'], veg: false },
  pita: { name: 'Volkoren pitabroodjes', category: 'brood_granen', unit: 'piece', gramsPerPiece: 70, per100: [245, 9.5, 44, 1.7, 6], allergens: ['gluten'], diet: VEGAN, roundTo: 1, shelfLifeDays: 5, search: ['volkoren pita', 'pitabroodjes'], matchAny: ['pita', 'pitabroodje', 'pitabroodjes'], rejectAny: ['chips', 'kebab', 'shoarma'] },
  spaghetti: { name: 'Spaghetti (droog)', category: 'houdbaar', per100: [355, 12.5, 70, 1.5, 3], allergens: ['gluten'], diet: VEGAN, roundTo: 5, shelfLifeDays: 365, search: ['spaghetti'], matchAny: ['spaghetti', 'linguine'], rejectAny: ['saus', 'kant-en-klaar', 'bolognese'] },
  hamburgerbroodje: { name: 'Hamburgerbroodjes', category: 'brood_granen', unit: 'piece', gramsPerPiece: 60, per100: [270, 9, 48, 4, 2.5], allergens: ['gluten'], diet: VEGAN, roundTo: 1, shelfLifeDays: 5, search: ['hamburgerbroodjes'], matchAny: ['hamburgerbroodje', 'hamburgerbroodjes', 'burgerbroodjes', 'brioche bun', 'buns'], rejectAny: ['hamburgers'] },
  ovenfriet: { name: 'Ovenfriet', category: 'diepvries', per100: [150, 2.5, 23, 4.5, 2.5], diet: VEGAN, roundTo: 25, shelfLifeDays: 120, search: ['ovenfriet', 'airfryer friet'], matchAny: ['friet', 'frites', 'patat'], rejectAny: ['saus', 'mayonaise', 'kruiden'] },
  rode_linzen: { name: 'Rode linzen (droog)', category: 'houdbaar', per100: [340, 24, 50, 1.5, 11], diet: VEGAN, roundTo: 5, shelfLifeDays: 365, search: ['rode linzen'], matchAny: ['linzen'], rejectAny: ['soep', 'pasta', 'chips', 'groene', 'blik'] },
  kikkererwten: { name: 'Kikkererwten (blik)', category: 'houdbaar', per100: [120, 7, 14, 2.4, 6], diet: VEGAN, packageYield: 0.6, roundTo: 10, shelfLifeDays: 3, search: ['kikkererwten'], matchAny: ['kikkererwten'], rejectAny: ['hummus', 'chips', 'pasta', 'snack', 'geroosterd'], veg: true },
  zwarte_bonen: { name: 'Zwarte bonen (blik)', category: 'houdbaar', per100: [95, 6.5, 12, 0.5, 7], diet: VEGAN, packageYield: 0.6, roundTo: 10, shelfLifeDays: 3, search: ['zwarte bonen'], matchAny: ['zwarte bonen'], rejectAny: ['saus', 'chips'], veg: true },
  granola: { name: 'Granola (weinig suiker)', category: 'brood_granen', per100: [430, 10, 55, 16, 8], allergens: ['gluten', 'noten'], diet: VEGAN, roundTo: 5, shelfLifeDays: 60, search: ['granola zonder toegevoegde suiker', 'granola'], matchAny: ['granola', 'crunchy'], rejectAny: ['chocolade', 'reep', 'repen', 'bar'] },
  chiazaad: { name: 'Chiazaad', category: 'houdbaar', per100: [490, 17, 7, 31, 34], diet: VEGAN, roundTo: 5, shelfLifeDays: 365, search: ['chiazaad'], matchAny: ['chia'], rejectAny: ['pudding', 'reep'] },
  // ── Vegetables, fruit, fresh herbs ──
  courgette: { name: 'Courgette', category: 'groente', gramsPerPiece: 300, per100: [17, 1.2, 2.2, 0.3, 1], diet: VEGAN, roundTo: 25, shelfLifeDays: 7, search: ['courgette'], matchAny: ['courgette', 'courgettes'], rejectAny: ['spaghetti', 'noedels', 'linten'], veg: true },
  aubergine: { name: 'Aubergine', category: 'groente', gramsPerPiece: 300, per100: [24, 1, 3, 0.2, 3], diet: VEGAN, roundTo: 25, shelfLifeDays: 6, search: ['aubergine'], matchAny: ['aubergine', 'aubergines'], rejectAny: ['gegrild in olie', 'dip'], veg: true },
  champignons: { name: 'Champignons', category: 'groente', per100: [22, 3, 0.5, 0.3, 1.5], diet: VEGAN, roundTo: 25, shelfLifeDays: 5, search: ['champignons'], matchAny: ['champignon', 'champignons', 'kastanjechampignons'], rejectAny: ['soep', 'saus', 'blik', 'pot'], veg: true },
  venkel: { name: 'Venkel', category: 'groente', gramsPerPiece: 250, per100: [31, 1.2, 3.5, 0.2, 3], diet: VEGAN, roundTo: 25, shelfLifeDays: 7, search: ['venkel'], matchAny: ['venkel'], rejectAny: ['thee', 'zaad'], veg: true },
  bloemkool: { name: 'Bloemkool', category: 'groente', gramsPerPiece: 600, per100: [25, 2, 3, 0.3, 2.4], diet: VEGAN, roundTo: 25, shelfLifeDays: 7, search: ['bloemkoolroosjes', 'bloemkool'], matchAny: ['bloemkool'], rejectAny: ['rijst', 'puree', 'kaassaus', 'pizza'], veg: true },
  prei: { name: 'Prei', category: 'groente', gramsPerPiece: 200, per100: [30, 1.5, 4.5, 0.3, 2], diet: VEGAN, roundTo: 25, shelfLifeDays: 10, search: ['prei'], matchAny: ['prei'], rejectAny: ['soep', 'stamppot'], veg: true },
  spitskool: { name: 'Spitskool', category: 'groente', gramsPerPiece: 600, per100: [25, 1.4, 3.5, 0.2, 2.5], diet: VEGAN, roundTo: 25, shelfLifeDays: 10, search: ['spitskool'], matchAny: ['spitskool'], rejectAny: ['salade', 'stamppot'], veg: true },
  rucola: { name: 'Rucola', category: 'groente', per100: [25, 2.6, 2, 0.7, 1.6], diet: VEGAN, roundTo: 10, shelfLifeDays: 4, search: ['rucola'], matchAny: ['rucola', 'rucolasla'], rejectAny: ['pesto', 'kaas'], veg: true },
  avocado: { name: 'Avocado', category: 'groente', unit: 'piece', gramsPerPiece: 140, per100: [190, 2, 1.9, 19.5, 6.7], diet: VEGAN, roundTo: 0.25, shelfLifeDays: 4, search: ['avocado'], matchAny: ['avocado', 'avocado\'s'], rejectAny: ['guacamole', 'olie', 'spread'], veg: true },
  citroen: { name: 'Citroen', category: 'fruit', unit: 'piece', gramsPerPiece: 100, per100: [29, 1.1, 3, 0.3, 2.8], diet: VEGAN, roundTo: 0.25, shelfLifeDays: 21, search: ['citroenen', 'citroen'], matchAny: ['citroen', 'citroenen'], rejectAny: ['sap', 'thee', 'limonade', 'water', 'taart', 'gras', 'peper', 'rasp'] },
  limoen: { name: 'Limoen', category: 'fruit', unit: 'piece', gramsPerPiece: 60, per100: [30, 0.7, 8, 0.2, 2.8], diet: VEGAN, roundTo: 0.25, shelfLifeDays: 14, search: ['limoenen', 'limoen'], matchAny: ['limoen', 'limoenen', 'limes'], rejectAny: ['sap', 'water', 'chips'] },
  verse_peterselie: { name: 'Verse peterselie', category: 'groente', per100: [40, 3, 4, 0.8, 3], diet: VEGAN, roundTo: 5, shelfLifeDays: 5, search: ['peterselie vers', 'platte peterselie'], matchAny: ['peterselie'], rejectAny: ['gedroogd', 'diepvries', 'boter'] },
  verse_koriander: { name: 'Verse koriander', category: 'groente', per100: [25, 2, 1, 0.5, 3], diet: VEGAN, roundTo: 5, shelfLifeDays: 5, search: ['koriander vers'], matchAny: ['koriander'], rejectAny: ['gemalen', 'zaad', 'gedroogd'] },
  verse_dille: { name: 'Verse dille', category: 'groente', per100: [43, 3.5, 5, 1, 2], diet: VEGAN, roundTo: 5, shelfLifeDays: 5, search: ['dille vers'], matchAny: ['dille'], rejectAny: ['gedroogd', 'augurk', 'saus'] },
  verse_basilicum: { name: 'Verse basilicum', category: 'groente', per100: [25, 3, 1, 0.6, 1.6], diet: VEGAN, roundTo: 5, shelfLifeDays: 5, search: ['basilicum vers'], matchAny: ['basilicum'], rejectAny: ['gedroogd', 'pesto', 'saus'] },
  gember: { name: 'Verse gember', category: 'groente', per100: [80, 1.8, 15, 0.8, 2], diet: VEGAN, roundTo: 5, shelfLifeDays: 21, search: ['gember'], matchAny: ['gember', 'gemberwortel'], rejectAny: ['thee', 'shot', 'koek', 'bier', 'ale', 'poeder', 'gemalen', 'snoep'] },
  tomatenblokjes: { name: 'Tomatenblokjes (blik)', category: 'houdbaar', per100: [22, 1.2, 3.5, 0.2, 1], diet: VEGAN, roundTo: 25, shelfLifeDays: 4, search: ['tomatenblokjes'], matchAny: ['tomatenblokjes', 'tomaten in blokjes', 'gehakte tomaten', 'tomaten gesneden'], rejectAny: ['kruiden', 'pizza', 'soep'], veg: true },
  erwten: { name: 'Doperwten (diepvries)', category: 'diepvries', per100: [75, 5.5, 9, 0.4, 5], diet: VEGAN, roundTo: 25, shelfLifeDays: 120, search: ['doperwten diepvries', 'doperwten'], matchAny: ['erwten', 'doperwten', 'doperwtjes'], rejectAny: ['peulen', 'wortel', 'blik', 'soep', 'snack'], veg: true },
  olijven: { name: 'Olijven (Kalamata)', category: 'houdbaar', per100: [230, 1.5, 1, 24, 3], diet: VEGAN, packageYield: 0.6, roundTo: 5, shelfLifeDays: 21, search: ['kalamata olijven', 'zwarte olijven'], matchAny: ['olijven', 'olijf'], rejectAny: ['olie', 'tapenade', 'brood', 'chips'] },
  mango: { name: 'Mango', category: 'fruit', per100: [60, 0.8, 14, 0.4, 1.6], diet: VEGAN, roundTo: 25, shelfLifeDays: 4, search: ['mango'], matchAny: ['mango'], rejectAny: ['chutney', 'sap', 'drink', 'smoothie', 'gedroogd', 'ijs'] },
  frambozen: { name: 'Frambozen (diepvries)', category: 'diepvries', per100: [45, 1.2, 5, 0.6, 6.5], diet: VEGAN, roundTo: 25, shelfLifeDays: 120, search: ['frambozen diepvries', 'frambozen'], matchAny: ['frambozen', 'framboos'], rejectAny: ['jam', 'yoghurt', 'siroop', 'limonade', 'water', 'thee'] },
  peer: { name: 'Peer', category: 'fruit', unit: 'piece', gramsPerPiece: 170, per100: [50, 0.4, 11, 0.1, 3], diet: VEGAN, roundTo: 1, shelfLifeDays: 7, search: ['peren'], matchAny: ['peer', 'peren', 'conference'], rejectAny: ['stroop', 'sap', 'blik'] },
  sinaasappel: { name: 'Sinaasappel', category: 'fruit', unit: 'piece', gramsPerPiece: 150, per100: [45, 1, 9, 0.2, 2], diet: VEGAN, roundTo: 0.5, shelfLifeDays: 14, search: ['handsinaasappelen', 'sinaasappelen'], matchAny: ['sinaasappel', 'sinaasappelen'], rejectAny: ['sap', 'limonade', 'water', 'jam'] },
  kiwi: { name: 'Kiwi', category: 'fruit', unit: 'piece', gramsPerPiece: 75, per100: [55, 1.1, 10, 0.5, 3], diet: VEGAN, roundTo: 1, shelfLifeDays: 10, search: ['kiwi'], matchAny: ['kiwi', 'kiwi\'s'], rejectAny: ['sap', 'drink'] },
  // ── Sauces, spreads, nuts ──
  pesto: { name: 'Pesto (groen)', category: 'smeersels', per100: [480, 5, 5, 48, 2], allergens: ['melk', 'noten'], diet: DAIRY, roundTo: 5, shelfLifeDays: 10, search: ['pesto genovese', 'pesto'], matchAny: ['pesto'], rejectAny: ['rosso', 'rood', 'tomaat', 'chips', 'kaas', 'brood'] },
  harissa: { name: 'Harissa', category: 'smeersels', per100: [120, 3, 12, 6, 4], diet: VEGAN, roundTo: 5, shelfLifeDays: 60, search: ['harissa'], matchAny: ['harissa'], rejectAny: ['kruiden mix', 'specerij'] },
  tahin: { name: 'Tahin', category: 'smeersels', per100: [620, 18, 10, 55, 9], allergens: ['sesam'], diet: VEGAN, roundTo: 5, shelfLifeDays: 120, search: ['tahin', 'tahini'], matchAny: ['tahin', 'tahini', 'sesampasta'], rejectAny: ['halva', 'hummus'] },
  kokosmelk_light: { name: 'Kokosmelk light', category: 'houdbaar', per100: [75, 0.7, 2.5, 7, 0], diet: VEGAN, roundTo: 25, shelfLifeDays: 3, search: ['kokosmelk light'], matchAny: ['kokosmelk', 'kokos melk', 'coconut milk'], rejectAny: ['drink', 'yoghurt', 'water', 'room'] },
  bearnaise: { name: 'Béarnaisesaus', category: 'smeersels', per100: [480, 1, 4, 50, 0], allergens: ['ei', 'melk'], diet: ['ei', 'vegetarisch'], roundTo: 10, shelfLifeDays: 30, search: ['bearnaisesaus'], matchAny: ['bearnaise', 'béarnaise'], rejectAny: ['poeder', 'mix'] },
  pindakaas: { name: 'Pindakaas', category: 'smeersels', per100: [610, 25, 13, 49, 7], allergens: ['pinda'], diet: VEGAN, roundTo: 5, shelfLifeDays: 90, search: ['pindakaas 100% pinda', 'pindakaas'], matchAny: ['pindakaas', 'pindapasta'], rejectAny: ['koek', 'reep', 'saus', 'chocolade'] },
  walnoten: { name: 'Walnoten', category: 'houdbaar', per100: [660, 15, 7, 65, 6.5], allergens: ['noten'], diet: VEGAN, roundTo: 5, shelfLifeDays: 90, search: ['walnoten'], matchAny: ['walnoten', 'walnoot'], rejectAny: ['brood', 'taart', 'olie'] },
  pure_chocolade: { name: 'Pure chocolade 70%', category: 'houdbaar', per100: [570, 8, 33, 42, 11], allergens: ['melk'], diet: ['vegetarisch'], roundTo: 5, shelfLifeDays: 180, search: ['pure chocolade 70%', 'pure chocolade'], matchAny: ['puur', 'pure chocolade', 'dark'], rejectAny: ['melk chocolade', 'hagel', 'vlokken', 'koek', 'pasta', 'drink'] },
  kappertjes: { name: 'Kappertjes', category: 'houdbaar', per100: [25, 2, 2, 0.8, 3], diet: VEGAN, packageYield: 0.6, roundTo: 5, shelfLifeDays: 90, search: ['kappertjes'], matchAny: ['kappertjes', 'kappers'], rejectAny: ['saus'] },
  // ── Basics and dried spices (staples: only bought when needed and probably out) ──
  tomatenpuree: { name: 'Tomatenpuree', category: 'kruiden_olie', per100: [85, 4.5, 14, 0.5, 4], diet: VEGAN, staple: true, roundTo: 5, shelfLifeDays: 30, search: ['tomatenpuree'], matchAny: ['tomatenpuree'], rejectAny: ['soep', 'saus'] },
  dijonmosterd: { name: 'Dijonmosterd', category: 'kruiden_olie', per100: [150, 7, 5, 11, 3], allergens: ['mosterd'], diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 180, search: ['dijon mosterd'], matchAny: ['mosterd', 'dijon'], rejectAny: ['saus', 'soep', 'dressing', 'mayonaise'] },
  honing: { name: 'Honing', category: 'kruiden_olie', per100: [320, 0.3, 80, 0, 0], diet: ['vegetarisch'], staple: true, roundTo: 1, shelfLifeDays: 365, search: ['honing'], matchAny: ['honing'], rejectAny: ['mosterd', 'yoghurt', 'koek', 'thee', 'drop'] },
  balsamico: { name: 'Balsamicoazijn', category: 'kruiden_olie', per100: [110, 0.5, 26, 0, 0], diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 365, search: ['balsamico azijn'], matchAny: ['balsamico', 'azijn'], rejectAny: ['chips', 'creme', 'dressing'] },
  bouillon: { name: 'Bouillonblokjes', category: 'kruiden_olie', per100: [200, 10, 15, 12, 0], allergens: ['selderij'], diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 365, search: ['groentebouillon blokjes', 'bouillonblokjes'], matchAny: ['bouillon'], rejectAny: ['soep kant-en-klaar'] },
  bloem: { name: 'Bloem', category: 'kruiden_olie', per100: [345, 10, 72, 1.2, 3], allergens: ['gluten'], diet: VEGAN, staple: true, roundTo: 5, shelfLifeDays: 365, search: ['tarwebloem'], matchAny: ['bloem', 'tarwebloem'], rejectAny: ['zelfrijzend', 'mix', 'pannenkoek', 'brood', 'bloemkool'] },
  zout: { name: 'Zout', category: 'kruiden_olie', per100: ZERO, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 3650, search: ['zeezout'], matchAny: ['zout'], rejectAny: ['chips', 'drop', 'pinda', 'karamel', 'boter'] },
  zwarte_peper: { name: 'Zwarte peper', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['zwarte peper'], matchAny: ['peper'], rejectAny: ['saus', 'chips', 'paprika', 'chili', 'mint'] },
  paprikapoeder: { name: 'Paprikapoeder', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['paprikapoeder'], matchAny: ['paprikapoeder', 'paprika poeder'], rejectAny: ['gerookt', 'chips'] },
  gerookte_paprika: { name: 'Gerookt paprikapoeder', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['gerookte paprikapoeder'], matchAny: ['gerookt', 'pimenton', 'smoked paprika'], rejectAny: ['chips', 'worst', 'kip', 'kipfilet', 'zalm', 'makreel', 'forel', 'spek', 'ham', 'amandel', 'kaas', 'vis'] },
  knoflookpoeder: { name: 'Knoflookpoeder', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['knoflookpoeder'], matchAny: ['knoflookpoeder', 'knoflook poeder', 'knoflookgranulaat'], rejectAny: ['saus'] },
  uienpoeder: { name: 'Uienpoeder', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['uienpoeder'], matchAny: ['uienpoeder', 'uien poeder', 'uiengranulaat'], rejectAny: ['soep', 'saus'] },
  italiaanse_kruiden: { name: 'Italiaanse kruiden', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['italiaanse kruiden'], matchAny: ['italiaanse kruiden', 'pizzakruiden', 'provencaalse'], rejectAny: ['olie', 'saus', 'boter'] },
  oregano: { name: 'Oregano', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['oregano'], matchAny: ['oregano'], rejectAny: ['olie', 'saus'] },
  basilicum: { name: 'Basilicum (gedroogd)', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['basilicum gedroogd'], matchAny: ['basilicum'], rejectAny: ['vers', 'pesto', 'plant', 'saus'] },
  tijm: { name: 'Tijm', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['tijm gedroogd'], matchAny: ['tijm'], rejectAny: ['vers', 'plant', 'saus'] },
  rozemarijn: { name: 'Rozemarijn', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['rozemarijn gedroogd'], matchAny: ['rozemarijn'], rejectAny: ['plant', 'saus', 'olie'] },
  dragon: { name: 'Dragon', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['dragon gedroogd', 'dragon'], matchAny: ['dragon'], rejectAny: ['azijn', 'mosterd', 'saus', 'fruit'] },
  komijn: { name: 'Komijn', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['komijn gemalen'], matchAny: ['komijn', 'djinten', 'cumin'], rejectAny: ['kaas'] },
  chilipoeder: { name: 'Chilipoeder', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['chilipoeder'], matchAny: ['chilipoeder', 'chili poeder', 'chilikruiden'], rejectAny: ['saus', 'vlokken', 'chips'] },
  chilivlokken: { name: 'Chilivlokken', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['chilivlokken'], matchAny: ['chilivlokken', 'chili vlokken', 'gedroogde chilipeper', 'peperoncino'], rejectAny: ['saus', 'olie'] },
  kerrie: { name: 'Kerriepoeder', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['kerriepoeder'], matchAny: ['kerrie', 'curry poeder', 'currypoeder', 'madras'], rejectAny: ['saus', 'pasta', 'ketchup', 'worst', 'soep'] },
  kaneel: { name: 'Kaneel', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['kaneel gemalen'], matchAny: ['kaneel'], rejectAny: ['koek', 'broodje', 'suiker', 'thee', 'rol'] },
  gemalen_koriander: { name: 'Gemalen koriander', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['koriander gemalen'], matchAny: ['koriander gemalen', 'ketoembar', 'korianderpoeder'], rejectAny: ['vers'] },
  kurkuma: { name: 'Kurkuma', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['kurkuma'], matchAny: ['kurkuma', 'koenjit', 'geelwortel'], rejectAny: ['thee', 'shot', 'latte', 'capsules'] },
  garam_masala: { name: 'Garam masala', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['garam masala'], matchAny: ['garam masala'], rejectAny: ['saus', 'pasta'] },
  ras_el_hanout: { name: 'Ras el hanout', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['ras el hanout'], matchAny: ['ras el hanout', 'marokkaanse kruiden'], rejectAny: ['saus'] },
  zaatar: { name: 'Za\'atar', category: 'kruiden_olie', per100: SPICE, allergens: ['sesam'], diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['zaatar', 'za\'atar'], matchAny: ['zaatar', 'za\'atar', 'zahtar'], rejectAny: ['brood'] },
  sumak: { name: 'Sumak', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['sumak', 'sumac'], matchAny: ['sumak', 'sumac'] },
  nootmuskaat: { name: 'Nootmuskaat', category: 'kruiden_olie', per100: SPICE, diet: VEGAN, staple: true, roundTo: 1, shelfLifeDays: 730, search: ['nootmuskaat'], matchAny: ['nootmuskaat', 'muskaat'] },
  // ── Drinks (count toward the food & drinks budget) ──
  cola_zero: { name: 'Coca-Cola Zero (fles)', category: 'dranken', unit: 'ml', per100: [0.3, 0, 0, 0, 0], diet: VEGAN, roundTo: 250, shelfLifeDays: 180, search: ['coca-cola zero 1,5 liter', 'coca cola zero'], matchAny: ['zero'], rejectAny: ['blik', 'blikjes', 'cherry', 'vanilla', 'lemon', 'caffeine free', 'cafeïnevrij', 'pepsi', 'fanta', 'sprite', '6 x', '4 x', '8 x', '12 x', '24 x'] },
  bruiswater_citroen: { name: 'Bruiswater met citroen', category: 'dranken', unit: 'ml', per100: [1, 0, 0.1, 0, 0], diet: VEGAN, roundTo: 250, shelfLifeDays: 180, search: ['bruisend water citroen', 'mineraalwater citroen'], matchAny: ['water', 'bruis'], rejectAny: ['suiker', 'limonade', 'cola', 'siroop', 'tonic', 'stil', 'plat', 'zoet', 'tonijn', 'in water', 'bosvruchten', 'framboos', 'aardbei', 'kikkererwten', 'bonen'] },
  bruiswater_bes: { name: 'Bruiswater met bosvruchten', category: 'dranken', unit: 'ml', per100: [1, 0, 0.1, 0, 0], diet: VEGAN, roundTo: 250, shelfLifeDays: 180, search: ['bruisend water framboos', 'bruisend water bosvruchten'], matchAny: ['water', 'bruis'], rejectAny: ['suiker', 'limonade', 'siroop', 'tonic', 'stil', 'plat', 'tonijn', 'in water', 'citroen', 'limoen', 'kikkererwten', 'bonen'] },
  ijsthee_zero: { name: 'IJsthee zonder suiker', category: 'dranken', unit: 'ml', per100: [1, 0, 0.2, 0, 0], diet: VEGAN, roundTo: 250, shelfLifeDays: 180, search: ['ice tea zero', 'ijsthee zonder suiker'], matchAny: ['ice tea', 'ijsthee', 'iced tea'], rejectAny: ['sparkling peach regular', 'blikjes', '6 x', '4 x'] },
  siroop_suikervrij: { name: 'Suikervrije siroop', category: 'dranken', unit: 'ml', per100: [5, 0, 1, 0, 0], diet: VEGAN, roundTo: 50, shelfLifeDays: 120, search: ['siroop 0% suiker', 'limonadesiroop suikervrij'], matchAny: ['siroop', 'limonade'], rejectAny: ['pannenkoek', 'stroop', 'hoest'] },
  rooibos_thee: { name: 'Rooibosthee', category: 'dranken', unit: 'piece', gramsPerPiece: 2, per100: ZERO, diet: VEGAN, roundTo: 1, shelfLifeDays: 365, search: ['rooibos thee'], matchAny: ['rooibos'], rejectAny: ['ijsthee', 'ice tea'] },
  chai_thee: { name: 'Chai-thee', category: 'dranken', unit: 'piece', gramsPerPiece: 2, per100: ZERO, diet: VEGAN, roundTo: 1, shelfLifeDays: 365, search: ['chai thee'], matchAny: ['chai'], rejectAny: ['latte', 'poeder', 'siroop'] },
  muntthee: { name: 'Munt- en kruidenthee', category: 'dranken', unit: 'piece', gramsPerPiece: 2, per100: ZERO, diet: VEGAN, roundTo: 1, shelfLifeDays: 365, search: ['muntthee', 'kruidenthee'], matchAny: ['munt', 'kruidenthee', 'pepermunt'], rejectAny: ['snoep', 'drop', 'kauwgom', 'chocolade'] },
  gemberthee: { name: 'Gember-citroenthee', category: 'dranken', unit: 'piece', gramsPerPiece: 2, per100: ZERO, diet: VEGAN, roundTo: 1, shelfLifeDays: 365, search: ['gember citroen thee'], matchAny: ['gember'], rejectAny: ['shot', 'bier', 'ale', 'koek', 'snoep', 'wortel', 'verse', 'gemalen', 'poeder'] },
  kombucha: { name: 'Kombucha (weinig suiker)', category: 'dranken', unit: 'ml', per100: [15, 0, 3.5, 0, 0], diet: VEGAN, roundTo: 250, shelfLifeDays: 60, search: ['kombucha'], matchAny: ['kombucha'], rejectAny: ['scoby', 'starter'] },
  // ── Household (excluded from the food budget). One unit = one consumer package. ──
  toiletpapier: { name: 'Toiletpapier', category: 'huishouden', unit: 'piece', countAsPackages: true, per100: ZERO, roundTo: 1, shelfLifeDays: 3650, search: ['toiletpapier'], matchAny: ['toiletpapier', 'wc-papier', 'wc papier'], rejectAny: ['vochtig', 'houder', 'luchtverfrisser', 'reiniger'] },
  keukenpapier: { name: 'Keukenpapier', category: 'huishouden', unit: 'piece', countAsPackages: true, per100: ZERO, roundTo: 1, shelfLifeDays: 3650, search: ['keukenpapier'], matchAny: ['keukenpapier', 'keukenrol', 'keukenrollen'], rejectAny: ['houder'] },
  wasmiddel: { name: 'Wasmiddel', category: 'huishouden', unit: 'piece', countAsPackages: true, per100: ZERO, roundTo: 1, shelfLifeDays: 3650, search: ['wasmiddel'], matchAny: ['wasmiddel', 'wascapsules', 'waspoeder', 'wasgel', 'pods'], rejectAny: ['wasverzachter', 'vlekverwijderaar', 'machinereiniger', 'handwas'] },
  vaatwastabletten: { name: 'Vaatwastabletten', category: 'huishouden', unit: 'piece', countAsPackages: true, per100: ZERO, roundTo: 1, shelfLifeDays: 3650, search: ['vaatwastabletten'], matchAny: ['vaatwas', 'vaatwastabletten', 'vaatwasmachinetabletten'], rejectAny: ['zout', 'glansspoelmiddel', 'reiniger', 'machinereiniger'] },
  afwasmiddel: { name: 'Afwasmiddel', category: 'huishouden', unit: 'piece', countAsPackages: true, per100: ZERO, roundTo: 1, shelfLifeDays: 3650, search: ['afwasmiddel'], matchAny: ['afwasmiddel'], rejectAny: ['borstel', 'spons', 'vaatwas'] },
  tandpasta: { name: 'Tandpasta', category: 'huishouden', unit: 'piece', countAsPackages: true, per100: ZERO, roundTo: 1, shelfLifeDays: 3650, search: ['tandpasta'], matchAny: ['tandpasta'], rejectAny: ['tandenborstel', 'kinder', 'junior', 'flosdraad'] },
  shampoo: { name: 'Shampoo', category: 'huishouden', unit: 'piece', countAsPackages: true, per100: ZERO, roundTo: 1, shelfLifeDays: 3650, search: ['shampoo'], matchAny: ['shampoo'], rejectAny: ['droogshampoo', 'conditioner', 'kinder', 'baby', 'hond'] },
  douchegel: { name: 'Douchegel', category: 'huishouden', unit: 'piece', countAsPackages: true, per100: ZERO, roundTo: 1, shelfLifeDays: 3650, search: ['douchegel'], matchAny: ['douchegel', 'showergel', 'douche'], rejectAny: ['kinder', 'baby', 'reiniger', 'gordijn', 'kop'] },
  allesreiniger: { name: 'Allesreiniger', category: 'huishouden', unit: 'piece', countAsPackages: true, per100: ZERO, roundTo: 1, shelfLifeDays: 3650, search: ['allesreiniger'], matchAny: ['allesreiniger', 'allereiniger', 'schoonmaakmiddel'], rejectAny: ['doekjes', 'spons'] },
  vuilniszakken: { name: 'Vuilniszakken', category: 'huishouden', unit: 'piece', countAsPackages: true, per100: ZERO, roundTo: 1, shelfLifeDays: 3650, search: ['vuilniszakken'], matchAny: ['vuilniszak', 'vuilniszakken', 'afvalzakken', 'pedaalemmerzakken'], rejectAny: ['emmer', 'tuin'] },
};

function toIngredient(id: string, spec: Spec): Ingredient {
  const [kcal, protein, carbs, fat, fiber] = spec.per100 ?? ZERO!;
  const per100: NutrientsPer100 = { kcal, protein, carbs, fat, fiber };
  return {
    id,
    name: spec.name,
    category: spec.category,
    unit: spec.unit ?? 'g',
    gramsPerPiece: spec.gramsPerPiece,
    densityGPerMl: spec.densityGPerMl,
    packageYield: spec.packageYield,
    per100,
    nutritionSource: 'reference_estimate',
    isFruitOrVegetable: spec.veg ?? (spec.category === 'groente' || spec.category === 'fruit'),
    allergens: spec.allergens ?? [],
    diet: spec.diet ?? [],
    staple: spec.staple,
    roundTo: spec.roundTo ?? 1,
    shelfLifeDays: spec.shelfLifeDays,
    searchTerms: spec.search,
    matchAny: spec.matchAny,
    rejectAny: spec.rejectAny,
    countAsPackages: spec.countAsPackages,
  };
}

export const plannerIngredients: Ingredient[] = Object.entries(specs).map(([id, spec]) => toIngredient(id, spec));

/** Dried spices and kitchen basics for the first inventory ("ik heb de meeste standaardkruiden"). */
export const STANDARD_SPICE_IDS = [
  'zout', 'zwarte_peper', 'paprikapoeder', 'knoflookpoeder', 'uienpoeder', 'italiaanse_kruiden', 'oregano', 'basilicum', 'tijm',
  'rozemarijn', 'dragon', 'komijn', 'chilipoeder', 'kerrie', 'kaneel', 'nootmuskaat', 'chilivlokken',
] as const;
/** Less common spices: asked about separately when a planned recipe needs them. */
export const SPECIAL_SPICE_IDS = ['gerookte_paprika', 'gemalen_koriander', 'kurkuma', 'garam_masala', 'ras_el_hanout', 'zaatar', 'sumak'] as const;
export const BASIC_PRODUCT_IDS = ['olijfolie', 'bloem', 'sojasaus', 'honing', 'balsamico', 'bouillon', 'tomatenpuree', 'dijonmosterd', 'knoflook', 'kruiden'] as const;

/** Rotating, low-sugar drink options. Coca-Cola Zero is always included. */
export const FIXED_DRINK_ID = 'cola_zero';
export const DRINK_OPTION_IDS = ['bruiswater_citroen', 'bruiswater_bes', 'ijsthee_zero', 'siroop_suikervrij', 'rooibos_thee', 'chai_thee', 'muntthee', 'gemberthee', 'kombucha'] as const;
/** Amount bought per cycle, in the drink's unit. */
export const DRINK_AMOUNTS: Record<string, number> = {
  cola_zero: 1500, bruiswater_citroen: 1500, bruiswater_bes: 1500, ijsthee_zero: 1500, siroop_suikervrij: 750,
  rooibos_thee: 20, chai_thee: 20, muntthee: 20, gemberthee: 20, kombucha: 750,
};
/** Days one purchase typically lasts (a guess; stock is confirmed by asking before re-buying). */
export const DRINK_LASTS_DAYS: Record<string, number> = {
  cola_zero: 3, bruiswater_citroen: 3, bruiswater_bes: 3, ijsthee_zero: 3, siroop_suikervrij: 21, rooibos_thee: 20, chai_thee: 20, muntthee: 20, gemberthee: 20, kombucha: 4,
};

export interface HouseholdSpec { id: string; usageDays: number }
/** Estimated days one package lasts for one person. Used to decide when to ask or re-buy. */
export const HOUSEHOLD_ITEMS: HouseholdSpec[] = [
  { id: 'toiletpapier', usageDays: 30 },
  { id: 'keukenpapier', usageDays: 21 },
  { id: 'wasmiddel', usageDays: 60 },
  { id: 'vaatwastabletten', usageDays: 45 },
  { id: 'afwasmiddel', usageDays: 45 },
  { id: 'tandpasta', usageDays: 45 },
  { id: 'shampoo', usageDays: 45 },
  { id: 'douchegel', usageDays: 30 },
  { id: 'allesreiniger', usageDays: 60 },
  { id: 'vuilniszakken', usageDays: 40 },
];

/** Where an item lives at home, for the inventory screen. */
export function inventoryLocationFor(ingredient: Pick<Ingredient, 'id' | 'category' | 'staple'>): InventoryLocation {
  if (ingredient.category === 'huishouden') return 'huishouden';
  if (ingredient.category === 'dranken') return 'dranken';
  if (ingredient.category === 'kruiden_olie') return 'kruiden';
  if (ingredient.category === 'diepvries') return 'vriezer';
  if (['zuivel', 'vlees_vis', 'eieren', 'groente', 'fruit', 'smeersels'].includes(ingredient.category)) return 'koelkast';
  return 'kast';
}
