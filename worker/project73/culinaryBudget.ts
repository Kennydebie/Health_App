import { getIngredient } from '../../src/data/project73/ingredients';
import { budgetCategory } from '../../src/lib/foodPlanner/budget';
import { daysBetween } from '../../src/lib/foodPlanner/schedule';
import type { CulinaryDiscovery, CulinaryPremium } from '../../src/types/culinary';
import type { MealPlan } from '../../src/types/project73';
import type { ShoppingItem, ShoppingPlan } from '../../src/types/shopping';

const PREMIUM_MIN_SCORE = 75;
const PREMIUM_INTERVAL_DAYS = 14;
const premiumCap = (budgetCents: number) => Math.min(500, Math.floor(budgetCents * 0.1));

export function considerCulinaryPremium(options: {
  date: string;
  discovery?: CulinaryDiscovery;
  plan: MealPlan;
  items: ShoppingItem[];
  foodDrinkCostCents: number;
  budgetCents: number;
  previousAwardDates: string[];
}): CulinaryPremium | undefined {
  const { date, discovery, plan, items, foodDrinkCostCents, budgetCents, previousAwardDates } = options;
  const cents = foodDrinkCostCents - budgetCents;
  if (!discovery || discovery.score < PREMIUM_MIN_SCORE || cents <= 0 || cents > premiumCap(budgetCents)) return undefined;
  if (previousAwardDates.some((earlier) => Math.abs(daysBetween(earlier, date)) < PREMIUM_INTERVAL_DAYS)) return undefined;
  const mealIds = new Set(plan.meals.filter((meal) => meal.recipeId === discovery.recipeId && meal.slot === 'dinner' && !meal.fromFreezerId).map((meal) => meal.id));
  const distinctDishPackages = items.filter((item) => item.status === 'matched' && budgetCategory(item.ingredientId, getIngredient) === 'food'
    && item.meals.length && item.meals.every((meal) => mealIds.has(meal.mealId))).reduce((sum, item) => sum + item.costCents, 0);
  if (distinctDishPackages < cents) return undefined;
  return { date, cents, name: discovery.name, recipeId: discovery.recipeId, maxFoodDrinkCents: foodDrinkCostCents };
}

/** Re-use only a server-recorded award for the same menu, still within today's budget settings. */
export function shoppingCulinaryPremium(premium: CulinaryPremium | undefined, cycleStart: string, plan: MealPlan, budgetCents: number): ShoppingPlan['culinaryPremium'] {
  if (!premium || premium.date !== cycleStart || premium.maxFoodDrinkCents <= budgetCents || premium.maxFoodDrinkCents > budgetCents + premiumCap(budgetCents)) return undefined;
  if (!plan.meals.some((meal) => meal.recipeId === premium.recipeId && meal.slot === 'dinner' && meal.status !== 'skipped' && meal.status !== 'replaced')) return undefined;
  return { maxFoodDrinkCents: premium.maxFoodDrinkCents, recipeId: premium.recipeId, cycleStart };
}
