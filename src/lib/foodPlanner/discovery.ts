import { z } from 'zod';
import type { Recipe } from '../../types/project73';
import type { IngredientLookup } from '../project73/recipeMath';

/**
 * Recipe Discovery (validation half, pure). The model may only propose recipes that it found
 * through web search in this same request: every sourceUrl must be one of the URLs the search tool
 * actually returned. Ingredients must exist in the catalogue, so nutrition, prices and packages are
 * always computed by the app, never by the model. Anything that fails validation is dropped.
 */

export const MAX_DISCOVERED_PER_CYCLE = 2;

const CUISINES = ['nederlands', 'italiaans', 'mediterraan', 'grieks', 'mexicaans', 'midden_oosters', 'spaans', 'frans', 'noord_afrikaans', 'indiaas', 'koreaans', 'japans', 'thais', 'vietnamees', 'amerikaans', 'scandinavisch', 'georgisch', 'peruaans', 'internationaal'] as const;
const FLAVORS = ['fris', 'romig', 'pittig', 'kruidig', 'rokerig', 'zoetzuur', 'umami', 'citrus', 'kruiden', 'mild', 'hartig', 'aards'] as const;
const METHODS = ['no_cook', 'oven', 'airfryer', 'pan', 'microwave', 'stovetop', 'grill', 'one_pan', 'slow'] as const;

export const discoveredRecipeSchema = z.object({
  name: z.string().min(3).max(80),
  sourceUrl: z.string().url().max(500),
  sourceName: z.string().min(2).max(80),
  totalMinutes: z.number().int().min(5).max(120),
  prepMinutes: z.number().int().min(5).max(90),
  method: z.enum(METHODS),
  cuisine: z.enum(CUISINES),
  flavors: z.array(z.enum(FLAVORS)).max(4),
  mainProtein: z.string().min(2).max(40),
  carbBase: z.string().max(40).nullable(),
  ingredients: z.array(z.object({ ingredientId: z.string().min(2).max(40), gramsPerServing: z.number().positive().max(600) })).min(3).max(14),
  steps: z.array(z.string().min(3).max(240)).min(2).max(8),
});

export const discoveryOutputSchema = z.object({ recipes: z.array(discoveredRecipeSchema).max(4) });
export type DiscoveredRecipeInput = z.infer<typeof discoveredRecipeSchema>;

/** JSON schema for strict structured output (mirrors the Zod schema). */
export const DISCOVERY_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['recipes'],
  properties: {
    recipes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'sourceUrl', 'sourceName', 'totalMinutes', 'prepMinutes', 'method', 'cuisine', 'flavors', 'mainProtein', 'carbBase', 'ingredients', 'steps'],
        properties: {
          name: { type: 'string' },
          sourceUrl: { type: 'string' },
          sourceName: { type: 'string' },
          totalMinutes: { type: 'integer' },
          prepMinutes: { type: 'integer' },
          method: { type: 'string', enum: [...METHODS] },
          cuisine: { type: 'string', enum: [...CUISINES] },
          flavors: { type: 'array', items: { type: 'string', enum: [...FLAVORS] } },
          mainProtein: { type: 'string' },
          carbBase: { type: ['string', 'null'] },
          ingredients: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['ingredientId', 'gramsPerServing'], properties: { ingredientId: { type: 'string' }, gramsPerServing: { type: 'number' } } } },
          steps: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
} as const;

export function normalizeUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_')) url.searchParams.delete(key);
    return `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}${url.search}`.toLowerCase();
  } catch {
    return null;
  }
}

function slug(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
}

export interface DiscoveryValidation {
  recipes: Recipe[];
  rejected: Array<{ name: string; reason: string }>;
}

/**
 * Turns model output into recipes. `searchedUrls` are the URLs the web-search tool returned in
 * this request; a recipe whose source is not among them is rejected (no invented sources).
 */
export function validateDiscoveredRecipes(raw: unknown, searchedUrls: string[], lookup: IngredientLookup, existing: Pick<Recipe, 'id' | 'name' | 'sourceUrl'>[], now: string): DiscoveryValidation {
  const outer = z.object({ recipes: z.array(z.unknown()).max(6) }).safeParse(raw);
  if (!outer.success) return { recipes: [], rejected: [{ name: '-', reason: 'Ongeldige structuur.' }] };
  const allowed = new Set(searchedUrls.map(normalizeUrl).filter((value): value is string => Boolean(value)));
  const known = new Set(existing.map((recipe) => recipe.sourceUrl ? normalizeUrl(recipe.sourceUrl) : null).filter(Boolean));
  const names = new Set(existing.map((recipe) => recipe.name.toLowerCase()));
  const recipes: Recipe[] = [];
  const rejected: DiscoveryValidation['rejected'] = [];
  for (const candidate of outer.data.recipes) {
    // Each recipe is validated on its own, so one bad entry does not discard the others.
    const parsedRecipe = discoveredRecipeSchema.safeParse(candidate);
    if (!parsedRecipe.success) {
      const name = candidate && typeof candidate === 'object' && 'name' in candidate ? String((candidate as { name: unknown }).name).slice(0, 80) : '-';
      rejected.push({ name, reason: `Ongeldige velden: ${parsedRecipe.error.issues.slice(0, 3).map((issue) => issue.path.join('.')).join(', ')}.` });
      continue;
    }
    const input = parsedRecipe.data;
    const url = normalizeUrl(input.sourceUrl);
    if (!url || !allowed.has(url)) { rejected.push({ name: input.name, reason: 'Bron niet gevonden in de zoekresultaten.' }); continue; }
    if (known.has(url) || names.has(input.name.toLowerCase())) { rejected.push({ name: input.name, reason: 'Recept bestaat al.' }); continue; }
    const unknown = input.ingredients.filter((item) => !lookup(item.ingredientId)).map((item) => item.ingredientId);
    if (unknown.length) { rejected.push({ name: input.name, reason: `Onbekende ingrediënten: ${unknown.join(', ')}.` }); continue; }
    if (!lookup(input.mainProtein)) { rejected.push({ name: input.name, reason: 'Onbekende hoofdeiwitbron.' }); continue; }
    if (input.prepMinutes > input.totalMinutes) { rejected.push({ name: input.name, reason: 'Bereidingstijd klopt niet.' }); continue; }
    const ingredients = input.ingredients.map((item) => {
      const ingredient = lookup(item.ingredientId)!;
      // Pieces (eggs, tortillas, ...) are converted from grams with the catalogue's piece weight.
      const amount = ingredient.unit === 'piece' ? Math.max(0.5, Math.round((item.gramsPerServing / (ingredient.gramsPerPiece ?? 50)) * 2) / 2) : Math.round(item.gramsPerServing);
      return { ingredientId: item.ingredientId, amount };
    });
    recipes.push({
      id: `web_${slug(input.name)}_${url.length.toString(36)}${recipes.length}`,
      name: input.name,
      slots: ['dinner'],
      prepMinutes: input.prepMinutes,
      totalMinutes: input.totalMinutes,
      method: input.method,
      ingredients,
      steps: input.steps,
      batchFriendly: false,
      tags: ['online'],
      source: 'web',
      createdAt: now,
      cuisine: input.cuisine,
      flavors: input.flavors,
      mainProtein: input.mainProtein,
      carbBase: input.carbBase && lookup(input.carbBase) ? input.carbBase : null,
      complexity: input.totalMinutes <= 30 ? 'quick' : input.totalMinutes >= 55 ? 'adventurous' : 'normal',
      sourceUrl: input.sourceUrl,
      sourceName: input.sourceName,
    });
    known.add(url);
    names.add(input.name.toLowerCase());
    if (recipes.length >= MAX_DISCOVERED_PER_CYCLE) break;
  }
  return { recipes, rejected };
}
