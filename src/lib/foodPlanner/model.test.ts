import { describe, expect, it } from 'vitest';
import { createInitialData } from '../../data/initialData';
import { getIngredient } from '../../data/project73/ingredients';
import { configureFoodPlanner, confirmInventory, confirmStaples, cycleForDate, extraRequirements, inventoryQuestions, planFreezerMeal, projectConfirmedPantry, projectedInventory, recordFreezerAction, recordFreezerMeal, saveCycleFeedback } from './model';
import { createPlan, markMealEaten, synchronizeNutritionChange } from '../project73/actions';
import { activePlan, plannerContext } from '../project73/selectors';
import { evaluatePlanQuality, replaceMeal } from '../project73/mealPlanner';
import { shoppingRequirements } from '../project73/shoppingFingerprint';
import { createBackup, backupToAppData } from '../backup';
import { mergeAppData } from '../appDataIntegrity';
import type { IngredientRequirement } from '../../types/shopping';

const today = '2026-12-01';
const initial = () => configureFoodPlanner(createInitialData(), today);
describe('Food Planner calendar and profile', () => {
  it('anchors calendar cycles across month and DST boundaries without queued catchup', () => {
    expect(cycleForDate(today).cycleStart).toBe(today);
    expect(cycleForDate('2026-12-03').nextCycleDate).toBe('2026-12-04');
    expect(cycleForDate('2027-01-02').cycleStart).toBe('2026-12-31');
    expect(cycleForDate(new Date('2026-12-03T23:30:00Z')).cycleStart).toBe('2026-12-04');
    expect(cycleForDate('2027-03-29').cycleEnd).toMatch(/^2027-03-/);
  });
  it('uses the new explicit baseline without fabricating a weighing and activates once', () => {
    const data = initial();
    expect(data.metabolicSettings).toMatchObject({ baselineWeightKg: 88, activityFactor: 1.2 });
    expect(data.profile.goalWeightKg).toBe(75);
    expect(data.profile.calorieTarget).toBeGreaterThanOrEqual(1800);
    expect(data.measurements).toHaveLength(0);
    data.profile.goalWeightKg = 77;
    expect(configureFoodPlanner(data, today).profile.goalWeightKg).toBe(77);
  });
  it('produces a full day pattern with two quick dinners and nutritional checks', () => {
    const data = createPlan(today, 3, today, 42)(confirmStaples(initial(), true, today));
    const plan = activePlan(data)!;
    const context = plannerContext(data, today);
    expect(plan.meals.filter((meal) => meal.slot === 'dinner')).toHaveLength(3);
    expect(plan.meals.filter((meal) => meal.slot === 'dinner' && context.recipes.find((recipe) => recipe.id === meal.recipeId)!.totalMinutes <= 30).length).toBeGreaterThanOrEqual(2);
    for (const day of evaluatePlanQuality(plan, context).days) {
      expect(day.mainMeals).toBe(3);
      expect(day.kcal).toBeGreaterThanOrEqual(data.profile.calorieTarget * 0.9);
      expect(day.protein).toBeGreaterThanOrEqual(data.profile.proteinTarget * 0.9);
    }
    const reqs = extraRequirements(data, today);
    expect(reqs.filter((req) => req.category === 'drink')).toHaveLength(3);
    expect(reqs.some((req) => req.ingredientId === 'drink-coke-zero')).toBe(true);
    expect(extraRequirements(data, '2026-12-04').map((req) => req.ingredientId)).not.toEqual(reqs.map((req) => req.ingredientId));
  });
});
describe('Confirmed inventory, leftovers and history', () => {
  it('asks only relevant uncertainty, never subtracts a probable purchase, ages milk faster than spices', () => {
    let data = confirmInventory(initial(), 'halfvolle_melk', 'present', 1000, today);
    const record = data.foodPlanner.inventory[0];
    expect(projectedInventory(record, '2026-12-15').status).toBe('probably_empty');
    data = confirmInventory(data, 'paprikapoeder', 'present', 30, today);
    expect(projectedInventory(data.foodPlanner.inventory[1], '2026-12-15').status).toBe('probably_present');
    data.foodPlanner.inventory[0] = { ...record, status: 'probably_present', source: 'purchase' };
    expect(projectConfirmedPantry(data, today).some((item) => item.ingredientId === 'halfvolle_melk')).toBe(false);
    const req: IngredientRequirement = { ingredientId: 'halfvolle_melk', name: 'Melk', unit: 'ml', amount: 300, netAmount: 300, pantryAmount: 0, staple: false, meals: [] };
    expect(inventoryQuestions(data, [req], today)).toHaveLength(1);
    expect(inventoryQuestions(data, [], today)).toHaveLength(0);
    data = confirmInventory(data, 'halfvolle_melk', 'probably_empty', 0, today);
    expect(inventoryQuestions(data, [req], today)).toHaveLength(0);
  });
  it('only adds needed household products, separately categorised; stock prevents drink buildup', () => {
    let data = initial();
    expect(extraRequirements(data, today).some((req) => req.category === 'household')).toBe(false);
    data = confirmInventory(data, 'household-detergent', 'empty', 0, today);
    data = confirmInventory(data, 'drink-coke-zero', 'present', 1, today);
    expect(extraRequirements(data, today).find((req) => req.ingredientId === 'household-detergent')?.category).toBe('household');
    expect(extraRequirements(data, today).find((req) => req.ingredientId === 'drink-coke-zero')?.netAmount).toBe(0);
  });
  it('confirms freezer batches once, reserves portions and consumes once after eating', () => {
    let data = createPlan(today, 3, today, 42)(initial());
    const meal = activePlan(data)!.meals.find((item) => item.slot === 'dinner')!;
    const input = { id: 'batch-1', recipeId: meal.recipeId, portions: 2, preparedAt: today, frozenAt: today };
    data = recordFreezerMeal(data, input);
    data = recordFreezerMeal(data, input);
    expect(data.foodPlanner.freezer).toHaveLength(1);
    data = planFreezerMeal(data, 'batch-1', meal.id, today);
    const required = shoppingRequirements(data, activePlan(data)!, today);
    expect(required.flatMap((item) => item.meals).some((item) => item.mealId === meal.id)).toBe(false);
    const next = synchronizeNutritionChange(data, markMealEaten(meal.id)(data), today);
    expect(next.foodPlanner.freezer[0].portionsRemaining).toBe(1);
    const repeated = synchronizeNutritionChange(next, markMealEaten(meal.id)(next), today);
    expect(repeated.foodPlanner.freezer[0].portionsRemaining).toBe(1);
    expect(recordFreezerAction(next, 'batch-1', 'used', 1, today, `meal-consumed:${meal.id}`).foodPlanner.freezer[0].portionsRemaining).toBe(1);
    expect(recordFreezerMeal(initial(), { ...input, frozenAt: '2026-12-05' }).foodPlanner.freezer).toHaveLength(0);
  });
  it('replaces only one meal and keeps all other quantities exactly', () => {
    const data = createPlan(today, 3, today, 42)(initial());
    const plan = activePlan(data)!;
    const target = plan.meals.find((meal) => meal.slot === 'dinner')!;
    const replaced = replaceMeal(plan, target.id, plannerContext(data, today), 99);
    expect(replaced.meals.find((meal) => meal.id === target.id)?.recipeId).not.toBe(target.recipeId);
    expect(replaced.meals.filter((meal) => meal.id !== target.id)).toEqual(plan.meals.filter((meal) => meal.id !== target.id));
  });
  it('persists feedback, keeps exploration, and preserves all planner fields through backup/merge', () => {
    const data = saveCycleFeedback(initial(), { cycleStart: today, portions: 'too_little', recipeRatings: [{ recipeId: 'zalm_dragon_kwark', rating: 'repeat' }], leftovers: true });
    expect(plannerContext(data, today).portionFeedback).toBe('too_little');
    expect(data.favoriteRecipeIds).toContain('zalm_dragon_kwark');
    expect(data.foodPlanner.taste.noveltyTarget).toBe(0.5);
    const restored = backupToAppData(createBackup(data));
    expect(restored.foodPlanner).toEqual(data.foodPlanner);
    const stale = structuredClone(data); stale.foodPlanner.settings.updatedAt = '2020-01-01'; stale.foodPlanner.settings.foodBudgetCents = 100;
    expect(mergeAppData(data, stale).data.foodPlanner.settings.foodBudgetCents).toBe(6000);
    expect(getIngredient('household-shampoo')?.purchaseCategory).toBe('household');
  });
});
