import { getIngredient } from '../../data/project73/ingredients';
import type { FoodPlannerState, ImplicitSignal, InventoryQuestion, PlanningCycle } from '../../types/foodPlanner';
import type { AppData } from '../../types/models';
import type { MealPlan, Recipe } from '../../types/project73';
import type { IngredientRequirement } from '../../types/shopping';
import { consolidateRequirements } from '../project73/grocery';
import { allRecipes, nutritionOverrides } from '../project73/selectors';
import { addDays } from '../project73/weightTrend';
import { planCycle, type CyclePlannerInput, type CyclePlanResult } from './cyclePlanner';
import { syncHistory } from './history';
import { decideStock, drinkRequirement, householdNeeds, householdRequirement, planDrinks } from './inventory';
import { learnFromSignal } from './preferences';
import { amsterdamDate, cycleEnd, daysBetween } from './schedule';
import { normalizeFoodPlanner, pruneFoodPlanner } from './state';

/**
 * Cycle orchestration (pure). Steps 1–8 of the workflow happen here: taste profile and history,
 * recipe selection (including recipes found online, passed in), the three-day plan, nutrition
 * check, inventory check, the few necessary stock questions, and the shopping requirements.
 * Product search, prices, budget and cart (steps 7–11) are done by the Worker with Picnic.
 */

export function plannerState(data: Pick<AppData, 'foodPlanner'>): FoodPlannerState {
  return normalizeFoodPlanner(data.foodPlanner);
}

export function withPlanner(data: AppData, state: FoodPlannerState): AppData {
  return { ...data, foodPlanner: pruneFoodPlanner(state) };
}

export function currentCycle(state: FoodPlannerState, today: string): PlanningCycle | null {
  const sorted = [...state.cycles].sort((a, b) => b.startDate.localeCompare(a.startDate));
  return sorted.find((cycle) => cycle.startDate <= today) ?? sorted[0] ?? null;
}

/** Meals of a cycle never overlap the previous cycle's meals, and start after the delivery. */
export function mealWindowStart(state: FoodPlannerState, mealPlans: MealPlan[], cycleStart: string, usableFrom: string | null, today: string) {
  const previous = [...state.cycles].filter((cycle) => cycle.startDate < cycleStart).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  const previousPlan = previous ? mealPlans.find((plan) => plan.id === previous.mealPlanId) : null;
  const afterPrevious = previousPlan ? addDays(previousPlan.startDate, previousPlan.days) : null;
  const candidates = [usableFrom ?? addDays(cycleStart, 1), today, afterPrevious].filter((value): value is string => Boolean(value));
  return candidates.sort().at(-1)!;
}

/** Input for the cycle planner from the stored data (shared by planning and "Vervang gerecht"). */
export function plannerInput(data: AppData, state: FoodPlannerState, options: { startDate: string; seed: number; cycleStart: string; recipes?: Recipe[]; fridgeLeftovers?: string[] }): CyclePlannerInput {
  return {
    startDate: options.startDate,
    days: state.settings.cycleLengthDays,
    seed: options.seed,
    recipes: options.recipes ?? allRecipes(data),
    lookup: getIngredient,
    overrides: nutritionOverrides(data),
    targets: { kcal: data.profile.calorieTarget, protein: data.profile.proteinTarget },
    settings: state.settings,
    taste: state.taste,
    history: state.history,
    recentCycleStarts: state.cycles.map((cycle) => cycle.startDate).sort(),
    freezer: state.freezer,
    pantryIngredientIds: data.pantry.filter((item) => item.amount > 0).map((item) => item.ingredientId),
    preferences: { allergens: data.planningPreferences.allergens, dietaryRestrictions: data.planningPreferences.dietaryRestrictions, dislikedIngredientIds: data.planningPreferences.dislikedIngredientIds, snacksPerDay: data.planningPreferences.snacksPerDay },
    fridgeLeftovers: options.fridgeLeftovers ?? [],
    cycleStart: options.cycleStart,
  };
}

export interface CreateCycleOptions {
  now: Date;
  cycleStart: string;
  trigger: PlanningCycle['trigger'];
  seed: number;
  /** First usable day from the proposed delivery, when known. */
  usableFrom: string | null;
  /** Recipes found online this run (already validated). */
  discovered?: Recipe[];
  discovery?: PlanningCycle['discovery'];
  /** One of the independently compared complete menus, using this same account snapshot. */
  selected?: CyclePlanResult;
}

export interface CreatedCycle {
  data: AppData;
  cycle: PlanningCycle;
  plan: MealPlan;
  requirements: IngredientRequirement[];
  result: CyclePlanResult;
}

/** Builds the shopping requirements: meals (minus stock), drinks, needed staples and household products. */
export function cycleRequirements(data: AppData, state: FoodPlannerState, plan: MealPlan, cycle: Pick<PlanningCycle, 'drinks' | 'household'>, today: string) {
  const recipes = new Map(allRecipes(data).map((recipe) => [recipe.id, recipe]));
  const base = consolidateRequirements(plan, recipes, getIngredient, data.pantry, { fromDate: plan.startDate, staplesAtHome: false });
  const answered = state.questions.filter((question) => question.answer);
  const questions: Array<Omit<InventoryQuestion, 'id' | 'createdAt' | 'cycleStart'>> = [];
  const staplesAdded: string[] = [];
  const requirements: IngredientRequirement[] = base.map((requirement) => {
    const ingredient = getIngredient(requirement.ingredientId);
    if (!ingredient || requirement.netAmount <= 0) return requirement;
    const decision = decideStock(requirement, ingredient, state.inventory, today, answered);
    if (decision.question) questions.push(decision.question);
    if (requirement.staple) {
      if (!decision.buy) return requirement;
      staplesAdded.push(requirement.ingredientId);
      // A needed staple that is probably out is bought like any other ingredient.
      return { ...requirement, staple: false };
    }
    if (!decision.buy) return { ...requirement, pantryAmount: requirement.amount, netAmount: 0 };
    return requirement;
  });
  for (const id of cycle.drinks) {
    const requirement = drinkRequirement(id, getIngredient);
    if (requirement) requirements.push(requirement);
  }
  for (const id of cycle.household) {
    const requirement = householdRequirement(id, getIngredient);
    if (requirement) requirements.push(requirement);
  }
  return { requirements, questions, staplesAdded };
}

function questionId(cycleStart: string, itemId: string) {
  return `q_${cycleStart.replace(/-/g, '')}_${itemId}`;
}

export function prepareCycleInput(data: AppData, options: CreateCycleOptions) {
  const nowIso = options.now.toISOString();
  const today = amsterdamDate(options.now);
  const initial = plannerState(data);
  const stored = allRecipes(data);
  const storedIds = new Set(stored.map((recipe) => recipe.id));
  const recipesList = [...stored, ...(options.discovered ?? []).filter((recipe) => !storedIds.has(recipe.id))];
  const recipeMap = new Map(recipesList.map((recipe) => [recipe.id, recipe]));
  const overrides = nutritionOverrides(data);
  // 1. Bring history up to date with what happened in earlier cycles.
  const state = syncHistory(initial, data.mealPlans, recipeMap, getIngredient, overrides, nowIso);
  const windowStart = mealWindowStart(state, data.mealPlans, options.cycleStart, options.usableFrom, today);
  const lastFeedback = [...state.feedback].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const fridgeLeftovers = lastFeedback && daysBetween(lastFeedback.createdAt.slice(0, 10), windowStart) <= 1 ? lastFeedback.leftovers : [];
  // 2–4. Plan, portions and nutrition check.
  const input = plannerInput(data, state, { startDate: windowStart, seed: options.seed, cycleStart: options.cycleStart, recipes: recipesList, fridgeLeftovers });
  return { input, state, recipeMap, overrides, windowStart, today, nowIso };
}

export function createCycle(data: AppData, options: CreateCycleOptions): CreatedCycle {
  const prepared = prepareCycleInput(data, options);
  const { input, recipeMap, overrides, windowStart, today, nowIso } = prepared;
  let { state } = prepared;
  const result = options.selected ?? planCycle(input);
  const plan = result.plan;
  // Drinks and household products.
  const drinks = planDrinks(state.inventory, getIngredient, today, state.cycles);
  const answered = state.questions.filter((question) => question.answer);
  const household = householdNeeds(state.inventory, getIngredient, today, answered);
  const cycle: PlanningCycle = {
    id: options.cycleStart,
    startDate: options.cycleStart,
    endDate: cycleEnd(options.cycleStart, state.settings),
    mealPlanId: plan.id,
    mealWindowStart: windowStart,
    status: 'planned',
    createdAt: nowIso,
    updatedAt: nowIso,
    trigger: options.trigger,
    drinks,
    household: household.filter((item) => item.add).map((item) => item.itemId),
    staples: [],
    questionIds: [],
    noveltyShare: result.noveltyShare,
    uniqueMealShare: result.variety.withinCycleDistinctShare,
    culinaryDiscovery: result.discovery,
    nutritionWarnings: result.validation.issues.map((issue) => `${issue.date}: ${issue.message}`),
    discovery: options.discovery ?? { searched: false, provider: null, found: 0, note: 'Online receptzoeker niet gebruikt.' },
    notes: [...result.notes],
    delivery: null,
  };
  // 5–6. Inventory check and only the necessary questions.
  const selectedRecipeIds = new Set(plan.meals.map((meal) => meal.recipeId));
  const storedRecipeIds = new Set(allRecipes(data).map((recipe) => recipe.id));
  const customRecipes = [...data.customRecipes, ...(options.discovered ?? []).filter((recipe) => selectedRecipeIds.has(recipe.id) && !storedRecipeIds.has(recipe.id))];
  const { requirements, questions, staplesAdded } = cycleRequirements({ ...data, customRecipes }, state, plan, cycle, today);
  const householdQuestions = household.flatMap((item) => item.question ? [item.question] : []);
  const openQuestions = state.questions.filter((question) => !question.answer);
  const newQuestions: InventoryQuestion[] = [...questions, ...householdQuestions]
    .filter((question, index, list) => list.findIndex((item) => item.itemId === question.itemId) === index)
    .filter((question) => !openQuestions.some((open) => open.itemId === question.itemId))
    .slice(0, 5)
    .map((question) => ({ ...question, id: questionId(options.cycleStart, question.itemId), cycleStart: options.cycleStart, createdAt: nowIso }));
  cycle.staples = staplesAdded;
  cycle.questionIds = [...openQuestions.map((question) => question.id), ...newQuestions.map((question) => question.id)];
  if (windowStart > addDays(options.cycleStart, 0)) cycle.notes.unshift(`Het menu begint op ${windowStart}, de dag nadat de boodschappen er zijn.`);
  // Reserve frozen portions so they are not planned twice.
  const freezer = state.freezer.map((portion) => {
    const used = result.freezerUsed.find((item) => item.portionId === portion.id);
    return used ? { ...portion, status: 'planned' as const, plannedMealId: used.mealId, updatedAt: nowIso } : portion;
  });
  state = {
    ...state,
    freezer,
    questions: [...state.questions, ...newQuestions],
    cycles: [...state.cycles.filter((item) => item.id !== cycle.id), cycle],
  };
  // Archive earlier active plans; keep them for history.
  const mealPlans = [
    ...data.mealPlans.map((item) => item.status === 'active' ? { ...item, status: 'archived' as const, updatedAt: nowIso } : item),
    plan,
  ].slice(-40);
  let next: AppData = { ...data, mealPlans, customRecipes };
  state = syncHistory(state, next.mealPlans, recipeMap, getIngredient, overrides, nowIso);
  next = withPlanner(next, state);
  return { data: next, cycle, plan, requirements, result };
}

/** Records an implicit signal and learns from it slowly. */
export function recordSignal(data: AppData, signal: Omit<ImplicitSignal, 'id' | 'at'>, now: string): AppData {
  const state = plannerState(data);
  const full: ImplicitSignal = { ...signal, id: `sig_${now.replace(/\D/g, '').slice(0, 14)}_${state.signals.length}`, at: now };
  const recipes = new Map(allRecipes(data).map((recipe) => [recipe.id, recipe]));
  return withPlanner(data, { ...state, signals: [...state.signals, full], taste: learnFromSignal(state.taste, full, recipes, now) });
}
