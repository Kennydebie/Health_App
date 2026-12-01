import type { Recipe } from '../../types/project73';
import { isRecipePhotoKey, recipePhotoKey } from './recipePhotoKey';

const PICNIC_IMAGE_HOSTS = new Set(['nl', 'de', 'fr'].map((country) => `storefront-prod.${country}.picnicinternational.com`));
const LOCAL_ASSET = /^\/assets\/[a-zA-Z0-9._/-]+\.(?:png|webp|jpe?g|avif)$/i;
const CULINARY_IMAGE = /^\/api\/planner\/culinary\/images\/(dish_v1_[a-f0-9]{16})$/;
const BASE = '/assets/food-planner/';

export function safePicnicImageUrl(value?: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !PICNIC_IMAGE_HOSTS.has(url.hostname) || url.port || url.username || url.password || url.search || url.hash) return null;
    return /^\/static\/images\/[a-zA-Z0-9._-]+\/(?:tiny|small)\.png$/.test(url.pathname) ? url.href : null;
  } catch { return null; }
}

export function safeIllustrationUrl(value?: string | null) {
  if (!value) return null;
  if (LOCAL_ASSET.test(value) && !value.includes('..') && !value.includes('//')) return value;
  try {
    // Pre-existing recipe illustrations from the account catalogue.
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'images.unsplash.com' && !url.port && !url.username && !url.password && /^\/photo-[a-zA-Z0-9-]+$/.test(url.pathname) ? url.href : null;
  } catch { return null; }
}

export function safeCachedRecipeImage(value?: string | null) {
  return value && CULINARY_IMAGE.test(value) ? value : null;
}

export function safeImageCredit(value?: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export type DisplayRecipeImage = Pick<Recipe, 'name'> & Partial<Omit<Pick<Recipe, 'id' | 'steps' | 'image' | 'imageMetadata' | 'cuisine' | 'method' | 'slots' | 'mainProtein' | 'ingredients' | 'sourceUrl'>, 'image' | 'mainProtein' | 'cuisine'>> & {
  image?: string | null;
  mainProtein?: string | null;
  cuisine?: Recipe['cuisine'] | null;
  /** Validated server projection for an archive DTO that omits ingredient IDs. */
  photoKey?: string | null;
};

/** A dish photo is never inferred from its name, first ingredient or an unrelated legacy URL. */
export function exactRecipeImageUrl(recipe?: DisplayRecipeImage) {
  if (!recipe) return null;
  const computed = recipePhotoKey(recipe);
  const hasRecipeContent = recipe.ingredients !== undefined || recipe.steps !== undefined;
  const projected = !hasRecipeContent && recipe.id?.trim() && isRecipePhotoKey(recipe.photoKey) ? recipe.photoKey : null;
  const key = computed ?? projected;
  return key ? `/api/planner/culinary/images/${key}` : null;
}

export const culinaryHeroImage = BASE + 'hero.jpg';
