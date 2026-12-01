import type { MealPlan, MealSlot, PlannedMeal, Recipe, NutritionTotals } from '../../types/project73';
import { addTotals, mealNutrition, nutritionBaseAmount, scaleRecipe, type IngredientLookup, type NutritionOverrides } from '../project73/recipeMath';
import { mealId, SLOT_ORDER } from '../project73/mealPlanner';
import { addDays } from '../project73/weightTrend';

/** Planning tolerances are configurable app policies, not a diagnosis or guaranteed intake. */
export const DEFAULT_NUTRITION_TARGETS = { kcal: 1850, protein: 150, fiber: 30, fruitGrams: 200, vegetablesGrams: 250 };
export interface NutritionTargets { kcal: number; protein: number; fiber?: number; fruitGrams?: number; vegetablesGrams?: number }
export interface FoodGroups { fruitGrams: number; vegetablesGrams: number; wholegrainGrams: number; legumesGrams: number; healthyFatGrams: number }
export interface NutritionIssue { code: string; date: string; severity: 'warning' | 'error'; message: string }
export interface NutritionDayValidation extends NutritionTotals, FoodGroups {
  date: string; slots: Record<MealSlot, number>; mainMeals: number; issues: NutritionIssue[]; valid: boolean; score: number;
}
export interface NutritionValidationReport {
  days: NutritionDayValidation[]; valid: boolean; score: number; issues: NutritionIssue[];
  targets: Required<NutritionTargets>; legumeDays: number; wholegrainDays: number; estimated: boolean;
}

const LEGUMES = new Set(['kidneybonen', 'kikkererwten', 'zwarte_bonen', 'witte_bonen', 'linzen', 'rode_linzen']);
const WHOLEGRAIN = new Set(['havermout', 'volkorenbrood', 'volkoren_wraps', 'volkoren_pasta', 'zilvervliesrijst', 'bulgur', 'couscous', 'quinoa', 'pita']);
const HEALTHY_FAT = new Set(['olijfolie', 'walnoten', 'ongezouten_noten', 'amandelen', 'pindakaas', 'chiazaad', 'tahin', 'avocado']);
const NOT_VEGETABLE = new Set(['krieltjes', 'aardappelen', 'zoete_aardappel', 'citroen', 'limoen']);

export function foodGroups(recipe: Recipe, servings: number, lookup: IngredientLookup): FoodGroups {
  const group: FoodGroups = { fruitGrams: 0, vegetablesGrams: 0, wholegrainGrams: 0, legumesGrams: 0, healthyFatGrams: 0 };
  for (const item of scaleRecipe(recipe, servings, lookup)) {
    if (item.optional) continue;
    const ingredient = item.ingredient;
    const grams = nutritionBaseAmount(ingredient, item.amount);
    // Lemon juice/herb garnish does not stand in for two pieces of fruit. Beans are a separate group.
    if (ingredient.category === 'fruit' && !['citroen', 'limoen'].includes(ingredient.id)) group.fruitGrams += grams;
    else if (ingredient.isFruitOrVegetable && !LEGUMES.has(ingredient.id) && !NOT_VEGETABLE.has(ingredient.id)) group.vegetablesGrams += grams;
    if (LEGUMES.has(ingredient.id)) group.legumesGrams += ingredient.id === 'rode_linzen' ? grams * 2.5 : grams;
    if (WHOLEGRAIN.has(ingredient.id)) group.wholegrainGrams += grams;
    if (HEALTHY_FAT.has(ingredient.id)) group.healthyFatGrams += grams * ingredient.per100.fat / 100;
  }
  return group;
}

function sumGroups(groups: FoodGroups[]) {
  return groups.reduce((sum, group) => ({ fruitGrams: sum.fruitGrams + group.fruitGrams, vegetablesGrams: sum.vegetablesGrams + group.vegetablesGrams, wholegrainGrams: sum.wholegrainGrams + group.wholegrainGrams, legumesGrams: sum.legumesGrams + group.legumesGrams, healthyFatGrams: sum.healthyFatGrams + group.healthyFatGrams }), { fruitGrams: 0, vegetablesGrams: 0, wholegrainGrams: 0, legumesGrams: 0, healthyFatGrams: 0 });
}

export function nutritionDay(date: string, meals: PlannedMeal[], recipes: Map<string, Recipe>, lookup: IngredientLookup, overrides: NutritionOverrides = {}): Omit<NutritionDayValidation, 'issues' | 'valid' | 'score'> {
  const totals: NutritionTotals[] = []; const groups: FoodGroups[] = [];
  const slots: Record<MealSlot, number> = { breakfast: 0, lunch: 0, dinner: 0, snack: 0 };
  const selected = meals.filter((meal) => meal.date === date && meal.status !== 'skipped' && meal.status !== 'replaced');
  for (const meal of selected) {
    const recipe = recipes.get(meal.recipeId);
    if (!recipe) continue;
    const nutrition = mealNutrition(recipe, meal.servings, lookup, overrides).totals;
    totals.push(nutrition); groups.push(foodGroups(recipe, meal.servings, lookup)); slots[meal.slot] += nutrition.kcal;
  }
  return { ...addTotals(totals), ...sumGroups(groups), date, slots, mainMeals: new Set(selected.filter((meal) => meal.slot !== 'snack').map((meal) => meal.slot)).size };
}

function targetValues(targets: NutritionTargets): Required<NutritionTargets> {
  return { ...DEFAULT_NUTRITION_TARGETS, ...targets };
}

export function nutritionDayPenalty(day: ReturnType<typeof nutritionDay>, inputTargets: NutritionTargets) {
  const targets = targetValues(inputTargets);
  const calorieDeviation = Math.abs(day.kcal - targets.kcal) / Math.max(1, targets.kcal);
  return calorieDeviation * 3 + Math.max(0, calorieDeviation - 0.045) * 55
    + Math.max(0, targets.protein * 0.97 - day.protein) / targets.protein * 25
    + Math.max(0, day.protein - targets.protein * 1.15) / targets.protein * 1.5
    + Math.max(0, targets.fiber - day.fiber) / targets.fiber * 4
    + Math.max(0, targets.fruitGrams - day.fruitGrams) / targets.fruitGrams * 7
    + Math.max(0, targets.vegetablesGrams - day.vegetablesGrams) / targets.vegetablesGrams * 7
    + (day.wholegrainGrams < 25 ? 0.5 : 0) + (day.healthyFatGrams < 5 ? 0.3 : 0)
    + Math.max(0, day.slots.lunch / targets.kcal - 0.35) * 35
    + Math.max(0, day.slots.breakfast / targets.kcal - 0.35) * 20
    + Math.max(0, day.slots.dinner / targets.kcal - 0.45) * 20;
}

export function validatePlanNutrition(plan: MealPlan, recipes: Map<string, Recipe>, lookup: IngredientLookup, targets: NutritionTargets, overrides: NutritionOverrides = {}): NutritionValidationReport {
  const target = targetValues(targets);
  const days = Array.from({ length: plan.days }, (_, index) => addDays(plan.startDate, index)).map((date): NutritionDayValidation => {
    const day = nutritionDay(date, plan.meals, recipes, lookup, overrides);
    const issues: NutritionIssue[] = [];
    const issue = (code: string, message: string, severity: NutritionIssue['severity'] = 'warning') => issues.push({ code, date, message, severity });
    if (day.mainMeals !== 3) issue('missing_meal', 'Ontbijt, lunch of avondeten ontbreekt.', 'error');
    if (Math.abs(day.kcal - target.kcal) > target.kcal * 0.05) issue('calories', `${Math.round(day.kcal)} kcal wijkt meer dan 5% af van je ingestelde ${target.kcal} kcal.`, 'error');
    if (day.protein < target.protein * 0.95) issue('protein', `${Math.round(day.protein)} g eiwit blijft onder je plandoel van ${target.protein} g.`, 'error');
    if (day.fruitGrams < target.fruitGrams) issue('fruit', `Nog ${Math.ceil(target.fruitGrams - day.fruitGrams)} g fruit nodig voor twee porties.`, 'error');
    if (day.vegetablesGrams < target.vegetablesGrams) issue('vegetables', `Nog ${Math.ceil(target.vegetablesGrams - day.vegetablesGrams)} g groente nodig.`, 'error');
    if (day.fiber < target.fiber) issue('fiber', `${Math.round(day.fiber)} g vezels; het plandoel is ${target.fiber} g.`);
    if (day.wholegrainGrams < 25) issue('wholegrain', 'Er staat weinig volkoren op deze dag.');
    if (day.healthyFatGrams < 5) issue('healthy_fat', 'Voeg een kleine portie noten, zaden of onverzadigde olie toe.');
    if (day.slots.lunch > target.kcal * 0.35) issue('large_lunch', `Lunch bevat ${Math.round(day.slots.lunch)} kcal (${Math.round(day.slots.lunch / target.kcal * 100)}% van je dagdoel).`, day.slots.lunch > target.kcal * 0.4 ? 'error' : 'warning');
    const unknown = plan.meals.filter((meal) => meal.date === date).flatMap((meal) => { const recipe = recipes.get(meal.recipeId); return !recipe ? [meal.recipeId] : recipe.ingredients.filter((item) => !lookup(item.ingredientId)).map((item) => item.ingredientId); });
    if (unknown.length) issue('unknown_ingredient', 'Onbekende ingrediënten: voedingscontrole is onvolledig.', 'error');
    return { ...day, issues, valid: !issues.some((item) => item.severity === 'error'), score: Math.max(0, Math.round(100 - nutritionDayPenalty(day, target) * 10)) };
  });
  const issues = days.flatMap((day) => day.issues);
  const legumeDays = days.filter((day) => day.legumesGrams >= 75).length;
  if (!legumeDays && plan.days >= 3) issues.push({ date: plan.startDate, code: 'legumes', severity: 'warning', message: 'Deze cyclus mist een maaltijd met peulvruchten; neem die in een volgende keuze mee.' });
  return { days, issues, valid: days.every((day) => day.valid), score: days.length ? Math.round(days.reduce((sum, day) => sum + day.score, 0) / days.length) : 0, targets: target, legumeDays, wholegrainDays: days.filter((day) => day.wholegrainGrams >= 25).length, estimated: plan.meals.some((meal) => { const recipe = recipes.get(meal.recipeId); return recipe && mealNutrition(recipe, meal.servings, lookup, overrides).hasEstimates; }) };
}

export interface BalanceNutritionInput {
  date: string; meals: PlannedMeal[]; recipes: Recipe[]; snackRecipes: Recipe[];
  lookup: IngredientLookup; targets: NutritionTargets; overrides?: NutritionOverrides;
  snacksPerDay: number; usedSnackCounts?: Map<string, number>; preferredSnackIds?: string[];
  boughtIds?: Set<string>; packageReuseWeight?: number;
  portionFactor?: number;
}

/** Independent meal portions prevent a calorie-dense wrap growing to an 841-kcal lunch. */
export function balanceNutritionDay(input: BalanceNutritionInput): PlannedMeal[] {
  const recipes = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
  const fixed = input.meals.filter((meal) => meal.locked || meal.status !== 'planned' || meal.fromFreezerId);
  const flexible = input.meals.filter((meal) => !fixed.includes(meal) && meal.slot !== 'snack');
  const snackCount = Math.max(0, Math.min(2, input.snacksPerDay) - fixed.filter((meal) => meal.slot === 'snack').length);
  const snackOptions = input.snackRecipes;
  const combinations: Recipe[][] = [[]];
  if (snackCount >= 1) for (const recipe of snackOptions) combinations.push([recipe]);
  if (snackCount >= 2) for (let a = 0; a < snackOptions.length; a += 1) for (let b = a + 1; b < snackOptions.length; b += 1) combinations.push([snackOptions[a], snackOptions[b]]);
  const totalsCache = new Map<string, { totals: NutritionTotals; groups: FoodGroups }>();
  const mealValues = (recipeId: string, servings: number) => {
    const key = `${recipeId}:${servings}`;
    if (!totalsCache.has(key)) {
      const recipe = recipes.get(recipeId)!;
      totalsCache.set(key, { totals: mealNutrition(recipe, servings, input.lookup, input.overrides).totals, groups: foodGroups(recipe, servings, input.lookup) });
    }
    return totalsCache.get(key)!;
  };
  const evaluation = (meals: PlannedMeal[]) => {
    const totals = meals.map((meal) => mealValues(meal.recipeId, meal.servings));
    const slots: Record<MealSlot, number> = { breakfast: 0, lunch: 0, dinner: 0, snack: 0 };
    meals.forEach((meal, index) => { slots[meal.slot] += totals[index].totals.kcal; });
    const day = { ...addTotals(totals.map((entry) => entry.totals)), ...sumGroups(totals.map((entry) => entry.groups)), date: input.date, slots, mainMeals: 3 };
    const produceVolume = Math.min(1, (day.fruitGrams + day.vegetablesGrams) / 850);
    return nutritionDayPenalty(day, input.targets) - produceVolume * ((input.portionFactor ?? 1) - 1) * 6;
  };
  const shares: Record<MealSlot, number> = { breakfast: 0.25, lunch: 0.29, dinner: 0.34, snack: 0.12 };
  const round = (value: number) => Math.round(Math.max(0.65, Math.min(1.7, value)) * 20) / 20;
  let best: { meals: PlannedMeal[]; combo: Recipe[]; score: number } | null = null;
  for (const combo of combinations) {
    const repeats = combo.reduce((sum, recipe) => sum + (input.usedSnackCounts?.get(recipe.id) ?? 0), 0);
    const extraProducts = combo.filter((recipe) => !input.preferredSnackIds?.includes(recipe.id)).length;
    const newPackages = new Set(combo.flatMap((recipe) => recipe.ingredients.filter((item) => !item.optional && !input.lookup(item.ingredientId)?.staple && !input.boughtIds?.has(item.ingredientId)).map((item) => item.ingredientId))).size;
    const snackPenalty = repeats * 0.025 + extraProducts * 0.01 + newPackages * (input.packageReuseWeight ?? 0) * 0.22;
    const snacks = combo.map((recipe, index) => ({ id: `balanced_snack_${index}`, date: input.date, slot: 'snack' as const, recipeId: recipe.id, servings: 1, locked: false, status: 'planned' as const, order: SLOT_ORDER.snack + index, updatedAt: '' }));
    const fixedKcal = [...fixed, ...snacks].reduce((sum, meal) => sum + mealValues(meal.recipeId, meal.servings).totals.kcal, 0);
    const remaining = Math.max(0, input.targets.kcal - fixedKcal);
    const shareTotal = flexible.reduce((sum, meal) => sum + shares[meal.slot], 0);
    let trial = [...fixed, ...flexible.map((meal) => {
      const kcal = mealValues(meal.recipeId, 1).totals.kcal;
      const allowed = remaining * shares[meal.slot] / Math.max(0.01, shareTotal);
      return { ...meal, servings: round(allowed / Math.max(1, kcal)) };
    }), ...snacks];
    let score = evaluation(trial);
    // Coordinate descent over practical 0.05 portions. All evaluations recalculate kitchen-rounded grams.
    for (let pass = 0; pass < 3; pass += 1) for (const meal of flexible) {
      const current = trial.find((entry) => entry.id === meal.id)!;
      let chosen = trial; let chosenScore = score;
      for (const delta of [-0.2, -0.1, -0.05, 0.05, 0.1, 0.2]) {
        const candidate = trial.map((entry) => entry.id === meal.id ? { ...entry, servings: round(current.servings + delta) } : entry);
        const candidateScore = evaluation(candidate);
        if (candidateScore < chosenScore - 1e-8) { chosen = candidate; chosenScore = candidateScore; }
      }
      trial = chosen; score = chosenScore;
    }
    if (!best || score + snackPenalty < best.score) best = { meals: trial, combo, score: score + snackPenalty };
  }
  const result = best?.meals ?? input.meals;
  const oldSnacks = input.meals.filter((meal) => meal.slot === 'snack' && !fixed.includes(meal));
  return result.map((meal) => {
    if (!meal.id.startsWith('balanced_snack_')) return meal;
    const previous = oldSnacks.find((entry) => entry.recipeId === meal.recipeId);
    const index = Number(meal.id.split('_').at(-1));
    const id = previous?.id ?? mealId();
    return { ...meal, id, order: SLOT_ORDER.snack + fixed.filter((entry) => entry.slot === 'snack').length + index, updatedAt: previous?.updatedAt ?? new Date().toISOString() };
  }).sort((a, b) => a.order - b.order);
}
