import { dayTotals } from '../project73/mealPlanner';
import type { MealPlan, Recipe } from '../../types/project73';
import type { IngredientRequirement, ShoppingItem } from '../../types/shopping';
import { budgetCategory } from './budget';
import { cycleEligible, replaceCycleMeal, type CyclePlannerInput } from './cyclePlanner';

/**
 * Budget fixer: when the priced list is over budget, swap one dinner for a cheaper one. Prices
 * always come from matched packages (real Picnic, or the demo catalogue in demo mode); an
 * ingredient without a matched package is priced by a fresh product search first, never guessed.
 * A swap must keep that day within 10% of the kcal target and at least 90% of the protein target,
 * and never touches eaten, locked, frozen, leftover or treat meals.
 */

export const MAX_BUDGET_SWAPS = 2;
/** Candidates priced per swap round, and the most ingredients a candidate may still need priced. */
const MAX_CANDIDATES = 6;
const MAX_MISSING_PER_CANDIDATE = 3;
const MIN_SAVING_CENTS = 50;

function packCost(item: ShoppingItem) {
  const packs = item.lines.reduce((sum, line) => sum + line.count, 0);
  if (item.status !== 'matched' || packs <= 0 || item.purchasedAmount <= 0) return null;
  return { coveragePerPack: item.purchasedAmount / packs, centsPerPack: item.costCents / packs };
}

function pricedLines(requirements: IngredientRequirement[], items: ShoppingItem[], lookup: CyclePlannerInput['lookup']) {
  const byId = new Map(items.map((item) => [item.ingredientId, item]));
  let known = 0;
  const missing: IngredientRequirement[] = [];
  for (const requirement of requirements) {
    if (requirement.netAmount <= 0 || budgetCategory(requirement.ingredientId, lookup) === 'household') continue;
    const item = byId.get(requirement.ingredientId);
    // Spices and basics come from stock (or are asked about); they do not decide the budget.
    if (item?.status === 'staple_at_home' || item?.status === 'covered_by_pantry' || (!item && requirement.staple)) continue;
    const cost = item ? packCost(item) : null;
    if (!cost) { missing.push(requirement); continue; }
    known += Math.ceil(requirement.netAmount / cost.coveragePerPack - 1e-9) * cost.centsPerPack;
  }
  return { known: Math.round(known), missing };
}

/** Food + drink cost of a list at the matched package prices; Infinity when something is unpriced. */
export function priceRequirements(requirements: IngredientRequirement[], items: ShoppingItem[], lookup: CyclePlannerInput['lookup']): number {
  const { known, missing } = pricedLines(requirements, items, lookup);
  return missing.length ? Number.POSITIVE_INFINITY : known;
}

export interface SwapCandidate { plan: MealPlan; mealId: string; fromRecipeId: string; toRecipeId: string; requirements: IngredientRequirement[]; missing: IngredientRequirement[] }

/** Dinner swaps that keep the day's targets, cheapest known part first. */
export function swapCandidates(plan: MealPlan, input: CyclePlannerInput, items: ShoppingItem[], requirementsFor: (plan: MealPlan) => IngredientRequirement[]): SwapCandidate[] {
  const recipes = new Map<string, Recipe>(input.recipes.map((recipe) => [recipe.id, recipe]));
  const base = pricedLines(requirementsFor(plan), items, input.lookup);
  if (base.missing.length) return [];
  const withinTargets = (trial: MealPlan, date: string) => {
    const totals = dayTotals(trial.meals.filter((meal) => meal.date === date), recipes, input.lookup, input.overrides);
    return Math.abs(totals.kcal - input.targets.kcal) <= input.targets.kcal * 0.1 && totals.protein >= input.targets.protein * 0.9;
  };
  const found: Array<SwapCandidate & { known: number }> = [];
  for (const meal of plan.meals) {
    const current = recipes.get(meal.recipeId);
    if (meal.slot !== 'dinner' || meal.status !== 'planned' || meal.locked || meal.fromFreezerId || meal.leftoverOfMealId || current?.treat) continue;
    for (const candidate of cycleEligible(input, 'dinner')) {
      if (candidate.id === meal.recipeId) continue;
      const trial = replaceCycleMeal(plan, meal.id, input, candidate.id);
      if (trial.recipeId !== candidate.id || !withinTargets(trial.plan, meal.date)) continue;
      const requirements = requirementsFor(trial.plan);
      const priced = pricedLines(requirements, items, input.lookup);
      if (priced.missing.length > MAX_MISSING_PER_CANDIDATE || priced.known >= base.known) continue;
      found.push({ plan: trial.plan, mealId: meal.id, fromRecipeId: meal.recipeId, toRecipeId: candidate.id, requirements, missing: priced.missing, known: priced.known });
    }
  }
  return found.sort((a, b) => a.known - b.known || a.missing.length - b.missing.length).slice(0, MAX_CANDIDATES);
}

export interface BudgetSwap extends SwapCandidate { savingCents: number }

/** Picks the cheapest fully priced candidate that saves at least €0,50. */
export function bestBudgetSwap(plan: MealPlan, candidates: SwapCandidate[], items: ShoppingItem[], requirementsFor: (plan: MealPlan) => IngredientRequirement[], lookup: CyclePlannerInput['lookup']): BudgetSwap | null {
  const baseCost = priceRequirements(requirementsFor(plan), items, lookup);
  if (!Number.isFinite(baseCost)) return null;
  let best: BudgetSwap | null = null;
  for (const candidate of candidates) {
    const saving = baseCost - priceRequirements(candidate.requirements, items, lookup);
    if (saving >= MIN_SAVING_CENTS && (!best || saving > best.savingCents)) best = { ...candidate, savingCents: saving };
  }
  return best;
}
