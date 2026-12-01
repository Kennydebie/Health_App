import type { AppData } from '../../types/models';
import type { Project73Data } from '../../types/project73';
import { createProject73Defaults, DEFAULT_PLANNING_PREFERENCES } from './defaults';
import { DEFAULT_METABOLIC_SETTINGS, recommendTargets } from './metabolism';
import { dailyWeights } from './weightTrend';
import { FOOD_PLANNER_DATA_VERSION, normalizeFoodPlanner } from '../foodPlanner/state';

export const PROJECT73_DATA_VERSION = 13;
/** v15: the goal is back to 75 kg (Kenny's choice); see restoreGoal75. */
export const APP_DATA_VERSION = Math.max(15, FOOD_PLANNER_DATA_VERSION);
export const GOAL_WEIGHT_KG = 75;
/** Kenny's starting weight from the brief, used until a real weigh-in exists. */
export const START_WEIGHT_KG = 88;
/** The goal the v13 upgrade used to set automatically. */
const AUTO_SET_GOAL_KG = 73;
const LEGACY_DEFAULT_TARGETS = { calorieTarget: 2100, proteinTarget: 170, carbTarget: 205, fatTarget: 67 };

type MaybeProject73 = Omit<AppData, keyof Project73Data> & Partial<Project73Data>;

/** Fills Project 73 fields on any data object without changing values the user already has. */
export function withProject73Fields(data: MaybeProject73): AppData {
  const defaults = createProject73Defaults();
  return {
    ...data,
    upgradeNotice: data.upgradeNotice ?? null,
    verifiedNutrition: data.verifiedNutrition && typeof data.verifiedNutrition === 'object' ? data.verifiedNutrition : {},
    metabolicSettings: { ...defaults.metabolicSettings, ...data.metabolicSettings, overrides: { ...DEFAULT_METABOLIC_SETTINGS.overrides, ...data.metabolicSettings?.overrides }, version: 1 },
    planningPreferences: { ...DEFAULT_PLANNING_PREFERENCES, ...data.planningPreferences, version: 1 },
    mealPlans: Array.isArray(data.mealPlans) ? data.mealPlans : [],
    customRecipes: Array.isArray(data.customRecipes) ? data.customRecipes : [],
    favoriteRecipeIds: Array.isArray(data.favoriteRecipeIds) ? data.favoriteRecipeIds : [],
    pantry: Array.isArray(data.pantry) ? data.pantry : [],
    shoppingStatus: data.shoppingStatus ?? null,
    foodPlanner: normalizeFoodPlanner(data.foodPlanner),
  };
}

function latestWeight(data: Pick<AppData, 'measurements'>) {
  return dailyWeights(data.measurements).at(-1)?.weightKg ?? null;
}

/**
 * One-time upgrade from the Project 75 data model (v12) to Project 73 (v13).
 * - The goal stays as it is (75 kg for Kenny); see restoreGoal75 for accounts an older version moved to 73 kg.
 * - Age 29 (the old default) becomes 30.
 * - Calorie/macro targets are only replaced when they are still the untouched Project 75 defaults;
 *   otherwise the user keeps their values and the new suggestion is offered for review.
 * - No history (weights, food logs, workouts, photos) is changed.
 */
export function upgradeToProject73(input: MaybeProject73, today: string): AppData {
  const data = withProject73Fields(input);
  // v14 only adds the food planner (filled with defaults above); v15 restores the 75 kg goal.
  if (input.version >= PROJECT73_DATA_VERSION) {
    const restored = input.version < 15 ? restoreGoal75(data, today) : data;
    return { ...restored, version: Math.max(input.version, APP_DATA_VERSION) };
  }
  const changes: string[] = [];
  const profile = { ...data.profile };
  if (profile.age === 29) {
    profile.age = 30;
    changes.push('Je leeftijd is bijgewerkt naar 30 jaar.');
  }
  const metabolicSettings = { ...data.metabolicSettings, previousGoalWeightKg: data.metabolicSettings.previousGoalWeightKg === profile.goalWeightKg ? null : data.metabolicSettings.previousGoalWeightKg, updatedAt: new Date().toISOString() };
  const weightKg = latestWeight(data) ?? START_WEIGHT_KG;
  const recommendation = recommendTargets({ sex: profile.sex, age: profile.age, heightCm: profile.heightCm, weightKg, goalWeightKg: profile.goalWeightKg }, metabolicSettings, today);
  const untouched = profile.calorieTarget === LEGACY_DEFAULT_TARGETS.calorieTarget && profile.proteinTarget === LEGACY_DEFAULT_TARGETS.proteinTarget
    && profile.carbTarget === LEGACY_DEFAULT_TARGETS.carbTarget && profile.fatTarget === LEGACY_DEFAULT_TARGETS.fatTarget;
  let pendingTargets: NonNullable<Project73Data['upgradeNotice']>['pendingTargets'] = null;
  const suggestion = { kcal: recommendation.suggested.kcal, protein: recommendation.suggested.protein, carbs: recommendation.suggested.carbs, fat: recommendation.suggested.fat };
  if (untouched) {
    profile.calorieTarget = suggestion.kcal;
    profile.proteinTarget = suggestion.protein;
    profile.carbTarget = suggestion.carbs;
    profile.fatTarget = suggestion.fat;
    changes.push(`Je dagdoelen zijn herberekend: ${suggestion.kcal} kcal en ${suggestion.protein} g eiwit.`);
  } else {
    // The user's own targets become explicit overrides so recalculation never silently replaces them.
    metabolicSettings.overrides = { ...metabolicSettings.overrides, kcal: profile.calorieTarget, protein: profile.proteinTarget, carbs: profile.carbTarget, fat: profile.fatTarget };
  }
  if (!untouched && (profile.calorieTarget !== suggestion.kcal || profile.proteinTarget !== suggestion.protein)) {
    pendingTargets = suggestion;
    changes.push(`Je eigen doelen (${profile.calorieTarget} kcal, ${profile.proteinTarget} g eiwit) zijn bewaard. Er staat een nieuwe suggestie voor je klaar.`);
  }
  const activeGoal = data.activeGoal;
  const hadHistory = data.measurements.length + data.foodLog.length + data.sessions.length > 0;
  if (hadHistory) changes.push('Al je metingen, voedingslogs, trainingen en foto’s zijn behouden.');
  // Weekday labels in the training program are display-only; show them in Dutch.
  const dayLabels: Record<string, string> = { Mon: 'ma', Tue: 'di', Wed: 'wo', Thu: 'do', Fri: 'vr', Sat: 'za', Sun: 'zo' };
  const program = data.program.map((day) => dayLabels[day.label] ? { ...day, label: dayLabels[day.label] } : day);
  return {
    ...data,
    version: APP_DATA_VERSION,
    program,
    profile,
    activeGoal,
    metabolicSettings,
    upgradeNotice: changes.length && input.version > 0 && hadHistory
      ? { fromVersion: input.version, at: new Date().toISOString(), changes, pendingTargets, dismissed: false }
      : null,
  };
}

/**
 * v15: the goal is 75 kg. Earlier versions moved an untouched 75 kg goal to 73 kg automatically
 * (recognisable by goal 73 with 75 as the stored milestone). That automatic change is undone; a
 * goal the user chose themselves is left alone. Targets are only recalculated when they are not
 * the user's own overrides.
 */
export function restoreGoal75(data: AppData, today: string): AppData {
  if (data.profile.goalWeightKg !== AUTO_SET_GOAL_KG || data.metabolicSettings.previousGoalWeightKg !== GOAL_WEIGHT_KG) return data;
  const profile = { ...data.profile, goalWeightKg: GOAL_WEIGHT_KG };
  const metabolicSettings = { ...data.metabolicSettings, previousGoalWeightKg: null, updatedAt: new Date().toISOString() };
  const changes = [`Je streefgewicht is teruggezet naar ${GOAL_WEIGHT_KG} kg.`];
  if (metabolicSettings.overrides.kcal == null && metabolicSettings.overrides.protein == null) {
    const weightKg = latestWeight(data) ?? START_WEIGHT_KG;
    const recommendation = recommendTargets({ sex: profile.sex, age: profile.age, heightCm: profile.heightCm, weightKg, goalWeightKg: profile.goalWeightKg }, metabolicSettings, today);
    profile.calorieTarget = recommendation.suggested.kcal;
    profile.proteinTarget = recommendation.suggested.protein;
    profile.carbTarget = recommendation.suggested.carbs;
    profile.fatTarget = recommendation.suggested.fat;
    changes.push(`Je dagdoelen zijn herberekend: ${profile.calorieTarget} kcal en ${profile.proteinTarget} g eiwit.`);
  }
  const activeGoal = data.activeGoal.targetWeightKg === AUTO_SET_GOAL_KG
    ? { ...data.activeGoal, targetWeightKg: GOAL_WEIGHT_KG, targetRangeKg: [GOAL_WEIGHT_KG - 0.5, GOAL_WEIGHT_KG + 0.5] as [number, number] }
    : data.activeGoal;
  const hadHistory = data.measurements.length + data.foodLog.length + data.sessions.length > 0;
  return {
    ...data,
    profile,
    activeGoal,
    metabolicSettings,
    upgradeNotice: hadHistory ? { fromVersion: data.version, at: new Date().toISOString(), changes, pendingTargets: null, dismissed: false } : data.upgradeNotice,
  };
}
