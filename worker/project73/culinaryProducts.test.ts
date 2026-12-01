import { beforeEach, describe, expect, it } from 'vitest';
import type { ProductCandidate, ProductDetails, ShoppingPlan } from '../../src/types/shopping';
import { buildShoppingItem, shoppingTotals } from '../../src/lib/project73/grocery';
import { getIngredient } from '../../src/data/project73/ingredients';
import { deleteCulinaryProductData, exploreCulinaryProducts, getCulinaryProductSummary, readCulinaryProducts, recordProductDetails, recordProductSearch, verifyFreshCartProducts } from './culinaryProducts';
import type { PicnicAdapter } from './picnicAdapter';
import { applyCartPlan } from './routes';
import * as store from './store';
import { createSqliteD1 } from './testing/sqliteD1';
import type { D1PreparedStatement } from '../dataStore';
import { writeUserData } from '../dataStore';
import { createInitialData } from '../../src/data/initialData';

const USER = 'culinary-user';
const product = (overrides: Partial<ProductCandidate> = {}): ProductCandidate => ({ productId: 'live-chicken', name: 'Kipfilet', brand: 'Picnic', unitQuantity: '500 gram', priceCents: 500, originalPriceCents: null, unitPriceText: '10 EUR/kg', imageUrl: null, isUnavailable: false, maxCount: 20, boughtBefore: false, promoLabel: null, source: 'picnic', ...overrides });
const details: ProductDetails = { productId: 'live-chicken', nutritionPer100: { kcal: 110, protein: 23, carbs: 0, fat: 1.5, fiber: 0 }, allergensContains: [], allergensMayContain: [], retrievedAt: '2026-12-01T10:00:00Z', source: 'picnic' };

function plan(): ShoppingPlan {
  const ingredient = getIngredient('kipfilet')!;
  const item = buildShoppingItem({ ingredient, requirement: { ingredientId: ingredient.id, name: ingredient.name, unit: 'g', amount: 450, netAmount: 450, pantryAmount: 0, staple: false, meals: [] }, candidates: [product()], staplesAtHome: false, mode: 'cheapest' });
  return { id: 'culinary-plan', mealPlanId: 'meal-plan', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), source: 'picnic', version: 1, mode: 'cheapest', budgetCents: 600, items: [item], totals: shoppingTotals([item]), cartApplied: {}, cartSyncedAt: null };
}

function liveAdapter(products: ProductCandidate[]) {
  const mutations: string[] = [];
  const adapter = { source: 'picnic' as const, async search() { return products; }, async productDetails() { return details; }, async getCart() { return { lines: [{ productId: 'manual', name: 'Eigen product', count: 2, priceCents: 100 }], totalCents: 200, totalCount: 2, mts: 1, minimumOrderValueCents: null, selectedSlotId: null, source: 'picnic' as const }; }, async addToCart() { mutations.push('add'); }, async removeFromCart() { mutations.push('remove'); } } as PicnicAdapter;
  return { adapter, mutations };
}

beforeEach(() => store.resetSchemaCache());

describe('persistent Picnic culinary product knowledge', () => {
  it('stores real observations, packages, nutrition and alternatives without exposing another account', async () => {
    const db = createSqliteD1();
    await recordProductSearch(db, USER, 'kipfilet', [product({ promoLabel: 'Seizoensaanbieding' }), product({ productId: 'alternative', name: 'Kipfiletblokjes', priceCents: 450 })], { ingredientId: 'kipfilet', origin: 'ingredient_match', observedAt: '2026-12-01T09:00:00Z' });
    await recordProductDetails(db, USER, details, { ingredientId: 'kipfilet', origin: 'ingredient_match' });
    const known = await readCulinaryProducts(db, USER, { ingredientId: 'kipfilet' });
    expect(known).toHaveLength(2);
    expect(known.find((item) => item.product?.productId === 'live-chicken')?.details?.nutritionPer100?.protein).toBe(23);
    const summary = await getCulinaryProductSummary(db, USER);
    expect(summary.productCount).toBe(2);
    const chicken = summary.products.find((item) => item.productId === 'live-chicken')!;
    expect(chicken.alternatives[0].productId).toBe('alternative');
    expect(chicken.seasonal).toMatchObject({ value: true, evidence: 'Seizoensaanbieding' });
    expect(summary.products.find((item) => item.productId === 'alternative')?.seasonal).toBeNull();
    expect((await getCulinaryProductSummary(db, 'other-account')).productCount).toBe(0);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM project73_culinary_product_observations').get()).toEqual({ n: 3 });
  });

  it('never promotes demo data to real product knowledge and catalogue exploration is read-only', async () => {
    const db = createSqliteD1();
    await recordProductSearch(db, USER, 'kip', [product({ source: 'demo' })], { origin: 'catalogue_exploration' });
    expect((await getCulinaryProductSummary(db, USER)).productCount).toBe(0);
    const live = liveAdapter([product()]);
    expect(await exploreCulinaryProducts(db, USER, live.adapter, ['kipfilet', 'kipfilet'], 2)).toEqual({ queries: 1, products: 1 });
    expect(live.mutations).toEqual([]);
    expect((await readCulinaryProducts(db, USER))[0].details?.productId).toBe('live-chicken');
  });

  it('only serves a saved Picnic thumbnail when authorised for this display', async () => {
    const db = createSqliteD1();
    const imageUrl = 'https://storefront-prod.nl.picnicinternational.com/static/images/product_001/small.png';
    const observedAt = '2026-12-01T10:00:00Z';
    await recordProductSearch(db, USER, 'kipfilet', [product({ imageUrl })], { ingredientId: 'kipfilet', origin: 'ingredient_match', observedAt });
    expect((await getCulinaryProductSummary(db, USER)).products[0].imageUrl).toBeNull();
    expect((await getCulinaryProductSummary(db, USER, true)).products[0]).toMatchObject({ imageUrl, imageMetadata: { source: 'picnic', size: 'small', observedAt } });
  });

  it('only treats matching ingredient peers as alternatives and never infers special ingredients from a promotion', async () => {
    const db = createSqliteD1();
    await recordProductSearch(db, USER, 'kipfilet', [product({ promoLabel: '1 + 1 gratis' }), product({ productId: 'not-chicken', name: 'Tomatensoep' })], { ingredientId: 'kipfilet', origin: 'ingredient_match' });
    const nonPeer = (await readCulinaryProducts(db, USER)).find((item) => item.product?.productId === 'not-chicken')!;
    expect(nonPeer.ingredientIds).toEqual([]);
    expect(nonPeer.alternatives).toEqual([]);
    expect((await getCulinaryProductSummary(db, USER)).products.find((item) => item.productId === 'live-chicken')?.special).toBeNull();
  });

  it('classifies observed meal kits separately from ready meals without requiring an ingredient link', async () => {
    const db = createSqliteD1();
    await recordProductSearch(db, USER, 'verspakket', [product({ productId: 'kit', name: 'Picnic verspakket Thaise curry' }), product({ productId: 'ready', name: 'Kant-en-klare pasta' })], { origin: 'catalogue_exploration' });
    const summary = await getCulinaryProductSummary(db, USER);
    const kit = summary.products.find((item) => item.productId === 'kit')!;
    expect(kit.category).toBe('Maaltijdpakket');
    expect(kit.mealKit).toMatchObject({ value: true, evidence: 'Picnic verspakket Thaise curry' });
    expect(kit.readyMeal).toBeNull();
    const ready = summary.products.find((item) => item.productId === 'ready')!;
    expect(ready.readyMeal?.value).toBe(true);
    expect(ready.mealKit).toBeNull();
    expect(db.raw.prepare('SELECT category FROM project73_culinary_products WHERE user_id = ? AND product_id = ?').get(USER, 'kit')).toEqual({ category: 'Maaltijdpakket' });
  });

  it('uses one bulk read and bounded batched writes, and deduplicates identical observations', async () => {
    const raw = createSqliteD1();
    let batches = 0;
    let bulkReads = 0;
    const db = { ...raw, prepare(query: string) { if (query.startsWith('SELECT product_id, payload')) bulkReads += 1; return raw.prepare(query); }, async batch(statements: D1PreparedStatement[]) { batches += 1; return Promise.all(statements.map((statement) => statement.run())); } };
    const products = Array.from({ length: 30 }, (_, index) => product({ productId: `p${index}`, name: `Kipfilet ${index}` }));
    const options = { ingredientId: 'kipfilet', origin: 'ingredient_match' as const, observedAt: '2026-12-01T10:00:00Z', requiredProductIds: ['p29'] };
    await recordProductSearch(db, USER, 'kipfilet', products, options);
    expect(bulkReads).toBe(1);
    expect(batches).toBe(2); // schema + a single product/observation batch
    expect((await getCulinaryProductSummary(db, USER)).productCount).toBe(8);
    expect((await readCulinaryProducts(db, USER)).some((item) => item.product?.productId === 'p29')).toBe(true);
    await recordProductSearch(db, USER, 'kipfilet', products, options);
    expect(batches).toBe(2);
    expect(raw.raw.prepare('SELECT COUNT(*) AS n FROM project73_culinary_product_observations').get()).toEqual({ n: 8 });
  });

  it('deletes only the chosen account and its dependent observations', async () => {
    const db = createSqliteD1();
    await recordProductSearch(db, USER, 'kipfilet', [product()], { origin: 'ingredient_match', ingredientId: 'kipfilet' });
    await recordProductSearch(db, 'other-account', 'kipfilet', [product()], { origin: 'ingredient_match', ingredientId: 'kipfilet' });
    await deleteCulinaryProductData(db, USER);
    expect((await getCulinaryProductSummary(db, USER)).productCount).toBe(0);
    expect((await getCulinaryProductSummary(db, 'other-account')).productCount).toBe(1);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM project73_culinary_product_observations WHERE user_id = ?').get(USER)).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM project73_culinary_product_links WHERE user_id = ?').get(USER)).toEqual({ n: 0 });
  });
});

describe('fresh live quotation before cart changes', () => {
  it('recomputes full-package costs from an uncached live price without replacing the selected product', async () => {
    const db = createSqliteD1();
    const quote = await verifyFreshCartProducts(db, USER, plan(), liveAdapter([product({ priceCents: 550 })]).adapter);
    expect(quote).toMatchObject({ blocked: false, changed: true });
    expect(quote.plan.totals.costCents).toBe(550);
    expect(quote.plan.items[0].lines[0].product.productId).toBe('live-chicken');
  });

  it('blocks changed availability or unknown selected products and preserves the actual cart', async () => {
    const db = createSqliteD1();
    const live = liveAdapter([product({ isUnavailable: true })]);
    const operationId = 'blocked-operation';
    await store.claimSyncOperation(db, { id: operationId, user_id: USER, shopping_plan_id: plan().id, idempotency_key: 'blocked-key', operations: '[]' });
    await expect(applyCartPlan(db, USER, plan(), live.adapter, { operationId, countExistingItems: true })).rejects.toThrow('actuele prijs');
    expect(live.mutations).toEqual([]);
    expect((await live.adapter.getCart()).lines[0].count).toBe(2);
    const missing = await verifyFreshCartProducts(db, USER, plan(), liveAdapter([product({ productId: 'new-cheaper-choice', priceCents: 100 })]).adapter);
    expect(missing.blocked).toBe(true);
    expect(missing.plan.items[0].lines[0].product.productId).toBe('live-chicken');
  });

  it('respects only an already-approved premium ceiling and rejects a newly higher amount', async () => {
    const db = createSqliteD1();
    const menu = plan();
    const premium = { ...menu, culinaryPremium: { maxFoodDrinkCents: 700, recipeId: 'special-recipe', cycleStart: '2026-12-01' } };
    expect((await verifyFreshCartProducts(db, USER, menu, liveAdapter([product({ priceCents: 650 })]).adapter)).blocked).toBe(true);
    expect((await verifyFreshCartProducts(db, USER, premium, liveAdapter([product({ priceCents: 650 })]).adapter)).blocked).toBe(false);
    expect((await verifyFreshCartProducts(db, USER, premium, liveAdapter([product({ priceCents: 750 })]).adapter)).blocked).toBe(true);
  });

  it('blocks a changed package rather than guessing new quantities', async () => {
    const db = createSqliteD1();
    const quote = await verifyFreshCartProducts(db, USER, plan(), liveAdapter([product({ unitQuantity: '300 gram' })]).adapter);
    expect(quote.blocked).toBe(true);
    expect(quote.reasons.join(' ')).toContain('verpakking');
  });

  it('checks the persisted account allergy constraints against the fresh label before any mutation', async () => {
    const db = createSqliteD1();
    const data = createInitialData();
    data.planningPreferences.allergens = ['melk'];
    await writeUserData(db, USER, data, 0, 'allergy-fixture');
    const live = liveAdapter([product()]);
    live.adapter.productDetails = async () => ({ ...details, allergensContains: ['Melk'] });
    const operationId = 'allergen-operation';
    await store.claimSyncOperation(db, { id: operationId, user_id: USER, shopping_plan_id: plan().id, idempotency_key: 'allergen-key', operations: '[]' });
    await expect(applyCartPlan(db, USER, plan(), live.adapter, { operationId, countExistingItems: true })).rejects.toThrow('allergieën');
    expect(live.mutations).toEqual([]);
  });
});
