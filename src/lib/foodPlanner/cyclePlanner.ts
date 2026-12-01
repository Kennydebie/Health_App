import type { FoodPlannerSettings, FreezerPortion, MealHistoryEntry, TasteProfile } from '../../types/foodPlanner';
import type { Allergen, DietTag, MealPlan, MealSlot, PlannedMeal, Recipe } from '../../types/project73';
import { balanceDay, dayTotals, eligibleRecipes, mealId, seededRandom, SLOT_ORDER, type PlannerContext, type ScoreState } from '../project73/mealPlanner';
import { mealNutrition, type IngredientLookup, type NutritionOverrides } from '../project73/recipeMath';
import { addDays } from '../project73/weightTrend';
import { isBlocked, preferenceScore } from './preferences';
import { daysBetween } from './schedule';
import { isNewRecipe, noveltyBonus, recentNoveltyShare, varietyPenalty } from './variety';

/**
 * Meal Planning Engine for a three-day cycle (one person). Deterministic given its seed:
 * creativity comes from a varied recipe library (and recipes found online when configured);
 * all numbers (portions, nutrition) are calculated, never generated.
 */

export interface CyclePlannerInput {
  /** First date of the meal window (the day groceries can be used). */
  startDate: string;
  days: number;
  seed: number;
  recipes: Recipe[];
  lookup: IngredientLookup;
  overrides?: NutritionOverrides;
  targets: { kcal: number; protein: number };
  settings: FoodPlannerSettings;
  taste: TasteProfile;
  history: MealHistoryEntry[];
  /** Earlier cycle start dates, newest last; used for the long-run novelty share. */
  recentCycleStarts: string[];
  freezer: FreezerPortion[];
  pantryIngredientIds: string[];
  preferences: { allergens: Allergen[]; dietaryRestrictions: DietTag[]; dislikedIngredientIds: string[]; snacksPerDay: 0 | 1 | 2 };
  /** Recipe ids with fridge leftovers (from feedback), eaten on the first day if still safe. */
  fridgeLeftovers?: string[];
  /** Cycle id to tag plan ids with. */
  cycleStart: string;
}

export interface CyclePlanResult {
  plan: MealPlan;
  freezerUsed: Array<{ portionId: string; mealId: string }>;
  noveltyShare: number;
  notes: string[];
  dayChecks: Array<{ date: string; kcal: number; protein: number; kcalOk: boolean; proteinOk: boolean }>;
}



function isQuick(recipe: Recipe, settings: FoodPlannerSettings) {
  return recipe.totalMinutes <= settings.quickDinnerMaxMinutes && recipe.complexity !== 'adventurous';
}

function perishableIds(recipe: Recipe, lookup: IngredientLookup) {
  return recipe.ingredients.map((item) => lookup(item.ingredientId)).filter((ingredient) => ingredient && !ingredient.staple && ingredient.shelfLifeDays <= 7).map((ingredient) => ingredient!.id);
}

interface Scorer {
  score(recipe: Recipe, slot: MealSlot, chosen: Recipe[], date: string): number;
}

function createScorer(input: CyclePlannerInput, recipeMap: Map<string, Recipe>): Scorer {
  const random = seededRandom(input.seed);
  const jitter = new Map<string, number>();
  const share = recentNoveltyShare(input.history, input.recentCycleStarts.slice(-4));
  const newBonus = noveltyBonus(input.settings.noveltyTarget, share);
  return {
    score(recipe, slot, chosen, date) {
      if (!jitter.has(recipe.id)) jitter.set(recipe.id, random());
      const variety = varietyPenalty(recipe, { history: input.history, date, cooldownDays: input.settings.cooldownDays, recipes: recipeMap, chosen });
      const weight = slot === 'dinner' ? 1 : slot === 'lunch' ? 0.8 : 0.45;
      const nutrition = mealNutrition(recipe, 1, input.lookup, input.overrides).totals;
      const proteinDensity = nutrition.kcal > 0 ? (nutrition.protein / nutrition.kcal) * 100 : 0;
      const fresh = isNewRecipe(recipe.id, input.history, date);
      // Waste and budget: reuse what is already bought for another meal this cycle (the rest of the
      // spinach, the other half of the feta); every extra product means another package to pay for.
      const inCycle = new Set(chosen.flatMap((other) => other.ingredients.map((item) => item.ingredientId)));
      const shared = perishableIds(recipe, input.lookup).filter((id) => inCycle.has(id)).length;
      const buyable = recipe.ingredients.filter((item) => !input.lookup(item.ingredientId)?.staple && !item.optional).map((item) => item.ingredientId);
      const sharedAny = buyable.filter((id) => inCycle.has(id)).length;
      const extraProducts = buyable.filter((id) => !inCycle.has(id) && !input.pantryIngredientIds.includes(id)).length;
      const pantryHits = recipe.ingredients.filter((item) => input.pantryIngredientIds.includes(item.ingredientId)).length;
      return preferenceScore(recipe, input.taste) * (slot === 'breakfast' ? 0.6 : 1)
        + (fresh ? newBonus * (slot === 'breakfast' ? 0.4 : 1) : 0)
        - variety.total * weight
        + Math.min(proteinDensity, 12) * 0.03
        + Math.min(shared, 2) * 0.12
        + (slot === 'dinner' ? 0 : Math.min(sharedAny, 3) * 0.1 - extraProducts * 0.05)
        + Math.min(pantryHits, 2) * 0.05
        + (jitter.get(recipe.id) ?? 0) * 0.45;
    },
  };
}

interface DinnerPick { recipes: Recipe[]; score: number }

/** Chooses the cycle's dinners: variety, ≥2 quick dinners, ≤1 adventurous, rice in moderation, optional treat. */
function chooseDinners(count: number, pool: Recipe[], scorer: Scorer, input: CyclePlannerInput, allowTreat: boolean, fixed: Recipe[]): DinnerPick {
  if (count <= 0) return { recipes: [], score: 0 };
  const standalone = pool
    .map((recipe) => ({ recipe, score: scorer.score(recipe, 'dinner', fixed, input.startDate) + (recipe.treat && allowTreat ? 0.4 : 0) }))
    .sort((a, b) => b.score - a.score);
  const top = standalone.slice(0, 16);
  const minQuick = Math.min(input.settings.minQuickDinnersPerCycle, count + fixed.length) - fixed.filter((recipe) => isQuick(recipe, input.settings)).length;
  const fixedRice = fixed.filter((recipe) => recipe.carbBase === 'rijst').length;
  let best: DinnerPick | null = null;
  let relaxedBest: DinnerPick | null = null;
  const evaluate = (combo: Array<{ recipe: Recipe; score: number }>) => {
    const recipes = combo.map((item) => item.recipe);
    let score = 0;
    const chosen: Recipe[] = [...fixed];
    for (const item of combo) {
      // Pairwise variety inside the cycle (the history part is already in the standalone score).
      const pair = varietyPenalty(item.recipe, { history: [], date: input.startDate, cooldownDays: input.settings.cooldownDays, recipes: new Map(), chosen });
      const inCombo = new Set(chosen.flatMap((other) => other.ingredients.map((entry) => entry.ingredientId)));
      const sharedProducts = item.recipe.ingredients.filter((entry) => inCombo.has(entry.ingredientId) && !input.lookup(entry.ingredientId)?.staple).length;
      score += item.score - pair.total + Math.min(sharedProducts, 2) * 0.08;
      chosen.push(item.recipe);
    }
    const quick = recipes.filter((recipe) => isQuick(recipe, input.settings)).length;
    const adventurous = recipes.filter((recipe) => recipe.complexity === 'adventurous').length + fixed.filter((recipe) => recipe.complexity === 'adventurous').length;
    const rice = recipes.filter((recipe) => recipe.carbBase === 'rijst').length + fixedRice;
    const treats = recipes.filter((recipe) => recipe.treat).length;
    const valid = quick >= minQuick && adventurous <= input.settings.maxAdventurousDinnersPerCycle && rice <= input.settings.maxRiceMealsPerCycle && treats <= (allowTreat ? 1 : 0);
    const pick = { recipes, score };
    if (valid && (!best || score > best.score)) best = pick;
    const relaxedScore = score - Math.max(0, minQuick - quick) * 2 - Math.max(0, rice - input.settings.maxRiceMealsPerCycle) * 1.5 - Math.max(0, treats - (allowTreat ? 1 : 0)) * 5;
    if (!relaxedBest || relaxedScore > relaxedBest.score) relaxedBest = { recipes, score: relaxedScore };
  };
  const indices = top.map((_, index) => index);
  const walk = (start: number, combo: Array<{ recipe: Recipe; score: number }>) => {
    if (combo.length === count) { evaluate(combo); return; }
    for (let index = start; index < indices.length; index += 1) walk(index + 1, [...combo, top[index]]);
  };
  walk(0, []);
  return best ?? relaxedBest ?? { recipes: top.slice(0, count).map((item) => item.recipe), score: 0 };
}

/** Orders dinners so the more elaborate dish lands on the day with the most room (weekend when present). */
function orderDinners(recipes: Recipe[], dates: string[]) {
  const weekendIndex = dates.findIndex((date) => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay()));
  const sorted = [...recipes].sort((a, b) => a.totalMinutes - b.totalMinutes);
  const elaborate = sorted.pop();
  if (!elaborate) return sorted;
  const slotIndex = weekendIndex >= 0 && weekendIndex < recipes.length ? weekendIndex : Math.min(1, recipes.length - 1);
  sorted.splice(slotIndex, 0, elaborate);
  return sorted;
}

function newMeal(date: string, slot: MealSlot, recipeId: string, extra: Partial<PlannedMeal> = {}): PlannedMeal {
  return { id: mealId(), date, slot, order: SLOT_ORDER[slot], recipeId, servings: 1, locked: false, status: 'planned', updatedAt: new Date().toISOString(), ...extra };
}

function plannerContext(input: CyclePlannerInput, recipes: Recipe[]): PlannerContext {
  return {
    recipes,
    lookup: input.lookup,
    preferences: { ...input.preferences, maxPrepMinutes: 60, allowLeftovers: true },
    targets: { kcal: Math.round(input.targets.kcal * input.taste.portionFactor), protein: input.targets.protein },
    overrides: input.overrides,
  };
}

/** Recipes that fit allergens, restrictions, dislikes and explicit "liever niet meer". */
export function cycleEligible(input: CyclePlannerInput, slot: MealSlot) {
  return eligibleRecipes({ recipes: input.recipes, lookup: input.lookup, preferences: { ...input.preferences, maxPrepMinutes: 60, allowLeftovers: true } }, slot).filter((recipe) => !isBlocked(recipe, input.taste));
}

function treatAllowed(input: CyclePlannerInput) {
  if (input.settings.treatMealsPerWeek <= 0) return false;
  const recentTreat = input.history.some((entry) => entry.outcome !== 'replaced' && entry.outcome !== 'skipped' && daysBetween(entry.eatenOn ?? entry.plannedFor, input.startDate) <= 6 && daysBetween(entry.eatenOn ?? entry.plannedFor, input.startDate) > 0
    && input.recipes.find((recipe) => recipe.id === entry.recipeId)?.treat);
  return !recentTreat;
}

export function planCycle(input: CyclePlannerInput): CyclePlanResult {
  const recipeMap = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
  const scorer = createScorer(input, recipeMap);
  const dates = Array.from({ length: input.days }, (_, index) => addDays(input.startDate, index));
  const notes: string[] = [];
  const freezerUsed: CyclePlanResult['freezerUsed'] = [];
  const meals: PlannedMeal[] = [];

  // 1. Freezer: plan at most one frozen portion (closest to its date) as a dinner.
  const plannableFreezer = input.freezer
    .filter((portion) => portion.status === 'frozen' && portion.portions > 0 && daysBetween(input.startDate, portion.useBy) >= 3 && daysBetween(portion.confirmedAt.slice(0, 10), input.startDate) <= 45 && recipeMap.has(portion.recipeId))
    .sort((a, b) => a.useBy.localeCompare(b.useBy))[0] ?? null;
  const freezerRecipe = plannableFreezer ? recipeMap.get(plannableFreezer.recipeId)! : null;

  // 2. Dinners.
  const dinnerPool = cycleEligible(input, 'dinner').filter((recipe) => recipe.id !== freezerRecipe?.id);
  const dinnerCount = input.days - (freezerRecipe ? 1 : 0);
  const fixed = freezerRecipe ? [freezerRecipe] : [];
  const picked = chooseDinners(dinnerCount, dinnerPool, scorer, input, treatAllowed(input), fixed);
  let dinners = orderDinners(picked.recipes, dates);
  if (freezerRecipe) {
    const index = Math.min(1, dinners.length);
    dinners = [...dinners.slice(0, index), freezerRecipe, ...dinners.slice(index)];
  }
  const chosen: Recipe[] = [...dinners];
  const dinnerMeals = dinners.map((recipe, index) => {
    const fromFreezer = freezerRecipe && recipe.id === freezerRecipe.id && plannableFreezer;
    const meal = newMeal(dates[index], 'dinner', recipe.id, fromFreezer ? { fromFreezerId: plannableFreezer.id, locked: true, replacementNote: 'Uit de vriezer: ontdooi de avond ervoor in de koelkast.' } : {});
    if (fromFreezer) freezerUsed.push({ portionId: plannableFreezer.id, mealId: meal.id });
    return meal;
  });

  // 3. Mealprep: batch dinners feed tomorrow's lunch; big freezable batches add a freezer portion.
  const leftoverLunchFor = new Map<string, PlannedMeal>();
  let frozenExtras = 0;
  dinnerMeals.forEach((meal, index) => {
    const recipe = recipeMap.get(meal.recipeId)!;
    if (meal.fromFreezerId) return;
    const yieldServings = recipe.yieldServings ?? (recipe.batchFriendly ? 2 : 1);
    if (yieldServings >= 2 && index + 1 < dates.length && leftoverLunchFor.size < 2) {
      leftoverLunchFor.set(dates[index + 1], newMeal(dates[index + 1], 'lunch', recipe.id, { leftoverOfMealId: meal.id, replacementNote: 'Restje van gisteravond (bewaar max. 2 dagen in de koelkast).' }));
    }
    if (yieldServings >= 3 && recipe.freezable && frozenExtras < 1) {
      dinnerMeals[index] = { ...meal, extraServings: 1, extraUse: 'freeze' };
      frozenExtras += 1;
    }
  });

  // 4. Lunches and breakfasts.
  const lunchPool = cycleEligible(input, 'lunch').filter((recipe) => !dinners.some((dinner) => dinner.id === recipe.id));
  const breakfastPool = cycleEligible(input, 'breakfast');
  const riceCount = () => chosen.filter((recipe) => recipe.carbBase === 'rijst').length;
  const pickBest = (pool: Recipe[], slot: MealSlot, date: string, exclude: Set<string>) => pool
    .filter((recipe) => !exclude.has(recipe.id) && (recipe.carbBase !== 'rijst' || riceCount() < input.settings.maxRiceMealsPerCycle))
    .map((recipe) => ({ recipe, score: scorer.score(recipe, slot, chosen, date) }))
    .sort((a, b) => b.score - a.score)[0]?.recipe ?? null;
  const usedLunches = new Set<string>();
  let breakfast: Recipe | null = null;
  const usedBreakfasts = new Set<string>();
  dates.forEach((date, index) => {
    // Breakfast: one simple breakfast for the whole cycle (one set of packages, easy routine);
    // it changes every cycle through the variety penalty.
    if (!breakfast || index % 3 === 0) {
      breakfast = pickBest(breakfastPool, 'breakfast', date, usedBreakfasts);
      if (breakfast) { usedBreakfasts.add(breakfast.id); chosen.push(breakfast); }
    }
    if (breakfast) meals.push(newMeal(date, 'breakfast', breakfast.id));
    const leftover = leftoverLunchFor.get(date);
    if (leftover) {
      meals.push(leftover);
    } else if (index === 0 && input.fridgeLeftovers?.length && recipeMap.has(input.fridgeLeftovers[0])) {
      meals.push(newMeal(date, 'lunch', input.fridgeLeftovers[0], { locked: true, replacementNote: 'Restje uit de koelkast: vandaag opeten.' }));
      notes.push('Je restje uit de koelkast staat op de eerste dag als lunch.');
    } else {
      const lunch = pickBest(lunchPool, 'lunch', date, usedLunches);
      if (lunch) {
        usedLunches.add(lunch.id);
        chosen.push(lunch);
        meals.push(newMeal(date, 'lunch', lunch.id));
      }
    }
    meals.push(dinnerMeals[index]);
  });

  // 5. Portions and snacks per day (calorie and protein targets for the whole day, not just dinner).
  // A small snack set per cycle (≤3 recipes), preferring snacks that use products already bought.
  const snackPool = cycleEligible(input, 'snack')
    .map((recipe) => ({ recipe, score: scorer.score(recipe, 'snack', chosen, input.startDate) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((item) => item.recipe.id);
  const context = { ...plannerContext(input, input.recipes), snackPool };
  const state: ScoreState = { usedRecipeCounts: new Map(), usedIngredients: new Set(), dayProteins: new Set(), dayIngredients: new Set(), random: seededRandom(input.seed + 11) };
  for (const recipe of chosen) state.usedRecipeCounts.set(recipe.id, (state.usedRecipeCounts.get(recipe.id) ?? 0) + 1);
  const balanced: PlannedMeal[] = [];
  for (const date of dates) {
    state.dayProteins = new Set();
    state.dayIngredients = new Set();
    let day = balanceDay(meals.filter((meal) => meal.date === date), date, context, state);
    const totals = dayTotals(day, recipeMap, input.lookup, input.overrides);
    if (Math.abs(totals.kcal - context.targets.kcal) > context.targets.kcal * 0.1 || totals.protein < context.targets.protein * 0.9) {
      // The small snack set could not close the gap: allow any fitting snack on this day.
      const wider = balanceDay(meals.filter((meal) => meal.date === date), date, { ...context, snackPool: undefined }, state);
      const widerTotals = dayTotals(wider, recipeMap, input.lookup, input.overrides);
      if (Math.abs(widerTotals.kcal - context.targets.kcal) < Math.abs(totals.kcal - context.targets.kcal)) day = wider;
    }
    balanced.push(...day);
  }

  // 6. Nutrition check per day.
  const dayChecks = dates.map((date) => {
    const totals = dayTotals(balanced.filter((meal) => meal.date === date), recipeMap, input.lookup, input.overrides);
    const kcalOk = Math.abs(totals.kcal - context.targets.kcal) <= context.targets.kcal * 0.1;
    const proteinOk = totals.protein >= context.targets.protein * 0.9;
    if (!kcalOk || !proteinOk) notes.push(`${date}: ${Math.round(totals.kcal)} kcal en ${Math.round(totals.protein)} g eiwit (doel ${context.targets.kcal} kcal, ${context.targets.protein} g).`);
    return { date, kcal: Math.round(totals.kcal), protein: Math.round(totals.protein), kcalOk, proteinOk };
  });

  const mainRecipes = balanced.filter((meal) => (meal.slot === 'dinner' || meal.slot === 'lunch') && !meal.leftoverOfMealId && !meal.fromFreezerId).map((meal) => meal.recipeId);
  const noveltyShare = mainRecipes.length ? mainRecipes.filter((id) => isNewRecipe(id, input.history, input.startDate)).length / mainRecipes.length : 0;
  const now = new Date().toISOString();
  return {
    plan: {
      id: `plan_${input.cycleStart.replace(/-/g, '')}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      startDate: input.startDate,
      days: input.days,
      createdAt: now,
      updatedAt: now,
      generator: 'deterministic',
      seed: input.seed,
      targets: { kcal: context.targets.kcal, protein: context.targets.protein },
      status: 'active',
      meals: balanced.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order),
    },
    freezerUsed,
    noveltyShare,
    notes,
    dayChecks,
  };
}

/**
 * "Vervang gerecht": replaces one meal with a fitting alternative without regenerating the plan.
 * Prefers dishes that reuse ingredients already needed for other meals (cheaper, less waste),
 * respects variety and preferences, and rebalances only that day's portions.
 */
export function replaceCycleMeal(plan: MealPlan, targetMealId: string, input: CyclePlannerInput, onlyRecipeId?: string): { plan: MealPlan; recipeId: string | null } {
  const target = plan.meals.find((meal) => meal.id === targetMealId);
  if (!target || target.status !== 'planned' || target.fromFreezerId) return { plan, recipeId: null };
  const recipeMap = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
  const scorer = createScorer({ ...input, seed: input.seed + 101 }, recipeMap);
  const others = plan.meals.filter((meal) => meal.id !== targetMealId && meal.leftoverOfMealId !== targetMealId).map((meal) => recipeMap.get(meal.recipeId)).filter((recipe): recipe is Recipe => Boolean(recipe));
  const otherIngredients = new Set(others.flatMap((recipe) => recipe.ingredients.map((item) => item.ingredientId)));
  const current = recipeMap.get(target.recipeId);
  const pool = cycleEligible(input, target.slot).filter((recipe) => recipe.id !== target.recipeId && !others.some((other) => other.id === recipe.id) && !recipe.treat
    && (target.slot !== 'dinner' || !current || isQuick(recipe, input.settings) || !isQuick(current, input.settings))
    && (!onlyRecipeId || recipe.id === onlyRecipeId));
  const best = pool
    .map((recipe) => {
      const overlap = recipe.ingredients.filter((item) => otherIngredients.has(item.ingredientId) && !input.lookup(item.ingredientId)?.staple).length;
      return { recipe, score: scorer.score(recipe, target.slot, others, target.date) + Math.min(overlap, 3) * 0.12 };
    })
    .sort((a, b) => b.score - a.score)[0]?.recipe;
  if (!best) return { plan, recipeId: null };
  const now = new Date().toISOString();
  const dayMeals = plan.meals.filter((meal) => meal.date === target.date).map((meal) => meal.id === targetMealId
    ? { ...meal, recipeId: best.id, servings: 1, extraServings: undefined, extraUse: undefined, leftoverOfMealId: undefined, status: 'planned' as const, updatedAt: now }
    : meal);
  // Leftover lunches of a replaced dinner stop being leftovers of it: they become that recipe's own lunch.
  const detached = plan.meals.map((meal) => meal.leftoverOfMealId === targetMealId ? { ...meal, leftoverOfMealId: undefined, replacementNote: undefined } : meal);
  const context = plannerContext(input, input.recipes);
  const state: ScoreState = { usedRecipeCounts: new Map(), usedIngredients: new Set(), dayProteins: new Set(), dayIngredients: new Set(), random: seededRandom(input.seed + 3) };
  const snacks = dayMeals.filter((meal) => meal.slot === 'snack');
  const balanced = balanceDay(
    [...dayMeals.filter((meal) => meal.slot !== 'snack'), ...snacks.map((meal) => ({ ...meal, locked: true }))],
    target.date,
    { ...context, preferences: { ...context.preferences, snacksPerDay: 0 } },
    state,
  ).map((meal) => meal.slot === 'snack' ? { ...meal, locked: snacks.find((snack) => snack.id === meal.id)?.locked ?? false } : meal);
  return {
    plan: { ...plan, updatedAt: now, meals: [...detached.filter((meal) => meal.date !== target.date), ...balanced].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order) },
    recipeId: best.id,
  };
}

/** Moves all planned meals when the delivery (and so the first usable day) changes. Eaten meals stay. */
export function shiftPlan(plan: MealPlan, newStart: string): MealPlan {
  const delta = daysBetween(plan.startDate, newStart);
  if (!delta || plan.meals.some((meal) => meal.status !== 'planned')) return plan;
  return { ...plan, startDate: newStart, updatedAt: new Date().toISOString(), meals: plan.meals.map((meal) => ({ ...meal, date: addDays(meal.date, delta) })) };
}

