import { getIngredient, ingredients } from '../../data/project73/ingredients';
import { builtinRecipes } from '../../data/project73/recipes';
import type { AppData } from '../../types/models';
import type { CycleFeedback, FoodPlannerSettings, FoodPlannerState, FreezerMeal, InventoryEvent, InventoryRecord, InventoryStatus, TasteProfile } from '../../types/foodPlanner';
import type { MealPlan, PantryItem } from '../../types/project73';
import type { IngredientRequirement } from '../../types/shopping';
import { mealNutrition } from '../project73/recipeMath';
import { addDays, dayIndex } from '../project73/weightTrend';
import { recommendTargets } from '../project73/metabolism';
import { nutritionTargetFromProfile, upsertTargetSnapshot } from '../nutritionEvaluation';

export const PLANNER_ANCHOR = '2026-12-01';
export function amsterdamDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export function createFoodPlannerState(now = new Date().toISOString()): FoodPlannerState {
  return { version: 1, settings: { enabled: false, anchorDate: PLANNER_ANCHOR, cycleDays: 3, timezone: 'Europe/Amsterdam', foodBudgetCents: 6000, autoFillCart: true, onlineDiscovery: true, eveningStartHour: 17, eveningEndHour: 23, weeklyFlexibleMeals: 1, cokeZeroPerCycle: 1, rotatingDrinksPerCycle: 2, profileConfigured: false, updatedAt: now }, taste: { favorites: ['kipfilet', 'zalmfilet', 'steak', 'broccoli', 'bimi', 'eieren', 'romig', 'kruiden'], lessPreferred: ['noedels', 'Chinese afhaal', 'veel rijst'], preferredCuisines: ['Italiaans', 'Mediterraan', 'Grieks', 'Mexicaans', 'Midden-Oosters', 'Spaans', 'Frans'], noveltyTarget: 0.5, cooldownDays: 14, updatedAt: now }, inventory: [], inventoryEvents: [], freezer: [], history: [], feedback: [], cycles: [] };
}
export function normalizeFoodPlanner(value: FoodPlannerState | undefined): FoodPlannerState {
  const defaults = createFoodPlannerState();
  if (!value || typeof value !== 'object') return defaults;
  const settings = { ...defaults.settings, ...value.settings, cycleDays: 3 as const, timezone: 'Europe/Amsterdam' as const };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(settings.anchorDate) || !Number.isFinite(dayIndex(settings.anchorDate))) settings.anchorDate = PLANNER_ANCHOR;
  settings.foodBudgetCents = Math.max(1000, Math.min(100000, Math.round(Number(settings.foodBudgetCents) || 6000)));
  const taste = { ...defaults.taste, ...value.taste };
  taste.cooldownDays = Math.max(1, Math.min(60, Math.round(Number(taste.cooldownDays) || 14)));
  taste.noveltyTarget = Math.max(0.1, Math.min(0.9, Number(taste.noveltyTarget) || 0.5));
  return { ...defaults, settings, taste, inventory: Array.isArray(value.inventory) ? value.inventory.filter((item) => item && getIngredient(item.ingredientId)) : [], inventoryEvents: Array.isArray(value.inventoryEvents) ? value.inventoryEvents.slice(-3000) : [], freezer: Array.isArray(value.freezer) ? value.freezer : [], history: Array.isArray(value.history) ? value.history : [], feedback: Array.isArray(value.feedback) ? value.feedback : [], cycles: Array.isArray(value.cycles) ? value.cycles : [] };
}
/** Calendar arithmetic, independent of DST and month boundaries. Missed cycles are not queued. */
export function cycleForDate(date: Date | string, settings = createFoodPlannerState().settings) {
  const today = typeof date === 'string' ? date.slice(0, 10) : amsterdamDate(date);
  const elapsed = Math.max(0, dayIndex(today) - dayIndex(settings.anchorDate));
  const cycleStart = addDays(settings.anchorDate, Math.floor(elapsed / 3) * 3);
  return { cycleStart, cycleEnd: addDays(cycleStart, 2), nextCycleDate: addDays(cycleStart, 3) };
}
export function configureFoodPlanner(data: AppData, today: string): AppData {
  const now = new Date().toISOString();
  const foodPlanner = normalizeFoodPlanner(data.foodPlanner);
  if (foodPlanner.settings.profileConfigured) return { ...data, foodPlanner: { ...foodPlanner, settings: { ...foodPlanner.settings, enabled: true, updatedAt: now } } };
  const metabolicSettings = { ...data.metabolicSettings, baselineWeightKg: 88, activityFactor: 1.2, strengthSessionsPerWeek: 0, overrides: { kcal: null, protein: null, carbs: null, fat: null, fiber: null }, updatedAt: now };
  const profile = { ...data.profile, age: 30, heightCm: 174, goalWeightKg: 75 };
  // The explicitly supplied baseline is an input, never a fabricated weigh-in.
  const targets = recommendTargets({ sex: profile.sex, age: profile.age, heightCm: profile.heightCm, weightKg: 88, goalWeightKg: 75 }, metabolicSettings, today).active;
  Object.assign(profile, { calorieTarget: targets.kcal, proteinTarget: targets.protein, carbTarget: targets.carbs, fatTarget: targets.fat });
  return { ...data, profile, metabolicSettings, activeGoal: { ...data.activeGoal, name: 'Project 75', startingWeightKg: 88, targetWeightKg: 75, targetRangeKg: [74.5, 75.5] }, planningPreferences: { ...data.planningPreferences, household: 1, horizonDays: 3, maxPrepMinutes: 30, groceryBudgetEur: 60, budgetPeriodDays: 3, repeatWindowDays: 14, staplesAtHome: false, allowLeftovers: false, autoPlan: true, allergens: [], dietaryRestrictions: [] }, nutritionTargetHistory: upsertTargetSnapshot(data.nutritionTargetHistory, nutritionTargetFromProfile(profile, today, 'Europe/Amsterdam')), shoppingStatus: null, foodPlanner: { ...foodPlanner, settings: { ...foodPlanner.settings, enabled: true, profileConfigured: true, updatedAt: now } } };
}
export function updateFoodPlannerSettings(data: AppData, changes: Partial<FoodPlannerSettings>): AppData {
  const foodPlanner = normalizeFoodPlanner({ ...data.foodPlanner, settings: { ...data.foodPlanner.settings, ...changes, updatedAt: new Date().toISOString() } });
  return { ...data, foodPlanner, planningPreferences: { ...data.planningPreferences, groceryBudgetEur: foodPlanner.settings.foodBudgetCents / 100 }, shoppingStatus: null };
}
export function updateFoodPlannerTaste(data: AppData, changes: Partial<TasteProfile>): AppData {
  const taste = { ...data.foodPlanner.taste, ...changes, updatedAt: new Date().toISOString() };
  return { ...data, foodPlanner: normalizeFoodPlanner({ ...data.foodPlanner, taste }), planningPreferences: { ...data.planningPreferences, repeatWindowDays: taste.cooldownDays } };
}
export function inventoryLocation(ingredientId: string): InventoryRecord['location'] {
  const ingredient = getIngredient(ingredientId);
  if (ingredient?.purchaseCategory === 'household') return 'household';
  if (ingredient?.purchaseCategory === 'drink') return 'drinks';
  if (ingredient?.staple) return 'spices';
  if (ingredient?.category === 'diepvries') return 'freezer';
  return ['zuivel', 'vlees_vis', 'eieren', 'groente'].includes(ingredient?.category ?? '') ? 'fridge' : 'cupboard';
}
/** A delivered purchase ages into uncertainty; a cart never creates physical stock. */
export function projectedInventory(item: InventoryRecord, today: string): InventoryRecord {
  if (item.status === 'empty' || item.status === 'unknown') return item;
  const date = (item.confirmedAt ?? item.purchasedAt ?? item.updatedAt).slice(0, 10);
  const age = Math.max(0, dayIndex(today) - dayIndex(date));
  const shelf = item.typicalUseDays ?? getIngredient(item.ingredientId)?.shelfLifeDays ?? 7;
  if ((item.useBy && item.useBy < today) || age >= shelf) return { ...item, status: 'probably_empty', source: 'estimate' };
  if (age > Math.min(3, Math.max(1, shelf / 4)) || item.source === 'purchase') return { ...item, status: 'probably_present', source: 'estimate' };
  return item;
}
export function projectConfirmedPantry(data: AppData, today: string): PantryItem[] {
  return data.foodPlanner.inventory.map((item) => projectedInventory(item, today)).filter((item) => item.status === 'present' && item.amount !== null && item.amount > 0).map((item) => ({ id: item.id, ingredientId: item.ingredientId, amount: item.amount!, unit: item.unit, updatedAt: item.updatedAt, note: 'Bevestigde voorraad' }));
}
export function inventoryQuestions(data: AppData, requirements: IngredientRequirement[], today: string) {
  const records = new Map(data.foodPlanner.inventory.map((item) => [item.ingredientId, projectedInventory(item, today)]));
  const questions = requirements.filter((req) => {
    const item = records.get(req.ingredientId);
    if (item?.source === 'manual' && item.confirmedAt?.slice(0, 10) === today && item.status === 'probably_empty') return false;
    return item ? ['probably_present', 'probably_empty', 'unknown'].includes(item.status) : req.staple;
  }).map((req) => ({ ingredientId: req.ingredientId, name: req.name, location: inventoryLocation(req.ingredientId), requiredAmount: req.amount, unit: req.unit, reason: 'Controleer of je genoeg hebt voor de komende maaltijden; een schatting is niet afgetrokken.' }));
  for (const item of records.values()) if (item.tracked && item.location === 'household' && ['probably_empty', 'unknown'].includes(item.status) && item.confirmedAt?.slice(0, 10) !== today && !questions.some((q) => q.ingredientId === item.ingredientId)) questions.push({ ingredientId: item.ingredientId, name: item.name, location: item.location, requiredAmount: 1, unit: item.unit, reason: 'Dit product kan bijna op zijn. Alleen na bevestiging wordt het aangevuld.' });
  return questions;
}
export function confirmInventory(data: AppData, ingredientId: string, status: InventoryStatus, amount?: number, today = amsterdamDate()): AppData {
  const ingredient = getIngredient(ingredientId);
  if (!ingredient) return data;
  const now = new Date().toISOString();
  const old = data.foodPlanner.inventory.find((item) => item.ingredientId === ingredientId);
  const safeAmount = status === 'empty' ? 0 : amount !== undefined && Number.isFinite(amount) ? Math.max(0, amount) : old?.amount ?? null;
  const record: InventoryRecord = { id: `stock-${ingredientId}`, ingredientId, name: ingredient.name, location: inventoryLocation(ingredientId), status, amount: safeAmount, unit: ingredient.unit, confirmedAt: `${today}T12:00:00Z`, purchasedAt: old?.purchasedAt ?? null, openedAt: old?.openedAt ?? null, useBy: old?.useBy && old.useBy >= today ? old.useBy : null, typicalUseDays: old?.typicalUseDays ?? ingredient.shelfLifeDays, tracked: true, updatedAt: now, source: 'manual' };
  return { ...data, shoppingStatus: null, foodPlanner: { ...data.foodPlanner, inventory: [...data.foodPlanner.inventory.filter((item) => item.ingredientId !== ingredientId), record], inventoryEvents: [...data.foodPlanner.inventoryEvents, { id: crypto.randomUUID(), ingredientId, at: now, kind: 'confirm', amount: safeAmount, unit: ingredient.unit } satisfies InventoryEvent].slice(-3000) } };
}
export function confirmStaples(data: AppData, available: boolean, today = amsterdamDate()): AppData {
  return ingredients.filter((ingredient) => ingredient.staple && !['dragon', 'harissa', 'gerookt_paprikapoeder', 'komijn', 'knoflook'].includes(ingredient.id)).reduce((next, ingredient) => confirmInventory(next, ingredient.id, available ? 'present' : 'empty', available ? (ingredient.unit === 'ml' ? 250 : 30) : 0, today), data);
}
export function extraRequirements(data: AppData, cycleStart: string): IngredientRequirement[] {
  const settings = data.foodPlanner.settings;
  const rotation = ['drink-sparkling', 'drink-iced-tea-zero', 'drink-flavoured-water', 'drink-tonic-zero'];
  const index = Math.floor((dayIndex(cycleStart) - dayIndex(settings.anchorDate)) / 3);
  const ids = [...Array.from({ length: Math.min(1, settings.cokeZeroPerCycle) }, () => 'drink-coke-zero'), ...Array.from({ length: Math.min(2, settings.rotatingDrinksPerCycle) }, (_, n) => rotation[((index * 2 + n) % rotation.length + rotation.length) % rotation.length]), ...data.foodPlanner.inventory.filter((item) => item.tracked && item.location === 'household' && item.status === 'empty').map((item) => item.ingredientId)];
  const pantry = projectConfirmedPantry(data, cycleStart);
  return [...new Set(ids)].map((ingredientId) => {
    const ingredient = getIngredient(ingredientId)!;
    const inStock = data.foodPlanner.inventory.find((item) => item.ingredientId === ingredientId);
    const confirmedPresent = inStock && projectedInventory(inStock, cycleStart).status === 'present';
    const pantryAmount = Math.min(1, pantry.find((item) => item.ingredientId === ingredientId)?.amount ?? (confirmedPresent ? 1 : 0));
    return { ingredientId, name: ingredient.name, category: ingredient.purchaseCategory, unit: ingredient.unit, amount: 1, pantryAmount, netAmount: 1 - pantryAmount, staple: false, meals: [] };
  });
}
export function recordMealMemory(data: AppData, plan: MealPlan): AppData {
  const recipes = new Map([...builtinRecipes, ...data.customRecipes].map((recipe) => [recipe.id, recipe]));
  const history = new Map(data.foodPlanner.history.map((item) => [item.mealId, item]));
  for (const meal of plan.meals) {
    const recipe = recipes.get(meal.recipeId);
    if (!recipe) continue;
    const previous = history.get(meal.id);
    history.set(meal.id, { id: meal.id, mealId: meal.id, recipeId: recipe.id, name: recipe.name, plannedDate: meal.date, eatenAt: meal.eatenAt ?? null, mainIngredientIds: recipe.ingredients.filter((item) => !getIngredient(item.ingredientId)?.staple).map((item) => item.ingredientId), cuisine: recipe.metadata?.cuisine ?? 'Internationaal', method: recipe.method, flavorProfile: recipe.metadata?.flavorProfile ?? recipe.tags, nutrition: mealNutrition(recipe, meal.servings, getIngredient).totals, totalMinutes: recipe.totalMinutes, sourceUrl: recipe.metadata?.source?.url ?? null, status: meal.status, feedback: previous?.feedback ?? null, chosenAgain: previous?.chosenAgain ?? false, updatedAt: meal.updatedAt });
  }
  return { ...data, foodPlanner: { ...data.foodPlanner, history: [...history.values()] } };
}
export function saveCycleFeedback(data: AppData, input: Omit<CycleFeedback, 'id' | 'updatedAt'>): AppData {
  const now = new Date().toISOString();
  const item: CycleFeedback = { ...input, id: `feedback-${input.cycleStart}`, updatedAt: now };
  const history = data.foodPlanner.history.map((meal) => { const rating = input.recipeRatings.find((r) => r.recipeId === meal.recipeId); return rating && meal.plannedDate >= input.cycleStart && meal.plannedDate <= addDays(input.cycleStart, 2) ? { ...meal, feedback: rating.rating, updatedAt: now } : meal; });
  return { ...data, favoriteRecipeIds: [...new Set([...data.favoriteRecipeIds, ...input.recipeRatings.filter((r) => r.rating === 'repeat').map((r) => r.recipeId)])], foodPlanner: { ...data.foodPlanner, history, feedback: [...data.foodPlanner.feedback.filter((f) => f.id !== item.id), item] } };
}
export function recordFreezerMeal(data: AppData, input: { recipeId: string; portions: number; preparedAt: string; frozenAt: string; id?: string }): AppData {
  const recipe = [...builtinRecipes, ...data.customRecipes].find((item) => item.id === input.recipeId);
  if (!recipe || !Number.isFinite(input.portions) || input.portions <= 0 || input.portions > 30 || input.frozenAt < input.preparedAt || dayIndex(input.frozenAt) - dayIndex(input.preparedAt) > 2 || input.frozenAt > amsterdamDate()) return data;
  const id = input.id ?? crypto.randomUUID();
  if (data.foodPlanner.freezer.some((item) => item.id === id)) return data;
  const recommendedUseByDate = new Date(`${input.frozenAt}T12:00:00Z`);
  recommendedUseByDate.setUTCMonth(recommendedUseByDate.getUTCMonth() + 3);
  const now = new Date().toISOString();
  const item: FreezerMeal = { id, recipeId: recipe.id, name: recipe.name, portionsRemaining: input.portions, preparedAt: input.preparedAt, frozenAt: input.frozenAt, recommendedUseBy: recommendedUseByDate.toISOString().slice(0, 10), lastConfirmedAt: now, status: 'available', updatedAt: now };
  return { ...data, foodPlanner: { ...data.foodPlanner, freezer: [...data.foodPlanner.freezer, item] } };
}
export function recordFreezerAction(data: AppData, id: string, action: 'used' | 'discarded' | 'uncertain', portions = Infinity, today = amsterdamDate(), operationId?: string): AppData {
  if (operationId && data.foodPlanner.inventoryEvents.some((event) => event.id === operationId)) return data;
  const meal = data.foodPlanner.freezer.find((item) => item.id === id);
  if (!meal || meal.status !== 'available') return data;
  const now = new Date().toISOString();
  const remaining = action === 'discarded' ? 0 : action === 'used' ? Math.max(0, meal.portionsRemaining - Math.max(0, portions)) : meal.portionsRemaining;
  return { ...data, foodPlanner: { ...data.foodPlanner, freezer: data.foodPlanner.freezer.map((item) => item.id === id ? { ...item, portionsRemaining: remaining, status: action === 'uncertain' ? 'uncertain' : remaining > 0 ? 'available' : action, lastConfirmedAt: today, updatedAt: now } : item), inventoryEvents: [...data.foodPlanner.inventoryEvents, { id: operationId ?? crypto.randomUUID(), ingredientId: `freezer:${id}`, at: now, kind: action === 'discarded' ? 'discard' : 'consume', amount: Number.isFinite(portions) ? portions : meal.portionsRemaining, unit: 'piece' } satisfies InventoryEvent].slice(-3000) } };
}

export function planFreezerMeal(data: AppData, freezerId: string, mealId: string, today = amsterdamDate()): AppData {
  const freezer = data.foodPlanner.freezer.find((item) => item.id === freezerId && item.status === 'available' && item.recommendedUseBy >= today);
  const targetPlan = data.mealPlans.find((plan) => plan.status === 'active' && plan.meals.some((meal) => meal.id === mealId && meal.status === 'planned'));
  if (!freezer || !targetPlan || freezer.portionsRemaining < 1) return data;
  const reserved = targetPlan.meals.filter((meal) => meal.id !== mealId && meal.status === 'planned' && meal.freezerMealId === freezerId).reduce((sum, meal) => sum + meal.servings, 0);
  if (reserved + 1 > freezer.portionsRemaining) return data;
  const plan = { ...targetPlan, updatedAt: new Date().toISOString(), meals: targetPlan.meals.map((meal) => meal.id === mealId ? { ...meal, recipeId: freezer.recipeId, servings: 1, locked: true, freezerMealId: freezerId, updatedAt: new Date().toISOString() } : meal) };
  return recordMealMemory({ ...data, shoppingStatus: null, mealPlans: data.mealPlans.map((item) => item.id === plan.id ? plan : item) }, plan);
}
