import type { MealHistoryEntry } from '../../types/foodPlanner';
import type { MealPlan, Recipe } from '../../types/project73';
import { addDays } from '../project73/weightTrend';
import { daysBetween } from './schedule';

/**
 * Variety engine. Scores how repetitive a recipe would be given the meal history and the meals
 * already chosen for the cycle. Higher = more repetitive (a penalty). Deterministic.
 */

/** A repeat is a whole preparation, not merely chicken or salmon appearing again. */
export function dishSignature(recipe: Pick<Recipe, 'id' | 'mainProtein' | 'carbBase' | 'cuisine'>) {
  return `${proteinFamily(recipe.mainProtein)}|${carbFamily(recipe.carbBase)}|${recipe.cuisine ?? '-'}`;
}

const proteinFamily = (id?: string) => id === 'kippendij' ? 'kipfilet' : id ?? '-';
const carbFamily = (id?: string | null) => ['krieltjes', 'aardappelen'].includes(id ?? '') ? 'aardappel' : ['rijst', 'zilvervliesrijst'].includes(id ?? '') ? 'rijst' : id ?? '-';
const overlap = (a: string[], b: string[]) => {
  const left = new Set(a); const right = new Set(b);
  const union = new Set([...left, ...right]);
  return union.size ? [...left].filter((value) => right.has(value)).length / union.size : 0;
};

export function nearIdenticalDishes(a: Recipe, b: Recipe) {
  if (a.id === b.id) return true;
  const familyA = a.tags.find((tag) => tag.startsWith('family:'));
  if (familyA && b.tags.includes(familyA)) return true;
  const meaningful = (recipe: Recipe) => recipe.ingredients.filter((item) => !item.optional && item.amount >= 10 && !['olijfolie', 'knoflook', 'ui', 'citroen', 'limoen'].includes(item.ingredientId)).map((item) => item.ingredientId);
  // Renaming a chicken/rice/bimi bowl or changing its portions is not a discovery.
  if (overlap(meaningful(a), meaningful(b)) >= 0.8) return true;
  if (dishSignature(a) !== dishSignature(b) || !a.mainProtein || !a.carbBase) return false;
  const flavorsA = a.flavors ?? []; const flavorsB = b.flavors ?? [];
  return a.method === b.method && overlap(meaningful(a), meaningful(b)) >= 0.6 && overlap(flavorsA, flavorsB) >= 0.5;
}

/** Explicitly choosing a recipe again is an intentional exception, never an inferred dislike. */
export function cooldownConflict(recipe: Recipe, input: Pick<VarietyInput, 'history' | 'date' | 'cooldownDays' | 'recipes'>): MealHistoryEntry | null {
  const requestedAgain = input.history.some((entry) => entry.recipeId === recipe.id && entry.chosenAgain);
  if (requestedAgain) return null;
  return input.history.find((entry) => {
    if (!COUNTED.includes(entry.outcome)) return false;
    const gap = Math.abs(daysBetween(entry.eatenOn ?? entry.plannedFor, input.date));
    if (gap >= input.cooldownDays) return false;
    const previous = input.recipes.get(entry.recipeId);
    return previous ? nearIdenticalDishes(recipe, previous) : recipe.id === entry.recipeId;
  }) ?? null;
}

/** Protein + carb combination, regardless of cuisine ("kip met rijst"). */
export function comboSignature(recipe: Pick<Recipe, 'mainProtein' | 'carbBase'>) {
  return `${recipe.mainProtein ?? '-'}|${recipe.carbBase ?? '-'}`;
}

const COUNTED: MealHistoryEntry['outcome'][] = ['planned', 'eaten', 'frozen'];

export interface VarietyInput {
  history: MealHistoryEntry[];
  /** First date of the meals being planned. */
  date: string;
  cooldownDays: number;
  recipes: Map<string, Recipe>;
  /** Recipes already chosen in this cycle (any slot). */
  chosen: Recipe[];
}

function relevantHistory(input: Pick<VarietyInput, 'history' | 'date'>, days: number) {
  const from = addDays(input.date, -days);
  return input.history.filter((entry) => COUNTED.includes(entry.outcome) && (entry.eatenOn ?? entry.plannedFor) >= from && (entry.eatenOn ?? entry.plannedFor) < input.date);
}

export interface VarietyBreakdown {
  total: number;
  sameDishDaysAgo: number | null;
  reasons: string[];
}

export function varietyPenalty(recipe: Recipe, input: VarietyInput): VarietyBreakdown {
  const reasons: string[] = [];
  let total = 0;
  const window = Math.max(input.cooldownDays * 2, 14);
  const recent = relevantHistory(input, window);
  // 1. The same recipe: strong penalty inside the cool-down, fading to zero at twice the cool-down.
  const sameDish = recent.filter((entry) => entry.recipeId === recipe.id).map((entry) => daysBetween(entry.eatenOn ?? entry.plannedFor, input.date));
  const sameDishDaysAgo = sameDish.length ? Math.min(...sameDish) : null;
  if (sameDishDaysAgo != null) {
    const penalty = sameDishDaysAgo < input.cooldownDays ? 3 + (input.cooldownDays - sameDishDaysAgo) * 0.1 : Math.max(0, 1 - (sameDishDaysAgo - input.cooldownDays) / input.cooldownDays);
    total += penalty;
    reasons.push(`${sameDishDaysAgo} dagen geleden gepland`);
  }
  // 2. Near-identical dishes (same protein, carb and cuisine) inside the cool-down.
  const signature = dishSignature(recipe);
  const nearIdentical = recent.filter((entry) => entry.recipeId !== recipe.id && daysBetween(entry.eatenOn ?? entry.plannedFor, input.date) < input.cooldownDays && (() => {
    const other = input.recipes.get(entry.recipeId);
    return other ? dishSignature(other) === signature && nearIdenticalDishes(recipe, other) : false;
  })());
  if (nearIdentical.length) { total += 1.2; reasons.push('lijkt op een recent gerecht'); }
  // 3. The same protein + carb combination within the last week.
  const combo = comboSignature(recipe);
  const comboRecent = relevantHistory(input, 7).filter((entry) => {
    const other = input.recipes.get(entry.recipeId);
    return other && other.mainProtein && other.carbBase && comboSignature(other) === combo;
  }).length;
  if (comboRecent && recipe.mainProtein && recipe.carbBase) { total += 0.5 * Math.min(comboRecent, 2); reasons.push('zelfde combinatie als deze week'); }
  // 4. Ingredient, cuisine, method and flavour repetition in the last 3 days and inside this cycle.
  const lastDays = relevantHistory(input, 3);
  if (recipe.mainProtein && lastDays.some((entry) => entry.mainIngredients[0] === recipe.mainProtein)) total += 0.3;
  if (recipe.cuisine && lastDays.filter((entry) => entry.cuisine === recipe.cuisine).length >= 2) total += 0.3;
  for (const other of input.chosen) {
    if (other.id === recipe.id) total += 2.5;
    if (recipe.mainProtein && other.mainProtein === recipe.mainProtein) total += 0.55;
    if (recipe.cuisine && other.cuisine === recipe.cuisine && recipe.cuisine !== 'internationaal') total += 0.45;
    if (recipe.carbBase && other.carbBase === recipe.carbBase) total += 0.3;
    if (other.method === recipe.method) total += 0.12;
    const sharedFlavors = (recipe.flavors ?? []).filter((flavor) => other.flavors?.includes(flavor)).length;
    total += sharedFlavors * 0.08;
  }
  return { total, sameDishDaysAgo, reasons };
}

/** A recipe is new when it has never been planned or eaten before. */
export function isNewRecipe(recipeId: string, history: MealHistoryEntry[], before?: string) {
  return !history.some((entry) => entry.recipeId === recipeId && (!before || entry.plannedFor < before) && entry.outcome !== 'replaced');
}

/**
 * Share of new dishes among main meals (lunch and dinner) of the last `cycles` cycles.
 * Used to steer towards ~50 % familiar / ~50 % new over several cycles, not per cycle.
 */
export function recentNoveltyShare(history: MealHistoryEntry[], lastCycleStarts: string[]) {
  const relevant = history.filter((entry) => entry.cycleStart && lastCycleStarts.includes(entry.cycleStart) && (entry.slot === 'dinner' || entry.slot === 'lunch') && entry.outcome !== 'replaced');
  if (!relevant.length) return null;
  return relevant.filter((entry) => entry.wasNew).length / relevant.length;
}

/** Bonus applied to new recipes so the long-run share moves towards the target. */
export function noveltyBonus(target: number, recentShare: number | null) {
  const share = recentShare ?? target;
  return Math.max(-0.4, Math.min(1.2, 0.35 + (target - share) * 2.2));
}

export interface CycleVarietyMetrics {
  uniqueDishes: number;
  mainMealCount: number;
  withinCycleDistinctShare: number;
  historicalDiscoveryShare: number;
  intentionalMealprepCount: number;
  differentBreakfasts: number;
  differentDinners: number;
  cuisines: number;
  methods: number;
  nearDuplicatePairs: number;
}

/** Two separate metrics prevent three identical omelettes being labelled "100% varied". */
export function cycleVarietyMetrics(plan: MealPlan, recipes: Map<string, Recipe>, history: MealHistoryEntry[], before = plan.startDate): CycleVarietyMetrics {
  const mains = plan.meals.filter((meal) => meal.slot !== 'snack' && meal.status !== 'skipped' && meal.status !== 'replaced');
  const intentional = mains.filter((meal) => meal.leftoverOfMealId || meal.fromFreezerId);
  const fresh = mains.filter((meal) => !meal.leftoverOfMealId && !meal.fromFreezerId);
  const selected = fresh.flatMap((meal) => recipes.get(meal.recipeId) ?? []);
  let nearDuplicatePairs = 0;
  for (let a = 0; a < selected.length; a += 1) for (let b = a + 1; b < selected.length; b += 1) if (nearIdenticalDishes(selected[a], selected[b])) nearDuplicatePairs += 1;
  const unique = new Set(fresh.map((meal) => meal.recipeId)).size;
  return {
    uniqueDishes: unique, mainMealCount: mains.length,
    withinCycleDistinctShare: fresh.length ? Math.max(0, (unique - nearDuplicatePairs * 0.5) / fresh.length) : 0,
    historicalDiscoveryShare: fresh.length ? fresh.filter((meal) => isNewRecipe(meal.recipeId, history, before)).length / fresh.length : 0,
    intentionalMealprepCount: intentional.length,
    differentBreakfasts: new Set(mains.filter((meal) => meal.slot === 'breakfast').map((meal) => meal.recipeId)).size,
    differentDinners: new Set(mains.filter((meal) => meal.slot === 'dinner').map((meal) => meal.recipeId)).size,
    cuisines: new Set(selected.flatMap((recipe) => recipe.cuisine ?? [])).size,
    methods: new Set(selected.map((recipe) => recipe.method)).size,
    nearDuplicatePairs,
  };
}
