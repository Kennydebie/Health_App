import type { FoodPlannerState, MealHistoryEntry, MealOutcome } from '../../types/foodPlanner';
import type { MealPlan, PlannedMeal, Recipe } from '../../types/project73';
import { mealNutrition, type IngredientLookup, type NutritionOverrides } from '../project73/recipeMath';
import { isNewRecipe } from './variety';

/**
 * Meal History: one persistent entry per planned meal, kept after plans are archived.
 * Outcomes follow the meal status (eaten, skipped, replaced) and freezer actions.
 */

function outcomeFor(meal: PlannedMeal): MealOutcome {
  if (meal.status === 'eaten') return 'eaten';
  if (meal.status === 'skipped') return 'skipped';
  if (meal.status === 'replaced') return 'replaced';
  return 'planned';
}

export function historyEntryFor(meal: PlannedMeal, recipe: Recipe, cycleStart: string | null, history: MealHistoryEntry[], lookup: IngredientLookup, overrides: NutritionOverrides, now: string): MealHistoryEntry {
  const servings = meal.servings * (meal.status === 'eaten' ? meal.eatenFactor ?? 1 : 1);
  const nutrition = mealNutrition(recipe, servings, lookup, overrides).totals;
  const mainIngredients = [recipe.mainProtein, recipe.carbBase, ...recipe.ingredients.map((item) => item.ingredientId)]
    .filter((id): id is string => Boolean(id) && !lookup(id!)?.staple)
    .filter((id, index, list) => list.indexOf(id) === index)
    .slice(0, 5);
  return {
    id: `hist_${meal.id}`,
    mealId: meal.id,
    cycleStart,
    recipeId: recipe.id,
    name: recipe.name,
    slot: meal.slot,
    plannedFor: meal.date,
    eatenOn: meal.status === 'eaten' ? (meal.eatenAt?.slice(0, 10) ?? meal.date) : undefined,
    mainIngredients,
    cuisine: recipe.cuisine ?? null,
    method: recipe.method,
    flavors: recipe.flavors ?? [],
    servings,
    nutrition: { kcal: Math.round(nutrition.kcal), protein: Math.round(nutrition.protein) },
    totalMinutes: recipe.totalMinutes,
    source: { kind: recipe.source, url: recipe.sourceUrl, name: recipe.sourceName },
    wasNew: isNewRecipe(recipe.id, history, meal.date),
    outcome: outcomeFor(meal),
    updatedAt: now,
  };
}

/**
 * Brings the history in line with the meal plans: adds entries for new meals of cycle plans and
 * updates outcomes. Leftover meals are not separate dishes and are skipped.
 */
export function syncHistory(state: FoodPlannerState, mealPlans: MealPlan[], recipes: Map<string, Recipe>, lookup: IngredientLookup, overrides: NutritionOverrides, now: string): FoodPlannerState {
  const cycleByPlan = new Map(state.cycles.map((cycle) => [cycle.mealPlanId, cycle.id]));
  const byMeal = new Map(state.history.map((entry) => [entry.mealId, entry]));
  let history = state.history;
  let changed = false;
  for (const plan of mealPlans) {
    const cycleStart = cycleByPlan.get(plan.id);
    if (!cycleStart) continue;
    for (const meal of plan.meals) {
      if (meal.leftoverOfMealId || meal.slot === 'snack') continue;
      const recipe = recipes.get(meal.recipeId);
      if (!recipe) continue;
      const existing = byMeal.get(meal.id);
      if (!existing) {
        const entry = historyEntryFor(meal, recipe, cycleStart, history, lookup, overrides, now);
        history = [...history, entry];
        byMeal.set(meal.id, entry);
        changed = true;
        continue;
      }
      const outcome = existing.outcome === 'frozen' || existing.outcome === 'discarded' ? existing.outcome : outcomeFor(meal);
      const eatenOn = meal.status === 'eaten' ? (meal.eatenAt?.slice(0, 10) ?? meal.date) : existing.eatenOn;
      if (existing.recipeId !== meal.recipeId) {
        // The meal was replaced in place: close the old entry and start a new one.
        const closed = { ...existing, outcome: 'replaced' as const, replacedBy: meal.recipeId, updatedAt: now, id: `${existing.id}_r${history.length}`, mealId: `${existing.mealId}#replaced${history.length}` };
        const entry = historyEntryFor(meal, recipe, cycleStart, history, lookup, overrides, now);
        history = [...history.filter((item) => item.id !== existing.id), closed, entry];
        byMeal.set(meal.id, entry);
        changed = true;
      } else {
        const servings = meal.servings * (meal.status === 'eaten' ? meal.eatenFactor ?? 1 : 1);
        if (existing.outcome === outcome && existing.eatenOn === eatenOn && existing.plannedFor === meal.date && existing.servings === servings) continue;
        const nutrition = mealNutrition(recipe, servings, lookup, overrides).totals;
        history = history.map((item) => item.id === existing.id ? { ...item, outcome, eatenOn, plannedFor: meal.date, servings, nutrition: { kcal: Math.round(nutrition.kcal), protein: Math.round(nutrition.protein) }, updatedAt: now } : item);
        changed = true;
      }
    }
  }
  return changed ? { ...state, history } : state;
}

export function setHistoryRating(state: FoodPlannerState, recipeId: string, rating: MealHistoryEntry['rating'], now: string): FoodPlannerState {
  const last = [...state.history].reverse().find((entry) => entry.recipeId === recipeId);
  if (!last) return state;
  return { ...state, history: state.history.map((entry) => entry.id === last.id ? { ...entry, rating, updatedAt: now } : entry) };
}

/** Favourite dishes: explicitly liked or chosen again, most recent first. */
export function favoriteDishes(state: FoodPlannerState, favoriteRecipeIds: string[]) {
  const scores = state.taste.recipeScores;
  const ids = new Set([...favoriteRecipeIds, ...Object.entries(scores).filter(([, score]) => score >= 0.3).map(([id]) => id)]);
  return [...ids].filter((id) => !state.taste.blockedRecipeIds.includes(id));
}
