import type { FoodPlannerSettings, FreezerPortion, MealHistoryEntry, TasteProfile } from '../../types/foodPlanner';
import type { Allergen, DietTag, MealPlan, MealSlot, PlannedMeal, Recipe } from '../../types/project73';
import { dayTotals, eligibleRecipes, mealId, seededRandom, SLOT_ORDER } from '../project73/mealPlanner';
import { mealNutrition, type IngredientLookup, type NutritionOverrides } from '../project73/recipeMath';
import { addDays } from '../project73/weightTrend';
import { isBlocked, preferenceScore } from './preferences';
import { daysBetween } from './schedule';
import { cooldownConflict, cycleVarietyMetrics, isNewRecipe, nearIdenticalDishes, noveltyBonus, recentNoveltyShare, varietyPenalty, type CycleVarietyMetrics } from './variety';
import { balanceNutritionDay, foodGroups, validatePlanNutrition, type NutritionValidationReport } from './nutritionValidation';
import { freezerPortionToPlan } from './freezer';
import { compareRecipeIdentity, culinaryCreativityScore, culinaryProfile } from './culinaryMemory';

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
  targets: { kcal: number; protein: number; fiber?: number };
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
  /** Explore groceries that can be shared across distinct dishes. */
  packageReuseWeight?: number;
}

export interface CyclePlanResult {
  plan: MealPlan;
  freezerUsed: Array<{ portionId: string; mealId: string }>;
  noveltyShare: number;
  notes: string[];
  dayChecks: Array<{ date: string; kcal: number; protein: number; kcalOk: boolean; proteinOk: boolean }>;
  candidateId: string;
  validation: NutritionValidationReport;
  variety: CycleVarietyMetrics;
  comparison?: PlanComparisonReport;
  /** One deliberately selected culinary discovery, separate from a raw "new recipe" percentage. */
  discovery?: { recipeId: string; name: string; reason: string; score: number };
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
      const groups = foodGroups(recipe, 1, input.lookup);
      const culinary = culinaryCreativityScore(recipe, { history: input.history, recipes: recipeMap, chosen, date, lookup: input.lookup });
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
      const reuse = input.packageReuseWeight ?? 0;
      return preferenceScore(recipe, input.taste) * (slot === 'breakfast' ? 0.6 : 1)
        + (fresh ? newBonus * (slot === 'breakfast' ? 0.4 : 1) : 0)
        - variety.total * weight
        + Math.min(proteinDensity, 12) * 0.03
        + Math.min(shared, 2) * 0.12
        + (slot === 'dinner' ? 0 : Math.min(sharedAny, 3) * 0.1 - extraProducts * 0.05)
        + Math.min(pantryHits, 2) * 0.05
        + reuse * (sharedAny * 0.25 - extraProducts * 0.55)
        + Math.min(groups.fruitGrams / 150, 1) * (slot === 'breakfast' || slot === 'snack' ? 0.5 : 0.1)
        + Math.min(groups.vegetablesGrams / 250, 1) * 0.35
        + Math.min(nutrition.fiber / 10, 1) * 0.35
        + (groups.legumesGrams >= 75 ? 0.2 : 0)
        + (slot === 'dinner' ? culinary.score / 100 * 0.65 : culinary.score / 100 * 0.15)
        + (jitter.get(recipe.id) ?? 0) * 0.45;
    },
  };
}

interface DinnerPick { recipes: Recipe[]; score: number }

/** Chooses the cycle's dinners: variety, ≥2 quick dinners, ≤1 adventurous, rice in moderation, optional treat. */
function chooseDinners(count: number, pool: Recipe[], scorer: Scorer, input: CyclePlannerInput, allowTreat: boolean, fixed: Recipe[]): DinnerPick {
  if (count <= 0) return { recipes: [], score: 0 };
  const standalone = pool.filter((recipe) => !recipe.treat || allowTreat)
    .map((recipe) => ({ recipe, score: scorer.score(recipe, 'dinner', fixed, input.startDate) + (recipe.treat && allowTreat ? 0.4 : 0), culinary: culinaryCreativityScore(recipe, { history: input.history, recipes: new Map(input.recipes.map((entry) => [entry.id, entry])), chosen: fixed, date: input.startDate, lookup: input.lookup }) }))
    .sort((a, b) => b.score - a.score);
  // Keep promising discoveries in the search beam even when familiar favourites score slightly higher.
  const top = [...new Map([...standalone.slice(0, 16), ...standalone.filter((item) => item.culinary.standout).slice(0, 3)].map((item) => [item.recipe.id, item])).values()];
  const standoutIds = new Set(standalone.filter((item) => item.culinary.standout).map((item) => item.recipe.id));
  const fixedStandout = fixed.some((recipe) => culinaryCreativityScore(recipe, { history: input.history, recipes: new Map(input.recipes.map((entry) => [entry.id, entry])), chosen: [], date: input.startDate, lookup: input.lookup }).standout);
  const minQuick = Math.min(input.settings.minQuickDinnersPerCycle, count + fixed.length) - fixed.filter((recipe) => isQuick(recipe, input.settings)).length;
  const fixedRice = fixed.filter((recipe) => recipe.carbBase === 'rijst').length;
  let best: DinnerPick | null = null;
  let bestWithoutStandout: DinnerPick | null = null;
  let relaxedBest: DinnerPick | null = null;
  const evaluate = (combo: Array<{ recipe: Recipe; score: number }>) => {
    const recipes = combo.map((item) => item.recipe);
    if (recipes.some((recipe, index) => [...fixed, ...recipes.slice(0, index)].some((other) => nearIdenticalDishes(recipe, other) || compareRecipeIdentity(recipe, other).duplicate))) return;
    let score = 0;
    const chosen: Recipe[] = [...fixed];
    for (const item of combo) {
      // Pairwise variety inside the cycle (the history part is already in the standalone score).
      const pair = varietyPenalty(item.recipe, { history: [], date: input.startDate, cooldownDays: input.settings.cooldownDays, recipes: new Map(), chosen });
      const inCombo = new Set(chosen.flatMap((other) => other.ingredients.map((entry) => entry.ingredientId)));
      const sharedProducts = item.recipe.ingredients.filter((entry) => inCombo.has(entry.ingredientId) && !input.lookup(entry.ingredientId)?.staple).length;
      score += item.score - pair.total + Math.min(sharedProducts, 4) * (0.08 + (input.packageReuseWeight ?? 0) * 0.45);
      chosen.push(item.recipe);
    }
    const quick = recipes.filter((recipe) => isQuick(recipe, input.settings)).length;
    const adventurous = recipes.filter((recipe) => recipe.complexity === 'adventurous').length + fixed.filter((recipe) => recipe.complexity === 'adventurous').length;
    const rice = recipes.filter((recipe) => recipe.carbBase === 'rijst').length + fixedRice;
    const treats = [...recipes, ...fixed].filter((recipe) => recipe.treat).length;
    const valid = quick >= minQuick && adventurous <= input.settings.maxAdventurousDinnersPerCycle && rice <= input.settings.maxRiceMealsPerCycle && treats <= (allowTreat ? 1 : 0);
    const pick = { recipes, score };
    const hasStandout = fixedStandout || recipes.some((recipe) => standoutIds.has(recipe.id));
    if (valid && (!bestWithoutStandout || score > bestWithoutStandout.score)) bestWithoutStandout = pick;
    if (valid && (hasStandout || !standoutIds.size) && (!best || score > best.score)) best = pick;
    const relaxedScore = score - Math.max(0, minQuick - quick) * 2 - Math.max(0, rice - input.settings.maxRiceMealsPerCycle) * 1.5 - Math.max(0, treats - (allowTreat ? 1 : 0)) * 5;
    if (!relaxedBest || relaxedScore > relaxedBest.score) relaxedBest = { recipes, score: relaxedScore };
  };
  const indices = top.map((_, index) => index);
  const walk = (start: number, combo: Array<{ recipe: Recipe; score: number }>) => {
    if (combo.length === count) { evaluate(combo); return; }
    for (let index = start; index < indices.length; index += 1) walk(index + 1, [...combo, top[index]]);
  };
  walk(0, []);
  return best ?? bestWithoutStandout ?? relaxedBest ?? { recipes: top.slice(0, count).map((item) => item.recipe), score: 0 };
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

/** Recipes that fit allergens, restrictions, dislikes and explicit "liever niet meer". */
export function cycleEligible(input: CyclePlannerInput, slot: MealSlot, date = input.startDate) {
  const recipes = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
  return eligibleRecipes({ recipes: input.recipes, lookup: input.lookup, preferences: { ...input.preferences, maxPrepMinutes: 60, allowLeftovers: true } }, slot).filter((recipe) => !isBlocked(recipe, input.taste)
    && (slot === 'snack' || !cooldownConflict(recipe, { history: input.history, date, cooldownDays: input.settings.cooldownDays, recipes }) && !canonicalCooldown(recipe, input, date, recipes)));
}

function canonicalCooldown(recipe: Recipe, input: CyclePlannerInput, date: string, recipes: Map<string, Recipe>) {
  if (input.history.some((entry) => entry.recipeId === recipe.id && entry.chosenAgain)) return false;
  return input.history.some((entry) => {
    if (!['planned', 'eaten', 'frozen'].includes(entry.outcome) || Math.abs(daysBetween(entry.eatenOn ?? entry.plannedFor, date)) >= input.settings.cooldownDays) return false;
    const previous = recipes.get(entry.recipeId);
    return previous ? compareRecipeIdentity(recipe, previous).duplicate : entry.recipeId === recipe.id;
  });
}

export function treatAllowed(input: CyclePlannerInput, date = input.startDate) {
  if (input.settings.treatMealsPerWeek <= 0) return false;
  const recentTreat = input.history.some((entry) => entry.outcome !== 'replaced' && entry.outcome !== 'skipped' && Math.abs(daysBetween(entry.eatenOn ?? entry.plannedFor, date)) < 7
    && input.recipes.find((recipe) => recipe.id === entry.recipeId)?.treat);
  return !recentTreat;
}

function planSingleCycle(input: CyclePlannerInput): CyclePlanResult {
  const recipeMap = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
  const scorer = createScorer(input, recipeMap);
  const dates = Array.from({ length: input.days }, (_, index) => addDays(input.startDate, index));
  const notes: string[] = [];
  const freezerUsed: CyclePlanResult['freezerUsed'] = [];
  const meals: PlannedMeal[] = [];

  // 1. Freezer: plan at most one frozen portion (closest to its date) as a dinner.
  const plannableFreezer = freezerPortionToPlan(input.freezer.filter((portion) => recipeMap.has(portion.recipeId)), input.startDate);
  const freezerRecipe = plannableFreezer ? recipeMap.get(plannableFreezer.recipeId)! : null;

  // 2. Dinners.
  const dinnerPool = cycleEligible(input, 'dinner').filter((recipe) => recipe.id !== freezerRecipe?.id);
  const dinnerCount = input.days - (freezerRecipe ? 1 : 0);
  const fixed = freezerRecipe ? [freezerRecipe] : [];
  const picked = chooseDinners(dinnerCount, dinnerPool, scorer, input, treatAllowed(input) && !freezerRecipe?.treat, fixed);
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
  const lunchPool = cycleEligible(input, 'lunch', dates.at(-1)).filter((recipe) => !dinners.some((dinner) => dinner.id === recipe.id));
  const breakfastPool = cycleEligible(input, 'breakfast', dates.at(-1));
  const riceCount = () => chosen.filter((recipe) => recipe.carbBase === 'rijst').length;
  const pickBest = (pool: Recipe[], slot: MealSlot, date: string, exclude: Set<string>) => pool
    .filter((recipe) => !exclude.has(recipe.id) && (recipe.carbBase !== 'rijst' || riceCount() < input.settings.maxRiceMealsPerCycle)
      && !cooldownConflict(recipe, { history: input.history, date, cooldownDays: input.settings.cooldownDays, recipes: recipeMap }) && !canonicalCooldown(recipe, input, date, recipeMap))
    .map((recipe) => ({ recipe, score: scorer.score(recipe, slot, chosen, date) }))
    .sort((a, b) => b.score - a.score)[0]?.recipe ?? null;
  const usedLunches = new Set<string>();
  const usedBreakfasts = new Set<string>();
  dates.forEach((date, index) => {
    // Breakfast is deliberately chosen per day. Sharing groceries must not produce three omelettes.
    const breakfast = pickBest(breakfastPool.filter((recipe) => !chosen.some((other) => nearIdenticalDishes(recipe, other) || compareRecipeIdentity(recipe, other).duplicate)), 'breakfast', date, usedBreakfasts);
    if (breakfast) { usedBreakfasts.add(breakfast.id); chosen.push(breakfast); }
    if (breakfast) meals.push(newMeal(date, 'breakfast', breakfast.id));
    const leftover = leftoverLunchFor.get(date);
    if (leftover) {
      meals.push(leftover);
    } else if (index === 0 && input.fridgeLeftovers?.length && recipeMap.has(input.fridgeLeftovers[0])) {
      meals.push(newMeal(date, 'lunch', input.fridgeLeftovers[0], { locked: true, replacementNote: 'Restje uit de koelkast: vandaag opeten.' }));
      notes.push('Je restje uit de koelkast staat op de eerste dag als lunch.');
    } else {
      const lunch = pickBest(lunchPool.filter((recipe) => !chosen.some((other) => nearIdenticalDishes(recipe, other) || compareRecipeIdentity(recipe, other).duplicate)), 'lunch', date, usedLunches);
      if (lunch) {
        usedLunches.add(lunch.id);
        chosen.push(lunch);
        meals.push(newMeal(date, 'lunch', lunch.id));
      }
    }
    if (dinnerMeals[index]) meals.push(dinnerMeals[index]);
  });

  // 5. Portions and snacks per day (calorie and protein targets for the whole day, not just dinner).
  // Fruit and fibre must be available to the balancer even when their ingredients are not already bought.
  const snackPool = cycleEligible(input, 'snack')
    .map((recipe) => ({ recipe, score: scorer.score(recipe, 'snack', chosen, input.startDate) }))
    .sort((a, b) => b.score - a.score)
    .map((item) => item.recipe);
  const targets = input.targets;
  const snackCounts = new Map<string, number>();
  const boughtIds = new Set(chosen.flatMap((recipe) => recipe.ingredients.map((item) => item.ingredientId)));
  const balanced: PlannedMeal[] = [];
  for (const date of dates) {
    const day = balanceNutritionDay({ date, meals: meals.filter((meal) => meal.date === date), recipes: input.recipes, snackRecipes: snackPool, lookup: input.lookup, targets, overrides: input.overrides, snacksPerDay: input.preferences.snacksPerDay, usedSnackCounts: snackCounts, boughtIds, packageReuseWeight: input.packageReuseWeight, portionFactor: input.taste.portionFactor });
    for (const meal of day.filter((entry) => entry.slot === 'snack')) snackCounts.set(meal.recipeId, (snackCounts.get(meal.recipeId) ?? 0) + 1);
    for (const meal of day) for (const item of recipeMap.get(meal.recipeId)?.ingredients ?? []) boughtIds.add(item.ingredientId);
    balanced.push(...day);
  }

  // 6. Nutrition check per day.
  const dayChecks = dates.map((date) => {
    const totals = dayTotals(balanced.filter((meal) => meal.date === date), recipeMap, input.lookup, input.overrides);
    const kcalOk = Math.abs(totals.kcal - targets.kcal) <= targets.kcal * 0.05;
    const proteinOk = totals.protein >= targets.protein * 0.95;
    if (!kcalOk || !proteinOk) notes.push(`${date}: ${Math.round(totals.kcal)} kcal en ${Math.round(totals.protein)} g eiwit (doel ${targets.kcal} kcal, ${targets.protein} g).`);
    return { date, kcal: Math.round(totals.kcal), protein: Math.round(totals.protein), kcalOk, proteinOk };
  });

  const mainRecipes = balanced.filter((meal) => (meal.slot === 'dinner' || meal.slot === 'lunch') && !meal.leftoverOfMealId && !meal.fromFreezerId).map((meal) => meal.recipeId);
  const noveltyShare = mainRecipes.length ? mainRecipes.filter((id) => isNewRecipe(id, input.history, input.startDate)).length / mainRecipes.length : 0;
  const now = new Date().toISOString();
  const plan: MealPlan = {
      id: `plan_${input.cycleStart.replace(/-/g, '')}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      startDate: input.startDate,
      days: input.days,
      createdAt: now,
      updatedAt: now,
      generator: 'deterministic',
      seed: input.seed,
      targets: { kcal: targets.kcal, protein: targets.protein },
      status: 'active',
      meals: balanced.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order),
    };
  const validation = validatePlanNutrition(plan, recipeMap, input.lookup, targets, input.overrides);
  const variety = cycleVarietyMetrics(plan, recipeMap, input.history, input.startDate);
  const standout = plan.meals.filter((meal) => meal.slot === 'dinner' && !meal.fromFreezerId).flatMap((meal) => {
    const recipe = recipeMap.get(meal.recipeId);
    if (!recipe) return [];
    const otherDinners = plan.meals.filter((other) => other.slot === 'dinner' && other.id !== meal.id).flatMap((other) => recipeMap.get(other.recipeId) ?? []);
    const creativity = culinaryCreativityScore(recipe, { history: input.history, recipes: recipeMap, chosen: otherDinners, date: meal.date, lookup: input.lookup });
    return creativity.standout ? [{ recipeId: recipe.id, name: recipe.name, reason: creativity.reasons.slice(0, 2).join(' '), score: creativity.score }] : [];
  }).sort((a, b) => b.score - a.score || a.recipeId.localeCompare(b.recipeId))[0];
  notes.push(...validation.issues.map((issue) => `${issue.date}: ${issue.message}`));
  if (!standout) notes.push('Geen uitgesproken culinaire ontdekking gevonden die binnen dit menu en je overige voorwaarden past.');
  if (variety.differentBreakfasts < Math.min(2, input.days)) notes.push('Niet genoeg verschillende ontbijtgerechten binnen je voorkeuren en afkoelperiode.');
  return {
    plan,
    freezerUsed,
    noveltyShare,
    notes,
    dayChecks,
    candidateId: `candidate_${input.seed}`,
    validation,
    variety,
    discovery: standout,
  };
}

export interface CandidatePriceEvidence {
  foodDrinkCostCents?: number | null;
  budgetCents?: number;
  unavailableCount?: number;
  wasteCents?: number | null;
}
export interface CandidatePlanScore {
  candidateId: string;
  total: number;
  valid: boolean;
  hardViolations: string[];
  metrics: { nutrition: number; preference: number; variety: number; convenience: number; budget: number | null; availability: number | null; waste: number | null };
  foodDrinkCostCents: number | null;
  reasons: string[];
}
export interface PlanComparisonReport {
  selectedCandidateId: string;
  candidates: CandidatePlanScore[];
  selectedReasons: string[];
  pricedCandidates: number;
}

/** Multiple complete plans are generated before any winner is selected or sent to Picnic. */
export function generateCycleCandidates(input: CyclePlannerInput, count = 6): CyclePlanResult[] {
  const candidates: CyclePlanResult[] = [];
  const signatures = new Set<string>();
  for (let index = 0; index < Math.max(1, Math.min(12, count)); index += 1) {
    const candidate = planSingleCycle({ ...input, seed: input.seed + index * 7919, packageReuseWeight: [0, 0.25, 0.55, 0.8, 1, 0.35][index % 6] });
    const signature = candidate.plan.meals.map((meal) => `${meal.date}:${meal.slot}:${meal.recipeId}:${meal.servings}`).join('|');
    if (signatures.has(signature)) continue;
    signatures.add(signature); candidates.push(candidate);
  }
  return candidates;
}

/** Evidence-aware scoring: unknown prices are not presented as a verified cheap basket. */
export function scoreCyclePlan(result: CyclePlanResult, input: CyclePlannerInput, prices: CandidatePriceEvidence = {}): CandidatePlanScore {
  const recipes = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
  const mainMeals = result.plan.meals.filter((meal) => meal.slot !== 'snack' && !meal.leftoverOfMealId && !meal.fromFreezerId);
  const mains = mainMeals.flatMap((meal) => recipes.get(meal.recipeId) ?? []);
  const dinners = result.plan.meals.filter((meal) => meal.slot === 'dinner').flatMap((meal) => recipes.get(meal.recipeId) ?? []);
  const quick = dinners.filter((recipe) => isQuick(recipe, input.settings)).length;
  const requiredQuick = Math.min(input.days, input.settings.minQuickDinnersPerCycle);
  const hardViolations = [...result.validation.issues.filter((issue) => issue.severity === 'error').map((issue) => `${issue.date}:${issue.code}`)];
  if (result.variety.nearDuplicatePairs > 0) hardViolations.push('duplicate_dishes');
  if (result.variety.differentBreakfasts < Math.min(2, input.days)) hardViolations.push('breakfast_variety');
  if (quick < requiredQuick) hardViolations.push('quick_dinners');
  if (dinners.filter((recipe) => recipe.complexity === 'adventurous').length > input.settings.maxAdventurousDinnersPerCycle) hardViolations.push('adventurous_limit');
  for (const meal of mainMeals) {
    const recipe = recipes.get(meal.recipeId);
    if (recipe && (cooldownConflict(recipe, { history: input.history, date: meal.date, cooldownDays: input.settings.cooldownDays, recipes }) || canonicalCooldown(recipe, input, meal.date, recipes))) hardViolations.push(`cooldown:${meal.recipeId}`);
    if (recipe?.treat && !treatAllowed(input, meal.date)) hardViolations.push(`weekly_treat:${meal.recipeId}`);
  }
  const treats = result.plan.meals.filter((meal) => recipes.get(meal.recipeId)?.treat);
  for (let a = 0; a < treats.length; a += 1) for (let b = a + 1; b < treats.length; b += 1) if (Math.abs(daysBetween(treats[a].date, treats[b].date)) < 7) hardViolations.push('weekly_treat_limit');
  const clamp = (value: number) => Math.max(0, Math.min(100, value));
  const preference = clamp(50 + (mains.length ? mains.reduce((sum, recipe) => sum + preferenceScore(recipe, input.taste), 0) / mains.length : 0) * 30);
  const historicalShare = recentNoveltyShare(input.history, input.recentCycleStarts.slice(-4));
  const discoveryFit = historicalShare == null ? 1 : 1 - Math.abs((historicalShare + result.variety.historicalDiscoveryShare) / 2 - input.settings.noveltyTarget);
  const dinnerProfiles = dinners.map((recipe) => culinaryProfile(recipe, input.lookup));
  const sauceCount = new Set(dinnerProfiles.flatMap((profile) => profile.sauces)).size;
  const vegetableCount = new Set(dinnerProfiles.flatMap((profile) => profile.vegetables)).size;
  const variety = clamp(result.variety.withinCycleDistinctShare * 40 + Math.min(1, result.variety.cuisines / 4) * 15 + Math.min(1, result.variety.methods / 3) * 10 + discoveryFit * 10
    + Math.min(1, sauceCount / Math.max(1, dinners.length)) * 10 + Math.min(1, vegetableCount / 5) * 5 + (result.discovery ? 10 : 0));
  const convenience = clamp(Math.min(1, quick / Math.max(1, requiredQuick)) * 80 + (dinners.length ? Math.max(0, 1 - dinners.reduce((sum, recipe) => sum + Math.max(0, recipe.totalMinutes - 30), 0) / (dinners.length * 30)) : 0) * 20);
  const knownCost = prices.foodDrinkCostCents != null && Number.isFinite(prices.foodDrinkCostCents) ? prices.foodDrinkCostCents : null;
  const limit = prices.budgetCents ?? input.settings.foodBudgetCents;
  const budget = knownCost == null ? null : clamp(100 - Math.max(0, knownCost - limit) / Math.max(1, limit) * 250 - Math.max(0, knownCost / Math.max(1, limit) - 0.75) * 10);
  const availability = prices.unavailableCount == null ? null : clamp(100 - prices.unavailableCount * 35);
  const waste = prices.wasteCents == null ? null : clamp(100 - prices.wasteCents / Math.max(1, knownCost ?? limit) * 200);
  const metrics = { nutrition: result.validation.score, preference, variety, convenience, budget, availability, waste };
  const total = metrics.nutrition * 0.31 + preference * 0.17 + variety * 0.22 + convenience * 0.12 + (budget ?? 50) * 0.09 + (availability ?? 50) * 0.06 + (waste ?? 50) * 0.03 - hardViolations.length * 100;
  const reasons = [`Voedingskwaliteit ${metrics.nutrition}/100; ${result.variety.differentBreakfasts} verschillende ontbijten.`, `${quick} avondmaaltijden binnen ${input.settings.quickDinnerMaxMinutes} minuten totale bereidingstijd.`];
  reasons.push(knownCost == null ? 'Picnic-prijs en beschikbaarheid zijn nog niet geverifieerd.' : `Eten en drinken: €${(knownCost / 100).toFixed(2)} aan volledige verpakkingen.`);
  if (hardViolations.length) reasons.push(`${hardViolations.length} aandachtspunten verhinderen volledige goedkeuring.`);
  if (result.discovery) reasons.push(`Culinaire ontdekking: ${result.discovery.name}. ${result.discovery.reason}`);
  else reasons.push('Geen passende culinaire uitschieter gevonden; veiligheid en voedingsdoelen blijven leidend.');
  return { candidateId: result.candidateId, total: Math.round(total * 100) / 100, valid: !hardViolations.length, hardViolations, metrics, foodDrinkCostCents: knownCost, reasons };
}

export function selectCycleCandidate(candidates: CyclePlanResult[], input: CyclePlannerInput, prices: Record<string, CandidatePriceEvidence> = {}): { selected: CyclePlanResult; report: PlanComparisonReport } {
  if (!candidates.length) throw new Error('Geen complete kandidaatplannen beschikbaar.');
  const scored = candidates.map((candidate) => scoreCyclePlan(candidate, input, prices[candidate.candidateId]));
  const ranked = [...scored].sort((a, b) => Number(b.valid) - Number(a.valid) || b.total - a.total || a.candidateId.localeCompare(b.candidateId));
  const winner = ranked[0];
  const report: PlanComparisonReport = { selectedCandidateId: winner.candidateId, candidates: ranked, selectedReasons: winner.reasons, pricedCandidates: scored.filter((candidate) => candidate.foodDrinkCostCents !== null).length };
  const selected = candidates.find((candidate) => candidate.candidateId === winner.candidateId)!;
  return { selected: { ...selected, comparison: report }, report };
}

export function planCycle(input: CyclePlannerInput): CyclePlanResult {
  return selectCycleCandidate(generateCycleCandidates(input), input).selected;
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
  const pool = cycleEligible(input, target.slot).filter((recipe) => recipe.id !== target.recipeId && !others.some((other) => other.id === recipe.id || compareRecipeIdentity(recipe, other).duplicate) && !recipe.treat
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
  const snacks = dayMeals.filter((meal) => meal.slot === 'snack');
  const balanced = balanceNutritionDay({ date: target.date, meals: [...dayMeals.filter((meal) => meal.slot !== 'snack'), ...snacks.map((meal) => ({ ...meal, locked: true }))], recipes: input.recipes, snackRecipes: [], lookup: input.lookup, targets: { ...input.targets, kcal: plan.targets.kcal }, overrides: input.overrides, snacksPerDay: 0 })
    .map((meal) => meal.slot === 'snack' ? { ...meal, locked: snacks.find((snack) => snack.id === meal.id)?.locked ?? false } : meal);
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

