import type { PlannedMeal, Recipe } from '../../types/project73';
import { nutritionBaseAmount, scaleRecipe, type IngredientLookup } from './recipeMath';

/** Food-group amounts are separate from macro arithmetic: beans do not replace vegetables. */
export interface FoodGroupTotals {
  vegetablesGrams: number;
  fruitGrams: number;
  legumesGrams: number;
  nutsGrams: number;
  wholegrainGrams: number;
  fishGrams: number;
  oilyFishGrams: number;
  meatGrams: number;
  redMeatGrams: number;
  flexibleKcal: number;
}

export const EMPTY_FOOD_GROUPS: FoodGroupTotals = { vegetablesGrams: 0, fruitGrams: 0, legumesGrams: 0, nutsGrams: 0, wholegrainGrams: 0, fishGrams: 0, oilyFishGrams: 0, meatGrams: 0, redMeatGrams: 0, flexibleKcal: 0 };
const LEGUMES = new Set(['kidneybonen', 'kikkererwten', 'linzen']);
const NUTS = new Set(['ongezouten_noten', 'pindakaas']);
const WHOLEGRAINS = new Set(['havermout', 'volkorenbrood', 'volkoren_wraps', 'volkoren_pasta', 'zilvervliesrijst']);

export function recipeFoodGroups(recipe: Recipe, servings: number, lookup: IngredientLookup): FoodGroupTotals {
  const totals = { ...EMPTY_FOOD_GROUPS };
  for (const item of scaleRecipe(recipe, servings, lookup)) {
    if (item.optional) continue;
    const ingredient = item.ingredient;
    const grams = nutritionBaseAmount(ingredient, item.amount);
    if (ingredient.category === 'fruit') totals.fruitGrams += grams;
    else if (ingredient.isFruitOrVegetable && !LEGUMES.has(ingredient.id)) totals.vegetablesGrams += grams;
    if (LEGUMES.has(ingredient.id)) totals.legumesGrams += grams;
    if (NUTS.has(ingredient.id)) totals.nutsGrams += grams;
    if (WHOLEGRAINS.has(ingredient.id)) totals.wholegrainGrams += grams;
    if (ingredient.diet.includes('vis')) totals.fishGrams += grams;
    if (ingredient.id === 'zalmfilet') totals.oilyFishGrams += grams;
    if (ingredient.diet.includes('vlees') || ingredient.diet.includes('gevogelte')) totals.meatGrams += grams;
    if (ingredient.diet.includes('rund') || ingredient.diet.includes('varken')) totals.redMeatGrams += grams;
    if (recipe.tags.includes('genietmoment') && ingredient.id === 'pure_chocolade') totals.flexibleKcal += ingredient.per100.kcal * grams / 100;
  }
  return totals;
}

export function addFoodGroups(groups: FoodGroupTotals[]): FoodGroupTotals {
  const result = { ...EMPTY_FOOD_GROUPS };
  for (const group of groups) for (const key of Object.keys(result) as Array<keyof FoodGroupTotals>) result[key] += group[key];
  return result;
}

export function mealFoodGroups(meals: Pick<PlannedMeal, 'recipeId' | 'servings'>[], recipes: Map<string, Recipe>, lookup: IngredientLookup) {
  return addFoodGroups(meals.flatMap((meal) => {
    const recipe = recipes.get(meal.recipeId);
    return recipe ? [recipeFoodGroups(recipe, meal.servings, lookup)] : [];
  }));
}
