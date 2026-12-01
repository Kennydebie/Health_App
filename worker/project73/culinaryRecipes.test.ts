import { describe, expect, it } from 'vitest';
import { createInitialData } from '../../src/data/initialData';
import { getIngredient } from '../../src/data/project73/ingredients';
import { migrateAppData } from '../../src/lib/appDataMigration';
import { historyEntryFor } from '../../src/lib/foodPlanner/history';
import { createFoodPlannerState } from '../../src/lib/foodPlanner/state';
import type { MealPlan, PlannedMeal, Recipe } from '../../src/types/project73';
import type { ShoppingItem } from '../../src/types/shopping';
import { considerCulinaryPremium, shoppingCulinaryPremium } from './culinaryBudget';
import { deleteCulinaryRecipeData, getCulinaryRecipePage, readCulinaryPlanningLibrary, recordCulinaryCosts, recordCulinaryMeals, rememberCulinaryRecipes } from './culinaryRecipes';
import { responseSources } from './researchClient';
import { createSqliteD1 } from './testing/sqliteD1';

const NOW = '2026-12-01T10:00:00Z';
const DAY = '2026-12-01';
const recipe: Recipe = {
  id: 'memory-recipe', name: 'Kabeljauw met venkel', slots: ['dinner'], prepMinutes: 10, totalMinutes: 25, method: 'oven',
  ingredients: [{ ingredientId: 'kabeljauw', amount: 150 }, { ingredientId: 'venkel', amount: 200 }, { ingredientId: 'bulgur', amount: 60 }],
  steps: ['Rooster de venkel.', 'Gaar de vis en serveer met bulgur.'], batchFriendly: false, tags: [], source: 'web',
  sourceUrl: 'https://example.test/vis', cuisine: 'mediterraan', mainProtein: 'kabeljauw', carbBase: 'bulgur', flavors: ['kruidig'],
};
const meal: PlannedMeal = { id: 'dinner-one', date: DAY, slot: 'dinner', order: 2, recipeId: recipe.id, servings: 1, locked: false, status: 'planned', updatedAt: NOW };
const plan: MealPlan = { id: 'plan', startDate: DAY, days: 3, createdAt: NOW, updatedAt: NOW, status: 'active', generator: 'deterministic', seed: 1, targets: { kcal: 1850, protein: 150 }, meals: [meal] };

describe('permanent culinary recipe knowledge', () => {
  it('stores the unselected dish once, links its alias and keeps personal feedback and price observations', async () => {
    const db = createSqliteD1();
    const alias = { ...recipe, id: 'second-title', name: 'Mediterrane vis met geroosterde venkel', sourceUrl: 'https://example.test/andere-bron' };
    const source = { url: recipe.sourceUrl!, title: 'Echte receptbron', access: 'web_page' as const, retrievedAt: NOW, searchCallId: 'search_1' };
    expect(await rememberCulinaryRecipes(db, 'one', [recipe], [source], [], NOW)).toMatchObject({ inserted: 1 });
    expect(await rememberCulinaryRecipes(db, 'one', [alias], [], [], NOW)).toMatchObject({ inserted: 0 });
    expect(await readCulinaryPlanningLibrary(db, 'one', [])).toEqual([recipe]);
    expect(db.raw.prepare('SELECT COUNT(*) AS count FROM project73_culinary_recipe_sources').get()).toEqual({ count: 2 });
    const data = migrateAppData(createInitialData() as never);
    const observed = historyEntryFor({ ...meal, recipeId: alias.id, status: 'eaten', eatenAt: NOW }, alias, DAY, [], getIngredient, {}, NOW);
    const state = { ...createFoodPlannerState(), history: [{ ...observed, rating: 'liked' as const }] };
    await recordCulinaryMeals(db, 'one', data, state);
    await recordCulinaryCosts(db, 'one', [{ id: alias.id, cents: 445 }], NOW);
    const summary = await getCulinaryRecipePage(db, 'one', data, state);
    expect(summary.total).toBe(1);
    expect(summary.recipes[0]).toMatchObject({ id: recipe.id, estimatedCostCents: 445, sourceName: 'Echte receptbron', sourceAccess: 'web_page', lastPlannedAt: DAY, lastEatenAt: DAY, rating: 'liked' });
    expect(summary.recipes[0].nutrition.protein).toBeGreaterThan(20);
    expect((await getCulinaryRecipePage(db, 'two', data, state)).total).toBe(0);
    await rememberCulinaryRecipes(db, 'two', [recipe], [], [], NOW);
    await deleteCulinaryRecipeData(db, 'one');
    expect((await getCulinaryRecipePage(db, 'one', data, state)).total).toBe(0);
    expect((await getCulinaryRecipePage(db, 'two', data, state)).total).toBe(1);
  });

  it('distinguishes a video search result from text access to a video or transcript page', () => {
    const video = 'https://www.youtube.com/watch?v=Example';
    const transcript = 'https://example.test/transcript/example';
    const results = 'https://youtu.be/SearchOnly';
    const sources = responseSources({ output: [
      { type: 'web_search_call', status: 'completed', action: { type: 'open_page', url: video } },
      { type: 'web_search_call', status: 'completed', action: { type: 'open_page', url: transcript } },
      { type: 'web_search_call', status: 'completed', action: { type: 'search', sources: [{ url: results, title: 'Video gevonden' }] } },
      { type: 'message', content: [{ annotations: [{ type: 'url_citation', url: transcript, title: 'Recipe video transcript' }] }] },
    ] });
    expect(Object.fromEntries(sources.map((source) => [source.url, source.access]))).toEqual({ [video]: 'video_metadata', [transcript]: 'video_transcript', [results]: 'search_result' });
  });

  it('allows only a bounded, occasional extra tied to the exact discovery in the menu', () => {
    const discovery = { recipeId: recipe.id, name: recipe.name, reason: 'Nieuwe bereiding', score: 85 };
    const items = [{ ingredientId: 'kabeljauw', status: 'matched', costCents: 500, meals: [{ mealId: meal.id }] }] as ShoppingItem[];
    const evidence = { date: DAY, plan, items, discovery, foodDrinkCostCents: 6270, budgetCents: 6000, previousAwardDates: [] };
    const award = considerCulinaryPremium(evidence);
    expect(award?.cents).toBe(270);
    expect(considerCulinaryPremium({ ...evidence, previousAwardDates: ['2026-11-18'] })).toBeUndefined();
    expect(considerCulinaryPremium({ ...evidence, foodDrinkCostCents: 6501 })).toBeUndefined();
    expect(considerCulinaryPremium({ ...evidence, items: [] })).toBeUndefined();
    expect(shoppingCulinaryPremium(award, DAY, plan, 6000)?.maxFoodDrinkCents).toBe(6270);
    expect(shoppingCulinaryPremium(award, DAY, { ...plan, meals: [{ ...meal, recipeId: 'another-dish' }] }, 6000)).toBeUndefined();
  });
});
