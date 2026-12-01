import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialData } from '../../src/data/initialData';
import { getIngredient } from '../../src/data/project73/ingredients';
import { buildShoppingItem, shoppingTotals } from '../../src/lib/project73/grocery';
import { recipePhotoKey } from '../../src/lib/project73/recipePhotoKey';
import type { MealPlan, Recipe } from '../../src/types/project73';
import type { ProductCandidate, ShoppingPlan } from '../../src/types/shopping';
import { writeUserData } from '../dataStore';
import type { MediaBucket } from '../media';
import { ensureCulinaryProductsSchema, recordProductSearch } from './culinaryProducts';
import { ensureCulinaryRecipeSchema } from './culinaryRecipes';
import { sha256Hex } from './crypto';
import { listMissingPlannerImages } from './plannerImageCandidates';
import { readPlannerProductImageKeys, savePlannerProductImage } from './productImages';
import { saveExactRecipeImage } from './recipeImages';
import { resetSchemaCache, saveShoppingPlan } from './store';
import { createSqliteD1 } from './testing/sqliteD1';

const NOW = new Date('2026-12-02T09:00:00Z');
const JPEG = Uint8Array.from([255, 216, 255, 224, 0, 2, 255, 217]);
const recipe = (id: string): Recipe => ({ id, name: `Ei ${id}`, slots: ['dinner'], method: 'pan', prepMinutes: 5, totalMinutes: 10, ingredients: [{ ingredientId: 'eieren', amount: 2 }], steps: ['Gaar de eieren.'], source: 'custom', batchFriendly: false, tags: [] });
const product = (id: string, priceCents = 500): ProductCandidate => ({ productId: id, name: `Kipfilet ${id}`, source: 'picnic', unitQuantity: '500 gram', priceCents, maxCount: 20, isUnavailable: false, boughtBefore: false, brand: null, originalPriceCents: null, unitPriceText: null, imageUrl: null, promoLabel: null });

function bucket() {
  const objects = new Map<string, { bytes: Uint8Array; httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }>();
  const media: MediaBucket = {
    put: vi.fn(async (key, value, options) => {
      expect(options?.onlyIf?.get('If-None-Match')).toBe('*');
      if (objects.has(key)) return null;
      objects.set(key, { bytes: new Uint8Array(value), ...options });
      return { key };
    }),
    get: vi.fn(async (key) => {
      const value = objects.get(key);
      return value ? { body: new Response(value.bytes).body!, size: value.bytes.length, httpMetadata: value.httpMetadata, customMetadata: value.customMetadata } : null;
    }),
    delete: vi.fn(async () => undefined),
    list: vi.fn(async ({ prefix }) => ({ objects: [...objects].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => ({ key, size: value.bytes.length, httpMetadata: value.httpMetadata, customMetadata: value.customMetadata })), truncated: false })),
  };
  return { media, objects };
}

async function fixture() {
  const db = createSqliteD1();
  const data = createInitialData();
  const main = recipe('upcoming');
  const snack = recipe('snack');
  const archive = recipe('discovered');
  data.customRecipes = [main, snack];
  const plan: MealPlan = { id: 'menu', startDate: '2026-12-03', days: 3, status: 'active', generator: 'deterministic', seed: 1, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), targets: { kcal: 1999, protein: 123 }, meals: [
    { id: 'main', date: '2026-12-03', slot: 'dinner', order: 2, recipeId: main.id, servings: 1, status: 'planned', locked: false, updatedAt: NOW.toISOString() },
    { id: 'snack', date: '2026-12-03', slot: 'snack', order: 3, recipeId: snack.id, servings: 1, status: 'planned', locked: false, updatedAt: NOW.toISOString() },
  ] };
  data.mealPlans = [plan];
  await writeUserData(db, 'one', data, 0, 'fixture');
  await ensureCulinaryProductsSchema(db);
  await ensureCulinaryRecipeSchema(db);
  db.raw.prepare('INSERT INTO project73_culinary_recipes(user_id,id,identity_key,identity_group,payload,first_discovered_at,last_discovered_at) VALUES(?,?,?,?,?,?,?)')
    .run('one', archive.id, archive.id, 'eggs', JSON.stringify(archive), NOW.toISOString(), NOW.toISOString());
  await recordProductSearch(db, 'one', 'kipfilet', [product('catalog')], { origin: 'ingredient_match', ingredientId: 'kipfilet' });
  const ingredient = getIngredient('kipfilet')!;
  const item = buildShoppingItem({ ingredient, candidates: [product('chosen'), product('alternative', 600)], requirement: { ingredientId: ingredient.id, name: ingredient.name, unit: ingredient.unit, amount: 250, netAmount: 250, pantryAmount: 0, staple: false, meals: [] }, staplesAtHome: false, mode: 'cheapest' });
  const shopping: ShoppingPlan = { id: 'shopping', mealPlanId: plan.id, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), source: 'picnic', version: 1, mode: 'cheapest', budgetCents: 6000, items: [item], totals: shoppingTotals([item]), cartApplied: {}, cartSyncedAt: null };
  await saveShoppingPlan(db, 'one', shopping);
  return { db, data, main, snack, archive, ...bucket() };
}

beforeEach(() => resetSchemaCache());

describe('existing-account missing image candidates', () => {
  it('prioritizes the upcoming menu including snacks and chosen/alternative products, interleaving both kinds', async () => {
    const f = await fixture();
    const work = await listMissingPlannerImages({ DB: f.db, MEDIA: f.media }, 'one', NOW);
    expect(work.slice(0, 4).map((item) => [item.kind, item.key])).toEqual([
      ['recipe', recipePhotoKey(f.main)], ['product', 'chosen'], ['recipe', recipePhotoKey(f.snack)], ['product', 'alternative'],
    ]);
    expect(work.some((item) => item.key === recipePhotoKey(f.archive))).toBe(true);
    expect(work.some((item) => item.key === 'catalog')).toBe(true);
    expect(work[0]).toMatchObject({ ingredients: [`2 ${getIngredient('eieren')!.unit} ${getIngredient('eieren')!.name}`], method: 'pan', steps: ['Gaar de eieren.'] });
    expect(JSON.stringify(work)).not.toContain('1999');
    expect(f.media.get).not.toHaveBeenCalled();
    expect(f.media.put).not.toHaveBeenCalled();
    expect(f.media.list).toHaveBeenCalledTimes(1);
  });

  it('preserves manually stored exact recipe/product images and never reads another account images', async () => {
    const f = await fixture();
    await saveExactRecipeImage(f.db, 'one', recipePhotoKey(f.main)!, JPEG);
    await savePlannerProductImage(f.media, 'one', 'chosen', JPEG);
    await savePlannerProductImage(f.media, 'two', 'alternative', JPEG);
    const work = await listMissingPlannerImages({ DB: f.db, MEDIA: f.media }, 'one', NOW);
    expect(work.some((item) => item.key === recipePhotoKey(f.main) || item.key === 'chosen')).toBe(false);
    expect(work.some((item) => item.key === 'alternative')).toBe(true);
    const other = await listMissingPlannerImages({ DB: f.db, MEDIA: f.media }, 'two', NOW);
    expect(other).toEqual([]);
  });

  it('uses a new exact key when a saved recipe changes rather than borrowing an old dish photo', async () => {
    const f = await fixture();
    const old = recipePhotoKey(f.main)!;
    await saveExactRecipeImage(f.db, 'one', old, JPEG);
    f.main.ingredients[0].amount = 3;
    await writeUserData(f.db, 'one', f.data, 1, 'recipe_changed');
    const work = await listMissingPlannerImages({ DB: f.db, MEDIA: f.media }, 'one', NOW);
    expect(work.some((item) => item.key === recipePhotoKey(f.main))).toBe(true);
    expect(work.some((item) => item.key === old)).toBe(false);
  });

  it('continues recipe work when product storage is unavailable or its listing is incomplete', async () => {
    const f = await fixture();
    expect((await listMissingPlannerImages({ DB: f.db }, 'one', NOW)).every((item) => item.kind === 'recipe')).toBe(true);
    f.media.list = vi.fn(async () => ({ objects: [], truncated: true, cursor: 'stalled' }));
    expect((await listMissingPlannerImages({ DB: f.db, MEDIA: f.media }, 'one', NOW)).every((item) => item.kind === 'recipe')).toBe(true);
    expect(f.media.list).toHaveBeenCalledTimes(2);
  });

  it('bounds the returned queue and advances after completed photos', async () => {
    const f = await fixture();
    f.data.customRecipes.push(...Array.from({ length: 60 }, (_, index) => recipe(`extra-${index}`)));
    await writeUserData(f.db, 'one', f.data, 1, 'more_recipes');
    const before = await listMissingPlannerImages({ DB: f.db, MEDIA: f.media }, 'one', NOW);
    expect(before).toHaveLength(24);
    const finished = before.filter((item) => item.kind === 'recipe');
    for (const item of finished) await saveExactRecipeImage(f.db, 'one', item.key, JPEG);
    const after = await listMissingPlannerImages({ DB: f.db, MEDIA: f.media }, 'one', NOW);
    expect(after).toHaveLength(24);
    expect(after.some((item) => finished.some((old) => old.key === item.key))).toBe(false);
  });
});

describe('private product image storage', () => {
  it('uses an atomic conditional put and does not replace existing or concurrent images', async () => {
    const { media, objects } = bucket();
    expect(await Promise.all([savePlannerProductImage(media, 'one', 'sku', JPEG), savePlannerProductImage(media, 'one', 'sku', JPEG)])).toEqual(['successful', 'already_present']);
    expect(objects.size).toBe(1);
    expect([...objects.keys()]).toEqual([`product-illustrations/v1/${await sha256Hex('one')}/sku.jpg`]);
    expect(await readPlannerProductImageKeys(media, 'one')).toEqual(new Set(['sku']));
    expect(await readPlannerProductImageKeys(media, 'two')).toEqual(new Set());
  });

  it('rejects invalid IDs, invalid/oversized JPEGs and conflicts with a non-illustration object', async () => {
    const { media, objects } = bucket();
    await expect(savePlannerProductImage(media, 'one', '../other', JPEG)).rejects.toThrow('invalid_product_image');
    await expect(savePlannerProductImage(media, 'one', 'sku', new Uint8Array(200_001))).rejects.toThrow('invalid_product_image');
    expect(media.put).not.toHaveBeenCalled();
    objects.set(`product-illustrations/v1/${await sha256Hex('one')}/sku.jpg`, { bytes: JPEG, httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { kind: 'different' } });
    await expect(savePlannerProductImage(media, 'one', 'sku', JPEG)).rejects.toThrow('existing_product_image_conflict');
  });

  it('follows short metadata pages and validates the scope and stored image marker', async () => {
    const { media } = bucket();
    const prefix = `product-illustrations/v1/${await sha256Hex('one')}/`;
    media.list = vi.fn().mockResolvedValueOnce({ objects: [{ key: `${prefix}a.jpg`, size: 20, httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { kind: 'ai_illustration' } }], truncated: true, cursor: 'second' })
      .mockResolvedValueOnce({ objects: [{ key: 'other/account.jpg', httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { kind: 'ai_illustration' } }, { key: `${prefix}bad.jpg`, httpMetadata: { contentType: 'image/png' }, customMetadata: { kind: 'ai_illustration' } }], truncated: false });
    expect(await readPlannerProductImageKeys(media, 'one')).toEqual(new Set(['a']));
    expect(vi.mocked(media.list).mock.calls[1][0]).toMatchObject({ prefix, cursor: 'second', include: ['httpMetadata', 'customMetadata'] });
    expect(media.get).not.toHaveBeenCalled();
  });
});
