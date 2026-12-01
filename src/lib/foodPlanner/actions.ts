import { BASIC_PRODUCT_IDS, STANDARD_SPICE_IDS } from '../../data/foodPlanner/catalog';
import { getIngredient } from '../../data/project73/ingredients';
import type { CycleFeedback, FoodPlannerSettings, FreezerPortion, MealHistoryEntry, QuestionAnswer, TasteProfile } from '../../types/foodPlanner';
import type { AppData } from '../../types/models';
import type { Cuisine } from '../../types/project73';
import { allRecipes, nutritionOverrides } from '../project73/selectors';
import { plannerInput, plannerState, recordSignal, withPlanner } from './cycle';
import { replaceCycleMeal } from './cyclePlanner';
import { freezePortions, updatePortion, type FreezerAction } from './freezer';
import { setHistoryRating, syncHistory } from './history';
import { answerToEvidence, setupStaples, upsertInventory } from './inventory';
import { learnFromFeedback } from './preferences';

/**
 * Pure data transforms for the Food Planner screens, used with controller.apply(). Every change
 * the user makes in seconds (Ja / Bijna op / Nee, "op", freezer actions, feedback) goes here.
 */

type Transform = (data: AppData) => AppData;

function nowIso() {
  return new Date().toISOString();
}

/** "Heb je nog X?" → Ja / Bijna op / Nee. */
export function answerQuestion(questionId: string, answer: QuestionAnswer, at = nowIso()): Transform {
  return (data) => {
    const state = plannerState(data);
    const question = state.questions.find((item) => item.id === questionId);
    if (!question) return data;
    return withPlanner(data, {
      ...state,
      questions: state.questions.map((item) => item.id === questionId ? { ...item, answer, answeredAt: at } : item),
      inventory: upsertInventory(state.inventory, question.itemId, getIngredient(question.itemId), answerToEvidence(answer), at),
    });
  };
}

/** One tap: "op" (out), "bijna op" (low) or "heb ik" (present) for any stock item. */
export function setStock(itemId: string, status: 'out' | 'low' | 'present', at = nowIso()): Transform {
  return (data) => {
    const state = plannerState(data);
    const evidence = status === 'out' ? 'user_out' : status === 'low' ? 'user_low' : 'user_confirmed';
    // An open question about the same item is answered by this tap too.
    const answer: QuestionAnswer = status === 'out' ? 'no' : status === 'low' ? 'low' : 'yes';
    return withPlanner(data, {
      ...state,
      inventory: upsertInventory(state.inventory, itemId, getIngredient(itemId), evidence, at),
      questions: state.questions.map((item) => item.itemId === itemId && !item.answer ? { ...item, answer, answeredAt: at } : item),
    });
  };
}

/** Several questions at once ("Alles: Ja"). */
export function answerQuestions(questionIds: string[], answer: QuestionAnswer, at = nowIso()): Transform {
  return (data) => questionIds.reduce((next, id) => answerQuestion(id, answer, at)(next), data);
}

/** Several stock items at once ("Selectie: op"). */
export function setStockMany(itemIds: string[], status: 'out' | 'low' | 'present', at = nowIso()): Transform {
  return (data) => itemIds.reduce((next, id) => setStock(id, status, at)(next), data);
}

/** Spice set-up: "Ik heb de meeste standaardkruiden", with the exceptions the user ticks. */
export function completeSpiceSetup(missing: string[], at = nowIso()): Transform {
  return (data) => {
    const state = plannerState(data);
    const setupIds = new Set<string>([...STANDARD_SPICE_IDS, ...BASIC_PRODUCT_IDS]);
    // Open questions about these items are answered by the set-up itself.
    const questions = state.questions.map((item) => !item.answer && setupIds.has(item.itemId) ? { ...item, answer: (missing.includes(item.itemId) ? 'no' : 'yes') as QuestionAnswer, answeredAt: at } : item);
    return withPlanner(data, { ...state, staplesSetupDone: true, questions, inventory: setupStaples(state.inventory, getIngredient, at, missing) });
  };
}

export function freezerAction(portionId: string, action: FreezerAction, at = nowIso()): Transform {
  return (data) => {
    const state = plannerState(data);
    const portion = state.freezer.find((item) => item.id === portionId);
    if (!portion) return data;
    return withPlanner(data, { ...state, freezer: updatePortion(state.freezer, portionId, action, at) });
  };
}

/** After cooking: put the extra portions of a meal in the freezer. */
export function freezeMealPortions(mealId: string, portions: number, at = nowIso()): Transform {
  return (data) => {
    const state = plannerState(data);
    const meal = data.mealPlans.flatMap((plan) => plan.meals).find((item) => item.id === mealId);
    const recipe = meal ? allRecipes(data).find((item) => item.id === meal.recipeId) : null;
    if (!meal || !recipe || !recipe.freezable) return data;
    const freezer: FreezerPortion[] = freezePortions(state.freezer, recipe, portions, meal.date, at);
    const history = state.history.map((entry) => entry.mealId === mealId && entry.outcome === 'planned' ? { ...entry, outcome: 'frozen' as const, updatedAt: at } : entry);
    return withPlanner(data, { ...state, freezer, history });
  };
}

/** 30-second feedback at the end of a cycle. One "niet meer" blocks only that dish. */
export function submitFeedback(feedback: Omit<CycleFeedback, 'id' | 'createdAt'>, at = nowIso()): Transform {
  return (data) => {
    const state = plannerState(data);
    const recipes = new Map(allRecipes(data).map((recipe) => [recipe.id, recipe]));
    const full: CycleFeedback = { ...feedback, id: `fb_${feedback.cycleStart.replace(/-/g, '')}`, createdAt: at };
    let next = { ...state, feedback: [...state.feedback.filter((item) => item.id !== full.id), full], taste: learnFromFeedback(state.taste, full, recipes, at) };
    for (const id of full.liked) next = setHistoryRating(next, id, 'liked', at);
    for (const id of full.notAgain) next = setHistoryRating(next, id, 'disliked', at);
    for (const id of full.again) next = { ...next, history: next.history.map((entry) => entry.recipeId === id ? { ...entry, chosenAgain: true, updatedAt: at } : entry) };
    for (const itemId of full.outOfStock) next = { ...next, inventory: upsertInventory(next.inventory, itemId, getIngredient(itemId), 'user_out', at) };
    next = { ...next, cycles: next.cycles.map((cycle) => cycle.id === full.cycleStart ? { ...cycle, feedbackId: full.id, updatedAt: at } : cycle) };
    return withPlanner(data, next);
  };
}

/**
 * "Vervang gerecht": swaps one planned meal of a cycle plan without regenerating the rest. The
 * replaced dish gets a small negative signal (not a dislike). The cart is updated afterwards by
 * the server ("Werk mandje bij").
 */
export function replacePlannerMeal(mealId: string, at = nowIso()): (data: AppData) => AppData {
  return (data) => {
    const state = plannerState(data);
    const plan = data.mealPlans.find((item) => item.meals.some((meal) => meal.id === mealId));
    const cycle = plan ? state.cycles.find((item) => item.mealPlanId === plan.id) : null;
    const meal = plan?.meals.find((item) => item.id === mealId);
    if (!plan || !meal) return data;
    const input = plannerInput(data, state, { startDate: plan.startDate, seed: plan.seed + Math.floor(Date.parse(at) / 1000) % 997, cycleStart: cycle?.id ?? plan.startDate });
    const replaced = replaceCycleMeal(plan, mealId, input);
    if (!replaced.recipeId) return data;
    const mealPlans = data.mealPlans.map((item) => item.id === plan.id ? replaced.plan : item);
    let next = recordSignal({ ...data, mealPlans }, { kind: 'meal_replaced', recipeId: meal.recipeId, cycleStart: cycle?.id }, at);
    let nextState = plannerState(next);
    if (cycle) nextState = { ...nextState, cycles: nextState.cycles.map((item) => item.id === cycle.id ? { ...item, cartStaleAt: at, updatedAt: at } : item) };
    const recipes = new Map(allRecipes(next).map((recipe) => [recipe.id, recipe]));
    next = withPlanner(next, syncHistory(nextState, next.mealPlans, recipes, getIngredient, nutritionOverrides(next), at));
    return next;
  };
}

export function rateRecipe(recipeId: string, rating: MealHistoryEntry['rating'], at = nowIso()): Transform {
  return (data) => withPlanner(data, setHistoryRating(plannerState(data), recipeId, rating, at));
}

export function updatePlannerSettings(patch: Partial<FoodPlannerSettings>): Transform {
  return (data) => {
    const state = plannerState(data);
    return withPlanner(data, { ...state, settings: { ...state.settings, ...patch } });
  };
}

export function updateTaste(patch: Partial<Pick<TasteProfile, 'favoriteIngredients' | 'dislikedStyles' | 'preferredCuisines' | 'blockedRecipeIds'>>, at = nowIso()): Transform {
  return (data) => {
    const state = plannerState(data);
    return withPlanner(data, { ...state, taste: { ...state.taste, ...patch, updatedAt: at } });
  };
}

export function toggleInList<T>(list: T[], value: T) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export const CUISINE_LABELS: Record<Cuisine, string> = {
  nederlands: 'Nederlands', italiaans: 'Italiaans', mediterraan: 'Mediterraan', grieks: 'Grieks', mexicaans: 'Mexicaans', turks: 'Turks', midden_oosters: 'Midden-Oosters', spaans: 'Spaans', frans: 'Frans', noord_afrikaans: 'Noord-Afrikaans', indiaas: 'Indiaas', koreaans: 'Koreaans', japans: 'Japans', thais: 'Thais', vietnamees: 'Vietnamees', amerikaans: 'Amerikaans', scandinavisch: 'Scandinavisch', georgisch: 'Georgisch', peruaans: 'Peruaans', internationaal: 'Internationaal',
};
