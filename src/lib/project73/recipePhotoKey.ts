import type { Recipe } from '../../types/project73';

export type RecipePhotoIdentity = Pick<Recipe, 'id' | 'name' | 'method' | 'ingredients' | 'steps'>;

const normalized = (value: unknown) => typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/gu, ' ') : '';

export function isRecipePhotoKey(value: unknown): value is string {
  return typeof value === 'string' && /^dish_v1_[a-f0-9]{16}$/.test(value);
}

/**
 * Exact photo lookup, not a similarity or authorization key. Changing any dish identity field
 * invalidates its photo. Keep this version's normalization stable after importing images.
 */
export function recipePhotoKey(recipe?: Partial<RecipePhotoIdentity> | null): string | null {
  if (!recipe) return null;
  const id = normalized(recipe.id);
  const name = normalized(recipe.name);
  const method = normalized(recipe.method);
  if (!id || !name || !method || !Array.isArray(recipe.ingredients) || !recipe.ingredients.length
    || !Array.isArray(recipe.steps) || !recipe.steps.length) return null;
  const ingredients: Array<[string, number, boolean]> = [];
  for (const ingredient of recipe.ingredients) {
    if (!ingredient || !normalized(ingredient.ingredientId) || typeof ingredient.amount !== 'number'
      || !Number.isFinite(ingredient.amount) || ingredient.amount <= 0
      || (ingredient.optional !== undefined && typeof ingredient.optional !== 'boolean')) return null;
    ingredients.push([normalized(ingredient.ingredientId), ingredient.amount, ingredient.optional ?? false]);
  }
  ingredients.sort((left, right) => {
    const a = JSON.stringify(left); const b = JSON.stringify(right);
    return a < b ? -1 : a > b ? 1 : 0;
  });
  const steps = recipe.steps.map(normalized);
  if (steps.some((step) => !step)) return null;
  const identity = JSON.stringify({ id, name, method, ingredients, steps });
  // FNV-1a 64-bit, synchronous and identical in browsers, Workers and import tooling.
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(identity)) {
    hash = ((hash ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return `dish_v1_${hash.toString(16).padStart(16, '0')}`;
}
