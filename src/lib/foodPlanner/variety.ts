import type { MealHistoryEntry } from '../../types/foodPlanner';
import type { Recipe } from '../../types/project73';
import { addDays } from '../project73/weightTrend';
import { daysBetween } from './schedule';

/**
 * Variety engine. Scores how repetitive a recipe would be given the meal history and the meals
 * already chosen for the cycle. Higher = more repetitive (a penalty). Deterministic.
 */

/** Dishes count as near-identical when protein, carb base and cuisine match. */
export function dishSignature(recipe: Pick<Recipe, 'id' | 'mainProtein' | 'carbBase' | 'cuisine'>) {
  return `${recipe.mainProtein ?? '-'}|${recipe.carbBase ?? '-'}|${recipe.cuisine ?? '-'}`;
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
    return other ? dishSignature(other) === signature : false;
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
