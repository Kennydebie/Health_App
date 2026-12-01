import type { MealPlan, MealSlot, PantryItem, PlannedMeal, PlanningPreferences, Recipe } from '../../types/project73';
import { addTotals, mealNutrition, type IngredientLookup, type NutritionOverrides } from './recipeMath';
import type { NutritionTotals } from '../../types/project73';
import { addDays, dayIndex } from './weightTrend';
import { mealFoodGroups, recipeFoodGroups } from './nutritionQuality';
import { estimatePlanCost, indicativeRecipeCost } from './costEstimate';

export const MAIN_SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner'];
export const SLOT_ORDER: Record<MealSlot, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
export const SLOT_LABELS: Record<MealSlot, string> = { breakfast: 'Ontbijt', lunch: 'Lunch', dinner: 'Avondeten', snack: 'Tussendoor' };

const MIN_SCALE = 0.75;
const MAX_SCALE = 1.6;

export interface PlannerTargets { kcal: number; protein: number; fiber?: number }

export interface PlannerContext {
  recipes: Recipe[];
  lookup: IngredientLookup;
  preferences: Pick<PlanningPreferences, 'allergens' | 'dietaryRestrictions' | 'dislikedIngredientIds' | 'maxPrepMinutes' | 'snacksPerDay' | 'allowLeftovers'> & Partial<Pick<PlanningPreferences, 'repeatWindowDays' | 'flexibleSnack' | 'groceryBudgetEur' | 'budgetPeriodDays' | 'staplesAtHome' | 'household'>>;
  targets: PlannerTargets;
  favoriteRecipeIds?: string[];
  pantryIngredientIds?: string[];
  /** Recipes eaten recently (previous plans), used to keep variety across weeks. */
  recentRecipeIds?: string[];
  recentMeals?: Array<{ recipeId: string; date: string }>;
  pantry?: PantryItem[];
  overrides?: NutritionOverrides;
  taste?: { favorites: string[]; lessPreferred: string[]; noveltyTarget: number };
  history?: Array<{ recipeId: string; plannedDate: string; cuisine: string; method: string; flavorProfile: string[]; feedback: string | null; status: string }>;
  portionFeedback?: 'too_much' | 'enough' | 'too_little' | null;
  flexibleMealsPerWeek?: number;
}

/** Deterministic pseudo-random generator so a plan can be reproduced from its seed. */
export function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

let idCounter = 0;
export function mealId() {
  idCounter = (idCounter + 1) % 1_000_000;
  return `meal_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** Recipes compatible with allergens, restrictions, dislikes and the prep-time limit. */
export function eligibleRecipes(context: Pick<PlannerContext, 'recipes' | 'lookup' | 'preferences'>, slot?: MealSlot) {
  const { allergens, dietaryRestrictions, dislikedIngredientIds, maxPrepMinutes } = context.preferences;
  return context.recipes.filter((recipe) => {
    if (slot && !recipe.slots.includes(slot)) return false;
    if (recipe.prepMinutes > maxPrepMinutes) return false;
    return recipe.ingredients.every((item) => {
      const ingredient = context.lookup(item.ingredientId);
      if (!ingredient) return false;
      if (dislikedIngredientIds.includes(ingredient.id)) return Boolean(item.optional);
      if (ingredient.allergens.some((allergen) => allergens.includes(allergen))) return false;
      if (ingredient.diet.some((tag) => dietaryRestrictions.includes(tag))) return false;
      return true;
    });
  });
}

export function recipeIngredientIds(recipe: Recipe, lookup: IngredientLookup) {
  return recipe.ingredients.map((item) => item.ingredientId).filter((id) => !lookup(id)?.staple);
}

export function mealTotals(meal: Pick<PlannedMeal, 'recipeId' | 'servings'>, recipes: Map<string, Recipe>, lookup: IngredientLookup, overrides?: NutritionOverrides): NutritionTotals {
  const recipe = recipes.get(meal.recipeId);
  if (!recipe) return { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, fruitVegGrams: 0 };
  return mealNutrition(recipe, meal.servings, lookup, overrides).totals;
}

export function dayTotals(meals: PlannedMeal[], recipes: Map<string, Recipe>, lookup: IngredientLookup, overrides?: NutritionOverrides) {
  return addTotals(meals.map((meal) => mealTotals(meal, recipes, lookup, overrides)));
}

interface ScoreState {
  usedRecipeCounts: Map<string, number>;
  usedIngredients: Set<string>;
  /** Main protein sources already on the current day (eggs, meat, fish). */
  dayProteins: Set<string>;
  /** Non-staple ingredients already used on the current day. */
  dayIngredients: Set<string>;
  random: () => number;
  date: string;
  scheduled: Array<{ recipeId: string; date: string }>;
}

export function sameMealFamily(a: Recipe, b: Recipe) {
  if (a.id === b.id) return true;
  if (a.metadata?.family && a.metadata.family === b.metadata?.family) return true;
  const nonStaplesA = a.ingredients.map((item) => item.ingredientId).sort();
  const nonStaplesB = new Set(b.ingredients.map((item) => item.ingredientId));
  const overlap = nonStaplesA.filter((id) => nonStaplesB.has(id)).length;
  if (a.method === b.method && a.slots.some((slot) => b.slots.includes(slot)) && overlap / Math.max(nonStaplesA.length, nonStaplesB.size) >= 0.85) return true;
  const familyA = a.tags.find((tag) => tag.startsWith('family:'));
  const familyB = b.tags.find((tag) => tag.startsWith('family:'));
  if (familyA && familyA === familyB) return true;
  // The two original chicken/rice bowls are the same dish despite different names.
  const bowls = ['kip_rijst_bowl', 'airfryer_kip_bimi'];
  return bowls.includes(a.id) && bowls.includes(b.id);
}

function repeatAllowed(recipe: Recipe, context: PlannerContext, state: ScoreState) {
  const window = context.preferences.repeatWindowDays ?? 7;
  return ![...(context.recentMeals ?? []), ...state.scheduled].some((meal) => {
    if (Math.abs(dayIndex(state.date) - dayIndex(meal.date)) >= window) return false;
    const previous = context.recipes.find((item) => item.id === meal.recipeId);
    return previous ? sameMealFamily(recipe, previous) : meal.recipeId === recipe.id;
  });
}

const PROTEIN_CATEGORIES = new Set(['vlees_vis', 'eieren']);

export function proteinSources(recipe: Recipe, lookup: IngredientLookup) {
  return recipe.ingredients.map((item) => lookup(item.ingredientId)).filter((ingredient) => ingredient && PROTEIN_CATEGORIES.has(ingredient.category)).map((ingredient) => ingredient!.id);
}

function scoreRecipe(recipe: Recipe, slot: MealSlot, context: PlannerContext, state: ScoreState) {
  const recent = (context.history ?? []).filter((item) => dayIndex(state.date) - dayIndex(item.plannedDate) < 21 && item.plannedDate < state.date);
  const discoveryCount = [...state.scheduled, ...(context.recentMeals ?? [])].filter((meal) => context.recipes.find((item) => item.id === meal.recipeId)?.metadata?.novelty === 'discovery').length;
  const discoveryShare = discoveryCount / Math.max(1, state.scheduled.length + (context.recentMeals?.length ?? 0));
  const noveltyBonus = recipe.metadata?.novelty === 'discovery' ? ((context.taste?.noveltyTarget ?? 0.5) - discoveryShare) * 2 : 0;
  const culturalRepeat = recent.filter((item) => item.cuisine === recipe.metadata?.cuisine || item.flavorProfile.some((flavor) => recipe.metadata?.flavorProfile.includes(flavor))).length;
  const feedbackScore = recent.filter((item) => item.recipeId === recipe.id).reduce((sum, item) => sum + (item.feedback === 'disliked' ? -0.5 : item.feedback === 'repeat' ? 0.4 : item.feedback === 'liked' ? 0.2 : item.status === 'replaced' || item.status === 'skipped' ? -0.1 : 0), 0);
  const ingredientsInRecipe = recipeIngredientIds(recipe, context.lookup);
  // Reuse across days lowers waste; repeating the same ingredients within one day feels monotonous.
  const reused = ingredientsInRecipe.filter((id) => state.usedIngredients.has(id) && !state.dayIngredients.has(id)).length;
  const sameDayOverlap = ingredientsInRecipe.filter((id) => state.dayIngredients.has(id)).length;
  const fresh = ingredientsInRecipe.length - reused;
  const pantryHits = ingredientsInRecipe.filter((id) => context.pantryIngredientIds?.includes(id)).length;
  const used = state.usedRecipeCounts.get(recipe.id) ?? 0;
  const nutrition = mealNutrition(recipe, 1, context.lookup, context.overrides).totals;
  const proteinDensity = nutrition.kcal > 0 ? (nutrition.protein / nutrition.kcal) * 100 : 0;
  const repeatPenalty = slot === 'breakfast' ? 0.35 : slot === 'snack' ? 0.25 : 0.95;
  const sameDayProtein = proteinSources(recipe, context.lookup).filter((id) => state.dayProteins.has(id)).length;
  const groups = recipeFoodGroups(recipe, 1, context.lookup);
  const recentFish = [...state.scheduled, ...(context.recentMeals ?? [])].some((meal) => {
    const previous = context.recipes.find((item) => item.id === meal.recipeId);
    return Math.abs(dayIndex(state.date) - dayIndex(meal.date)) < 7 && previous && recipeFoodGroups(previous, 1, context.lookup).fishGrams > 0;
  });
  return state.random() * 0.35
    + (context.portionFeedback === 'too_little' ? Math.min(groups.vegetablesGrams / 200, 2) * 0.3 : context.portionFeedback === 'too_much' ? -Math.min(groups.vegetablesGrams / 200, 2) * 0.15 : 0)
    + (context.taste ? noveltyBonus - culturalRepeat * 0.06 + feedbackScore : 0)
    + (context.taste?.favorites.some((favorite) => recipe.ingredients.some((item) => item.ingredientId === favorite) || recipe.tags.includes(favorite)) ? 0.25 : 0)
    - (context.taste && /noedel|chinese afhaal/i.test(recipe.name) ? 2 : 0)
    - (context.taste && recipe.ingredients.some((item) => ['rijst', 'zilvervliesrijst'].includes(item.ingredientId)) ? 0.8 : 0)
    - sameDayProtein * 0.45
    - sameDayOverlap * 0.3
    + (context.favoriteRecipeIds?.includes(recipe.id) ? 0.35 : 0)
    + Math.min(reused, 4) * 0.22
    - fresh * 0.08
    + pantryHits * 0.2
    - used * repeatPenalty
    - (context.recentRecipeIds?.includes(recipe.id) ? 0.12 : 0)
    + Math.min(proteinDensity, 12) * 0.012
    + ((context.preferences.maxPrepMinutes - recipe.prepMinutes) / Math.max(1, context.preferences.maxPrepMinutes)) * 0.2
    + Math.min(groups.vegetablesGrams / 250, 1) * 0.35
    + Math.min(nutrition.fiber / 10, 1) * 0.35
    + (groups.wholegrainGrams > 0 ? 0.15 : 0)
    + (groups.legumesGrams > 0 ? 0.2 : 0)
    + (groups.oilyFishGrams > 0 && !recentFish ? 1 : 0)
    - groups.meatGrams / 300 * 0.65
    - indicativeRecipeCost(recipe, context.lookup, state.usedIngredients, context.pantryIngredientIds) / 1000 * 0.5;
}

function pickRecipe(slot: MealSlot, context: PlannerContext, state: ScoreState, exclude: string[] = []) {
  const slowDinners = state.scheduled.filter((meal) => { const prior = context.recipes.find((item) => item.id === meal.recipeId); return prior?.slots.includes('dinner') && prior.totalMinutes > 30; }).length;
  let options = eligibleRecipes(context, slot).filter((recipe) => !exclude.includes(recipe.id) && repeatAllowed(recipe, context, state) && (!context.taste || slot !== 'dinner' || slowDinners === 0 || recipe.totalMinutes <= 30));
  if (context.taste && slot === 'dinner') {
    const sunday = new Date(`${state.date}T12:00Z`).getUTCDay() === 0;
    const recentFlexible = [...state.scheduled, ...(context.recentMeals ?? [])].some((meal) => Math.abs(dayIndex(meal.date) - dayIndex(state.date)) < 7 && context.recipes.find((item) => item.id === meal.recipeId)?.tags.includes('genietmoment'));
    const flexible = options.filter((recipe) => recipe.tags.includes('genietmoment'));
    options = sunday && !recentFlexible && (context.flexibleMealsPerWeek ?? 1) > 0 && flexible.length ? flexible : options.filter((recipe) => !recipe.tags.includes('genietmoment'));
  }
  if (!options.length) return null;
  return options
    .map((recipe) => ({ recipe, score: scoreRecipe(recipe, slot, context, state) }))
    .sort((a, b) => b.score - a.score)[0].recipe;
}

function registerRecipe(recipe: Recipe, context: PlannerContext, state: ScoreState) {
  state.scheduled.push({ recipeId: recipe.id, date: state.date });
  state.usedRecipeCounts.set(recipe.id, (state.usedRecipeCounts.get(recipe.id) ?? 0) + 1);
  for (const id of recipeIngredientIds(recipe, context.lookup)) state.usedIngredients.add(id);
  for (const id of proteinSources(recipe, context.lookup)) state.dayProteins.add(id);
  for (const id of recipeIngredientIds(recipe, context.lookup)) state.dayIngredients.add(id);
}

function newMeal(date: string, slot: MealSlot, recipeId: string, order: number, extra: Partial<PlannedMeal> = {}): PlannedMeal {
  return { id: mealId(), date, slot, order, recipeId, servings: 1, locked: false, status: 'planned', updatedAt: new Date().toISOString(), ...extra };
}

/**
 * Chooses snacks and portion sizes for one day. Main meals that are not locked are scaled together
 * so the day lands on the calorie target; snack combinations are searched exhaustively to close the
 * protein gap. All numbers come from ingredient data.
 */
export function balanceDay(meals: PlannedMeal[], date: string, context: PlannerContext, state: ScoreState): PlannedMeal[] {
  const recipes = new Map(context.recipes.map((recipe) => [recipe.id, recipe]));
  const fixedMains = meals.filter((meal) => meal.slot !== 'snack' && (meal.locked || meal.status !== 'planned' || meal.leftoverOfMealId));
  const flexMains = meals.filter((meal) => meal.slot !== 'snack' && !fixedMains.includes(meal));
  const lockedSnacks = meals.filter((meal) => meal.slot === 'snack' && (meal.locked || meal.status !== 'planned'));
  const snackSlotsFree = Math.max(0, context.preferences.snacksPerDay - lockedSnacks.length);
  const snackOptions = eligibleRecipes(context, 'snack').filter((recipe) => repeatAllowed(recipe, context, state) && ((!context.taste && context.preferences.flexibleSnack !== false) || !recipe.tags.includes('genietmoment')));
  const combos: Recipe[][] = [[]];
  if (snackSlotsFree >= 1) for (const a of snackOptions) combos.push([a]);
  if (snackSlotsFree >= 2) for (let i = 0; i < snackOptions.length; i += 1) for (let j = i + 1; j < snackOptions.length; j += 1) combos.push([snackOptions[i], snackOptions[j]]);

  const fixedTotals = dayTotals([...fixedMains, ...lockedSnacks], recipes, context.lookup, context.overrides);
  const flexBase = dayTotals(flexMains.map((meal) => ({ ...meal, servings: 1 })), recipes, context.lookup, context.overrides);

  const mainProteins = new Set([...fixedMains, ...flexMains].flatMap((meal) => {
    const recipe = recipes.get(meal.recipeId);
    return recipe ? proteinSources(recipe, context.lookup) : [];
  }));
  const objective = (totals: NutritionTotals, combo: Recipe[], trialMeals?: PlannedMeal[]) => {
    const groups = trialMeals ? mealFoodGroups(trialMeals, recipes, context.lookup) : mealFoodGroups([...fixedMains, ...flexMains, ...lockedSnacks, ...combo.map((recipe) => ({ recipeId: recipe.id, servings: 1 }))], recipes, context.lookup);
    const repeat = combo.reduce((sum, recipe) => sum + (state.usedRecipeCounts.get(recipe.id) ?? 0), 0)
      + combo.reduce((sum, recipe) => sum + proteinSources(recipe, context.lookup).filter((id) => mainProteins.has(id)).length, 0) * 2;
    const deviation = Math.abs(totals.kcal - context.targets.kcal) / context.targets.kcal;
    return deviation * 3 + Math.max(0, deviation - 0.045) * 35
      + Math.max(0, context.targets.protein - totals.protein) / context.targets.protein * 4
      + Math.max(0, totals.protein - context.targets.protein * 1.12) / context.targets.protein * 0.9
      + Math.max(0, (context.targets.fiber ?? 30) - totals.fiber) / (context.targets.fiber ?? 30) * 1.2
      + Math.max(0, 250 - groups.vegetablesGrams) / 250 * 0.8
      + Math.max(0, 200 - groups.fruitGrams) / 200 * 0.9
      + Math.max(0, 15 - groups.nutsGrams) / 15 * 0.2
      + Math.max(0, groups.nutsGrams - 35) / 35 * 0.1
      + (context.preferences.flexibleSnack && !state.scheduled.some((meal) => context.recipes.find((recipe) => recipe.id === meal.recipeId)?.tags.includes('genietmoment')) && combo.some((recipe) => recipe.tags.includes('genietmoment')) ? -0.04 : 0)
      + repeat * 0.02
      + (combo.length < snackSlotsFree ? 0.01 : 0);
  };

  // Fast linear estimate per snack combination, then exact evaluation (with kitchen rounding) of the best few.
  const estimates = combos.map((combo) => {
    const snackTotals = addTotals(combo.map((recipe) => mealNutrition(recipe, 1, context.lookup, context.overrides).totals));
    const remaining = context.targets.kcal - fixedTotals.kcal - snackTotals.kcal;
    const scale = flexBase.kcal > 0 ? Math.max(MIN_SCALE, Math.min(MAX_SCALE, remaining / flexBase.kcal)) : 1;
    const estimate = addTotals([fixedTotals, snackTotals, { ...flexBase, kcal: flexBase.kcal * scale, protein: flexBase.protein * scale, fiber: flexBase.fiber * scale, fruitVegGrams: flexBase.fruitVegGrams * scale }]);
    return { combo, scale, score: objective(estimate, combo) + state.random() * 0.004 };
  }).sort((a, b) => a.score - b.score).slice(0, 8);

  const roundScale = (value: number) => Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(value * 20) / 20));
  let best: { combo: Recipe[]; scale: number; score: number } | null = null;
  for (const estimate of estimates) {
    const scales = new Set([-0.1, -0.05, 0, 0.05, 0.1].map((delta) => roundScale(estimate.scale + delta)));
    for (const scale of scales) {
      const trial = [
        ...fixedMains,
        ...lockedSnacks,
        ...flexMains.map((meal) => ({ ...meal, servings: scale })),
        ...estimate.combo.map((recipe) => ({ recipeId: recipe.id, servings: 1 }) as PlannedMeal),
      ];
      const score = objective(dayTotals(trial, recipes, context.lookup, context.overrides), estimate.combo, trial);
      if (!best || score < best.score) best = { combo: estimate.combo, scale, score };
    }
  }
  const chosen = best ?? { combo: [], scale: 1, score: 0 };
  const result: PlannedMeal[] = [
    ...fixedMains,
    ...flexMains.map((meal) => ({ ...meal, servings: chosen.scale })),
    ...lockedSnacks,
    ...chosen.combo.map((recipe, index) => {
      registerRecipe(recipe, context, state);
      return newMeal(date, 'snack', recipe.id, SLOT_ORDER.snack + lockedSnacks.length + index);
    }),
  ];
  // Leftovers follow the portion of the meal they were cooked with.
  return result.map((meal) => {
    if (!meal.leftoverOfMealId || meal.locked) return meal;
    const source = result.find((item) => item.id === meal.leftoverOfMealId);
    return source ? { ...meal, servings: source.servings } : meal;
  }).sort((a, b) => a.order - b.order);
}

export interface GeneratePlanInput {
  startDate: string;
  days: number;
  seed: number;
  /** Meals to keep as they are (locked or already eaten). */
  keepMeals?: PlannedMeal[];
}

function generateSinglePlan(input: GeneratePlanInput, context: PlannerContext): MealPlan {
  const random = seededRandom(input.seed);
  const state: ScoreState = { usedRecipeCounts: new Map(), usedIngredients: new Set(), dayProteins: new Set(), dayIngredients: new Set(), random, date: input.startDate, scheduled: [] };
  const recipes = new Map(context.recipes.map((recipe) => [recipe.id, recipe]));
  const keep = input.keepMeals ?? [];
  for (const meal of keep) {
    state.date = meal.date;
    const recipe = recipes.get(meal.recipeId);
    if (recipe) registerRecipe(recipe, context, state);
  }
  const meals: PlannedMeal[] = [];
  let previousDinner: PlannedMeal | null = null;
  let previousLunchWasLeftover = false;
  for (let day = 0; day < input.days; day += 1) {
    const date = addDays(input.startDate, day);
    state.date = date;
    state.dayProteins = new Set();
    state.dayIngredients = new Set();
    const dayMeals: PlannedMeal[] = keep.filter((meal) => meal.date === date && meal.slot !== 'snack');
    for (const meal of dayMeals) {
      const recipe = recipes.get(meal.recipeId);
      if (recipe) {
        for (const id of proteinSources(recipe, context.lookup)) state.dayProteins.add(id);
        for (const id of recipeIngredientIds(recipe, context.lookup)) state.dayIngredients.add(id);
      }
    }
    for (const slot of MAIN_SLOTS) {
      if (dayMeals.some((meal) => meal.slot === slot)) continue;
      const previousRecipe: Recipe | undefined = previousDinner ? recipes.get(previousDinner.recipeId) : undefined;
      if (slot === 'lunch' && context.preferences.allowLeftovers && previousDinner && previousRecipe?.batchFriendly && !previousLunchWasLeftover) {
        dayMeals.push(newMeal(date, 'lunch', previousDinner.recipeId, SLOT_ORDER.lunch, { leftoverOfMealId: previousDinner.id, servings: previousDinner.servings }));
        registerRecipe(previousRecipe, context, state);
        previousLunchWasLeftover = true;
        continue;
      }
      if (slot === 'lunch') previousLunchWasLeftover = false;
      const recipe = pickRecipe(slot, context, state);
      if (!recipe) continue;
      registerRecipe(recipe, context, state);
      dayMeals.push(newMeal(date, slot, recipe.id, SLOT_ORDER[slot]));
    }
    const keptSnacks = keep.filter((meal) => meal.date === date && meal.slot === 'snack');
    const balanced = balanceDay([...dayMeals, ...keptSnacks], date, context, state);
    meals.push(...balanced);
    previousDinner = balanced.find((meal) => meal.slot === 'dinner') ?? null;
  }
  // A leftover lunch must point to a dinner that exists in this plan.
  const ids = new Set(meals.map((meal) => meal.id));
  const now = new Date().toISOString();
  return {
    id: `plan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    startDate: input.startDate,
    days: input.days,
    createdAt: now,
    updatedAt: now,
    generator: 'deterministic',
    seed: input.seed,
    targets: { kcal: context.targets.kcal, protein: context.targets.protein },
    status: 'active',
    meals: meals.map((meal) => meal.leftoverOfMealId && !ids.has(meal.leftoverOfMealId) ? { ...meal, leftoverOfMealId: undefined } : meal),
  };
}

function stateFromPlan(plan: MealPlan, context: PlannerContext, seed: number, excludeMealIds: string[] = [], dayDate?: string): ScoreState {
  const state: ScoreState = { usedRecipeCounts: new Map(), usedIngredients: new Set(), dayProteins: new Set(), dayIngredients: new Set(), random: seededRandom(seed), date: dayDate ?? plan.startDate, scheduled: [] };
  const recipes = new Map(context.recipes.map((recipe) => [recipe.id, recipe]));
  for (const meal of plan.meals) {
    if (excludeMealIds.includes(meal.id)) continue;
    const recipe = recipes.get(meal.recipeId);
    state.date = meal.date;
    if (recipe) registerRecipe(recipe, context, state);
  }
  state.dayProteins = new Set();
  state.dayIngredients = new Set();
  state.date = dayDate ?? plan.startDate;
  if (dayDate) {
    for (const meal of plan.meals) {
      if (meal.date !== dayDate || excludeMealIds.includes(meal.id)) continue;
      const recipe = recipes.get(meal.recipeId);
      if (!recipe) continue;
      for (const id of proteinSources(recipe, context.lookup)) state.dayProteins.add(id);
      for (const id of recipeIngredientIds(recipe, context.lookup)) state.dayIngredients.add(id);
    }
  }
  return state;
}

/** Regenerates one day, keeping locked/eaten meals and rebalancing portions. */
export function regenerateDay(plan: MealPlan, date: string, context: PlannerContext, seed: number): MealPlan {
  const dayMeals = plan.meals.filter((meal) => meal.date === date);
  const keep = dayMeals.filter((meal) => meal.locked || meal.status !== 'planned');
  const replaceIds = dayMeals.filter((meal) => !keep.includes(meal)).map((meal) => meal.id);
  const state = stateFromPlan(plan, context, seed, replaceIds, date);
  const next: PlannedMeal[] = [...keep.filter((meal) => meal.slot !== 'snack')];
  for (const slot of MAIN_SLOTS) {
    if (next.some((meal) => meal.slot === slot)) continue;
    const previousRecipeIds = dayMeals.filter((meal) => meal.slot === slot).map((meal) => meal.recipeId);
    const recipe = pickRecipe(slot, context, state, previousRecipeIds) ?? pickRecipe(slot, context, state);
    if (!recipe) continue;
    registerRecipe(recipe, context, state);
    next.push(newMeal(date, slot, recipe.id, SLOT_ORDER[slot]));
  }
  const balanced = balanceDay([...next, ...keep.filter((meal) => meal.slot === 'snack')], date, context, state);
  return withDayMeals(plan, date, balanced);
}

/** Replaces one meal with the best alternative for its slot and rebalances the day. */
export function replaceMeal(plan: MealPlan, mealIdToReplace: string, context: PlannerContext, seed: number, recipeId?: string): MealPlan {
  const target = plan.meals.find((meal) => meal.id === mealIdToReplace);
  if (!target) return plan;
  const state = stateFromPlan(plan, context, seed, [target.id], target.date);
  const recipe = recipeId
    ? context.recipes.find((item) => item.id === recipeId) ?? null
    : pickRecipe(target.slot, context, state, [target.recipeId]);
  if (!recipe) return plan;
  if (context.taste) {
    // A one-dish replacement may only change that dish. Search its portion against the
    // existing daily totals instead of rebalancing unrelated meals or snacks.
    const recipes = new Map(context.recipes.map((item) => [item.id, item]));
    const others = plan.meals.filter((meal) => meal.date === target.date && meal.id !== target.id);
    const otherTotals = dayTotals(others, recipes, context.lookup, context.overrides);
    let serving = 1;
    let best = Infinity;
    for (let amount = 0.75; amount <= 1.601; amount += 0.05) {
      const totals = mealNutrition(recipe, amount, context.lookup, context.overrides).totals;
      const penalty = Math.abs(otherTotals.kcal + totals.kcal - context.targets.kcal) / context.targets.kcal * 5 + Math.max(0, context.targets.protein - otherTotals.protein - totals.protein) / context.targets.protein * 5;
      if (penalty < best) { best = penalty; serving = Math.round(amount * 100) / 100; }
    }
    return { ...plan, updatedAt: new Date().toISOString(), meals: plan.meals.map((meal) => meal.id === target.id ? { ...meal, recipeId: recipe.id, servings: serving, leftoverOfMealId: undefined, freezerMealId: undefined, updatedAt: new Date().toISOString() } : meal) };
  }
  registerRecipe(recipe, context, state);
  const dayMeals = plan.meals.filter((meal) => meal.date === target.date);
  const replaced = dayMeals.map((meal) => meal.id === target.id
    ? { ...meal, recipeId: recipe.id, servings: 1, leftoverOfMealId: undefined, status: 'planned' as const, updatedAt: new Date().toISOString() }
    : meal);
  // Leftovers of the replaced dinner stop being leftovers.
  const detached = plan.meals.map((meal) => meal.leftoverOfMealId === target.id ? { ...meal, leftoverOfMealId: undefined } : meal);
  const keepSnacks = replaced.filter((meal) => meal.slot === 'snack');
  const balanced = balanceDay(
    [...replaced.filter((meal) => meal.slot !== 'snack'), ...keepSnacks.map((meal) => ({ ...meal, locked: true }))],
    target.date,
    { ...context, preferences: { ...context.preferences, snacksPerDay: 0 } },
    state,
  ).map((meal) => meal.slot === 'snack' ? { ...meal, locked: keepSnacks.find((snack) => snack.id === meal.id)?.locked ?? false } : meal);
  return withDayMeals({ ...plan, meals: detached }, target.date, balanced);
}

export function withDayMeals(plan: MealPlan, date: string, dayMeals: PlannedMeal[]): MealPlan {
  return {
    ...plan,
    updatedAt: new Date().toISOString(),
    meals: [...plan.meals.filter((meal) => meal.date !== date), ...dayMeals].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order),
  };
}

export function updateMeal(plan: MealPlan, id: string, changes: Partial<PlannedMeal>): MealPlan {
  return {
    ...plan,
    updatedAt: new Date().toISOString(),
    meals: plan.meals.map((meal) => meal.id === id ? { ...meal, ...changes, updatedAt: new Date().toISOString() } : meal),
  };
}

export function planDates(plan: Pick<MealPlan, 'startDate' | 'days'>) {
  return Array.from({ length: plan.days }, (_, index) => addDays(plan.startDate, index));
}

export function evaluatePlanQuality(plan: MealPlan, context: PlannerContext) {
  const recipes = new Map(context.recipes.map((recipe) => [recipe.id, recipe]));
  const days = planDates(plan).map((date) => {
    const meals = plan.meals.filter((meal) => meal.date === date && meal.status !== 'skipped' && meal.status !== 'replaced');
    return { date, ...dayTotals(meals, recipes, context.lookup, context.overrides), ...mealFoodGroups(meals, recipes, context.lookup), mainMeals: meals.filter((meal) => meal.slot !== 'snack').length };
  });
  const warnings: string[] = [];
  if (context.taste && plan.days >= 3 && plan.meals.filter((meal) => meal.slot === 'dinner' && (recipes.get(meal.recipeId)?.totalMinutes ?? Infinity) <= 30).length < Math.floor(plan.days / 3) * 2) warnings.push('Nog geen twee avondmaaltijden binnen 30 minuten beschikbaar; vervang een langer gerecht.');
  for (const day of days) {
    if (day.mainMeals < 3) warnings.push(`${day.date}: geen drie passende hoofdmaaltijden beschikbaar. Verruim je bereidingstijd of voorkeuren.`);
    if (Math.abs(day.kcal - context.targets.kcal) > context.targets.kcal * 0.05) warnings.push(`${day.date}: calorieën wijken meer dan 5% af van je doel.`);
    if (day.protein < context.targets.protein * 0.95) warnings.push(`${day.date}: eiwitdoel nog niet gehaald.`);
    if (day.fiber < (context.targets.fiber ?? 30)) warnings.push(`${day.date}: minder dan ${context.targets.fiber ?? 30} g vezels.`);
    if (day.vegetablesGrams < 250) warnings.push(`${day.date}: minder dan 250 g groente.`);
    if (day.fruitGrams < 200) warnings.push(`${day.date}: minder dan 200 g fruit.`);
  }
  const totals = days.reduce((sum, day) => ({ legumes: sum.legumes + day.legumesGrams, fish: sum.fish + day.fishGrams, meat: sum.meat + day.meatGrams, red: sum.red + day.redMeatGrams }), { legumes: 0, fish: 0, meat: 0, red: 0 });
  if (plan.days >= 7 && totals.legumes < 250) warnings.push('Weekbalans: nog geen 250 g bereide peulvruchten gepland.');
  if (plan.days >= 7 && totals.fish < 100 && !context.preferences.dietaryRestrictions.includes('vis') && !context.preferences.allergens.includes('vis')) warnings.push('Weekbalans: nog geen portie vis gepland. Kies dit desgewenst bij een volgende maaltijd.');
  if (totals.meat > 300 && plan.days >= 7) warnings.push('Weekbalans: meer dan 300 g vlees; wissel een maaltijd voor peulvruchten of tofu.');
  if (totals.red > 100 && plan.days >= 7) warnings.push('Weekbalans: meer dan 100 g rood vlees gepland. Kies een plantaardige wissel.');
  if (days.some((day) => day.nutsGrams < 15) && !context.preferences.allergens.some((allergen) => allergen === 'noten' || allergen === 'pinda')) warnings.push('Voedingsbalans: op sommige dagen is minder dan 15 g ongezouten noten gepland.');
  const household = context.preferences.household ?? 1;
  const estimate = estimatePlanCost({ meals: plan.meals.map((meal) => ({ ...meal, servings: meal.servings * household })) }, recipes, context.lookup, { pantry: context.pantry, staplesAtHome: context.preferences.staplesAtHome });
  const budget = context.preferences.groceryBudgetEur;
  const budgetCents = budget == null ? null : Math.floor(budget * 100 * plan.days / (context.preferences.budgetPeriodDays ?? 3));
  if (estimate.costCents === null) warnings.push('Voor sommige ingrediënten ontbreekt een prijsraming. Controleer de echte verpakkingsprijzen bij Picnic.');
  else if (budgetCents !== null && estimate.costCents > budgetCents) warnings.push('De geschatte hele verpakkingen overschrijden je budget. Kies goedkopere gerechten of gebruik je voorraad.');
  for (let index = 0; index < plan.meals.length; index += 1) {
    const meal = plan.meals[index];
    if (plan.meals.slice(0, index).some((other) => other.recipeId === meal.recipeId && Math.abs(dayIndex(meal.date) - dayIndex(other.date)) < (context.preferences.repeatWindowDays ?? 7) && !meal.leftoverOfMealId)) { warnings.push('Een behouden of zelf gekozen maaltijd wordt binnen je variatietermijn herhaald.'); break; }
  }
  return { days, warnings: [...new Set(warnings)], estimatedCostCents: estimate.costCents, budgetCents, totals };
}

export function generateMealPlan(input: GeneratePlanInput, context: PlannerContext): MealPlan {
  let best: { plan: MealPlan; score: number } | null = null;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const plan = generateSinglePlan({ ...input, seed: input.seed + attempt * 7919 }, context);
    const quality = evaluatePlanQuality(plan, context);
    const constraintPenalty = quality.days.reduce((sum, day) => sum
      + (day.protein < context.targets.protein * 0.95 ? 10 : 0)
      + (day.fiber < (context.targets.fiber ?? 30) ? 10 : 0)
      + (day.fruitGrams < 200 ? 10 : 0)
      + (day.vegetablesGrams < 250 ? 10 : 0)
      + (Math.abs(day.kcal - context.targets.kcal) > context.targets.kcal * 0.05 ? 10 : 0), 0);
    // Leave headroom for indicative-vs-live pack prices, especially the first pantry shop.
    const priceHeadroomPenalty = quality.budgetCents !== null && quality.estimatedCostCents !== null ? Math.max(0, quality.estimatedCostCents - quality.budgetCents * 0.85) / 500 : 0;
    const score = quality.days.reduce((sum, day) => sum + Math.abs(day.kcal - context.targets.kcal) / context.targets.kcal * 3 + Math.max(0, context.targets.protein - day.protein) / context.targets.protein * 4 + Math.max(0, (context.targets.fiber ?? 30) - day.fiber) / 30 + Math.max(0, 250 - day.vegetablesGrams) / 250 + Math.max(0, 200 - day.fruitGrams) / 200 + (3 - day.mainMeals) * 10, 0)
      + (quality.estimatedCostCents !== null && quality.budgetCents !== null ? Math.max(0, quality.estimatedCostCents - quality.budgetCents) / 100 : 0)
      + (quality.estimatedCostCents ?? 0) / 100000;
    const weeklyPenalty = input.days >= 7 ? Math.max(0, quality.totals.meat - 300) / 300 * 15 + Math.max(0, quality.totals.red - 100) / 100 * 15 + (quality.totals.fish < 100 && !context.preferences.dietaryRestrictions.includes('vis') && !context.preferences.allergens.includes('vis') ? 4 : 0) : 0;
    const mainDishes = plan.meals.filter((meal) => meal.slot !== 'snack');
    const discoveryShare = mainDishes.filter((meal) => context.recipes.find((recipe) => recipe.id === meal.recipeId)?.metadata?.novelty === 'discovery').length / Math.max(1, mainDishes.length);
    const noveltyPenalty = context.taste ? Math.abs(discoveryShare - context.taste.noveltyTarget) * 3 : 0;
    const combined = score + weeklyPenalty + constraintPenalty + priceHeadroomPenalty + noveltyPenalty;
    if (!best || combined < best.score) best = { score: combined, plan: { ...plan, seed: input.seed, warnings: quality.warnings, estimatedCostCents: quality.estimatedCostCents ?? undefined } };
  }
  const repaired = repairNutritionGaps(best!.plan, context);
  const quality = evaluatePlanQuality(repaired, context);
  return { ...repaired, warnings: quality.warnings, estimatedCostCents: quality.estimatedCostCents ?? undefined };
}

function dayPenalty(day: ReturnType<typeof evaluatePlanQuality>['days'][number], context: PlannerContext) {
  const calories = Math.abs(day.kcal - context.targets.kcal) / context.targets.kcal;
  return calories * 3 + Math.max(0, calories - 0.045) * 40
    + Math.max(0, context.targets.protein * 0.97 - day.protein) / context.targets.protein * 20
    + Math.max(0, (context.targets.fiber ?? 30) - day.fiber) / 30 * 3
    + Math.max(0, 250 - day.vegetablesGrams) / 250 * 5
    + Math.max(0, 200 - day.fruitGrams) / 200 * 5
    + Math.max(0, 15 - day.nutsGrams) / 15 * 0.1;
}

/** Search a different preparation when portion scaling alone cannot satisfy a day. */
function repairNutritionGaps(plan: MealPlan, context: PlannerContext) {
  let next = plan;
  for (const date of planDates(plan)) {
    for (let pass = 0; pass < 2; pass += 1) {
      const currentDay = evaluatePlanQuality(next, context).days.find((day) => day.date === date)!;
      if (currentDay.protein >= context.targets.protein * 0.95 && currentDay.fiber >= (context.targets.fiber ?? 30) && currentDay.fruitGrams >= 200 && currentDay.vegetablesGrams >= 250 && Math.abs(currentDay.kcal - context.targets.kcal) <= context.targets.kcal * 0.05) break;
      let best = next;
      let bestScore = dayPenalty(currentDay, context);
      const meals = next.meals.filter((meal) => meal.date === date);
      for (const target of meals.filter((meal) => meal.slot !== 'snack' && !meal.locked && meal.status === 'planned' && !meal.leftoverOfMealId)) {
        for (const recipe of eligibleRecipes(context, target.slot)) {
          const state = stateFromPlan(next, context, plan.seed, [target.id, ...meals.filter((meal) => meal.slot === 'snack' && !meal.locked && meal.status === 'planned').map((meal) => meal.id)], date);
          if (!repeatAllowed(recipe, context, state)) continue;
          registerRecipe(recipe, context, state);
          const trialMeals = meals.map((meal) => meal.id === target.id ? { ...meal, recipeId: recipe.id, servings: 1 } : meal);
          const trial = withDayMeals(next, date, balanceDay(trialMeals, date, context, state));
          const quality = evaluatePlanQuality(trial, context);
          const day = quality.days.find((item) => item.date === date)!;
          const budgetPenalty = quality.budgetCents !== null && quality.estimatedCostCents !== null ? Math.max(0, quality.estimatedCostCents - quality.budgetCents) / 100 : 0;
          const score = dayPenalty(day, context) + budgetPenalty;
          if (score < bestScore - 1e-6) { best = trial; bestScore = score; }
        }
      }
      if (best === next) break;
      next = best;
    }
  }
  return next;
}

/** Rebalances only future unlocked food; completed history and locked amounts are immutable. */
export function rebalancePlan(plan: MealPlan, context: PlannerContext, fromDate: string): MealPlan {
  let next = plan;
  for (const date of planDates(plan).filter((date) => date >= fromDate)) {
    const meals = next.meals.filter((meal) => meal.date === date);
    const state = stateFromPlan(next, context, plan.seed, meals.filter((meal) => meal.slot === 'snack' && !meal.locked && meal.status === 'planned').map((meal) => meal.id), date);
    next = withDayMeals(next, date, balanceDay(meals, date, context, state));
  }
  const quality = evaluatePlanQuality(next, context);
  return { ...next, targets: { kcal: context.targets.kcal, protein: context.targets.protein }, warnings: quality.warnings, estimatedCostCents: quality.estimatedCostCents ?? undefined };
}
