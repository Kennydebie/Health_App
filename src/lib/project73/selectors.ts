import { getIngredient } from '../../data/project73/ingredients';
import { projectConfirmedPantry } from '../foodPlanner/model';
import { builtinRecipes } from '../../data/project73/recipes';
import type { AppData } from '../../types/models';
import type { MealPlan, PlannedMeal, Recipe } from '../../types/project73';
import { getNutritionTotals } from '../selectors';
import { minimumCalories, recommendTargets, type TargetRecommendation } from './metabolism';
import { dayTotals, type PlannerContext } from './mealPlanner';
import { assessProgress, type AdherenceSummary, type CoachAssessment } from './progressCoach';
import { mealNutrition, type NutritionOverrides } from './recipeMath';
import { addDays, dailyWeights, dayIndex, observedRate, smoothedTrend, weeklyAverages, weightProgress, type ObservedRate, type TrendPoint, type WeeklyAverage, type WeightProgress } from './weightTrend';

/** Verified per-100 nutrition from matched products, keyed by ingredient. */
export function nutritionOverrides(data: Pick<AppData, 'verifiedNutrition'>): NutritionOverrides {
  return Object.fromEntries(Object.entries(data.verifiedNutrition ?? {}).map(([ingredientId, value]) => [ingredientId, value.per100]));
}

export function allRecipes(data: Pick<AppData, 'customRecipes'>): Recipe[] {
  return [...builtinRecipes, ...data.customRecipes];
}

export function recipeMapFor(data: Pick<AppData, 'customRecipes'>) {
  return new Map(allRecipes(data).map((recipe) => [recipe.id, recipe]));
}

export function activePlan(data: Pick<AppData, 'mealPlans'>): MealPlan | null {
  return [...data.mealPlans].filter((plan) => plan.status === 'active').sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

/** Meals for a date: the active plan wins; otherwise the most recent plan that covers the date. */
export function mealsOn(data: Pick<AppData, 'mealPlans'>, date: string): PlannedMeal[] {
  const plans = [...data.mealPlans].sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || b.createdAt.localeCompare(a.createdAt));
  for (const plan of plans) {
    const meals = plan.meals.filter((meal) => meal.date === date);
    if (meals.length) return meals.sort((a, b) => a.order - b.order);
  }
  return [];
}

export function findMeal(data: Pick<AppData, 'mealPlans'>, mealId: string) {
  for (const plan of data.mealPlans) {
    const meal = plan.meals.find((item) => item.id === mealId);
    if (meal) return { plan, meal };
  }
  return null;
}

export function weightSeries(data: Pick<AppData, 'measurements'>) {
  const daily = dailyWeights(data.measurements);
  return { daily, trend: smoothedTrend(daily), weekly: weeklyAverages(daily) };
}

export function currentWeightKg(data: Pick<AppData, 'measurements'> & Partial<Pick<AppData, 'metabolicSettings'>>, fallback?: number) {
  const { trend } = weightSeries(data);
  return trend.at(-1)?.trendKg ?? fallback ?? data.metabolicSettings?.baselineWeightKg ?? 86;
}

export function targetRecommendation(data: AppData, today: string): TargetRecommendation {
  const weightKg = currentWeightKg(data);
  return recommendTargets({ sex: data.profile.sex, age: data.profile.age, heightCm: data.profile.heightCm, weightKg, goalWeightKg: data.profile.goalWeightKg }, data.metabolicSettings, today);
}

export function plannerContext(data: AppData, today: string): PlannerContext {
  const recentFrom = addDays(today, -Math.max(21, data.foodPlanner.taste.cooldownDays));
  return {
    recipes: allRecipes(data),
    lookup: getIngredient,
    preferences: data.foodPlanner.settings.enabled ? { ...data.planningPreferences, repeatWindowDays: data.foodPlanner.taste.cooldownDays, groceryBudgetEur: Math.max(10, data.foodPlanner.settings.foodBudgetCents / 100 - 8), staplesAtHome: false } : data.planningPreferences,
    targets: { kcal: data.profile.calorieTarget, protein: data.profile.proteinTarget, fiber: targetRecommendation(data, today).active.fiber },
    favoriteRecipeIds: data.favoriteRecipeIds,
    pantryIngredientIds: data.pantry.filter((item) => item.amount > 0).map((item) => item.ingredientId),
    recentRecipeIds: data.mealPlans.filter((plan) => plan.status === 'archived').flatMap((plan) => plan.meals.filter((meal) => meal.date >= recentFrom).map((meal) => meal.recipeId)),
    recentMeals: [...new Map([...data.mealPlans.flatMap((plan) => plan.meals.filter((meal) => meal.date >= recentFrom && (meal.status === 'eaten' || meal.locked || (plan.status === 'active' && meal.date < today))).map((meal) => [meal.id, { recipeId: meal.recipeId, date: meal.date }] as const)), ...data.foodPlanner.history.filter((meal) => meal.plannedDate >= recentFrom && !meal.chosenAgain).map((meal) => [meal.id, { recipeId: meal.recipeId, date: meal.plannedDate }] as const)]).values()],
    pantry: data.foodPlanner.settings.enabled ? projectConfirmedPantry(data, today) : data.pantry,
    overrides: nutritionOverrides(data),
    ...(data.foodPlanner.settings.enabled ? { taste: data.foodPlanner.taste, history: data.foodPlanner.history, portionFeedback: data.foodPlanner.feedback.at(-1)?.portions, flexibleMealsPerWeek: data.foodPlanner.settings.weeklyFlexibleMeals } : {}),
  };
}

export function plannedDayTotals(data: AppData, date: string) {
  return dayTotals(mealsOn(data, date), recipeMapFor(data), getIngredient, nutritionOverrides(data));
}

/** Confirmed intake (food log, including meals marked "Gegeten"). Planned food is never counted here. */
export function actualDayTotals(data: AppData, date: string) {
  return getNutritionTotals(data, date);
}

export function mealDetails(data: Pick<AppData, 'customRecipes' | 'verifiedNutrition'>, meal: Pick<PlannedMeal, 'recipeId' | 'servings'>) {
  const recipe = recipeMapFor(data).get(meal.recipeId);
  if (!recipe) return null;
  return { recipe, nutrition: mealNutrition(recipe, meal.servings, getIngredient, nutritionOverrides(data)) };
}

export function plannedDaysAhead(data: AppData, today: string) {
  const dates = new Set<string>();
  const plan = activePlan(data);
  for (const meal of plan?.meals ?? []) if (meal.date >= today) dates.add(meal.date);
  return [...dates].sort();
}

export interface WeightOverview {
  trend: TrendPoint[];
  weekly: WeeklyAverage[];
  progress: WeightProgress;
  rate28: ObservedRate | null;
  forecastDate: string | null;
  forecastBasis: 'observed' | 'planned' | 'none';
  expectedKgPerWeek: number;
}

export function weightOverview(data: AppData, today: string): WeightOverview {
  const { trend, weekly } = weightSeries(data);
  const recommendation = targetRecommendation(data, today);
  const start = data.activeGoal.startingWeightKg ?? trend[0]?.weightKg ?? null;
  const progress = weightProgress(trend, start, data.profile.goalWeightKg, data.metabolicSettings.previousGoalWeightKg);
  const rate28 = observedRate(trend, 28, today);
  let forecastDate: string | null = null;
  let forecastBasis: WeightOverview['forecastBasis'] = 'none';
  if (progress.currentKg == null) {
    forecastBasis = 'none';
  } else if (progress.remainingKg <= 0) {
    forecastDate = today;
    forecastBasis = 'observed';
  } else if (rate28?.reliable && rate28.kgPerWeek > 0.05) {
    forecastDate = addDays(today, Math.round((progress.remainingKg / rate28.kgPerWeek) * 7));
    forecastBasis = 'observed';
  } else if (recommendation.expectedKgPerWeek > 0.05) {
    forecastDate = recommendation.forecasts.target.date;
    forecastBasis = 'planned';
  }
  return { trend, weekly, progress, rate28, forecastDate, forecastBasis, expectedKgPerWeek: recommendation.expectedKgPerWeek };
}

export function adherenceSummary(data: AppData, today: string, windowDays = 21): AdherenceSummary {
  const from = addDays(today, -windowDays);
  const dates = Array.from({ length: windowDays }, (_, index) => addDays(from, index));
  const intakeDays = dates.map((date) => ({ date, totals: getNutritionTotals(data, date) })).filter((day) => {
    const record = data.nutritionDayRecords.find((item) => item.date === day.date);
    if (record?.untrackedTreatment || record?.completeness === 'partially_logged') return false;
    const meals = mealsOn(data, day.date);
    const confirmedPlan = meals.filter((meal) => meal.slot !== 'snack').length >= 3 && meals.every((meal) => meal.status === 'eaten');
    return day.totals.calories > 0 && (record?.completeness === 'fully_logged' || Boolean(record?.finishedAt) || confirmedPlan);
  });
  const meals = data.mealPlans.flatMap((plan) => plan.meals).filter((meal) => meal.date >= from && meal.date < today);
  const unique = new Map(meals.map((meal) => [meal.id, meal]));
  const list = [...unique.values()];
  return {
    daysWithIntake: intakeDays.length,
    windowDays,
    averageKcal: intakeDays.length ? intakeDays.reduce((sum, day) => sum + day.totals.calories, 0) / intakeDays.length : null,
    averageProtein: intakeDays.length ? intakeDays.reduce((sum, day) => sum + day.totals.protein, 0) / intakeDays.length : null,
    plannedMeals: list.length,
    eatenMeals: list.filter((meal) => meal.status === 'eaten').length,
    skippedOrReplaced: list.filter((meal) => meal.status === 'skipped' || meal.status === 'replaced').length,
  };
}

function strengthSessionsBetween(data: AppData, from: string, to: string) {
  return data.sessions.filter((session) => session.completedAt && session.date >= from && session.date < to).length;
}

export function progressAssessment(data: AppData, today: string): CoachAssessment {
  const overview = weightOverview(data, today);
  const lastChange = [...data.nutritionTargetHistory].sort((a, b) => b.date.localeCompare(a.date))[0];
  const daysSinceTargetChange = lastChange ? dayIndex(today) - dayIndex(lastChange.date) : null;
  const assessment = assessProgress({
    rate: overview.rate28,
    expectedKgPerWeek: overview.expectedKgPerWeek,
    desiredBand: data.metabolicSettings.desiredLossKgPerWeek,
    currentKg: overview.progress.currentKg,
    kcalTarget: data.profile.calorieTarget,
    proteinTarget: data.profile.proteinTarget,
    adherence: adherenceSummary(data, today),
    strengthSessionsLast4Weeks: strengthSessionsBetween(data, addDays(today, -28), addDays(today, 1)),
    strengthSessionsPrevious4Weeks: strengthSessionsBetween(data, addDays(today, -56), addDays(today, -28)),
    daysSinceTargetChange: daysSinceTargetChange != null && data.nutritionTargetHistory.length > 1 ? daysSinceTargetChange : null,
  });
  const calibration = calibrationStatus(data, today);
  return { ...assessment, calorieAdjustment: calibration.proposal ? { deltaKcal: calibration.proposal.deltaKcal, reason: calibration.proposal.reason } : null };
}

/** Conservative product rules, not a measurement of a person's metabolism. */
export function calibrationStatus(data: AppData, today: string) {
  const weights = dailyWeights(data.measurements).filter((item) => item.date <= today && dayIndex(today) - dayIndex(item.date) <= 56);
  const weekly = weeklyAverages(weights);
  const completedWeeks = weekly.length;
  const requiredWeeks = 6;
  const base = { completedWeeks, requiredWeeks, ready: false, proposal: null as { deltaKcal: number; nextKcal: number; reason: string } | null };
  if (!data.metabolicSettings.calibrationEnabled) return { ...base, reason: 'Trendvoorstellen staan uit. Je profielberekening blijft beschikbaar.' };
  if (data.activeGoal.phase !== 'fat_loss' || data.activeGoal.status !== 'active' || data.pausePeriods.some((pause) => !pause.endDate)) return { ...base, reason: 'Je plan staat op onderhoud of pauze. Er wordt geen afvaldoel bijgesteld.' };
  if (weekly.length < 6 || !weights[0] || dayIndex(weights.at(-1)!.date) - dayIndex(weights[0].date) < 35) return { ...base, reason: `${completedWeeks} van 6 meetweken beschikbaar. Weeg wekelijks op dezelfde ochtend; één losse meting verandert je tekort niet.` };
  if (dayIndex(today) - dayIndex(weights.at(-1)!.date) > 10) return { ...base, reason: 'Je laatste weging is te oud. Vul eerst je weekweging aan.' };
  const lastChange = [...data.nutritionTargetHistory].sort((a, b) => b.date.localeCompare(a.date))[0];
  if (lastChange && dayIndex(today) - dayIndex(lastChange.date) < 14) return { ...base, reason: 'Je doel veranderde minder dan twee weken geleden. Geef het eerst tijd.' };
  // Fit the raw weekly means; smoothing would systematically lag a weekly series.
  const points = weekly.map((item) => ({ date: item.weekStart, weightKg: item.averageKg, trendKg: item.averageKg }));
  const rate = observedRate(points, 56, today);
  if (!rate?.reliable) return { ...base, reason: 'Nog geen voldoende verspreide gewichtstrend.' };
  const intake = adherenceSummary(data, today, 21);
  const ready = true;
  if (rate.kgPerWeek > data.metabolicSettings.desiredLossKgPerWeek[1] + 0.15) return { ...base, ready, reason: 'Je valt meerdere weken sneller af dan gepland. Bekijk ook honger, energie en training.', proposal: { deltaKcal: 100, nextKcal: data.profile.calorieTarget + 100, reason: 'Een iets kleiner tekort is rustiger vol te houden.' } };
  if (rate.kgPerWeek >= 0.1) return { ...base, ready, reason: 'Je gewicht daalt. Houd je huidige plan aan; rustig afvallen is ook vooruitgang.' };
  if (intake.daysWithIntake < 14 || intake.averageKcal === null) return { ...base, ready, reason: 'Je trend is stabiel. Voor een lager voorstel zijn minstens 14 volledig bevestigde eetdagen in de laatste 21 dagen nodig.' };
  if (intake.averageKcal > data.profile.calorieTarget * 1.05 || intake.averageKcal < data.profile.calorieTarget * 0.9) return { ...base, ready, reason: 'Je geregistreerde inname wijkt af van je doel. Bekijk eerst porties en registratie, voordat je minder gaat eten.' };
  if (data.metabolicSettings.overrides.kcal !== null) return { ...base, ready, reason: 'Je gebruikt een eigen caloriedoel. Pas dat bewust aan in Instellingen; het wordt niet door de trend overschreven.' };
  const nextKcal = data.profile.calorieTarget - 100;
  const recommendation = targetRecommendation(data, today);
  if (nextKcal < minimumCalories(data.profile.sex) || nextKcal < recommendation.tdee * 0.8) return { ...base, ready, reason: 'Een verdere verlaging valt buiten de grenzen van dit automatische advies. Houd je plan aan en bespreek je situatie zo nodig met een diëtist.' };
  return { ...base, ready, reason: 'Je trend is stabiel bij voldoende bevestigde inname. Controleer eerst of honger, ziekte, medicatie of veranderde activiteit meespelen.', proposal: { deltaKcal: -100, nextKcal, reason: 'Een klein voorstel van 100 kcal minder. Je beslist zelf en eiwit blijft behouden.' } };
}
