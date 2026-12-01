import type { Recipe } from '../../types/project73';

const PICNIC_IMAGE_HOSTS = new Set(['nl', 'de', 'fr'].map((country) => `storefront-prod.${country}.picnicinternational.com`));
const LOCAL_ASSET = /^\/assets\/[a-zA-Z0-9._/-]+\.(?:png|webp|jpe?g|avif)$/i;
const CULINARY_IMAGE = /^\/api\/planner\/culinary\/images\/[a-zA-Z0-9_-]+$/;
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

export type DisplayRecipeImage = Pick<Recipe, 'name'> & Partial<Omit<Pick<Recipe, 'image' | 'imageMetadata' | 'cuisine' | 'method' | 'slots' | 'mainProtein' | 'ingredients' | 'sourceUrl'>, 'image' | 'mainProtein' | 'cuisine'>> & {
  image?: string | null;
  mainProtein?: string | null;
  cuisine?: Recipe['cuisine'] | null;
};

/** Match by course and protein. These locally served illustrations carry the same visual label. */
export function mealIllustration(recipe?: DisplayRecipeImage) {
  const slots = recipe?.slots ?? [];
  const protein = recipe?.mainProtein || recipe?.ingredients?.map((item) => item.ingredientId).join(' ') || '';
  if (slots.length && slots.every((slot) => slot === 'breakfast' || slot === 'snack')) return BASE + 'breakfast.jpg';
  if (slots.includes('lunch') && !slots.includes('dinner')) return BASE + 'lunch.jpg';
  if (/vis|zalm|tonijn|schol|kabeljauw|koolvis|garnaal|garnalen|makreel|forel/i.test(protein)) return BASE + 'fish.jpg';
  if (/kip|kalkoen|gevogelte/i.test(protein)) return BASE + 'poultry.jpg';
  if (/biefstuk|rund|varken|bavette|entrecote|chorizo|gehakt|steak/i.test(protein)) return BASE + 'meat.jpg';
  return BASE + 'vegetable.jpg';
}

export const culinaryHeroImage = BASE + 'hero.jpg';
