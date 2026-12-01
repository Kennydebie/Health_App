import schemaSql from '../../drizzle/0005_culinary_recipes.sql?raw';
import { getIngredient } from '../../src/data/project73/ingredients';
import { canonicalDuplicate, canonicalRecipeKey } from '../../src/lib/foodPlanner/culinaryMemory';
import { normalizeUrl } from '../../src/lib/foodPlanner/discovery';
import { mealNutrition } from '../../src/lib/project73/recipeMath';
import { allRecipes, nutritionOverrides } from '../../src/lib/project73/selectors';
import type { CulinaryRecipePage, CulinaryRecipeView, CulinarySourceAccess } from '../../src/types/culinary';
import type { FoodPlannerState } from '../../src/types/foodPlanner';
import type { AppData } from '../../src/types/models';
import type { Recipe } from '../../src/types/project73';
import type { ResearchSource } from '../../src/types/research';
import type { ShoppingItem } from '../../src/types/shopping';
import type { D1Database, D1PreparedStatement } from '../dataStore';
import { deleteCulinaryRecipeImages, discoverCulinaryRecipeImages, readExactRecipeImageMetadata, type RecipeImageOptions } from './recipeImages';
import { recipePhotoKey } from '../../src/lib/project73/recipePhotoKey';

const ready = new WeakSet<D1Database>();
const schema = schemaSql.split(';').map((statement) => statement.trim()).filter(Boolean);

async function write(db: D1Database, statements: D1PreparedStatement[]) {
  if (!statements.length) return;
  if (db.batch) {
    for (let i = 0; i < statements.length; i += 75) await db.batch(statements.slice(i, i + 75));
  } else {
    for (const statement of statements) await statement.run();
  }
}

export async function ensureCulinaryRecipeSchema(db: D1Database) {
  if (ready.has(db)) return;
  await write(db, schema.map((statement) => db.prepare(statement)));
  ready.add(db);
}

export async function deleteCulinaryRecipeData(db: D1Database, userId: string) {
  await ensureCulinaryRecipeSchema(db);
  await deleteCulinaryRecipeImages(db, userId);
  await write(db, [
    db.prepare('DELETE FROM project73_culinary_recipe_sources WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM project73_culinary_recipe_aliases WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM project73_culinary_recipes WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM project73_culinary_imports WHERE user_id = ?').bind(userId),
  ]);
}

interface ArchiveRow {
  id: string;
  payload: string;
  first_discovered_at: string;
  last_planned_at: string | null;
  last_eaten_at: string | null;
  rating: CulinaryRecipeView['rating'];
  feedback_at: string | null;
  estimated_cost_cents: number | null;
  cost_verified_at: string | null;
  source_title: string | null;
  source_access: CulinarySourceAccess | null;
}

const groupFor = (recipe: Recipe) => [
  recipe.mainProtein === 'kippendij' ? 'kipfilet' : recipe.mainProtein ?? '',
  ['aardappelen', 'krieltjes'].includes(recipe.carbBase ?? '') ? 'aardappel' : recipe.carbBase ?? '',
].join('|');

/** Source evidence is linked to the canonical dish even when this run rediscovers it under an alias. */
export async function rememberCulinaryRecipes(db: D1Database, userId: string, discoveries: Recipe[], sources: ResearchSource[], library: Recipe[], now: string, imageOptions?: RecipeImageOptions) {
  if (!discoveries.length) return { inserted: 0, recipes: [] as Recipe[] };
  await ensureCulinaryRecipeSchema(db);
  const keys = [...new Set(discoveries.map(canonicalRecipeKey))];
  const groups = [...new Set(discoveries.map(groupFor))];
  const matches = await db.prepare(`SELECT payload FROM project73_culinary_recipes WHERE user_id = ?
    AND (identity_key IN (SELECT value FROM json_each(?)) OR identity_group IN (SELECT value FROM json_each(?)))`)
    .bind(userId, JSON.stringify(keys), JSON.stringify(groups)).all<{ payload: string }>();
  const existing = matches.results.map((row) => JSON.parse(row.payload) as Recipe);
  const pool = [...existing, ...library];
  const alreadyArchived = new Set(existing.map((recipe) => recipe.id));
  const sourceByUrl = new Map(sources.map((source) => [normalizeUrl(source.url), source]));
  const payloads = new Map<string, Recipe>();
  const writes: D1PreparedStatement[] = [];
  let inserted = 0;
  for (const recipe of discoveries) {
    const same = canonicalDuplicate(recipe, pool);
    const canonical = same ? { ...same, sourceUrl: same.sourceUrl ?? recipe.sourceUrl, sourceName: same.sourceName ?? recipe.sourceName, ...(same.image || recipe.image ? { image: same.image ?? recipe.image } : {}), ...(same.imageMetadata || recipe.imageMetadata ? { imageMetadata: same.imageMetadata ?? recipe.imageMetadata } : {}) } : recipe;
    if (!same) pool.push(recipe);
    if (!alreadyArchived.has(canonical.id)) {
      const evidence = canonical.sourceUrl ? sourceByUrl.get(normalizeUrl(canonical.sourceUrl)) : undefined;
      writes.push(db.prepare(`INSERT OR IGNORE INTO project73_culinary_recipes
        (user_id,id,identity_key,identity_group,payload,first_discovered_at,last_discovered_at,source_title,source_access) VALUES (?,?,?,?,?,?,?,?,?)`)
        .bind(userId, canonical.id, canonicalRecipeKey(canonical), groupFor(canonical), JSON.stringify(canonical), recipe.createdAt ?? now, now, evidence?.title ?? canonical.sourceName ?? null, evidence?.access ?? 'unknown'));
      alreadyArchived.add(canonical.id);
      inserted += 1;
    } else {
      writes.push(db.prepare('UPDATE project73_culinary_recipes SET last_discovered_at = MAX(last_discovered_at, ?) WHERE user_id = ? AND id = ?').bind(now, userId, canonical.id));
    }
    if (canonical.id !== recipe.id) {
      writes.push(db.prepare('INSERT OR IGNORE INTO project73_culinary_recipe_aliases (user_id,id,recipe_id) VALUES (?,?,?)').bind(userId, recipe.id, canonical.id));
    }
    if (recipe.sourceUrl) {
      const evidence = sourceByUrl.get(normalizeUrl(recipe.sourceUrl));
      writes.push(db.prepare(`INSERT INTO project73_culinary_recipe_sources (user_id, recipe_id, url, title, access, verified_at)
        VALUES (?,?,?,?,?,?) ON CONFLICT (user_id,recipe_id,url) DO UPDATE SET title=excluded.title,
        access=CASE WHEN excluded.access IN ('unknown','search_result') AND access NOT IN ('unknown','search_result') THEN access ELSE excluded.access END,
        verified_at=MAX(verified_at,excluded.verified_at)`).bind(userId, canonical.id, recipe.sourceUrl, evidence?.title ?? recipe.sourceName ?? recipe.name, evidence?.access ?? 'unknown', evidence?.retrievedAt ?? recipe.createdAt ?? now));
      if (evidence && normalizeUrl(canonical.sourceUrl ?? '') === normalizeUrl(recipe.sourceUrl)) {
        writes.push(db.prepare(`UPDATE project73_culinary_recipes SET source_title = ?, source_access = ? WHERE user_id = ? AND id = ?
          AND (source_access IS NULL OR source_access IN ('unknown','search_result') OR ? NOT IN ('unknown','search_result'))`)
          .bind(evidence.title, evidence.access ?? 'unknown', userId, canonical.id, evidence.access ?? 'unknown'));
      }
    }
    payloads.set(canonical.id, canonical);
  }
  await write(db, writes);
  const recipes = imageOptions ? await discoverCulinaryRecipeImages(db, userId, [...payloads.values()], imageOptions) : [...payloads.values()];
  const images = recipes.filter((recipe) => recipe.imageMetadata);
  if (images.length) await write(db, images.map((recipe) => db.prepare('UPDATE project73_culinary_recipes SET payload = ? WHERE user_id = ? AND id = ?').bind(JSON.stringify(recipe), userId, recipe.id)));
  return { inserted, recipes };
}

export async function importExistingCulinaryRecipes(db: D1Database, userId: string, data: AppData, now: string) {
  await ensureCulinaryRecipeSchema(db);
  const imported = await db.prepare('SELECT imported_at FROM project73_culinary_imports WHERE user_id = ?').bind(userId).first();
  if (imported) return;
  const legacy = data.customRecipes.filter((recipe) => recipe.source === 'web');
  const otherRecipes = allRecipes(data).filter((recipe) => recipe.source !== 'web');
  for (let index = 0; index < legacy.length; index += 24) {
    await rememberCulinaryRecipes(db, userId, legacy.slice(index, index + 24), [], otherRecipes, now);
  }
  await db.prepare('INSERT OR IGNORE INTO project73_culinary_imports (user_id, imported_at) VALUES (?,?)').bind(userId, now).run();
}

/** The complete archive stays in D1. A diverse bounded shortlist enters menu generation. */
export async function readCulinaryPlanningLibrary(db: D1Database, userId: string, recentRecipeIds: string[]) {
  await ensureCulinaryRecipeSchema(db);
  const available = await db.prepare(`SELECT payload FROM (
    SELECT payload, last_planned_at, last_discovered_at,
      ROW_NUMBER() OVER (PARTITION BY json_extract(payload,'$.cuisine'), json_extract(payload,'$.method') ORDER BY last_planned_at, last_discovered_at DESC) AS diversity_rank
    FROM project73_culinary_recipes WHERE user_id = ? AND COALESCE(rating,'neutral') <> 'disliked'
    AND id NOT IN (SELECT value FROM json_each(?))
    ) ORDER BY diversity_rank, last_planned_at, last_discovered_at DESC LIMIT 80`)
    .bind(userId, JSON.stringify(recentRecipeIds)).all<{ payload: string }>();
  return available.results.map((row) => JSON.parse(row.payload) as Recipe);
}

interface MealObservation {
  id: string;
  planned: string | null;
  eaten: string | null;
  rating: CulinaryRecipeView['rating'];
  ratedAt: string | null;
}

function mealObservations(data: AppData, state: FoodPlannerState): MealObservation[] {
  const byRecipe = new Map<string, MealObservation>();
  const observation = (id: string) => {
    if (!byRecipe.has(id)) byRecipe.set(id, { id, planned: null, eaten: null, rating: null, ratedAt: null });
    return byRecipe.get(id)!;
  };
  for (const entry of state.history) {
    const record = observation(entry.recipeId);
    if (!record.planned || record.planned < entry.plannedFor) record.planned = entry.plannedFor;
    if (entry.eatenOn && (!record.eaten || record.eaten < entry.eatenOn)) record.eaten = entry.eatenOn;
    if (entry.rating && (!record.ratedAt || record.ratedAt <= entry.updatedAt)) {
      record.rating = entry.rating;
      record.ratedAt = entry.updatedAt;
    }
  }
  for (const meal of data.mealPlans.flatMap((plan) => plan.meals).filter((meal) => meal.slot === 'snack')) {
    const record = observation(meal.recipeId);
    if (!record.planned || record.planned < meal.date) record.planned = meal.date;
    const eaten = meal.status === 'eaten' ? meal.eatenAt?.slice(0, 10) ?? meal.date : null;
    if (eaten && (!record.eaten || record.eaten < eaten)) record.eaten = eaten;
  }
  for (const recipeId of state.taste.blockedRecipeIds) {
    const record = observation(recipeId);
    if (!record.ratedAt || record.ratedAt <= state.taste.updatedAt) {
      record.rating = 'disliked';
      record.ratedAt = state.taste.updatedAt;
    }
  }
  return [...byRecipe.values()];
}

/** One database statement merges independent meal dates and the newest explicit feedback. */
export async function recordCulinaryMeals(db: D1Database, userId: string, data: AppData, state: FoodPlannerState) {
  await ensureCulinaryRecipeSchema(db);
  const records = mealObservations(data, state);
  if (!records.length) return;
  await db.prepare(`WITH observations AS (
    SELECT COALESCE(a.recipe_id, json_extract(j.value,'$.id')) AS id,
      json_extract(j.value,'$.planned') AS planned, json_extract(j.value,'$.eaten') AS eaten,
      json_extract(j.value,'$.rating') AS rating, json_extract(j.value,'$.ratedAt') AS rated_at
    FROM json_each(?) j LEFT JOIN project73_culinary_recipe_aliases a ON a.user_id = ? AND a.id = json_extract(j.value,'$.id')
    ), dates AS (SELECT id, MAX(planned) AS planned, MAX(eaten) AS eaten, MAX(rated_at) AS rated_at FROM observations GROUP BY id)
    UPDATE project73_culinary_recipes AS recipes SET
      last_planned_at = NULLIF(MAX(COALESCE(last_planned_at,''), COALESCE(dates.planned,'')),''),
      last_eaten_at = NULLIF(MAX(COALESCE(last_eaten_at,''), COALESCE(dates.eaten,'')),''),
      rating = CASE WHEN dates.rated_at >= COALESCE(feedback_at,'') THEN (SELECT o.rating FROM observations o WHERE o.id = dates.id AND o.rated_at = dates.rated_at ORDER BY o.rating = 'disliked' DESC LIMIT 1) ELSE recipes.rating END,
      feedback_at = NULLIF(MAX(COALESCE(feedback_at,''), COALESCE(dates.rated_at,'')),'')
    FROM dates WHERE recipes.user_id = ? AND recipes.id = dates.id`).bind(JSON.stringify(records), userId, userId).run();
}

/** Estimates consumed ingredients per serving using only verifiable Picnic pack prices. */
export function estimateRecipeCosts(recipes: Iterable<Recipe>, items: ShoppingItem[]) {
  const known = new Map(items.filter((item) => item.status === 'matched' && item.purchasedAmount > 0 && item.lines.every((line) => line.product.source === 'picnic' && !line.product.isUnavailable))
    .map((item) => [item.ingredientId, item.costCents / item.purchasedAmount]));
  const estimates: Array<{ id: string; cents: number }> = [];
  for (const recipe of recipes) {
    const ingredients = recipe.ingredients.filter((item) => !item.optional && !getIngredient(item.ingredientId)?.staple);
    if (!ingredients.length || ingredients.some((item) => !known.has(item.ingredientId))) continue;
    const cents = Math.round(ingredients.reduce((sum, item) => sum + item.amount * known.get(item.ingredientId)!, 0));
    estimates.push({ id: recipe.id, cents });
  }
  return estimates;
}

export async function recordCatalogRecipeCosts(db: D1Database, userId: string, recipes: Recipe[], quotes: Map<string, { centsPerUnit: number; at: string }>) {
  const byDate = new Map<string, Array<{ id: string; cents: number }>>();
  for (const recipe of recipes) {
    const ingredients = recipe.ingredients.filter((item) => !item.optional && !getIngredient(item.ingredientId)?.staple);
    if (!ingredients.length || ingredients.some((item) => !quotes.has(item.ingredientId))) continue;
    let cents = 0;
    let oldestQuote = '';
    for (const ingredient of ingredients) {
      const quote = quotes.get(ingredient.ingredientId)!;
      cents += quote.centsPerUnit * ingredient.amount;
      if (!oldestQuote || quote.at < oldestQuote) oldestQuote = quote.at;
    }
    const costs = byDate.get(oldestQuote) ?? [];
    costs.push({ id: recipe.id, cents: Math.round(cents) });
    byDate.set(oldestQuote, costs);
  }
  for (const [at, costs] of byDate) await recordCulinaryCosts(db, userId, costs, at);
}

export async function recordCulinaryCosts(db: D1Database, userId: string, estimates: ReturnType<typeof estimateRecipeCosts>, at: string) {
  if (!estimates.length) return;
  await ensureCulinaryRecipeSchema(db);
  await write(db, estimates.map(({ id, cents }) => db.prepare(`UPDATE project73_culinary_recipes SET estimated_cost_cents = ?, cost_verified_at = ? WHERE user_id = ? AND
    id = COALESCE((SELECT recipe_id FROM project73_culinary_recipe_aliases WHERE user_id = ? AND id = ?), ?) AND COALESCE(cost_verified_at,'') <= ?`).bind(cents, at, userId, userId, id, id, at)));
}

const PAGE_SIZE = 24;
export async function getCulinaryRecipePage(db: D1Database, userId: string, data: AppData | null, state: FoodPlannerState, offset = 0): Promise<CulinaryRecipePage> {
  await ensureCulinaryRecipeSchema(db);
  const [total, latest] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS count FROM project73_culinary_recipes WHERE user_id = ?').bind(userId).first<{ count: number }>(),
    db.prepare('SELECT * FROM project73_culinary_recipes WHERE user_id = ? ORDER BY first_discovered_at DESC, id LIMIT ? OFFSET ?').bind(userId, PAGE_SIZE, offset).all<ArchiveRow>(),
  ]);
  const observations = data ? new Map(mealObservations(data, state).map((record) => [record.id, record])) : new Map<string, MealObservation>();
  let images = new Map<string, import('../../src/types/plannerImage').PlannerImageMetadata | null>();
  try { images = await readExactRecipeImageMetadata(db, userId, latest.results.flatMap((row) => { const key = recipePhotoKey(JSON.parse(row.payload) as Recipe); return key ? [key] : []; })); } catch { /* Optional image storage must not break the archive. */ }
  const overrides = data ? nutritionOverrides(data) : {};
  const recipes = latest.results.map((row): CulinaryRecipeView => {
    const recipe = JSON.parse(row.payload) as Recipe;
    const photoKey = recipePhotoKey(recipe);
    const photo = photoKey ? images.get(photoKey) : null;
    const now = observations.get(row.id);
    const totals = mealNutrition(recipe, 1, getIngredient, overrides).totals;
    return {
      id: recipe.id, name: recipe.name, cuisine: recipe.cuisine ?? null, method: recipe.method, flavors: recipe.flavors ?? [],
      ingredients: recipe.ingredients.map((item) => ({ name: getIngredient(item.ingredientId)?.name ?? item.ingredientId, amount: item.amount, unit: getIngredient(item.ingredientId)?.unit ?? '' })),
      steps: recipe.steps, sourceUrl: recipe.sourceUrl ?? null, sourceName: row.source_title ?? recipe.sourceName ?? null, sourceAccess: row.source_access ?? 'unknown',
      photoKey: photoKey ?? undefined,
      image: photo?.url ?? null,
      imageMetadata: photo ?? null,
      slots: recipe.slots, mainProtein: recipe.mainProtein ?? null,
      isFavorite: Boolean(data?.favoriteRecipeIds.includes(recipe.id) || state.taste.recipeScores[recipe.id] >= 0.3),
      lastPlannedAt: [row.last_planned_at, now?.planned].filter(Boolean).sort().at(-1) ?? null,
      lastEatenAt: [row.last_eaten_at, now?.eaten].filter(Boolean).sort().at(-1) ?? null,
      estimatedCostCents: row.estimated_cost_cents, costVerifiedAt: row.cost_verified_at,
      nutrition: { kcal: Math.round(totals.kcal), protein: Math.round(totals.protein), fiber: Math.round(totals.fiber) },
      minutes: recipe.totalMinutes, difficulty: recipe.complexity ?? 'normal',
      rating: now?.ratedAt && now.ratedAt >= (row.feedback_at ?? '') ? now.rating : row.rating,
    };
  });
  const count = total?.count ?? 0;
  return { total: count, recipes, nextOffset: offset + recipes.length < count ? offset + recipes.length : null };
}
