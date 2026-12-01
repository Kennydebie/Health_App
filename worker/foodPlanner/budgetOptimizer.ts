import { getIngredient } from '../../src/data/project73/ingredients';
import { replaceMeal, eligibleRecipes, evaluatePlanQuality, sameMealFamily } from '../../src/lib/project73/mealPlanner';
import { plannerContext } from '../../src/lib/project73/selectors';
import { shoppingRequirements } from '../../src/lib/project73/shoppingFingerprint';
import { dayIndex } from '../../src/lib/project73/weightTrend';
import type { AppData } from '../../src/types/models';
import type { MealPlan } from '../../src/types/project73';
import type { ShoppingPlan } from '../../src/types/shopping';

/** Price-based swaps only use already matched real packs, then undergo a fresh Picnic quote. */
export function cheaperMealSwap(data: AppData, plan: MealPlan, shopping: ShoppingPlan): MealPlan | null {
  const context = plannerContext(data, plan.startDate);
  const cost = (trial: MealPlan): number => shoppingRequirements(data, trial, trial.startDate).reduce((sum, requirement) => {
    if (requirement.category === 'household' || requirement.netAmount <= 0) return sum;
    const item = shopping.items.find((item) => item.ingredientId === requirement.ingredientId);
    if (!item || item.status !== 'matched' || item.purchasedAmount <= 0) return Infinity;
    const packs = item.lines.reduce((total, line) => total + line.count, 0);
    const coverage = item.purchasedAmount / packs;
    return sum + Math.ceil(requirement.netAmount / coverage - 1e-9) * (item.costCents / packs);
  }, 0);
  let best: MealPlan | null = null;
  let bestCost = cost(plan);
  for (const meal of plan.meals.filter((meal) => meal.status === 'planned' && !meal.locked && meal.slot !== 'snack')) {
    for (const recipe of eligibleRecipes(context, meal.slot)) {
      if (recipe.id === meal.recipeId || recipe.ingredients.some((item) => !getIngredient(item.ingredientId))) continue;
      const recent = [...(context.recentMeals ?? []), ...plan.meals.filter((item) => item.id !== meal.id).map((item) => ({ recipeId: item.recipeId, date: item.date }))];
      if (recent.some((item) => Math.abs(dayIndex(item.date) - dayIndex(meal.date)) < data.foodPlanner.taste.cooldownDays && sameMealFamily(recipe, context.recipes.find((prior) => prior.id === item.recipeId) ?? recipe))) continue;
      const trial = replaceMeal(plan, meal.id, context, plan.seed, recipe.id);
      const quality = evaluatePlanQuality(trial, context);
      if (quality.days.some((day) => day.mainMeals < 3 || Math.abs(day.kcal - data.profile.calorieTarget) > data.profile.calorieTarget * 0.1 || day.protein < data.profile.proteinTarget * 0.9)) continue;
      const price = cost(trial);
      if (price < bestCost - 50) { best = trial; bestCost = price; }
    }
  }
  return best;
}
