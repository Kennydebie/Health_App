import { getIngredient } from '../../src/data/project73/ingredients';
import { builtinRecipes } from '../../src/data/project73/recipes';
import { amsterdamDate } from '../../src/lib/foodPlanner/schedule';
import { recipePhotoKey } from '../../src/lib/project73/recipePhotoKey';
import type { MealPlan, Recipe } from '../../src/types/project73';
import type { ShoppingItem } from '../../src/types/shopping';
import type { D1Database } from '../dataStore';
import type { MediaBucket } from '../media';
import type { PlannerImageWork } from './plannerImageApi';
import { readPlannerProductImageKeys } from './productImages';
import { readExactRecipeImageMetadata } from './recipeImages';

const MAX_WORK = 24;
const RECENT_ROWS = 32;
const ROTATING_ROWS = 96;
const PRODUCT_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/;
const parse = <T>(value: string | null | undefined, fallback: T): T => { try { return value ? JSON.parse(value) as T : fallback; } catch { return fallback; } };

/** New records stay first; a daily overlapping window eventually visits larger stored libraries. */
async function libraryRows(db: D1Database, userId: string, table: 'project73_culinary_recipes' | 'project73_culinary_products', day: number) {
  const order = table === 'project73_culinary_recipes' ? 'last_discovered_at DESC,id' : 'updated_at DESC,product_id';
  const count = await db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE user_id = ?`).bind(userId).first<{ count: number }>();
  if (!count?.count) return [];
  const offset = (day * 31) % count.count;
  const [recent, rotated] = await Promise.all([
    db.prepare(`SELECT payload FROM ${table} WHERE user_id = ? ORDER BY ${order} LIMIT ?`).bind(userId, RECENT_ROWS).all<{ payload: string }>(),
    db.prepare(`SELECT payload FROM ${table} WHERE user_id = ? ORDER BY ${order} LIMIT ? OFFSET ?`).bind(userId, ROTATING_ROWS, offset).all<{ payload: string }>(),
  ]);
  const wrapCount = Math.min(offset, ROTATING_ROWS - rotated.results.length);
  const wrapped = wrapCount > 0 ? await db.prepare(`SELECT payload FROM ${table} WHERE user_id = ? ORDER BY ${order} LIMIT ?`).bind(userId, wrapCount).all<{ payload: string }>() : { results: [] };
  return [...recent.results, ...rotated.results, ...wrapped.results];
}

/** Existing account content only. Never resolves a Picnic adapter, calls AI or changes account data. */
export async function listMissingPlannerImages(env: { DB: D1Database; MEDIA?: MediaBucket }, userId: string, now: Date): Promise<PlannerImageWork[]> {
  const today = amsterdamDate(now);
  const day = Math.floor(Date.parse(`${today}T12:00Z`) / 86400_000);
  // Select only meal/recipe data, never profile, targets, weights or other health records.
  const [account, shopping, archive, catalog] = await Promise.all([
    env.DB.prepare("SELECT json_extract(payload,'$.mealPlans') AS plans,json_extract(payload,'$.customRecipes') AS recipes FROM project75_user_data WHERE user_id = ?").bind(userId).first<{ plans: string | null; recipes: string | null }>(),
    env.DB.prepare("SELECT json_extract(payload,'$.items') AS items,source FROM project73_shopping_plans WHERE user_id = ? ORDER BY created_at DESC LIMIT 1").bind(userId).first<{ items: string | null; source: string }>(),
    libraryRows(env.DB, userId, 'project73_culinary_recipes', day),
    libraryRows(env.DB, userId, 'project73_culinary_products', day),
  ]);
  const custom = parse<Recipe[]>(account?.recipes, []);
  const recipeMap = new Map([...builtinRecipes, ...custom].map((recipe) => [recipe.id, recipe]));
  const recipes = new Map<string, PlannerImageWork>();
  const products = new Map<string, PlannerImageWork>();
  const addRecipe = (recipe: Recipe | undefined) => {
    const key = recipePhotoKey(recipe);
    if (!recipe || !key || recipes.has(key)) return;
    const ingredients = recipe.ingredients.map((item) => {
      const ingredient = getIngredient(item.ingredientId);
      return ingredient ? `${item.amount} ${ingredient.unit} ${ingredient.name}${item.optional ? ' (optioneel)' : ''}` : null;
    });
    // Unknown ingredients are not a license to invent what the photo should contain.
    if (ingredients.some((name) => name === null)) return;
    recipes.set(key, { kind: 'recipe', key, name: recipe.name, method: recipe.method, ingredients: ingredients as string[], steps: recipe.steps });
  };
  const addProduct = (product: { productId?: string; name?: string; unitQuantity?: string | null; source?: string } | null | undefined, category?: string | null) => {
    if (!product || product.source !== 'picnic' || !product.productId || !PRODUCT_ID.test(product.productId) || !product.name?.trim() || products.has(product.productId)) return;
    products.set(product.productId, { kind: 'product', key: product.productId, name: product.name,
      ...(product.unitQuantity ? { packageSize: product.unitQuantity } : {}), ...(category ? { category } : {}) });
  };
  const horizon = new Date(Date.parse(`${today}T12:00Z`) + 14 * 86400_000).toISOString().slice(0, 10);
  const active = parse<MealPlan[]>(account?.plans, []).filter((plan) => plan.status === 'active')
    .flatMap((plan) => plan.meals).filter((meal) => meal.date >= today && meal.date <= horizon && meal.status !== 'skipped' && meal.status !== 'replaced')
    .sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
  for (const meal of active) addRecipe(recipeMap.get(meal.recipeId));
  const items = shopping?.source === 'picnic' ? parse<ShoppingItem[]>(shopping.items, []) : [];
  for (const item of items) if (item.status === 'matched') for (const line of item.lines) addProduct(line.product, getIngredient(item.ingredientId)?.category);
  for (const item of items) for (const alternative of item.alternatives) addProduct(alternative.product, getIngredient(item.ingredientId)?.category);
  for (const row of archive) addRecipe(parse<Recipe | undefined>(row.payload, undefined));
  // Account-created recipes may never have entered the web-discovery archive.
  const offset = custom.length ? (day * 31) % custom.length : 0;
  const windowSize = Math.min(custom.length, ROTATING_ROWS);
  const window = custom.slice(offset, offset + windowSize);
  window.push(...custom.slice(0, windowSize - window.length));
  for (const recipe of [...custom.slice(-RECENT_ROWS).reverse(), ...window]) addRecipe(recipe);
  for (const row of catalog) {
    const knowledge = parse<{ product?: { productId?: string; name?: string; unitQuantity?: string; source?: string }; ingredientIds?: string[] }>(row.payload, {});
    addProduct(knowledge.product, knowledge.ingredientIds?.map(getIngredient).find(Boolean)?.category);
  }
  const [savedRecipes, savedProducts] = await Promise.all([
    readExactRecipeImageMetadata(env.DB, userId, [...recipes.keys()]),
    env.MEDIA ? readPlannerProductImageKeys(env.MEDIA, userId).catch(() => null) : Promise.resolve(null),
  ]);
  const recipeWork = [...recipes.values()].filter((item) => !savedRecipes.get(item.key));
  // Failure/incomplete listing is unknown, not proof of absence. Recipes can still progress.
  const productWork = savedProducts ? [...products.values()].filter((item) => !savedProducts.has(item.key)) : [];
  const work: PlannerImageWork[] = [];
  for (let index = 0; work.length < MAX_WORK && (index < recipeWork.length || index < productWork.length); index++) {
    if (recipeWork[index]) work.push(recipeWork[index]);
    if (productWork[index] && work.length < MAX_WORK) work.push(productWork[index]);
  }
  return work;
}
