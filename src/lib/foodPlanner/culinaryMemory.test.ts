import { describe, expect, it } from 'vitest';
import type { MealHistoryEntry } from '../../types/foodPlanner';
import type { Recipe } from '../../types/project73';
import { createInitialData } from '../../data/initialData';
import { getIngredient } from '../../data/project73/ingredients';
import { allRecipes } from '../project73/selectors';
import { addDays } from '../project73/weightTrend';
import { migrateAppData } from '../appDataMigration';
import { plannerInput, plannerState } from './cycle';
import { cycleEligible, generateCycleCandidates, planCycle } from './cyclePlanner';
import { analyzeRepertoire30Days, canonicalDuplicate, canonicalRecipeKey, compareRecipeIdentity, culinaryCreativityScore, culinaryProfile } from './culinaryMemory';

const creamyChicken: Recipe = {
  id: 'cream-chicken', name: 'Romige dragonkip', slots: ['dinner'], prepMinutes: 12, totalMinutes: 25,
  method: 'pan', batchFriendly: false, tags: [], source: 'builtin', cuisine: 'frans',
  mainProtein: 'kipfilet', carbBase: 'volkoren_pasta', flavors: ['romig', 'kruiden', 'hartig'],
  ingredients: [{ ingredientId: 'kipfilet', amount: 150 }, { ingredientId: 'volkoren_pasta', amount: 65 }, { ingredientId: 'courgette', amount: 200 }, { ingredientId: 'creme_fraiche_light', amount: 35 }, { ingredientId: 'dragon', amount: 1 }, { ingredientId: 'dijonmosterd', amount: 8 }, { ingredientId: 'olijfolie', amount: 5 }], steps: ['Bak de kip gaar.', 'Bereid pasta en groente en voeg saus toe.'],
};
const harissaChicken: Recipe = { ...creamyChicken, id: 'harissa-chicken', name: 'Harissakip met kruidige tomatensaus', cuisine: 'noord_afrikaans', flavors: ['pittig', 'rokerig', 'citrus'],
  ingredients: creamyChicken.ingredients.filter((item) => !['creme_fraiche_light', 'dragon', 'dijonmosterd'].includes(item.ingredientId)).concat([{ ingredientId: 'passata', amount: 150 }, { ingredientId: 'harissa', amount: 10 }, { ingredientId: 'komijn', amount: 1 }, { ingredientId: 'gerookte_paprika', amount: 1 }]),
};
function memory(recipe: Recipe, date: string, id = recipe.id): MealHistoryEntry {
  return { id: `history-${id}-${date}`, mealId: `meal-${id}-${date}`, cycleStart: date, recipeId: recipe.id, name: recipe.name,
    slot: 'dinner', plannedFor: date, eatenOn: date, mainIngredients: [recipe.mainProtein!, recipe.carbBase!, 'courgette'],
    cuisine: recipe.cuisine ?? null, method: recipe.method, flavors: recipe.flavors ?? [], nutrition: { kcal: 550, protein: 45 }, totalMinutes: recipe.totalMinutes,
    source: { kind: recipe.source }, wasNew: true, outcome: 'eaten', updatedAt: `${date}T19:00:00Z` };
}

describe('canonical culinary recipe identity', () => {
  it('does not turn a renamed, reordered or larger portion into a new recipe', () => {
    const alias: Recipe = { ...creamyChicken, id: 'new-ai-id', name: 'Nieuwe verrassende Franse kip!', source: 'web', sourceUrl: 'https://example.test/fixture-only', ingredients: [...creamyChicken.ingredients].reverse().map((item) => ({ ...item, amount: item.amount * 1.5 })) };
    expect(canonicalRecipeKey(alias)).toBe(canonicalRecipeKey(creamyChicken));
    expect(JSON.parse(canonicalRecipeKey(alias).slice('culinary-v1:'.length)).ingredients).toContain('kipfilet');
    expect(compareRecipeIdentity(alias, creamyChicken).duplicate).toBe(true);
    expect(canonicalDuplicate(alias, [harissaChicken, creamyChicken])?.id).toBe(creamyChicken.id);
  });

  it('recognises chicken thigh as the same culinary base without banning a different sauce', () => {
    const thigh: Recipe = { ...creamyChicken, id: 'thigh', mainProtein: 'kippendij', ingredients: creamyChicken.ingredients.map((item) => item.ingredientId === 'kipfilet' ? { ...item, ingredientId: 'kippendij' } : item) };
    expect(canonicalRecipeKey(thigh)).toBe(canonicalRecipeKey(creamyChicken));
    expect(compareRecipeIdentity(creamyChicken, harissaChicken).duplicate).toBe(false);
    expect(culinaryProfile(creamyChicken).sauces).toContain('dragon_mosterd');
    expect(culinaryProfile(harissaChicken).sauces).not.toContain('dragon_mosterd');
  });

  it('ignores optional garnish but distinguishes a genuinely different cooking method', () => {
    const garnish = { ...creamyChicken, id: 'garnish', ingredients: [...creamyChicken.ingredients, { ingredientId: 'verse_peterselie', amount: 5, optional: true }] };
    expect(canonicalRecipeKey(garnish)).toBe(canonicalRecipeKey(creamyChicken));
    expect(canonicalRecipeKey({ ...creamyChicken, method: 'oven' })).not.toBe(canonicalRecipeKey(creamyChicken));
  });

  it('keeps canonical aliases out of the cooldown while honouring a deliberate repeat', () => {
    const data = migrateAppData(createInitialData() as never);
    const alias = { ...creamyChicken, id: 'another-generated-id', name: 'Nieuwe titel', ingredients: creamyChicken.ingredients.map((item) => ({ ...item, amount: item.amount * 1.1 })) };
    const input = plannerInput(data, plannerState(data), { startDate: '2026-12-02', cycleStart: '2026-12-01', seed: 1, recipes: [creamyChicken, alias, harissaChicken] });
    input.history = [memory(creamyChicken, '2026-11-28')];
    expect(cycleEligible(input, 'dinner').map((recipe) => recipe.id)).toEqual([harissaChicken.id]);
    input.history = input.history.map((entry) => ({ ...entry, chosenAgain: true }));
    expect(cycleEligible(input, 'dinner').map((recipe) => recipe.id)).toContain(creamyChicken.id);
    expect(cycleEligible(input, 'dinner').map((recipe) => recipe.id)).not.toContain(alias.id);
  });
});

describe('observed thirty-day repertoire', () => {
  it('counts only recorded meals in the window and detects canonical repeats across recipe ids', () => {
    const alias = { ...creamyChicken, id: 'alias', name: 'Andere titel' };
    const recipes = new Map([creamyChicken, alias, harissaChicken].map((recipe) => [recipe.id, recipe]));
    const entry = memory(creamyChicken, '2026-11-20');
    const history = [entry, { ...entry }, memory(alias, '2026-11-24'), memory(harissaChicken, '2026-11-28'),
      memory(creamyChicken, '2026-11-01'), memory(harissaChicken, '2026-12-02'), { ...memory(harissaChicken, '2026-11-29'), outcome: 'skipped' as const }];
    const report = analyzeRepertoire30Days(history, recipes, '2026-12-01', getIngredient);
    expect(report.days).toBe(30);
    expect(report.meals).toBe(3);
    expect(report.repeatedDishes).toBe(1);
    expect(report.cuisines).toBe(2);
    expect(report.vegetables).toBeGreaterThanOrEqual(1);
    expect(report.sauces).toBeGreaterThan(1);
    expect(report.common.find((item) => item.dimension === 'ingredient' && item.label === 'kipfilet')?.count).toBe(3);
    expect(analyzeRepertoire30Days([], recipes, '2026-12-01').meals).toBe(0);
  });

  it('retains explicit historical dimensions when a custom recipe no longer exists', () => {
    const entry = memory(harissaChicken, '2026-11-28');
    const report = analyzeRepertoire30Days([entry], new Map(), '2026-12-01', getIngredient);
    expect(report.cuisines).toBe(1);
    expect(report.methods).toBe(1);
    expect(report.flavors).toBe(3);
    expect(report.mainIngredients).toBe(3);
    expect(report.sauces).toBe(0); // No invented sauce history from a recipe we cannot inspect.
  });
});

describe('culinary creativity inside a cycle', () => {
  it('rewards new sauces and vegetables and penalises their repetition deterministically', () => {
    const recipes = new Map([creamyChicken, harissaChicken].map((recipe) => [recipe.id, recipe]));
    const input = { history: [memory(creamyChicken, '2026-11-20')], recipes, chosen: [] as Recipe[], date: '2026-12-01', lookup: getIngredient };
    const fresh = culinaryCreativityScore(harissaChicken, input);
    const repeated = culinaryCreativityScore(creamyChicken, input);
    expect(fresh.standout).toBe(true);
    expect(fresh.score).toBeGreaterThan(repeated.score);
    expect(fresh.reasons.join(' ')).toContain('sauscombinatie');
    const alreadyChosen = culinaryCreativityScore(harissaChicken, { ...input, chosen: [harissaChicken] });
    expect(alreadyChosen.repetitionPenalty).toBeGreaterThan(0);
    expect(alreadyChosen.score).toBeLessThan(fresh.score);
    expect(culinaryCreativityScore(harissaChicken, input)).toEqual(fresh);
  });

  it('does not call plain chicken, rice and broccoli a standout only because it is new', () => {
    const plain: Recipe = { ...creamyChicken, id: 'plain', cuisine: 'internationaal', flavors: ['mild'], carbBase: 'rijst', ingredients: [{ ingredientId: 'kipfilet', amount: 150 }, { ingredientId: 'rijst', amount: 60 }, { ingredientId: 'broccoli', amount: 250 }] };
    expect(culinaryCreativityScore(plain, { history: [], recipes: new Map(), chosen: [], date: '2026-12-01' }).standout).toBe(false);
  });

  it('recognises a newly catalogued vegetable and protein through actual metadata, without a dish-name keyword', () => {
    const newDish: Recipe = { ...creamyChicken, id: 'catalog-extension', name: 'Avondmaaltijd', method: 'grill', cuisine: 'turks', mainProtein: 'nieuwe_eiwitbron', carbBase: null, flavors: ['fris', 'kruidig'], ingredients: [{ ingredientId: 'nieuwe_eiwitbron', amount: 150 }, { ingredientId: 'nieuwe_groente', amount: 250 }] };
    const lookup = (id: string) => id === 'nieuwe_groente' ? { ...getIngredient('broccoli')!, id, name: 'Nieuwe groente' } : getIngredient(id);
    const creativity = culinaryCreativityScore(newDish, { history: [memory(creamyChicken, '2026-11-20')], recipes: new Map([[creamyChicken.id, creamyChicken]]), chosen: [], date: '2026-12-01', lookup });
    expect(culinaryProfile(newDish, lookup).vegetables).toContain('nieuwe_groente');
    expect(creativity.standout).toBe(true);
    expect(creativity.reasons.join(' ')).toContain('nieuwe_eiwitbron');
  });

  it('selects one identifiable discovery while preserving the complete cycle constraints', () => {
    const data = migrateAppData(createInitialData() as never);
    const state = plannerState(data);
    const input = plannerInput(data, state, { startDate: '2026-12-02', cycleStart: '2026-12-01', seed: 42 });
    const result = planCycle(input);
    const recipes = new Map(allRecipes(data).map((recipe) => [recipe.id, recipe]));
    expect(result.discovery).toBeDefined();
    expect(result.plan.meals.some((meal) => meal.slot === 'dinner' && meal.recipeId === result.discovery?.recipeId)).toBe(true);
    expect(result.discovery!.reason.length).toBeGreaterThan(10);
    expect(result.plan.meals.filter((meal) => meal.slot === 'dinner' && recipes.get(meal.recipeId)!.totalMinutes <= 30).length).toBeGreaterThanOrEqual(2);
    expect(new Set(result.plan.meals.filter((meal) => meal.slot === 'breakfast').map((meal) => meal.recipeId)).size).toBeGreaterThanOrEqual(2);
    for (const index of [0, 1, 2]) expect(result.plan.meals.some((meal) => meal.date === addDays(input.startDate, index) && meal.slot === 'dinner')).toBe(true);
    const repeat = generateCycleCandidates(input, 1)[0];
    expect(generateCycleCandidates(input, 1)[0].plan.meals.map((meal) => `${meal.recipeId}:${meal.servings}`)).toEqual(repeat.plan.meals.map((meal) => `${meal.recipeId}:${meal.servings}`));
  }, 30_000);
});
