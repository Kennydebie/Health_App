import { builtinRecipes } from '../../data/project73/recipes';
import { getIngredient } from '../../data/project73/ingredients';
import type { AppData } from '../../types/models';
import type { MealPlan } from '../../types/project73';
import { consolidateRequirements } from './grocery';
import { extraRequirements, projectConfirmedPantry } from '../foodPlanner/model';

/** The budget covers every full package for the household, not just the food consumed. */
export function shoppingBudgetCents(data: AppData, plan: Pick<MealPlan, 'days'>): number | null {
  if (data.foodPlanner?.settings.enabled) return Math.floor(data.foodPlanner.settings.foodBudgetCents * plan.days / data.foodPlanner.settings.cycleDays);
  const preferences = data.planningPreferences;
  const amount = preferences.groceryBudgetEur;
  if (amount === null) return null;
  const budget = typeof amount === 'number' ? amount : 60;
  const period = preferences.budgetPeriodDays > 0 ? preferences.budgetPeriodDays : 3;
  return Math.max(0, Math.floor(budget * 100 * plan.days / period));
}

export function shoppingRequirements(data: AppData, plan: MealPlan, fromDate: string) {
  const household = Math.max(1, Math.min(12, data.planningPreferences.household || 1));
  const frozen = data.foodPlanner?.settings.enabled ? plan.meals.filter((meal) => {
    if (!meal.freezerMealId) return true;
    const stock = data.foodPlanner.freezer.find((item) => item.id === meal.freezerMealId && item.recipeId === meal.recipeId && item.status === 'available' && item.recommendedUseBy >= meal.date);
    const total = plan.meals.filter((item) => item.freezerMealId === meal.freezerMealId && item.status === 'planned').reduce((sum, item) => sum + item.servings, 0);
    return !stock || stock.portionsRemaining < total;
  }) : plan.meals;
  const householdPlan = { ...plan, meals: frozen.map((meal) => ({ ...meal, servings: meal.servings * household })) };
  const pantry = data.foodPlanner?.settings.enabled ? projectConfirmedPantry(data, fromDate) : data.pantry;
  const meals = consolidateRequirements(householdPlan, new Map([...builtinRecipes, ...data.customRecipes].map((recipe) => [recipe.id, recipe])), getIngredient, pantry, { fromDate, staplesAtHome: data.planningPreferences.staplesAtHome });
  return [...meals, ...(data.foodPlanner?.settings.enabled ? extraRequirements(data, plan.startDate) : [])];
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).filter(([, item]) => item !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}

/**
 * A deterministic freshness identifier, never an authorization token. The server independently
 * rebuilds quantities, restrictions and budget from the signed-in account before acting.
 */
export function shoppingFingerprint(data: AppData, plan: MealPlan, fromDate: string): string {
  const ids = new Set(plan.meals.map((meal) => meal.recipeId));
  const recipes = [...builtinRecipes, ...data.customRecipes].filter((recipe) => ids.has(recipe.id)).map((recipe) => ({ id: recipe.id, ingredients: recipe.ingredients }));
  const ingredients = new Set(recipes.flatMap((recipe) => recipe.ingredients.map((item) => item.ingredientId)));
  const { theme: _theme, preferredFoods: _preferredFoods, ...preferences } = data.planningPreferences;
  const { updatedAt: _updatedAt, ...metabolicSettings } = data.metabolicSettings;
  void _theme; void _preferredFoods; void _updatedAt;
  const input = canonical({
    fromDate,
    plan: { id: plan.id, days: plan.days, startDate: plan.startDate, targets: plan.targets, meals: [...plan.meals].sort((a, b) => a.id.localeCompare(b.id)).map((meal) => ({ id: meal.id, date: meal.date, recipeId: meal.recipeId, servings: meal.servings, status: meal.status, locked: meal.locked, leftoverOfMealId: meal.leftoverOfMealId })) },
    profile: { age: data.profile.age, sex: data.profile.sex, heightCm: data.profile.heightCm, goalWeightKg: data.profile.goalWeightKg, calorieTarget: data.profile.calorieTarget, proteinTarget: data.profile.proteinTarget, carbTarget: data.profile.carbTarget, fatTarget: data.profile.fatTarget },
    metabolicSettings,
    preferences,
    recipes: recipes.sort((a, b) => a.id.localeCompare(b.id)),
    pantry: [...data.pantry].map((item) => ({ ingredientId: item.ingredientId, amount: item.amount, unit: item.unit })).sort((a, b) => a.ingredientId.localeCompare(b.ingredientId)),
    nutrition: Object.fromEntries(Object.entries(data.verifiedNutrition).filter(([id]) => ingredients.has(id)).map(([id, value]) => [id, value.per100])),
    foodPlanner: data.foodPlanner ? { settings: data.foodPlanner.settings, inventory: data.foodPlanner.inventory, freezer: data.foodPlanner.freezer } : null,
  });
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `shopping-v1-${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`;
}
