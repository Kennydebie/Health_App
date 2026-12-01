import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ResearchRoundSummary, ResearchSettings } from '../../src/types/research';
import type { CartSnapshot, ShoppingPlan } from '../../src/types/shopping';
import type { PicnicAdapter } from './picnicAdapter';
import { applyCartPlan } from './routes';
import * as store from './store';
import { createSqliteD1 } from './testing/sqliteD1';

const USER = 'research-store-user';
const settings: ResearchSettings = { enabled: true, intervalDays: 3, localHour: 7, researchModel: 'test-model', synthesisModel: 'test-model', searchRounds: 2, maxApiCalls: 4, maxWebSearchCalls: 4, maxInputTokens: 20000, maxOutputTokens: 8000, maxSeconds: 240, perRoundBudgetMicrousd: 1000000, monthlyBudgetMicrousd: 10000000, maxCandidateRecipes: 12, maxCandidatePlans: 4, maxPricedPlans: 3, updatedAt: '2026-12-01T06:00:00Z' };

function round(id: string, dueSlot = id): ResearchRoundSummary {
  return { id, dueSlot, cycleStart: '2026-12-01', trigger: 'scheduled', startedAt: new Date().toISOString(), updatedAt: new Date().toISOString(), finishedAt: null, status: 'running', phase: 'claimed', settings, reservedCostMicrousd: 600, actualCostMicrousd: 0, uncertainCost: false, calls: [], sources: [], recipesConsidered: 0, recipesAccepted: 0, candidates: [], selectedCandidateId: null, selectedMealPlanId: null, selectedRecipeIds: [], limitReason: null, notes: [] };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-01T06:00:00Z')); store.resetSchemaCache(); });
afterEach(() => { vi.useRealTimers(); });

describe('durable research storage', () => {
  it('claims account leases atomically and fences old workers after expiry', async () => {
    const db = createSqliteD1();
    const tokens = await Promise.all([store.acquireAccountLease(db, USER, 'planner', 1000), store.acquireAccountLease(db, USER, 'planner', 1000)]);
    expect(tokens.filter(Boolean)).toHaveLength(1);
    const first = tokens.find((token): token is string => Boolean(token))!;
    vi.setSystemTime(new Date('2026-12-01T06:00:02Z'));
    const second = await store.acquireAccountLease(db, USER, 'planner', 1000);
    expect(second).toBeTruthy();
    expect(await store.renewAccountLease(db, USER, 'planner', first)).toBe(false);
    await store.releaseAccountLease(db, USER, 'planner', first);
    expect(await store.acquireAccountLease(db, USER, 'planner')).toBeNull();
    await store.releaseAccountLease(db, USER, 'planner', second!);
    expect(await store.acquireAccountLease(db, USER, 'planner')).toBeTruthy();
  });

  it('reserves one due slot and never permits parallel reservations beyond the monthly cap', async () => {
    const db = createSqliteD1();
    const month = '2026-12-01T00:00:00Z';
    const results = await Promise.all([store.beginResearchRound(db, USER, round('a'), 1000, month), store.beginResearchRound(db, USER, round('b'), 1000, month)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await store.sumBudgetReservations(db, USER, month)).toBe(600);
    const saved = (await store.listResearchRounds(db, USER, month))[0];
    expect(await store.beginResearchRound(db, USER, round('duplicate', saved.dueSlot), 999999, month)).toBe(false);
    expect(await store.readResearchRound(db, 'another-user', saved.id)).toBeNull();
    await store.saveResearchRound(db, USER, { ...saved, status: 'completed', phase: 'completed', actualCostMicrousd: 120 });
    expect(await store.sumBudgetReservations(db, USER, month)).toBe(120);
    expect(await store.beginResearchRound(db, USER, round('c'), 1000, month)).toBe(true);
  });

  it('retains the reservation for a failed request whose provider spend is unknown', async () => {
    const db = createSqliteD1();
    const item = round('uncertain');
    await store.beginResearchRound(db, USER, item);
    await store.saveResearchRound(db, USER, { ...item, status: 'failed', phase: 'failed', uncertainCost: true, actualCostMicrousd: 40 });
    expect(await store.sumBudgetReservations(db, USER, '2026-12-01T00:00:00Z')).toBe(600);
  });
});

function basket() {
  const counts = new Map<string, number>([['manual', 2]]);
  const calls = { add: 0, remove: 0 };
  const adapter = {
    source: 'picnic' as const,
    async search() { return [{ productId: 'app-chicken', name: 'Kipfilet', brand: null, unitQuantity: '500 g', priceCents: 100, originalPriceCents: null, unitPriceText: null, imageUrl: null, isUnavailable: false, maxCount: 20, boughtBefore: false, promoLabel: null, source: 'picnic' as const }]; },
    async productDetails() { return null; },
    async getCart(): Promise<CartSnapshot> { const lines = [...counts].filter(([, count]) => count > 0).map(([productId, count]) => ({ productId, name: productId, count, priceCents: 100 })); return { lines, totalCents: lines.reduce((sum, line) => sum + line.count * 100, 0), totalCount: lines.reduce((sum, line) => sum + line.count, 0), mts: 1, minimumOrderValueCents: null, selectedSlotId: null, source: 'picnic' }; },
    async addToCart(id: string, count: number) { calls.add += 1; counts.set(id, (counts.get(id) ?? 0) + count); },
    async removeFromCart(id: string, count: number) { calls.remove += 1; counts.set(id, (counts.get(id) ?? 0) - count); },
  } as PicnicAdapter;
  return { adapter, counts, calls };
}

function shopping(id: string, count = 1): ShoppingPlan {
  return { id, mealPlanId: 'menu', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), source: 'picnic', version: 1, mode: 'balanced', budgetCents: 6000, items: count ? [{ ingredientId: 'kipfilet', name: 'Kip', unit: 'g', neededAmount: count * 500, pantryAmount: 0, netAmount: count * 500, status: 'matched', lines: [{ product: { productId: 'app-chicken', name: 'Kip', brand: null, unitQuantity: '500 g', priceCents: 100, originalPriceCents: null, unitPriceText: null, imageUrl: null, isUnavailable: false, maxCount: 20, boughtBefore: false, promoLabel: null, source: 'picnic' }, count, coverage: 500 }], alternatives: [], purchasedAmount: count * 500, surplusAmount: 0, costCents: count * 100, consumedCostCents: count * 100, wasteRisk: 'none', manual: false, nutritionVerified: false, meals: [] }] : [], totals: { costCents: count * 100, consumedCostCents: count * 100, surplusCostCents: 0, itemCount: count ? 1 : 0, packageCount: count, unavailableCount: 0, noMatchCount: 0 }, cartApplied: {}, cartSyncedAt: null };
}

async function sync(db: ReturnType<typeof createSqliteD1>, plan: ShoppingPlan, adapter: PicnicAdapter, countExistingItems = true) {
  const operationId = crypto.randomUUID();
  await store.claimSyncOperation(db, { id: operationId, user_id: USER, shopping_plan_id: plan.id, idempotency_key: operationId, operations: '[]' });
  return applyCartPlan(db, USER, plan, adapter, { operationId, countExistingItems });
}

describe('account-wide cart ownership', () => {
  it('transfers ownership across new plans and only removes proven app units', async () => {
    const db = createSqliteD1(); const cart = basket();
    await sync(db, shopping('first'), cart.adapter);
    expect(cart.counts.get('app-chicken')).toBe(1);
    await sync(db, shopping('second', 0), cart.adapter);
    expect(cart.counts.get('app-chicken')).toBe(0);
    expect(cart.counts.get('manual')).toBe(2);
  });

  it('preserves manual increases of a product that the app previously added', async () => {
    const db = createSqliteD1(); const cart = basket();
    await sync(db, shopping('first'), cart.adapter);
    cart.counts.set('app-chicken', 3);
    await sync(db, shopping('second', 0), cart.adapter);
    expect(cart.counts.get('app-chicken')).toBe(3);
    expect(cart.calls.remove).toBe(0);
  });

  it('does not duplicate or remove an interrupted, unproven mutation on retry', async () => {
    const db = createSqliteD1(); const cart = basket();
    cart.counts.set('app-chicken', 1);
    await store.saveCartOwnership(db, USER, { counts: {}, observedCounts: { manual: 2 }, cartId: 'picnic:unknown', uncertain: true });
    await sync(db, shopping('retry'), cart.adapter, false);
    expect(cart.counts.get('app-chicken')).toBe(1);
    expect(cart.calls.add).toBe(0);
    await sync(db, shopping('next', 0), cart.adapter);
    expect(cart.counts.get('app-chicken')).toBe(1);
  });

  it('rejects a second cart operation while the durable lease is held', async () => {
    const db = createSqliteD1(); const cart = basket();
    const token = await store.acquireAccountLease(db, USER, 'cart');
    await expect(sync(db, shopping('blocked'), cart.adapter)).rejects.toThrow('al bijgewerkt');
    expect(cart.calls.add).toBe(0);
    await store.releaseAccountLease(db, USER, 'cart', token!);
  });
});
