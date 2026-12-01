import type { CycleFeedback, FoodPlannerSettings, FoodPlannerState, FreezerPortion, InventoryEvidence, InventoryItem, MealHistoryEntry, PlanningCycle, TasteProfile } from '../../types/foodPlanner';
import { DEFAULT_RESEARCH_SETTINGS, normalizeResearchSettings } from './researchSettings';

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
    researchSettings: { ...DEFAULT_RESEARCH_SETTINGS },
  };
}

const list = <T,>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const str = (value: unknown) => typeof value === 'string' && value.length > 0;

/**
 * An earlier, parallel version of the planner (Codex) stored a different shape under the same
 * `foodPlanner` key. Records of that shape are converted where they carry real observations
 * (stock, frozen portions) and dropped otherwise; meal history is rebuilt from the meal plans.
 */
const CODEX_STOCK_EVIDENCE: Record<string, InventoryEvidence | undefined> = { present: 'user_confirmed', probably_present: 'purchase', probably_empty: 'user_low', empty: 'user_out' };
const CODEX_LOCATIONS: Record<string, InventoryItem['location']> = { fridge: 'koelkast', freezer: 'vriezer', cupboard: 'kast', spices: 'kruiden', drinks: 'dranken', household: 'huishouden' };

function inventoryItems(value: unknown): InventoryItem[] {
  return list<unknown>(value).flatMap((item): InventoryItem[] => {
    if (!isRecord(item)) return [];
    if (str(item.itemId) && str(item.lastEvidence) && str(item.updatedAt)) return [item as unknown as InventoryItem];
    const evidence = typeof item.status === 'string' ? CODEX_STOCK_EVIDENCE[item.status] : undefined;
    if (!str(item.ingredientId) || !evidence || !str(item.updatedAt)) return [];
    const at = [item.confirmedAt, item.purchasedAt, item.updatedAt].find(str) as string;
    return [{
      itemId: item.ingredientId as string,
      location: CODEX_LOCATIONS[String(item.location)] ?? 'kast',
      lastEvidence: evidence,
      lastEvidenceAt: at,
      purchasedAt: str(item.purchasedAt) ? item.purchasedAt as string : undefined,
      amount: typeof item.amount === 'number' ? item.amount : undefined,
      usedSince: 0,
      updatedAt: item.updatedAt as string,
    }];
  });
}

function freezerPortions(value: unknown): FreezerPortion[] {
  return list<unknown>(value).flatMap((item): FreezerPortion[] => {
    if (!isRecord(item) || !str(item.id) || !str(item.recipeId)) return [];
    if (typeof item.portions === 'number' && str(item.frozenOn)) return [item as unknown as FreezerPortion];
    if (typeof item.portionsRemaining !== 'number' || item.portionsRemaining <= 0 || item.status !== 'available' || !str(item.frozenAt)) return [];
    return [{
      id: item.id as string,
      recipeId: item.recipeId as string,
      name: str(item.name) ? item.name as string : item.recipeId as string,
      portions: item.portionsRemaining,
      preparedOn: String(item.preparedAt ?? item.frozenAt).slice(0, 10),
      frozenOn: String(item.frozenAt).slice(0, 10),
      useBy: String(item.recommendedUseBy ?? item.frozenAt).slice(0, 10),
      status: 'frozen',
      confirmedAt: String(item.lastConfirmedAt ?? item.updatedAt ?? item.frozenAt),
      updatedAt: String(item.updatedAt ?? item.frozenAt),
    }];
  });
}

const validCycles = (value: unknown) => list<PlanningCycle>(value).filter((item) => isRecord(item) && str(item.id) && str(item.startDate) && str(item.mealWindowStart) && Array.isArray(item.notes));
const validHistory = (value: unknown) => list<MealHistoryEntry>(value).filter((item) => isRecord(item) && str(item.id) && str(item.plannedFor) && str(item.recipeId));
const validFeedback = (value: unknown) => list<CycleFeedback>(value).filter((item) => isRecord(item) && str(item.id) && Array.isArray(item.liked));
const pick = <T extends object,>(defaults: T, input: unknown): T => isRecord(input)
  ? Object.fromEntries(Object.keys(defaults).map((key) => [key, key in input && typeof input[key] === typeof (defaults as Record<string, unknown>)[key] ? input[key] : (defaults as Record<string, unknown>)[key]])) as T
  : defaults;

/** Fills missing fields without changing values the user already has. */
export function normalizeFoodPlanner(value: unknown): FoodPlannerState {
  const defaults = createFoodPlannerState();
  if (!value || typeof value !== 'object') return defaults;
  const input = value as Partial<FoodPlannerState>;
  return {
    version: 1,
    settings: { ...pick(defaults.settings, input.settings), timeZone: 'Europe/Amsterdam' },
    researchSettings: normalizeResearchSettings(input.researchSettings),
    taste: pick(defaults.taste, input.taste),
    cycles: validCycles(input.cycles),
    history: validHistory(input.history),
    inventory: inventoryItems(input.inventory),
    questions: list(input.questions),
    freezer: freezerPortions(input.freezer),
    feedback: validFeedback(input.feedback),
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
