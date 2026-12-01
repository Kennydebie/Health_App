import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createSeedData } from '../../data/seed';
import { builtinRecipes } from '../../data/project73/recipes';
import { plannerState } from '../../lib/foodPlanner/cycle';
import type { AppController } from '../../state/useAppData';
import type { MealHistoryEntry } from '../../types/foodPlanner';
import { PlannerFavorites, PlannerHistory } from './PlannerHistory';

function controllerWithHistory() {
  const data = createSeedData();
  const recipe = builtinRecipes[0];
  const entry: MealHistoryEntry = {
    id: 'history_one', mealId: 'meal_one', cycleStart: null, recipeId: recipe.id, name: recipe.name,
    slot: 'dinner', plannedFor: '2026-12-01', mainIngredients: [], cuisine: recipe.cuisine ?? null,
    method: recipe.method, flavors: [], nutrition: { kcal: 600, protein: 45 }, totalMinutes: 25,
    source: { kind: 'builtin' }, wasNew: true, outcome: 'planned', updatedAt: '2026-12-01T10:00:00Z',
  };
  data.foodPlanner = { ...plannerState(data), history: [entry] };
  data.favoriteRecipeIds = [recipe.id];
  return { data, apply: vi.fn() } as unknown as AppController;
}

describe('Planner history and favorites cards', () => {
  it('keeps planned portions distinct from eaten portions and supplies accessible filters and ratings', () => {
    const controller = controllerWithHistory();
    const markup = renderToStaticMarkup(createElement(PlannerHistory, { controller }));
    expect(markup).toContain('600 kcal · 45 g eiwit voor deze geplande portie');
    expect(markup).not.toContain('voor deze gegeten portie');
    expect(markup).toContain('Filter maaltijdgeschiedenis');
    expect(markup).toContain('Geprobeerd: als gegeten vastgelegd');
    expect(markup).toContain('Bekijk recept');
    expect(markup).toContain('culinary-recipe-card__photo');
    expect(controller.apply).not.toHaveBeenCalled();
  });

  it('shows favorite recipe cards and retains the explicit blocked-recipe controls', () => {
    const controller = controllerWithHistory();
    const blocked = builtinRecipes[1];
    const state = plannerState(controller.data);
    controller.data.foodPlanner = { ...state, taste: { ...state.taste, blockedRecipeIds: [blocked.id] } };
    const markup = renderToStaticMarkup(createElement(PlannerFavorites, { controller }));
    expect(markup).toContain('Jouw favoriete gerechten');
    expect(markup).toContain(builtinRecipes[0].name);
    expect(markup).toContain('Geschat per basisportie');
    expect(markup).toContain('Toch weer toestaan');
    expect(markup).toContain(blocked.name);
    expect(controller.apply).not.toHaveBeenCalled();
  });
});
