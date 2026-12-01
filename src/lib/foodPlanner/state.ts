import type { FoodPlannerSettings, FoodPlannerState, TasteProfile } from '../../types/foodPlanner';

export const FOOD_PLANNER_DATA_VERSION = 14;

export const DEFAULT_FOOD_PLANNER_SETTINGS: FoodPlannerSettings = {
  firstCycleDate: '2026-12-01',
  cycleLengthDays: 3,
  timeZone: 'Europe/Amsterdam',
  foodBudgetCents: 6000,
  cooldownDays: 14,
  noveltyTarget: 0.5,
  quickDinnerMaxMinutes: 30,
  minQuickDinnersPerCycle: 2,
  maxAdventurousDinnersPerCycle: 1,
  maxRiceMealsPerCycle: 1,
  treatMealsPerWeek: 1,
  autoPlan: true,
  autoCart: true,
  preferEveningDelivery: true,
  eveningStartHour: 17,
  onlineRecipeSearch: true,
  startWeightKg: 88,
  goalWeightKg: 75,
};

export function defaultTaste(now = new Date().toISOString()): TasteProfile {
  return {
    favoriteIngredients: ['kipfilet', 'kippendij', 'zalmfilet', 'biefstuk', 'broccoli', 'bimi', 'eieren'],
    dislikedStyles: ['afhaal_stijl', 'noedels'],
    preferredCuisines: ['italiaans', 'mediterraan', 'grieks', 'mexicaans', 'midden_oosters', 'spaans', 'frans'],
    recipeScores: {},
    ingredientScores: {},
    cuisineScores: {},
    blockedRecipeIds: [],
    portionFactor: 1,
    updatedAt: now,
  };
}

export function createFoodPlannerState(now = new Date().toISOString()): FoodPlannerState {
  return {
    version: 1,
    settings: { ...DEFAULT_FOOD_PLANNER_SETTINGS },
    taste: defaultTaste(now),
    cycles: [],
    history: [],
    inventory: [],
    questions: [],
    freezer: [],
    feedback: [],
    signals: [],
    staplesSetupDone: false,
    runs: [],
    importedPurchaseIds: [],
  };
}

const list = <T,>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];

/** Fills missing fields without changing values the user already has. */
export function normalizeFoodPlanner(value: unknown): FoodPlannerState {
  const defaults = createFoodPlannerState();
  if (!value || typeof value !== 'object') return defaults;
  const input = value as Partial<FoodPlannerState>;
  return {
    version: 1,
    settings: { ...defaults.settings, ...(input.settings ?? {}), timeZone: 'Europe/Amsterdam' },
    taste: { ...defaults.taste, ...(input.taste ?? {}) },
    cycles: list(input.cycles),
    history: list(input.history),
    inventory: list(input.inventory),
    questions: list(input.questions),
    freezer: list(input.freezer),
    feedback: list(input.feedback),
    signals: list(input.signals),
    staplesSetupDone: Boolean(input.staplesSetupDone),
    runs: list(input.runs),
    importedPurchaseIds: list<string>(input.importedPurchaseIds).filter((id) => typeof id === 'string'),
  };
}

/** Keeps the payload small: old signals, runs and answered questions are trimmed. */
export function pruneFoodPlanner(state: FoodPlannerState): FoodPlannerState {
  return {
    ...state,
    history: state.history.slice(-600),
    signals: state.signals.slice(-400),
    runs: state.runs.slice(-60),
    importedPurchaseIds: state.importedPurchaseIds.slice(-200),
    questions: [...state.questions.filter((question) => !question.answer), ...state.questions.filter((question) => question.answer).slice(-60)],
    feedback: state.feedback.slice(-60),
    cycles: state.cycles.slice(-60),
    freezer: [...state.freezer.filter((portion) => portion.status === 'frozen' || portion.status === 'planned'), ...state.freezer.filter((portion) => portion.status !== 'frozen' && portion.status !== 'planned').slice(-60)],
  };
}
