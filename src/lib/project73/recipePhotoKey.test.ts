import { describe, expect, it } from 'vitest';
import { isRecipePhotoKey, recipePhotoKey, type RecipePhotoIdentity } from './recipePhotoKey';

const dish = (): RecipePhotoIdentity => ({
  id: 'citroenkip', name: 'Kip met citroensaus', method: 'pan',
  ingredients: [{ ingredientId: 'kipfilet', amount: 150 }, { ingredientId: 'broccoli', amount: 250 }, { ingredientId: 'citroen', amount: 20, optional: true }],
  steps: ['Bak de kip gaar.', 'Gaar de broccoli en voeg citroen toe.'],
});

describe('exact recipe photo identity', () => {
  it('is synchronous, deterministic, versioned and safe in a route', () => {
    const key = recipePhotoKey(dish());
    expect(key).toMatch(/^dish_v1_[a-f0-9]{16}$/);
    expect(recipePhotoKey(structuredClone(dish()))).toBe(key);
    expect(isRecipePhotoKey(key)).toBe(true);
    for (const invalid of [null, {}, 'dish_v1_', key + '/other', key + '?v=1', key?.toUpperCase(), 'web_same_dish']) expect(isRecipePhotoKey(invalid)).toBe(false);
  });

  it('normalizes ingredient order, harmless whitespace and omitted optional=false', () => {
    const original = dish();
    const equivalent = dish();
    equivalent.id = '  citroenkip ';
    equivalent.name = 'Kip  met\n citroensaus';
    equivalent.ingredients = equivalent.ingredients.reverse().map((item) => ({ ...item, ingredientId: ` ${item.ingredientId} `, optional: item.optional ?? false }));
    equivalent.steps = equivalent.steps.map((step) => ` ${step}\n`);
    expect(recipePhotoKey(equivalent)).toBe(recipePhotoKey(original));
  });

  it('normalizes equivalent Unicode while retaining the actual recipe identity', () => {
    const left = { ...dish(), name: 'Café-kip' };
    const right = { ...dish(), name: 'Cafe\u0301-kip' };
    expect(recipePhotoKey(left)).toBe(recipePhotoKey(right));
  });

  it.each(['id', 'name', 'method', 'ingredientId', 'amount', 'optional', 'steps', 'stepOrder'])(
    'changes the key when %s changes, without fuzzy aliases', (field) => {
      const original = dish(); const changed = dish();
      if (field === 'id') changed.id = 'alias-citroenkip';
      if (field === 'name') changed.name = 'Kip met roomsaus';
      if (field === 'method') changed.method = 'oven';
      if (field === 'ingredientId') changed.ingredients[0].ingredientId = 'kippendij';
      if (field === 'amount') changed.ingredients[0].amount = 151;
      if (field === 'optional') changed.ingredients[2].optional = false;
      if (field === 'steps') changed.steps[0] = 'Snijd de kip en kook in de saus gaar.';
      if (field === 'stepOrder') changed.steps.reverse();
      expect(recipePhotoKey(changed)).not.toBe(recipePhotoKey(original));
    },
  );

  it('includes optional additions and does not cache a mutated recipe object', () => {
    const recipe = dish(); const before = recipePhotoKey(recipe);
    recipe.ingredients.push({ ingredientId: 'walnoten', amount: 10, optional: true });
    expect(recipePhotoKey(recipe)).not.toBe(before);
  });

  it('returns null for incomplete or invalid full identity', () => {
    for (const invalid of [undefined, null, {}, { name: 'Kip' }, { ...dish(), id: '' }, { ...dish(), method: undefined },
      { ...dish(), ingredients: [] }, { ...dish(), steps: [] }, { ...dish(), steps: [' '] },
      { ...dish(), ingredients: [{ ingredientId: 'kipfilet', amount: Number.NaN }] },
      { ...dish(), ingredients: [{ ingredientId: 'kipfilet', amount: -1 }] },
    ]) expect(recipePhotoKey(invalid)).toBeNull();
  });
});
