import type { MealPlan, PantryItem, Recipe } from '../../types/project73';
import { scaleRecipe, type IngredientLookup } from './recipeMath';
import { convertAmount } from './units';

/** Indicative house-brand pack assumptions, NOT live Picnic prices or an offer. Coverage is edible. */
export const REFERENCE_PACKS: Record<string, { amount: number; cents: number }> = {
  steak: { amount: 200, cents: 599 }, citroen: { amount: 3, cents: 149 },
  ...Object.fromEntries(['zout', 'peper', 'paprikapoeder', 'knoflookpoeder', 'uienpoeder', 'oregano', 'basilicum', 'tijm', 'rozemarijn', 'dragon', 'komijn', 'chilipoeder', 'kerrie', 'gerookt_paprikapoeder'].map((id) => [id, { amount: 30, cents: 149 }])),
  harissa: { amount: 70, cents: 179 }, bloem: { amount: 1000, cents: 99 },
  kipfilet: { amount: 400, cents: 549 }, zalmfilet: { amount: 250, cents: 599 }, rundergehakt: { amount: 300, cents: 399 }, tonijn: { amount: 110, cents: 149 },
  eieren: { amount: 10, cents: 299 }, magere_kwark: { amount: 1000, cents: 199 }, skyr: { amount: 1000, cents: 299 }, cottage_cheese: { amount: 200, cents: 119 }, halfvolle_melk: { amount: 1000, cents: 119 }, whey: { amount: 500, cents: 1799 },
  havermout: { amount: 500, cents: 89 }, volkorenbrood: { amount: 20, cents: 169 }, volkoren_wraps: { amount: 8, cents: 149 }, rijst: { amount: 1000, cents: 179 }, zilvervliesrijst: { amount: 1000, cents: 179 }, volkoren_pasta: { amount: 500, cents: 99 },
  krieltjes: { amount: 1000, cents: 199 }, zoete_aardappel: { amount: 1000, cents: 249 }, broccoli: { amount: 500, cents: 139 }, bimi: { amount: 200, cents: 229 }, wokgroente: { amount: 750, cents: 199 }, sperziebonen: { amount: 750, cents: 169 },
  paprika: { amount: 480, cents: 199 }, ui: { amount: 1000, cents: 99 }, tomaat: { amount: 500, cents: 149 }, komkommer: { amount: 350, cents: 89 }, sla: { amount: 150, cents: 99 }, spinazie: { amount: 450, cents: 119 }, wortel: { amount: 1000, cents: 119 },
  aardbeien: { amount: 500, cents: 249 }, blauwe_bessen: { amount: 500, cents: 299 }, banaan: { amount: 6, cents: 159 }, appel: { amount: 6, cents: 199 }, peer: { amount: 4, cents: 199 },
  hummus: { amount: 200, cents: 119 }, tzatziki: { amount: 200, cents: 119 }, passata: { amount: 500, cents: 69 }, kidneybonen: { amount: 240, cents: 79 }, kikkererwten: { amount: 240, cents: 79 }, linzen: { amount: 265, cents: 89 }, mais: { amount: 200, cents: 79 },
  kaas_30: { amount: 200, cents: 219 }, olijfolie: { amount: 460, cents: 549 }, sojasaus: { amount: 150, cents: 129 }, kruiden: { amount: 40, cents: 99 }, knoflook: { amount: 100, cents: 69 },
  tofu: { amount: 375, cents: 199 }, ongezouten_noten: { amount: 200, cents: 249 }, pindakaas: { amount: 350, cents: 199 }, pure_chocolade: { amount: 100, cents: 149 },
};

export function indicativeRecipeCost(recipe: Recipe, lookup: IngredientLookup, alreadyUsed: Set<string> = new Set(), pantryIds: string[] = []) {
  return scaleRecipe(recipe, 1, lookup).reduce((sum, item) => {
    const pack = REFERENCE_PACKS[item.ingredient.id];
    if (!pack || item.optional || item.ingredient.staple || pantryIds.includes(item.ingredient.id)) return sum;
    const used = item.amount / pack.amount * pack.cents;
    return sum + used + (alreadyUsed.has(item.ingredient.id) ? 0 : pack.cents * 0.35);
  }, 0);
}

export function estimatePlanCost(plan: Pick<MealPlan, 'meals'>, recipes: Map<string, Recipe>, lookup: IngredientLookup, options: { pantry?: PantryItem[]; staplesAtHome?: boolean } = {}) {
  const amounts = new Map<string, number>();
  for (const meal of plan.meals) {
    if (meal.status === 'skipped' || meal.status === 'replaced') continue;
    const recipe = recipes.get(meal.recipeId);
    if (!recipe) continue;
    for (const item of scaleRecipe(recipe, meal.servings, lookup)) {
      if (item.optional || (options.staplesAtHome !== false && item.ingredient.staple)) continue;
      amounts.set(item.ingredient.id, (amounts.get(item.ingredient.id) ?? 0) + item.amount);
    }
  }
  const unknownIngredientIds: string[] = [];
  const lines: Array<{ ingredientId: string; packs: number; costCents: number }> = [];
  for (const [id, amount] of amounts) {
    const ingredient = lookup(id);
    const pantryAmount = ingredient ? (options.pantry ?? []).filter((item) => item.ingredientId === id).reduce((sum, item) => sum + (convertAmount(item.amount, item.unit, ingredient.unit, ingredient) ?? 0), 0) : 0;
    const need = Math.max(0, amount - pantryAmount);
    if (need <= 0) continue;
    const pack = REFERENCE_PACKS[id];
    if (!pack) { unknownIngredientIds.push(id); continue; }
    const packs = Math.ceil(need / pack.amount - 1e-9);
    lines.push({ ingredientId: id, packs, costCents: packs * pack.cents });
  }
  return { costCents: unknownIngredientIds.length ? null : lines.reduce((sum, item) => sum + item.costCents, 0), knownCostCents: lines.reduce((sum, item) => sum + item.costCents, 0), unknownIngredientIds, lines, source: 'reference_estimate' as const };
}
