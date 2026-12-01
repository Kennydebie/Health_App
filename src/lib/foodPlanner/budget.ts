import type { BudgetSummary } from '../../types/foodPlanner';
import type { CartSnapshot, ShoppingItem, ShoppingPlan } from '../../types/shopping';
import type { IngredientLookup } from '../project73/recipeMath';

/**
 * Budget Optimization: deterministic cost split. Food and drinks share the cycle budget
 * (default €60); household products are shown separately and never count toward it.
 */

export type BudgetCategory = 'food' | 'drinks' | 'household';

export function budgetCategory(ingredientId: string, lookup: IngredientLookup): BudgetCategory {
  const category = lookup(ingredientId)?.category;
  if (category === 'huishouden') return 'household';
  if (category === 'dranken') return 'drinks';
  return 'food';
}

function activeCost(item: ShoppingItem) {
  return item.status === 'matched' ? item.costCents : 0;
}

export function budgetSummary(plan: Pick<ShoppingPlan, 'items' | 'source'>, lookup: IngredientLookup, budgetCents: number, cart?: Pick<CartSnapshot, 'feesCents' | 'depositCents'> | null): BudgetSummary {
  let food = 0;
  let drinks = 0;
  let household = 0;
  let consumedFood = 0;
  for (const item of plan.items) {
    const cost = activeCost(item);
    const category = budgetCategory(item.ingredientId, lookup);
    if (category === 'household') household += cost;
    else if (category === 'drinks') drinks += cost;
    else {
      food += cost;
      consumedFood += item.status === 'matched' ? item.consumedCostCents : 0;
    }
  }
  const fees = cart?.feesCents ?? null;
  const deposit = cart?.depositCents ?? null;
  const foodAndDrinks = food + drinks;
  return {
    foodCents: food,
    drinksCents: drinks,
    foodAndDrinksCents: foodAndDrinks,
    householdCents: household,
    deliveryFeeCents: fees,
    depositCents: deposit,
    totalCents: foodAndDrinks + household + (fees ?? 0) + (deposit ?? 0),
    budgetCents,
    overBudgetCents: Math.max(0, foodAndDrinks - budgetCents),
    consumedFoodCents: consumedFood,
    source: plan.source,
  };
}

/** Plain-Dutch budget line for the dashboard. */
export function budgetMessage(summary: BudgetSummary) {
  const euro = (cents: number) => (cents / 100).toLocaleString('nl-NL', { style: 'currency', currency: 'EUR' });
  const stock = summary.foodCents - summary.consumedFoodCents;
  const stockNote = stock >= 300 ? ` Ongeveer ${euro(stock)} daarvan blijft als voorraad over voor volgende cycli.` : '';
  if (summary.overBudgetCents > 0) return `Eten en drinken: ${euro(summary.foodAndDrinksCents)}, dat is ${euro(summary.overBudgetCents)} boven je budget van ${euro(summary.budgetCents)}.${stockNote}`;
  return `Eten en drinken: ${euro(summary.foodAndDrinksCents)} van ${euro(summary.budgetCents)} budget.${stockNote}`;
}
