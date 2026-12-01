import { describe, expect, it } from 'vitest';
import { createInitialData } from '../../data/initialData';
import { getIngredient } from '../../data/project73/ingredients';
import { builtinRecipes } from '../../data/project73/recipes';
import { emptyMeasurementValues } from '../appDataMigration';
import { appDataFingerprint } from '../appDataIntegrity';
import { acceptSuggestedTargets, createPlan, markMealEaten, synchronizeNutritionChange, toggleMealLock, updateMetabolicSettings } from './actions';
import { weeklyCheckIn } from './checkIn';
import { estimatePlanCost } from './costEstimate';
import { evaluatePlanQuality, generateMealPlan, type PlannerContext } from './mealPlanner';
import { DEFAULT_METABOLIC_SETTINGS, recommendTargets } from './metabolism';
import { activePlan, adherenceSummary, calibrationStatus, mealsOn, plannerContext } from './selectors';
import { shoppingBudgetCents, shoppingFingerprint, shoppingRequirements } from './shoppingFingerprint';
import { addDays } from './weightTrend';

const date = '2026-11-19';
function startData() {
  const data = createInitialData();
  data.profile = { ...data.profile, age: 30, heightCm: 174, goalWeightKg: 75 };
  data.metabolicSettings = { ...data.metabolicSettings, baselineWeightKg: 86, activityFactor: 1.2 };
  return acceptSuggestedTargets(date)(data);
}

describe('personal nutrition plan requirements', () => {
  it('uses the stated sedentary profile and caps an unrealistic deadline', () => {
    const data = startData();
    expect(data.profile.calorieTarget).toBe(1850);
    expect(data.profile.proteinTarget).toBe(145);
    const target = recommendTargets({ sex: 'male', age: 30, heightCm: 174, weightKg: 86, goalWeightKg: 75 }, { ...DEFAULT_METABOLIC_SETTINGS, activityFactor: 1.2, pace: 'timeframe', timeframeMonths: 1 }, date);
    expect(target.bmr).toBe(1802.5);
    expect(target.dailyDeficit).toBeLessThanOrEqual(target.tdee * 0.2 + 25);
  });

  it('produces varied three- and seven-day menus with honest quality and package costs', () => {
    const context = plannerContext(startData(), date);
    for (const days of [3, 7]) for (const seed of [1, 7, 42, 120]) {
      const plan = generateMealPlan({ startDate: date, days, seed }, context);
      expect(new Set(plan.meals.map((meal) => meal.recipeId)).size).toBe(plan.meals.length);
      const quality = evaluatePlanQuality(plan, context);
      expect(quality.estimatedCostCents).not.toBeNull();
      expect(quality.estimatedCostCents!).toBeLessThanOrEqual(quality.budgetCents!);
      for (const day of quality.days) {
        expect(day.mainMeals).toBe(3);
        expect(Math.abs(day.kcal - context.targets.kcal), JSON.stringify(day)).toBeLessThanOrEqual(context.targets.kcal * 0.05);
        expect(day.protein, JSON.stringify(day)).toBeGreaterThanOrEqual(context.targets.protein * 0.95);
        expect(day.fiber, JSON.stringify(day)).toBeGreaterThanOrEqual(30);
        expect(day.vegetablesGrams, JSON.stringify(day)).toBeGreaterThanOrEqual(250);
        expect(day.fruitGrams, JSON.stringify(day)).toBeGreaterThanOrEqual(200);
      }
    }
  });

  it('excludes recently eaten recipes when creating the following three days', () => {
    const context = plannerContext(startData(), date);
    const first = generateMealPlan({ startDate: date, days: 3, seed: 4 }, context);
    const second = generateMealPlan({ startDate: addDays(date, 3), days: 3, seed: 4 }, { ...context, recentMeals: first.meals.map(({ recipeId, date: mealDate }) => ({ recipeId, date: mealDate })) });
    expect(second.meals.some((meal) => first.meals.some((other) => other.recipeId === meal.recipeId))).toBe(false);
    expect(second.meals.filter((meal) => meal.slot !== 'snack')).toHaveLength(9);
  });

  it('reports impossible constraints instead of serving an allergen or inventing success', () => {
    const context: PlannerContext = { ...plannerContext(startData(), date), recipes: builtinRecipes.filter((recipe) => recipe.ingredients.some((item) => item.ingredientId === 'skyr')) };
    context.preferences = { ...context.preferences, allergens: ['melk'] };
    const plan = generateMealPlan({ startDate: date, days: 3, seed: 2 }, context);
    expect(plan.meals).toHaveLength(0);
    expect(plan.warnings?.join(' ')).toContain('geen drie passende');
  });

  it('rebalances future portions while preserving eaten and locked records', () => {
    let data = createPlan(date, 3, date, 5)(startData());
    const eaten = mealsOn(data, date)[0];
    const locked = mealsOn(data, addDays(date, 1)).find((meal) => meal.slot === 'dinner')!;
    data = markMealEaten(eaten.id)(data);
    data = toggleMealLock(locked.id)(data);
    const snapshot = structuredClone(data);
    const next = updateMetabolicSettings({ overrides: { ...data.metabolicSettings.overrides, kcal: 1900 } }, date)(data);
    expect(activePlan(next)?.targets.kcal).toBe(1900);
    expect(activePlan(next)?.meals.find((meal) => meal.id === eaten.id)).toEqual(activePlan(snapshot)?.meals.find((meal) => meal.id === eaten.id));
    expect(activePlan(next)?.meals.find((meal) => meal.id === locked.id)).toEqual(activePlan(snapshot)?.meals.find((meal) => meal.id === locked.id));
    expect(next.foodLog).toEqual(snapshot.foodLog);
    const measured = { ...next, measurements: [{ ...emptyMeasurementValues, id: 'm1', measuredAt: `${date}T08:00:00`, weightKg: 84, source: 'manual' as const, createdAt: `${date}T08:00:00` }] };
    expect(synchronizeNutritionChange(next, measured, date).profile.calorieTarget).toBe(1900);
  });

  it('costs full packages after pantry and invalidates changed quantities and preferences', () => {
    const data = createPlan(date, 3, date, 9)(startData());
    const plan = activePlan(data)!;
    expect(appDataFingerprint(data)).toBe(appDataFingerprint(JSON.parse(JSON.stringify(data))));
    const original = shoppingFingerprint(data, plan, date);
    expect(shoppingBudgetCents(data, plan)).toBe(6000);
    const changed = { ...plan, meals: plan.meals.map((meal, index) => index === 0 ? { ...meal, servings: meal.servings + 0.25 } : meal) };
    expect(shoppingFingerprint(data, changed, date)).not.toBe(original);
    expect(shoppingFingerprint({ ...data, planningPreferences: { ...data.planningPreferences, groceryBudgetEur: 40 } }, plan, date)).not.toBe(original);
    expect(shoppingFingerprint({ ...data, planningPreferences: { ...data.planningPreferences, theme: 'light' } }, plan, date)).toBe(original);
    const context = plannerContext(data, date);
    const base = estimatePlanCost(plan, new Map(context.recipes.map((recipe) => [recipe.id, recipe])), getIngredient);
    const pantry = shoppingRequirements(data, plan, date).map((item) => ({ id: item.ingredientId, ingredientId: item.ingredientId, amount: item.amount, unit: item.unit, updatedAt: date }));
    const stocked = estimatePlanCost(plan, new Map(context.recipes.map((recipe) => [recipe.id, recipe])), getIngredient, { pantry });
    expect(base.costCents).toBeGreaterThan(0);
    expect(stocked.costCents).toBe(0);
  });

  it('requires six recent weekly measurements and complete intake before proposing a reduction', () => {
    const data = startData();
    data.nutritionTargetHistory = data.nutritionTargetHistory.map((item) => ({ ...item, date: addDays(date, -60) }));
    data.measurements = Array.from({ length: 6 }, (_, index) => ({ ...emptyMeasurementValues, id: `w${index}`, measuredAt: `${addDays(date, -35 + index * 7)}T08:00:00`, weightKg: 86, source: 'manual' as const, createdAt: date }));
    expect(weeklyCheckIn(data, date).lastDate).toBe(date);
    expect(calibrationStatus(data, date).proposal).toBeNull();
    expect(calibrationStatus({ ...data, measurements: data.measurements.slice(1) }, date).ready).toBe(false);
    // One snack per day is never treated as a complete food diary.
    const log = { id: 'f', foodId: 'custom:test', date, meal: 'snacks' as const, servingId: 'g', quantity: 1, createdAt: date, snapshot: { foodName: 'Test', unit: 'g' as const, amount: 100, image: '', servingLabel: 'test', per100: { calories: 1850, protein: 145, carbs: 180, fat: 55 }, calculated: { calories: 1850, protein: 145, carbs: 180, fat: 55 } } };
    data.foodLog = Array.from({ length: 18 }, (_, index) => ({ ...log, id: `f${index}`, date: addDays(date, -index - 1) }));
    expect(adherenceSummary(data, date).daysWithIntake).toBe(0);
    data.nutritionDayRecords = data.foodLog.map((entry) => ({ date: entry.date, completeness: 'fully_logged' }));
    expect(adherenceSummary(data, date).daysWithIntake).toBe(18);
    expect(calibrationStatus(data, date).proposal?.deltaKcal).toBe(-100);
  });
});
