import type { CycleFeedback, ImplicitSignal, TasteProfile } from '../../types/foodPlanner';
import type { Recipe } from '../../types/project73';

/**
 * Preference learning. Scores move slowly and are clamped, so a single replacement or skip never
 * becomes a permanent dislike; only an explicit "liever niet meer" blocks a recipe.
 */

const clamp = (value: number, min = -1, max = 1) => Math.max(min, Math.min(max, value));

function bump(scores: Record<string, number>, key: string | null | undefined, delta: number) {
  if (!key) return scores;
  return { ...scores, [key]: Number(clamp((scores[key] ?? 0) + delta).toFixed(3)) };
}

/** How much one observation moves a score. Explicit feedback weighs more than implicit signals. */
export const LEARNING_WEIGHTS = {
  liked: 0.35,
  again: 0.45,
  notAgain: -0.6,
  replaced: -0.12,
  chosenAgain: 0.2,
  skipped: -0.04,
  cartRemoved: -0.03,
} as const;

function applyToRecipe(taste: TasteProfile, recipe: Recipe | undefined, recipeId: string, delta: number): TasteProfile {
  let next = { ...taste, recipeScores: bump(taste.recipeScores, recipeId, delta) };
  if (recipe) {
    // A fraction flows to the main ingredient and cuisine so similar dishes benefit too.
    next = { ...next, ingredientScores: bump(next.ingredientScores, recipe.mainProtein, delta * 0.3) };
    if (recipe.cuisine) next = { ...next, cuisineScores: { ...next.cuisineScores, [recipe.cuisine]: Number(clamp((next.cuisineScores[recipe.cuisine] ?? 0) + delta * 0.25).toFixed(3)) } };
  }
  return next;
}

export function learnFromFeedback(taste: TasteProfile, feedback: CycleFeedback, recipes: Map<string, Recipe>, now: string): TasteProfile {
  let next = taste;
  for (const id of feedback.liked) next = applyToRecipe(next, recipes.get(id), id, LEARNING_WEIGHTS.liked);
  for (const id of feedback.again) next = applyToRecipe(next, recipes.get(id), id, LEARNING_WEIGHTS.again);
  for (const id of feedback.notAgain) next = applyToRecipe(next, recipes.get(id), id, LEARNING_WEIGHTS.notAgain);
  const blocked = new Set([...next.blockedRecipeIds, ...feedback.notAgain]);
  // A recipe marked "again" is never blocked.
  for (const id of feedback.again) blocked.delete(id);
  let portionFactor = next.portionFactor;
  if (feedback.portions === 'too_little') portionFactor += 0.04;
  if (feedback.portions === 'too_much') portionFactor -= 0.04;
  return { ...next, blockedRecipeIds: [...blocked], portionFactor: Number(clamp(portionFactor, 0.9, 1.1).toFixed(2)), updatedAt: now };
}

export function learnFromSignal(taste: TasteProfile, signal: ImplicitSignal, recipes: Map<string, Recipe>, now: string): TasteProfile {
  if (signal.kind === 'meal_replaced' && signal.recipeId) return { ...applyToRecipe(taste, recipes.get(signal.recipeId), signal.recipeId, LEARNING_WEIGHTS.replaced), updatedAt: now };
  if (signal.kind === 'meal_chosen_again' && signal.recipeId) return { ...applyToRecipe(taste, recipes.get(signal.recipeId), signal.recipeId, LEARNING_WEIGHTS.chosenAgain), updatedAt: now };
  if (signal.kind === 'meal_skipped' && signal.recipeId) return { ...applyToRecipe(taste, recipes.get(signal.recipeId), signal.recipeId, LEARNING_WEIGHTS.skipped), updatedAt: now };
  if (signal.kind === 'cart_item_removed' && signal.itemId) return { ...taste, ingredientScores: bump(taste.ingredientScores, signal.itemId, LEARNING_WEIGHTS.cartRemoved), updatedAt: now };
  return taste;
}

/**
 * Preference score of a recipe (roughly -1.5 … +1.5). Favourites are positive preferences, not
 * requirements; disliked styles are penalised, not banned.
 */
export function preferenceScore(recipe: Recipe, taste: TasteProfile): number {
  let score = (taste.recipeScores[recipe.id] ?? 0) * 0.9;
  const ingredientIds = recipe.ingredients.map((item) => item.ingredientId);
  const favorites = ingredientIds.filter((id) => taste.favoriteIngredients.includes(id)).length;
  score += Math.min(2, favorites) * 0.18;
  score += ingredientIds.reduce((sum, id) => sum + (taste.ingredientScores[id] ?? 0), 0) * 0.25;
  if (recipe.cuisine) {
    score += (taste.cuisineScores[recipe.cuisine] ?? 0) * 0.4;
    if (taste.preferredCuisines.includes(recipe.cuisine)) score += 0.12;
  }
  if (recipe.tags.some((tag) => taste.dislikedStyles.includes(tag))) score -= 0.7;
  if (recipe.carbBase === 'rijst') score -= 0.15;
  if (recipe.flavors?.includes('romig')) score += 0.05;
  if ((recipe.flavors?.length ?? 0) >= 3) score += 0.08;
  return score;
}

export function isBlocked(recipe: Pick<Recipe, 'id'>, taste: TasteProfile) {
  return taste.blockedRecipeIds.includes(recipe.id);
}
