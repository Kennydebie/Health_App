import type { MealHistoryEntry } from '../../types/foodPlanner';
import type { Recipe } from '../../types/project73';
import type { IngredientLookup } from '../project73/recipeMath';
import { addDays } from '../project73/weightTrend';

/** Culinary identity deliberately excludes titles, source URLs, brands and portion sizes. */
export interface CulinaryProfile {
  protein: string | null;
  carb: string | null;
  vegetables: string[];
  sauces: string[];
  spices: string[];
  technique: string;
  cuisine: string | null;
  flavors: string[];
  coreIngredients: string[];
}

const sorted = (values: Array<string | null | undefined>) => [...new Set(values.filter((value): value is string => Boolean(value)))].sort();
const canonicalIngredient = (id: string) => ({ kippendij: 'kipfilet', aardappelen: 'krieltjes', zilvervliesrijst: 'rijst', griekse_yoghurt_0: 'griekse_yoghurt' }[id] ?? id);
const BASIC = new Set(['water', 'zout', 'peper', 'olijfolie', 'knoflook', 'ui', 'citroen', 'limoen']);
const VEGETABLES = new Set(['broccoli', 'bimi', 'wokgroente', 'sperziebonen', 'paprika', 'wortel', 'ui', 'tomaat', 'passata', 'tomatenblokjes', 'komkommer', 'sla', 'spinazie', 'courgette', 'aubergine', 'champignons', 'venkel', 'bloemkool', 'prei', 'spitskool', 'rucola', 'doperwten', 'rode_kool']);
const SPICES = new Set(['kruiden', 'oregano', 'basilicum', 'tijm', 'rozemarijn', 'dragon', 'komijn', 'chilipoeder', 'chilivlokken', 'paprikapoeder', 'gerookte_paprika', 'kerrie', 'kurkuma', 'garam_masala', 'ras_el_hanout', 'sumak', 'zaatar', 'za_atar', 'kaneel', 'gemalen_koriander', 'verse_koriander', 'verse_peterselie', 'verse_basilicum', 'verse_dille', 'gember', 'harissa']);
const SAUCES = new Set(['creme_fraiche_light', 'griekse_yoghurt', 'magere_kwark', 'cottage_cheese', 'tzatziki', 'hummus', 'tahin', 'pindakaas', 'pesto', 'passata', 'tomatenblokjes', 'tomatenpuree', 'kokosmelk_light', 'dijonmosterd', 'bearnaise', 'sojasaus', 'balsamico', 'harissa']);
const PROTEINS = new Set(['kipfilet', 'zalmfilet', 'gerookte_zalm', 'biefstuk', 'rundergehakt', 'kabeljauw', 'garnalen', 'tonijn', 'eieren', 'tofu', 'halloumi', 'feta', 'mozzarella_light', 'magere_kwark', 'skyr', 'cottage_cheese', 'griekse_yoghurt', 'rode_linzen', 'kikkererwten', 'zwarte_bonen', 'kidneybonen']);
const CARBS = new Set(['krieltjes', 'zoete_aardappel', 'rijst', 'volkoren_pasta', 'spaghetti', 'orzo', 'gnocchi', 'couscous', 'bulgur', 'quinoa', 'volkoren_wraps', 'volkorenbrood', 'pita', 'havermout', 'granola', 'ovenfriet', 'hamburgerbroodje']);
// Recipe objects are immutable account values. Weak caches keep the bounded combination search
// inexpensive without retaining archived accounts or recipes after the planner releases them.
const profileCache = new WeakMap<Recipe, CulinaryProfile>();
const lookupProfileCache = new WeakMap<IngredientLookup, WeakMap<Recipe, CulinaryProfile>>();
const keyCache = new WeakMap<Recipe, string>();
const comparisonCache = new WeakMap<Recipe, WeakMap<Recipe, RecipeIdentityComparison>>();

function jaccard(a: string[], b: string[]) {
  const left = new Set(a); const right = new Set(b);
  const union = new Set([...left, ...right]);
  return union.size ? [...left].filter((value) => right.has(value)).length / union.size : 1;
}

export function culinaryProfile(recipe: Recipe, lookup?: IngredientLookup): CulinaryProfile {
  let cache = profileCache;
  if (lookup) {
    if (!lookupProfileCache.has(lookup)) lookupProfileCache.set(lookup, new WeakMap());
    cache = lookupProfileCache.get(lookup)!;
  }
  const cached = cache.get(recipe);
  if (cached) return cached;
  const ids = sorted(recipe.ingredients.filter((item) => !item.optional && item.amount > 0).map((item) => canonicalIngredient(item.ingredientId)));
  const sauces = ids.filter((id) => SAUCES.has(id));
  // Recognisable sauce combinations are identities too: yoghurt alone is not dragon-mosterd.
  if (ids.includes('dragon') && ids.includes('dijonmosterd')) sauces.push('dragon_mosterd');
  if (ids.includes('verse_peterselie') && ids.includes('balsamico') && ids.includes('oregano')) sauces.push('chimichurri');
  if (ids.includes('tahin') && ids.includes('griekse_yoghurt')) sauces.push('tahinyoghurt');
  if (ids.includes('pindakaas') && ids.includes('sojasaus')) sauces.push('pindasaus');
  const result: CulinaryProfile = {
    protein: recipe.mainProtein ? canonicalIngredient(recipe.mainProtein) : ids.find((id) => PROTEINS.has(id)) ?? null,
    carb: recipe.carbBase ? canonicalIngredient(recipe.carbBase) : ids.find((id) => CARBS.has(id)) ?? null,
    vegetables: ids.filter((id) => VEGETABLES.has(id) || lookup?.(id)?.isFruitOrVegetable && lookup(id)?.category === 'groente'),
    sauces: sorted(sauces),
    spices: ids.filter((id) => SPICES.has(id)),
    technique: recipe.method,
    cuisine: recipe.cuisine ?? null,
    flavors: sorted(recipe.flavors ?? []),
    coreIngredients: ids.filter((id) => !BASIC.has(id) && !SPICES.has(id)),
  };
  cache.set(recipe, result);
  return result;
}

export function canonicalRecipeKey(recipe: Recipe): string {
  const cached = keyCache.get(recipe);
  if (cached) return cached;
  const profile = culinaryProfile(recipe);
  // This key is used by a permanent unique database index. Keep the canonical structure itself:
  // a shortened non-cryptographic hash could irrevocably merge unrelated recipes on collision.
  const result = `culinary-v1:${JSON.stringify({ ingredients: profile.coreIngredients, spices: profile.spices, sauce: profile.sauces, method: profile.technique })}`;
  keyCache.set(recipe, result);
  return result;
}

export interface RecipeIdentityComparison { duplicate: boolean; similarity: number; reasons: string[] }

export function compareRecipeIdentity(a: Recipe, b: Recipe): RecipeIdentityComparison {
  const cached = comparisonCache.get(a)?.get(b);
  if (cached) return cached;
  if (a.id === b.id || canonicalRecipeKey(a) === canonicalRecipeKey(b)) return { duplicate: true, similarity: 1, reasons: ['Dezelfde ingrediënten en bereiding; titel, bron en portie maken geen nieuw gerecht.'] };
  const left = culinaryProfile(a); const right = culinaryProfile(b);
  const ingredients = jaccard(left.coreIngredients, right.coreIngredients);
  const sauce = jaccard(left.sauces, right.sauces);
  const spice = jaccard(left.spices, right.spices);
  const sameProtein = left.protein === right.protein;
  const sameCarb = left.carb === right.carb;
  const sameTechnique = left.technique === right.technique;
  const similarity = ingredients * 0.3 + Number(sameProtein) * 0.15 + Number(sameCarb) * 0.1
    + jaccard(left.vegetables, right.vegetables) * 0.1 + sauce * 0.15 + spice * 0.1 + Number(sameTechnique) * 0.1;
  const duplicate = ingredients >= 0.6 && sameProtein && sameCarb && sauce >= 0.65 && spice >= 0.5 && (similarity >= 0.88 || ingredients >= 0.94 && sameTechnique);
  const reasons: string[] = [];
  if (ingredients >= 0.8) reasons.push('Vrijwel dezelfde hoofdingrediënten.');
  if (sauce >= 0.8 && left.sauces.length) reasons.push('Dezelfde saus.');
  if (sameTechnique) reasons.push('Dezelfde bereiding.');
  if (sameProtein && !duplicate) reasons.push('Een terugkerende eiwitbron met een andere culinaire uitwerking.');
  const result = { duplicate, similarity: Math.round(similarity * 1000) / 1000, reasons };
  if (!comparisonCache.has(a)) comparisonCache.set(a, new WeakMap());
  if (!comparisonCache.has(b)) comparisonCache.set(b, new WeakMap());
  comparisonCache.get(a)!.set(b, result);
  comparisonCache.get(b)!.set(a, result);
  return result;
}

export function canonicalDuplicate(recipe: Recipe, recipes: Recipe[]): Recipe | null {
  return recipes.find((other) => compareRecipeIdentity(recipe, other).duplicate) ?? null;
}

const COUNTED: MealHistoryEntry['outcome'][] = ['planned', 'eaten', 'frozen'];

function historyWindow(history: MealHistoryEntry[], asOf: string) {
  const from = addDays(asOf, -29);
  const relevant = history.filter((entry) => COUNTED.includes(entry.outcome) && (entry.eatenOn ?? entry.plannedFor) >= from && (entry.eatenOn ?? entry.plannedFor) <= asOf);
  return [...new Map(relevant.map((entry) => [entry.mealId, entry])).values()];
}

function historicalProfile(entry: MealHistoryEntry, recipes: Map<string, Recipe>, lookup?: IngredientLookup): CulinaryProfile {
  const recipe = recipes.get(entry.recipeId);
  if (recipe) return culinaryProfile(recipe, lookup);
  // Older history still carries real cuisine/method/ingredient evidence if its recipe was removed.
  return { protein: entry.mainIngredients[0] ? canonicalIngredient(entry.mainIngredients[0]) : null, carb: null,
    vegetables: sorted(entry.mainIngredients.filter((id) => VEGETABLES.has(id) || lookup?.(id)?.category === 'groente' && lookup(id)?.isFruitOrVegetable)),
    sauces: sorted(entry.mainIngredients.filter((id) => SAUCES.has(id))), spices: sorted(entry.mainIngredients.filter((id) => SPICES.has(id))),
    technique: entry.method, cuisine: entry.cuisine, flavors: sorted(entry.flavors), coreIngredients: sorted(entry.mainIngredients.map(canonicalIngredient)) };
}

export interface RepertoireReport {
  days: 30; meals: number; cuisines: number; methods: number; flavors: number; mainIngredients: number; vegetables: number; sauces: number; repeatedDishes: number;
  common: Array<{ dimension: 'dish' | 'ingredient' | 'vegetable' | 'sauce' | 'method' | 'cuisine' | 'flavor'; label: string; count: number }>;
}

export function analyzeRepertoire30Days(history: MealHistoryEntry[], recipes: Map<string, Recipe>, asOf: string, lookup?: IngredientLookup): RepertoireReport {
  const recent = historyWindow(history, asOf);
  const counts = new Map<string, { dimension: RepertoireReport['common'][number]['dimension']; label: string; count: number }>();
  const seen = { cuisines: new Set<string>(), methods: new Set<string>(), flavors: new Set<string>(), mainIngredients: new Set<string>(), vegetables: new Set<string>(), sauces: new Set<string>() };
  const dishCounts = new Map<string, number>();
  const count = (dimension: RepertoireReport['common'][number]['dimension'], label: string) => {
    const key = `${dimension}:${label}`; const old = counts.get(key);
    counts.set(key, { dimension, label, count: (old?.count ?? 0) + 1 });
  };
  for (const entry of recent) {
    const profile = historicalProfile(entry, recipes, lookup);
    const recipe = recipes.get(entry.recipeId);
    const dish = recipe ? canonicalRecipeKey(recipe) : entry.recipeId;
    dishCounts.set(dish, (dishCounts.get(dish) ?? 0) + 1); count('dish', entry.name);
    if (profile.cuisine) { seen.cuisines.add(profile.cuisine); count('cuisine', profile.cuisine); }
    seen.methods.add(profile.technique); count('method', profile.technique);
    for (const id of sorted(entry.mainIngredients.map(canonicalIngredient))) { seen.mainIngredients.add(id); count('ingredient', id); }
    for (const id of profile.vegetables) { seen.vegetables.add(id); count('vegetable', id); }
    for (const id of profile.sauces) { seen.sauces.add(id); count('sauce', id); }
    for (const id of profile.flavors) { seen.flavors.add(id); count('flavor', id); }
  }
  return { days: 30, meals: recent.length, cuisines: seen.cuisines.size, methods: seen.methods.size, flavors: seen.flavors.size,
    mainIngredients: seen.mainIngredients.size, vegetables: seen.vegetables.size, sauces: seen.sauces.size,
    repeatedDishes: [...dishCounts.values()].reduce((sum, total) => sum + Math.max(0, total - 1), 0),
    common: [...counts.values()].sort((a, b) => b.count - a.count || a.dimension.localeCompare(b.dimension) || a.label.localeCompare(b.label)) };
}

export interface CulinaryScoringInput { history: MealHistoryEntry[]; recipes: Map<string, Recipe>; chosen: Recipe[]; date: string; lookup?: IngredientLookup }
export interface CulinaryCreativityScore { score: number; standout: boolean; reasons: string[]; repetitionPenalty: number }

export function culinaryCreativityScore(recipe: Recipe, input: CulinaryScoringInput): CulinaryCreativityScore {
  const profile = culinaryProfile(recipe, input.lookup);
  const recent = historyWindow(input.history, input.date);
  const previous = recent.map((entry) => historicalProfile(entry, input.recipes, input.lookup));
  const reasons: string[] = [];
  let score = 35; let repetitionPenalty = 0;
  const knownDish = recent.some((entry) => { const other = input.recipes.get(entry.recipeId); return other ? compareRecipeIdentity(recipe, other).duplicate : entry.recipeId === recipe.id; });
  if (knownDish) repetitionPenalty += 30;
  const newCuisine = Boolean(profile.cuisine && profile.cuisine !== 'internationaal' && !previous.some((entry) => entry.cuisine === profile.cuisine));
  const newSauce = Boolean(profile.sauces.length && !previous.some((entry) => jaccard(profile.sauces, entry.sauces) >= 0.7));
  const newFlavors = profile.flavors.length >= 2 && !previous.some((entry) => jaccard(profile.flavors, entry.flavors) >= 0.7);
  const newVegetables = profile.vegetables.filter((id) => !previous.some((entry) => entry.vegetables.includes(id)));
  const routineProduce = new Set(['broccoli', 'bimi', 'paprika', 'spinazie', 'tomaat', 'ui', 'komkommer', 'sla', 'wortel', 'passata', 'tomatenblokjes']);
  const uncommonProduce = newVegetables.filter((id) => !routineProduce.has(id));
  const newProtein = Boolean(profile.protein && !previous.some((entry) => entry.protein === profile.protein));
  const newTechnique = !previous.some((entry) => entry.technique === profile.technique);
  if (newCuisine) { score += 12; reasons.push(`Andere keuken: ${profile.cuisine}.`); }
  if (newSauce) { score += 18; reasons.push('Een sauscombinatie die de afgelopen 30 dagen niet op het menu stond.'); }
  if (newFlavors) { score += 12; reasons.push('Een ander smaakprofiel.'); }
  if (newVegetables.length) { score += Math.min(8, newVegetables.length * 4); reasons.push(`Andere groente: ${newVegetables.join(', ')}.`); }
  if (newProtein) { score += 5; reasons.push(`Andere eiwitbasis: ${profile.protein}.`); }
  if (uncommonProduce.length) { score += 5; reasons.push('Groente buiten je gebruikelijke combinaties.'); }
  if (newTechnique) { score += 5; reasons.push(`Andere bereiding: ${profile.technique}.`); }
  const culinaryDetail = profile.spices.length >= 2 || profile.sauces.length >= 2 || profile.flavors.length >= 3
    || uncommonProduce.length > 0 && (newProtein || newTechnique);
  if (culinaryDetail) score += 7;
  if (recipe.source === 'web' && recipe.sourceUrl) score += 3;
  const selectedProfiles = input.chosen.map((other) => culinaryProfile(other, input.lookup));
  for (let index = 0; index < input.chosen.length; index += 1) {
    const other = input.chosen[index]; const selected = selectedProfiles[index];
    if (compareRecipeIdentity(recipe, other).duplicate) repetitionPenalty += 30;
    else {
      if (profile.protein && selected.protein === profile.protein) repetitionPenalty += 3;
      if (profile.sauces.length && jaccard(profile.sauces, selected.sauces) >= 0.7) repetitionPenalty += 7;
      if (profile.vegetables.length && jaccard(profile.vegetables, selected.vegetables) >= 0.6) repetitionPenalty += 4;
      if (profile.technique === selected.technique) repetitionPenalty += 1;
    }
  }
  // A complex recipe alone is not a discovery. It needs a meaningful sauce/flavour/technique difference.
  const finalScore = Math.max(0, Math.min(100, Math.round(score - repetitionPenalty)));
  const standout = !knownDish && culinaryDetail && (newSauce || newFlavors || uncommonProduce.length > 0 && (newProtein || newTechnique)) && finalScore >= 65;
  if (!reasons.length) reasons.push('Vertrouwde bereiding; geen nieuwe culinaire dimensie aangetroffen.');
  return { score: finalScore, standout, reasons, repetitionPenalty };
}
