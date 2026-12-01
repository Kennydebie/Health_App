import { describe, expect, it } from 'vitest';
import { createInitialData } from '../../data/initialData';
import { BASIC_PRODUCT_IDS, STANDARD_SPICE_IDS } from '../../data/foodPlanner/catalog';
import { allIngredients, getIngredient } from '../../data/project73/ingredients';
import type { AppData } from '../../types/models';
import type { DeliverySlotView, ShoppingItem } from '../../types/shopping';
import { migrateAppData } from '../appDataMigration';
import { consolidateRequirements } from '../project73/grocery';
import { allRecipes } from '../project73/selectors';
import { addDays } from '../project73/weightTrend';
import { answerQuestion, answerQuestions, completeSpiceSetup, replacePlannerMeal, setStock, setStockMany, submitFeedback } from './actions';
import { budgetCategory, budgetMessage, budgetSummary } from './budget';
import { bestBudgetSwap, priceRequirements, swapCandidates } from './budgetSwap';
import { allRecipes as recipesOf } from '../project73/selectors';
import { plannerInput } from './cycle';
import { createCycle, cycleRequirements, plannerState, withPlanner } from './cycle';
import { proposeDelivery } from './delivery';
import { validateDiscoveredRecipes } from './discovery';
import { freezePortions } from './freezer';
import { upsertInventory } from './inventory';
import { decideRun } from './schedule';
import { DEFAULT_FOOD_PLANNER_SETTINGS } from './state';
import { varietyPenalty } from './variety';

/**
 * Acceptance tests for section 21 of the food planner specification. Cart, delivery approval,
 * checkout and the scheduler are also covered end-to-end in worker/project73/plannerRun.test.ts.
 */

const NOW = new Date('2026-12-01T07:00:00Z');

function fresh(): AppData {
  return migrateAppData(createInitialData() as never);
}

function plan(data: AppData, cycleStart: string, seed = 42, usableFrom: string | null = null) {
  const now = new Date(`${cycleStart}T07:00:00Z`);
  return createCycle(data, { now, cycleStart, trigger: 'scheduled', seed, usableFrom: usableFrom ?? addDays(cycleStart, 1) });
}

/** Marks all meals of the active cycle plan as eaten, so history counts them as eaten. */
function eatAll(data: AppData): AppData {
  return { ...data, mealPlans: data.mealPlans.map((item) => item.status === 'active' ? { ...item, meals: item.meals.map((meal) => ({ ...meal, status: 'eaten' as const, eatenAt: `${meal.date}T19:00:00Z` })) } : item) };
}

function runCycles(count: number, start = '2026-12-01', mutate: (data: AppData, index: number) => AppData = (data) => data) {
  let data = fresh();
  const cycles: ReturnType<typeof plan>[] = [];
  for (let index = 0; index < count; index += 1) {
    const created = plan(mutate(data, index), addDays(start, index * 3), 100 + index);
    cycles.push(created);
    data = eatAll(created.data);
  }
  return { data, cycles };
}

function item(ingredientId: string, costCents: number, consumed = costCents): ShoppingItem {
  return { ingredientId, name: ingredientId, unit: 'g', neededAmount: 1, pantryAmount: 0, netAmount: 1, status: 'matched', lines: [], alternatives: [], purchasedAmount: 1, surplusAmount: 0, costCents, consumedCostCents: consumed, wasteRisk: 'none', manual: false, nutritionVerified: false, meals: [] };
}

function slot(id: string, startIso: string, hours = 2): DeliverySlotView {
  const end = new Date(Date.parse(startIso) + hours * 3_600_000).toISOString();
  return { slotId: id, windowStart: startIso, windowEnd: end, cutOffTime: new Date(Date.parse(startIso) - 2 * 3_600_000).toISOString(), isAvailable: true, isSelected: false, minimumOrderValueCents: 3500, source: 'picnic' };
}

describe('1. complete three-day plan for one person', () => {
  it('plans breakfast, lunch and dinner on three days that meet kcal and protein, with quick and complex dinners and drinks', () => {
    const { plan: mealPlan, result, cycle } = plan(fresh(), '2026-12-01');
    const dates = [...new Set(mealPlan.meals.map((meal) => meal.date))];
    expect(dates).toEqual(['2026-12-02', '2026-12-03', '2026-12-04']);
    for (const date of dates) for (const slotName of ['breakfast', 'lunch', 'dinner'] as const) expect(mealPlan.meals.some((meal) => meal.date === date && meal.slot === slotName)).toBe(true);
    expect(result.dayChecks.every((day) => day.kcalOk && day.proteinOk)).toBe(true);
    const recipes = new Map(allRecipes(fresh()).map((recipe) => [recipe.id, recipe]));
    const dinners = mealPlan.meals.filter((meal) => meal.slot === 'dinner').map((meal) => recipes.get(meal.recipeId)!);
    expect(dinners.filter((recipe) => recipe.totalMinutes <= 30 && recipe.complexity !== 'adventurous').length).toBeGreaterThanOrEqual(2);
    expect(dinners.filter((recipe) => recipe.complexity === 'adventurous').length).toBeLessThanOrEqual(1);
    expect(cycle.drinks[0]).toBe('cola_zero');
    expect(cycle.drinks).toHaveLength(3);
  });
});

describe('2–3. budget of €60 for food and drinks; household products separate', () => {
  it('compares only food + drinks with the budget and reports overruns explicitly', () => {
    const within = budgetSummary({ source: 'picnic', items: [item('kipfilet', 3800), item('cola_zero', 1500), item('vaatwastabletten', 900)] }, getIngredient, 6000, { feesCents: 199, depositCents: 30 });
    expect(budgetCategory('vaatwastabletten', getIngredient)).toBe('household');
    expect(budgetCategory('cola_zero', getIngredient)).toBe('drinks');
    expect(within.foodAndDrinksCents).toBe(5300);
    expect(within.householdCents).toBe(900);
    expect(within.overBudgetCents).toBe(0);
    expect(within.totalCents).toBe(5300 + 900 + 199 + 30);
    const over = budgetSummary({ source: 'picnic', items: [item('kipfilet', 5200), item('cola_zero', 1500), item('vaatwastabletten', 2000)] }, getIngredient, 6000);
    expect(over.overBudgetCents).toBe(700);
    expect(budgetMessage(over)).toMatch(/boven je budget/);
    expect(over.deliveryFeeCents).toBeNull();
  });

  it('swaps a dinner for a cheaper one when over budget, priced only with matched packages', () => {
    const created = plan(fresh(), '2026-12-01');
    const state = plannerState(created.data);
    const input = plannerInput(created.data, state, { startDate: created.plan.startDate, seed: 9, cycleStart: '2026-12-01', recipes: recipesOf(created.data) });
    const requirementsFor = (trial: typeof created.plan) => cycleRequirements(created.data, state, trial, created.cycle, '2026-12-01').requirements;
    // Every current ingredient costs €3 a pack; a candidate that reuses them is cheaper.
    const priced = (ids: string[], cents: number) => ids.map((id) => ({ ...item(id, cents), status: 'matched' as const, purchasedAmount: 10_000, lines: [{ product: {} as never, count: 1, coverage: 10_000 }] }));
    const items = priced(created.requirements.map((requirement) => requirement.ingredientId), 300);
    const candidates = swapCandidates(created.plan, input, items, requirementsFor);
    expect(candidates.length).toBeGreaterThan(0);
    // Missing ingredients are priced by a search first (here: cheap packs); never guessed.
    const missing = [...new Set(candidates.flatMap((candidate) => candidate.missing.map((requirement) => requirement.ingredientId)))];
    const unpriced = candidates.find((candidate) => candidate.missing.length);
    if (unpriced) expect(priceRequirements(unpriced.requirements, items, getIngredient)).toBe(Number.POSITIVE_INFINITY);
    const swap = bestBudgetSwap(created.plan, candidates, [...items, ...priced(missing, 50)], requirementsFor, getIngredient)!;
    expect(swap.savingCents).toBeGreaterThanOrEqual(50);
    const before = created.plan.meals.find((meal) => meal.id === swap.mealId)!;
    expect(before.slot).toBe('dinner');
    expect(swap.plan.meals.find((meal) => meal.id === swap.mealId)?.recipeId).toBe(swap.toRecipeId);
    // Other days stay as planned.
    const otherDays = (meals: typeof created.plan.meals) => meals.filter((meal) => meal.date !== before.date && meal.leftoverOfMealId !== before.id).map((meal) => meal.recipeId);
    expect(otherDays(swap.plan.meals)).toEqual(otherDays(created.plan.meals));
  });

  it('adds household products only when they are probably running out', () => {
    const data = fresh();
    const state = plannerState(data);
    const old = '2026-09-01T10:00:00Z';
    const inventory = upsertInventory(upsertInventory(state.inventory, 'vaatwastabletten', getIngredient('vaatwastabletten'), 'user_out', NOW.toISOString()), 'toiletpapier', getIngredient('toiletpapier'), 'purchase', old);
    const created = plan(withPlanner(data, { ...state, inventory }), '2026-12-01');
    expect(created.cycle.household).toContain('vaatwastabletten');
    const household = created.requirements.filter((requirement) => budgetCategory(requirement.ingredientId, getIngredient) === 'household').map((requirement) => requirement.ingredientId);
    expect(household).toContain('vaatwastabletten');
    expect(household).not.toContain('wasmiddel');
  });
});

describe('4–5. variety over cycles and recently eaten dishes', () => {
  it('never repeats a lunch or dinner within the 14-day cool-down and stays varied over 6 cycles', () => {
    const { cycles } = runCycles(6);
    const seen = new Map<string, string>();
    const dinners = new Set<string>();
    for (const created of cycles) {
      for (const meal of created.plan.meals.filter((entry) => (entry.slot === 'dinner' || entry.slot === 'lunch') && !entry.leftoverOfMealId)) {
        const last = seen.get(meal.recipeId);
        if (last && last < created.cycle.startDate) expect(Math.round((Date.parse(meal.date) - Date.parse(last)) / 86_400_000)).toBeGreaterThanOrEqual(14);
        seen.set(meal.recipeId, meal.date);
        if (meal.slot === 'dinner') dinners.add(meal.recipeId);
      }
    }
    expect(dinners.size).toBeGreaterThanOrEqual(15);
  });

  it('brings familiar dishes back after the cool-down so new and familiar balance out', () => {
    const { cycles } = runCycles(10);
    const late = cycles.slice(6).map((created) => created.cycle.noveltyShare);
    expect(Math.min(...late)).toBeLessThan(1);
  }, 15_000);

  it('recognises a dish eaten a few days ago and does not plan it again', () => {
    const first = plan(fresh(), '2026-12-01');
    const eaten = eatAll(first.data);
    const dinnerIds = first.plan.meals.filter((meal) => meal.slot === 'dinner').map((meal) => meal.recipeId);
    const second = plan(eaten, '2026-12-04');
    const secondDinners = second.plan.meals.filter((meal) => meal.slot === 'dinner').map((meal) => meal.recipeId);
    expect(secondDinners.some((id) => dinnerIds.includes(id))).toBe(false);
    const state = plannerState(second.data);
    const recipes = new Map(allRecipes(eaten).map((recipe) => [recipe.id, recipe]));
    const penalty = varietyPenalty(recipes.get(dinnerIds[0])!, { history: state.history, date: '2026-12-07', cooldownDays: 14, recipes, chosen: [] });
    expect(penalty.sameDishDaysAgo).not.toBeNull();
    expect(penalty.total).toBeGreaterThan(3);
  });
});

describe('6–7. spices at home and uncertain stock', () => {
  it('does not buy spices that are at home and asks about unknown ones instead of buying them', () => {
    const before = plan(fresh(), '2026-12-01');
    const staples = before.requirements.filter((requirement) => requirement.staple);
    expect(staples.length).toBeGreaterThan(0);
    // Unknown spices: asked, never added to the cart.
    const questions = plannerState(before.data).questions;
    expect(questions.some((question) => getIngredient(question.itemId)?.staple)).toBe(true);
    expect(questions.length).toBeLessThanOrEqual(5);
    // Doing the spice set-up later answers those open questions too.
    const setupLater = plannerState(completeSpiceSetup([], NOW.toISOString())(before.data));
    const standardIds = new Set<string>([...STANDARD_SPICE_IDS, ...BASIC_PRODUCT_IDS]);
    expect(setupLater.questions.filter((question) => standardIds.has(question.itemId) && !question.answer)).toHaveLength(0);
    const afterSetup = completeSpiceSetup([], NOW.toISOString())(fresh());
    const after = plan(afterSetup, '2026-12-01');
    // Standard spices and basics are now at home: no questions and nothing bought. Special spices
    // (kurkuma, za'atar, …) are only asked about when a recipe needs them.
    const standard = new Set<string>([...STANDARD_SPICE_IDS, ...BASIC_PRODUCT_IDS]);
    expect(plannerState(after.data).questions.filter((question) => standard.has(question.itemId))).toHaveLength(0);
    expect(after.cycle.staples.filter((id) => standard.has(id))).toHaveLength(0);
    expect(after.requirements.filter((requirement) => standard.has(requirement.ingredientId) && !requirement.staple)).toHaveLength(0);
    // "Op" with one tap: a needed spice that is out is bought.
    const spice = staples[0].ingredientId;
    const outData = setStock(spice, 'out', NOW.toISOString())(afterSetup);
    const out = plan(outData, '2026-12-01');
    if (out.plan.meals.length && out.requirements.some((requirement) => requirement.ingredientId === spice)) expect(out.cycle.staples).toContain(spice);
  });

  it('buys an uncertain fresh product by default, asks about it, and leaves it out after "Ja"', () => {
    const data = completeSpiceSetup([], NOW.toISOString())(fresh());
    const first = plan(data, '2026-12-01');
    const fresh0 = first.requirements.find((requirement) => {
      const shelfLife = getIngredient(requirement.ingredientId)?.shelfLifeDays ?? 99;
      return !requirement.staple && shelfLife >= 2 && shelfLife <= 10 && requirement.meals.length;
    })!;
    const state = plannerState(data);
    const inventory = upsertInventory(state.inventory, fresh0.ingredientId, getIngredient(fresh0.ingredientId), 'purchase', '2026-11-29T18:00:00Z');
    const uncertain = withPlanner(data, { ...state, inventory });
    const { requirements, questions } = cycleRequirements(uncertain, plannerState(uncertain), first.plan, first.cycle, '2026-12-01');
    const target = requirements.find((requirement) => requirement.ingredientId === fresh0.ingredientId)!;
    expect(target.netAmount).toBeGreaterThan(0);
    expect(questions.some((question) => question.itemId === fresh0.ingredientId && question.addedToCartByDefault)).toBe(true);
    const withQuestion = withPlanner(uncertain, { ...plannerState(uncertain), questions: [{ ...questions.find((question) => question.itemId === fresh0.ingredientId)!, id: 'q1', cycleStart: '2026-12-01', createdAt: NOW.toISOString() }] });
    const answered = answerQuestion('q1', 'yes', NOW.toISOString())(withQuestion);
    const after = cycleRequirements(answered, plannerState(answered), first.plan, first.cycle, '2026-12-01');
    expect(after.requirements.find((requirement) => requirement.ingredientId === fresh0.ingredientId)!.netAmount).toBe(0);
  });
});

describe('7b. answering several stock items at once', () => {
  it('answers every selected question with one tap and leaves the rest open', () => {
    const data = fresh();
    const state = plannerState(data);
    const ids = ['eieren', 'melk', 'yoghurt'].filter((id) => getIngredient(id));
    const questions = ids.map((itemId, index) => ({ id: `q${index}`, itemId, text: itemId, reason: '', cycleStart: '2026-12-01', createdAt: NOW.toISOString(), addedToCartByDefault: true }));
    const withQuestions = withPlanner(data, { ...state, questions: questions as never });
    const answered = plannerState(answerQuestions(['q0', 'q1'], 'no', NOW.toISOString())(withQuestions));
    expect(answered.questions.filter((question) => question.answer === 'no').map((question) => question.id)).toEqual(['q0', 'q1'].slice(0, Math.min(2, ids.length)));
    expect(answered.questions.find((question) => question.id === 'q2')?.answer ?? undefined).toBeUndefined();
  });

  it('marks several stock items as out with one tap', () => {
    const ids = allIngredients.slice(0, 3).map((item) => item.id);
    const after = plannerState(setStockMany(ids, 'out', NOW.toISOString())(fresh()));
    for (const id of ids) expect(after.inventory.find((item) => item.itemId === id)?.lastEvidence).toBe('user_out');
  });
});

describe('8. mealprep and freezer portions', () => {
  it('plans leftovers for the next lunch and a frozen portion as a dinner without buying its ingredients again', () => {
    let leftoverFound = false;
    for (let seed = 1; seed <= 25 && !leftoverFound; seed += 1) {
      const created = plan(fresh(), '2026-12-01', seed);
      const leftover = created.plan.meals.find((meal) => meal.leftoverOfMealId);
      if (!leftover) continue;
      const dinner = created.plan.meals.find((meal) => meal.id === leftover.leftoverOfMealId)!;
      expect(leftover.date).toBe(addDays(dinner.date, 1));
      expect(leftover.slot).toBe('lunch');
      expect(leftover.recipeId).toBe(dinner.recipeId);
      leftoverFound = true;
    }
    expect(leftoverFound).toBe(true);

    const data = fresh();
    const recipe = allRecipes(data).find((entry) => entry.freezable && entry.slots.includes('dinner'))!;
    const state = plannerState(data);
    const freezer = freezePortions(state.freezer, recipe, 1, '2026-11-20', '2026-11-20T19:00:00Z');
    const created = plan(withPlanner(data, { ...state, freezer }), '2026-12-01');
    const frozenMeal = created.plan.meals.find((meal) => meal.fromFreezerId);
    expect(frozenMeal?.recipeId).toBe(recipe.id);
    expect(plannerState(created.data).freezer[0].status).toBe('planned');
    const recipes = new Map(allRecipes(created.data).map((entry) => [entry.id, entry]));
    const onlyFrozen = { ...created.plan, meals: created.plan.meals.filter((meal) => meal.fromFreezerId) };
    expect(consolidateRequirements(onlyFrozen, recipes, getIngredient, [], { fromDate: created.plan.startDate, staplesAtHome: true })).toHaveLength(0);
  });
});

describe('9. replacing one dish', () => {
  it('changes only the chosen meal and records a light signal, not a dislike', () => {
    const created = plan(fresh(), '2026-12-01');
    const dinner = created.plan.meals.find((meal) => meal.slot === 'dinner' && !meal.fromFreezerId)!;
    const next = replacePlannerMeal(dinner.id, NOW.toISOString())(created.data);
    const nextPlan = next.mealPlans.find((item) => item.id === created.plan.id)!;
    const replaced = nextPlan.meals.find((meal) => meal.id === dinner.id)!;
    expect(replaced.recipeId).not.toBe(dinner.recipeId);
    const otherDays = (meals: typeof nextPlan.meals) => meals.filter((meal) => meal.date !== dinner.date).map((meal) => `${meal.id}:${meal.recipeId}`).sort();
    expect(otherDays(nextPlan.meals)).toEqual(otherDays(created.plan.meals.filter((meal) => meal.leftoverOfMealId !== dinner.id)).filter((key) => nextPlan.meals.some((meal) => key.startsWith(meal.id))));
    const state = plannerState(next);
    expect(state.signals.at(-1)?.kind).toBe('meal_replaced');
    expect(state.taste.blockedRecipeIds).not.toContain(dinner.recipeId);
    expect(state.taste.recipeScores[dinner.recipeId]).toBeGreaterThan(-0.3);
    // The cart is marked stale until the next "Werk mandje bij".
    const cycle = state.cycles.find((item) => item.mealPlanId === created.plan.id)!;
    expect(cycle.cartStaleAt).toBe(NOW.toISOString());
  });
});

describe('10. feedback changes future plans', () => {
  it('blocks a dish marked "niet meer", favours "nog eens" and adjusts portions', () => {
    const first = plan(fresh(), '2026-12-01');
    const dinners = first.plan.meals.filter((meal) => meal.slot === 'dinner').map((meal) => meal.recipeId);
    const withFeedback = submitFeedback({ cycleStart: '2026-12-01', portions: 'too_little', liked: [dinners[1]], again: [dinners[1]], notAgain: [dinners[0]], leftovers: [], outOfStock: ['cola_zero'] }, '2026-12-04T08:00:00Z')(eatAll(first.data));
    const state = plannerState(withFeedback);
    expect(state.taste.blockedRecipeIds).toEqual([dinners[0]]);
    expect(state.taste.recipeScores[dinners[1]]).toBeGreaterThan(0.5);
    expect(state.taste.portionFactor).toBeGreaterThan(1);
    // Over the next cycles the blocked dish never returns.
    let data = withFeedback;
    for (let index = 1; index <= 6; index += 1) {
      const created = plan(data, addDays('2026-12-01', index * 3), 200 + index);
      expect(created.plan.meals.some((meal) => meal.recipeId === dinners[0])).toBe(false);
      expect(created.plan.targets.kcal).toBe(first.plan.targets.kcal);
      data = eatAll(created.data);
    }
  });
});

describe('13. evening delivery and missing evening slots', () => {
  it('proposes the first evening slot and never picks a daytime slot by itself', () => {
    const now = new Date('2026-12-01T06:00:00Z');
    const options = { eveningStartHour: 17, cycleStart: '2026-12-01', cycleLengthDays: 3, source: 'picnic' as const };
    const choice = proposeDelivery([slot('day', '2026-12-01T09:00:00Z'), slot('eve', '2026-12-01T17:00:00Z'), slot('eve2', '2026-12-02T18:00:00Z')], now, options);
    expect(choice.proposal?.slotId).toBe('eve');
    expect(choice.proposal?.approved).toBe(false);
    expect(choice.proposal?.usableFrom).toBe('2026-12-02');
    const noEvening = proposeDelivery([slot('day1', '2026-12-01T09:00:00Z'), slot('day2', '2026-12-02T10:00:00Z')], now, options);
    expect(noEvening.proposal).toBeNull();
    expect(noEvening.alternatives.map((item) => item.slotId)).toEqual(['day1', 'day2']);
    expect(noEvening.message).toMatch(/geen avondslot/i);
  });
});

describe('15. automatic planning every three days', () => {
  it('plans on 1, 4, 7 December, never twice and never back-fills', () => {
    const settings = DEFAULT_FOOD_PLANNER_SETTINGS;
    expect(decideRun(new Date('2026-11-30T08:00:00Z'), settings, [], 'scheduled').run).toBe(false);
    expect(decideRun(new Date('2026-12-01T05:00:00Z'), settings, [], 'scheduled')).toMatchObject({ run: true, cycleStart: '2026-12-01' });
    expect(decideRun(new Date('2026-12-02T05:00:00Z'), settings, [{ id: '2026-12-01' }], 'scheduled').reason).toBe('already_planned');
    expect(decideRun(new Date('2026-12-04T05:00:00Z'), settings, [{ id: '2026-12-01' }], 'scheduled')).toMatchObject({ run: true, cycleStart: '2026-12-04' });
    expect(decideRun(new Date('2026-12-09T05:00:00Z'), settings, [{ id: '2026-12-01' }, { id: '2026-12-04' }], 'scheduled').reason).toBe('too_late');
    expect(decideRun(new Date('2026-12-10T05:00:00Z'), settings, [{ id: '2026-12-01' }, { id: '2026-12-04' }], 'scheduled')).toMatchObject({ run: true, cycleStart: '2026-12-10' });
    // Midnight in Amsterdam on 4 December is still 3 December in UTC.
    expect(decideRun(new Date('2026-12-03T23:30:00Z'), settings, [{ id: '2026-12-01' }], 'scheduled').cycleStart).toBe('2026-12-04');
  });
});

describe('online recipes keep their real source', () => {
  it('rejects recipes whose source was not returned by the search and unknown ingredients', () => {
    const raw = { recipes: [
      { name: 'Kip met citroen en tijm', sourceUrl: 'https://www.example-recepten.nl/kip-citroen?utm_source=x', sourceName: 'Voorbeeld', totalMinutes: 30, prepMinutes: 15, method: 'oven', cuisine: 'mediterraan', flavors: ['citrus'], mainProtein: 'kipfilet', carbBase: 'krieltjes', ingredients: [{ ingredientId: 'kipfilet', gramsPerServing: 180 }, { ingredientId: 'krieltjes', gramsPerServing: 200 }, { ingredientId: 'broccoli', gramsPerServing: 150 }], steps: ['Verwarm de oven.', 'Bak alles 25 minuten.'] },
      { name: 'Verzonnen zalm', sourceUrl: 'https://invented.example/zalm', sourceName: 'Nergens', totalMinutes: 25, prepMinutes: 10, method: 'pan', cuisine: 'frans', flavors: [], mainProtein: 'zalmfilet', carbBase: null, ingredients: [{ ingredientId: 'zalmfilet', gramsPerServing: 150 }, { ingredientId: 'spinazie', gramsPerServing: 100 }, { ingredientId: 'citroen', gramsPerServing: 20 }], steps: ['Bak de zalm.', 'Serveer.'] },
      { name: 'Onbekend ingrediënt', sourceUrl: 'https://www.example-recepten.nl/raar', sourceName: 'Voorbeeld', totalMinutes: 25, prepMinutes: 10, method: 'pan', cuisine: 'frans', flavors: [], mainProtein: 'kipfilet', carbBase: null, ingredients: [{ ingredientId: 'drakenfruitpoeder', gramsPerServing: 10 }, { ingredientId: 'kipfilet', gramsPerServing: 150 }, { ingredientId: 'citroen', gramsPerServing: 20 }], steps: ['Bak.', 'Serveer.'] },
    ] };
    const result = validateDiscoveredRecipes(raw, ['https://example-recepten.nl/kip-citroen', 'https://www.example-recepten.nl/raar'], getIngredient, [], NOW.toISOString());
    expect(result.recipes).toHaveLength(1);
    expect(result.recipes[0].sourceUrl).toContain('example-recepten.nl/kip-citroen');
    expect(result.recipes[0].source).toBe('web');
    expect(result.rejected.map((entry) => entry.name)).toEqual(['Verzonnen zalm', 'Onbekend ingrediënt']);
  });
});

describe('data saved by the earlier Codex planner', () => {
  it('loads without errors, keeps real stock and frozen portions, and rebuilds the rest', () => {
    const codex = {
      version: 1,
      settings: { enabled: true, anchorDate: '2026-12-01', cycleDays: 3, timezone: 'Europe/Amsterdam', foodBudgetCents: 5500, autoFillCart: true, onlineDiscovery: true, eveningStartHour: 18, eveningEndHour: 22, weeklyFlexibleMeals: 1, cokeZeroPerCycle: 1, rotatingDrinksPerCycle: 2, profileConfigured: true, updatedAt: '2026-12-01T18:00:00Z' },
      taste: { favorites: ['kipfilet'], lessPreferred: [], preferredCuisines: ['italiaans'], noveltyTarget: 0.5, cooldownDays: 14, updatedAt: '2026-12-01T18:00:00Z' },
      inventory: [
        { id: 'stock-eieren', ingredientId: 'eieren', name: 'Eieren', location: 'fridge', status: 'present', amount: 6, unit: 'piece', confirmedAt: '2026-12-01T18:00:00Z', purchasedAt: null, openedAt: null, useBy: null, typicalUseDays: 21, tracked: true, source: 'manual', updatedAt: '2026-12-01T18:00:00Z' },
        { id: 'stock-x', ingredientId: 'komijn', name: 'Komijn', location: 'spices', status: 'unknown', amount: null, unit: 'g', confirmedAt: null, purchasedAt: null, openedAt: null, useBy: null, typicalUseDays: null, tracked: true, source: 'estimate', updatedAt: '2026-12-01T18:00:00Z' },
      ],
      inventoryEvents: [{ id: 'e1', ingredientId: 'eieren', at: '2026-12-01T18:00:00Z', kind: 'confirm', amount: 6, unit: 'piece' }],
      freezer: [{ id: 'f1', recipeId: 'chili_light', name: 'Chili', portionsRemaining: 2, preparedAt: '2026-11-28', frozenAt: '2026-11-28', recommendedUseBy: '2027-02-28', lastConfirmedAt: '2026-12-01T18:00:00Z', status: 'available', updatedAt: '2026-12-01T18:00:00Z' }],
      history: [{ id: 'm1', mealId: 'x', recipeId: 'chili_light', name: 'Chili', plannedDate: '2026-11-30', eatenAt: null, mainIngredientIds: [], cuisine: 'mexicaans', method: 'stovetop', flavorProfile: [], nutrition: { kcal: 600, protein: 40, carbs: 0, fat: 0, fiber: 0 }, totalMinutes: 30, sourceUrl: null, status: 'planned', feedback: null, chosenAgain: false, updatedAt: '2026-12-01T18:00:00Z' }],
      feedback: [{ id: 'fb', cycleStart: '2026-11-28', portions: 'enough', recipeRatings: [], leftovers: null, updatedAt: '2026-12-01T18:00:00Z' }],
      cycles: [{ id: 'c1', cycleStart: '2026-12-01', cycleEnd: '2026-12-03', phase: 'budget_review', warnings: [], updatedAt: '2026-12-01T18:00:00Z' }],
    };
    const data = migrateAppData({ ...createInitialData(), version: 13, foodPlanner: codex } as never);
    const state = plannerState(data);
    expect(state.settings.foodBudgetCents).toBe(5500);
    expect(state.settings.eveningStartHour).toBe(18);
    expect(state.settings.firstCycleDate).toBe('2026-12-01');
    expect(state.inventory).toEqual([expect.objectContaining({ itemId: 'eieren', location: 'koelkast', lastEvidence: 'user_confirmed', amount: 6 })]);
    expect(state.freezer).toEqual([expect.objectContaining({ id: 'f1', recipeId: 'chili_light', portions: 2, status: 'frozen', useBy: '2027-02-28' })]);
    expect(state.cycles).toEqual([]);
    expect(state.history).toEqual([]);
    expect(state.feedback).toEqual([]);
    // And the planner runs on it.
    const created = plan(data, '2026-12-01');
    expect(created.plan.meals.length).toBeGreaterThan(8);
  });
});
