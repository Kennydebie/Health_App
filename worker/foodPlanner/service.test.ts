import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialData } from '../../src/data/initialData';
import { configureFoodPlanner, confirmInventory } from '../../src/lib/foodPlanner/model';
import { readUserData, writeUserData } from '../dataStore';
import { createSqliteD1 } from '../project73/testing/sqliteD1';
import { createMockAdapter, resetMockState, seedMockCart } from '../project73/picnicMock';
import { resetRateLimits } from '../project73/http';
import { eveningSlots, handleFoodPlanner, readPlannerStatus, runCurrentCycle, type FoodPlannerDeps } from './service';
import { handlePlannerMcp } from './mcp';
import { acquireLease, releaseLease } from './store';
import type { DeliverySlotView } from '../../src/types/shopping';
import type { AppData } from '../../src/types/models';
import { actualSources, discoverRecipeIdeas } from './recipeDiscovery';

const user = 'planner-user';
const today = '2026-12-01';
const deps: FoodPlannerDeps = { today: () => today, discover: async () => ({ recipes: [], source: 'curated', warnings: [] }) };
async function save(db: ReturnType<typeof createSqliteD1>, data: AppData) { const current = await readUserData(db, user); await writeUserData(db, user, data, current.revision, crypto.randomUUID()); }
async function answerStock(db: ReturnType<typeof createSqliteD1>, cycle: Awaited<ReturnType<typeof readPlannerStatus>>['cycle']) {
  let data = (await readUserData(db, user)).data!;
  for (const question of cycle?.questions ?? []) data = confirmInventory(data, question.ingredientId, 'present', question.requiredAmount ?? 100, today);
  await save(db, data);
}
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-01T10:00:00Z')); resetMockState(user); resetRateLimits(); });
afterEach(() => { vi.useRealTimers(); });
describe('persisted Food Planner workflow', () => {
  it('creates exactly one cycle, stops for real stock questions, resumes and safely repeats cart sync', async () => {
    const db = createSqliteD1(); const env = { DB: db, PICNIC_MODE: 'mock' };
    let data = configureFoodPlanner(createInitialData(), today);
    data.foodPlanner.settings.foodBudgetCents = 20000; // Cart lifecycle independent of the strict budget gate below.
    await save(db, data);
    const manual = (await createMockAdapter(user).search('Coca-Cola Zero')).find((product) => product.name === 'Coca-Cola Zero')!; seedMockCart(user, manual.productId, 2);
    let result = await runCurrentCycle(env, user, deps);
    expect(result.cycle?.phase).toBe('inventory_questions');
    expect(result.cycle?.deliveryDate).toBe('2026-12-02');
    expect((await readUserData(db, user)).data!.mealPlans.find((plan) => plan.status === 'active')!.startDate).toBe('2026-12-03');
    expect((await createMockAdapter(user).getCart()).lines).toHaveLength(1);
    await answerStock(db, result.cycle);
    result = await runCurrentCycle(env, user, deps);
    expect(result.cycle?.phase).toBe('delivery_proposed');
    const before = await createMockAdapter(user).getCart();
    expect(before.lines.find((line) => line.productId === manual.productId)?.count).toBe(2);
    await runCurrentCycle(env, user, deps);
    expect((await createMockAdapter(user).getCart()).lines).toEqual(before.lines);
    data = (await readUserData(db, user)).data!;
    expect(data.foodPlanner.cycles).toHaveLength(1);
    expect(data.mealPlans.filter((plan) => plan.status === 'active')).toHaveLength(1);
    expect(data.foodPlanner.history.length).toBeGreaterThanOrEqual(9);
    expect(result.checkoutEnabled).toBe(false);
  });
  it('keeps household costs outside food budget and blocks automatic sync above its actual quote', async () => {
    const db = createSqliteD1(); const env = { DB: db, PICNIC_MODE: 'mock' };
    let data = configureFoodPlanner(createInitialData(), today);
    data.foodPlanner.settings.foodBudgetCents = 1000;
    data = confirmInventory(data, 'household-detergent', 'empty', 0, today);
    await save(db, data);
    let result = await runCurrentCycle(env, user, deps);
    await answerStock(db, result.cycle);
    result = await runCurrentCycle(env, user, deps);
    expect(result.cycle?.phase).toBe('budget_review');
    expect(result.shoppingPlan!.totals.foodDrinkCostCents! + result.shoppingPlan!.totals.householdCostCents!).toBe(result.shoppingPlan!.totals.costCents);
    expect(result.shoppingPlan!.totals.householdCostCents).toBeGreaterThan(0);
    expect((await createMockAdapter(user).getCart()).lines).toHaveLength(0);
  });
  it('enforces user leases, rejects unauthenticated writers and requires explicit delivery approval', async () => {
    const db = createSqliteD1(); const env = { DB: db, PICNIC_MODE: 'mock' };
    await save(db, configureFoodPlanner(createInitialData(), today));
    const token = await acquireLease(db, user, 'planner');
    await expect(runCurrentCycle(env, user, deps)).rejects.toThrow('al aan je cyclus');
    await releaseLease(db, user, 'planner', token!);
    const request = new Request('https://example.test/api/food-planner/run', { method: 'POST' });
    expect((await handleFoodPlanner(request, env, null))?.status).toBe(401);
    const response = await handleFoodPlanner(new Request('https://example.test/api/food-planner/delivery/approve', { method: 'POST', body: JSON.stringify({ cycleId: 'x', slotId: 'x', confirm: false }) }), env, user, deps);
    expect(response?.status).toBe(400);
    const mcp = await handlePlannerMcp(new Request('https://example.test/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'planner_run_current_cycle' } }) }), env);
    expect(mcp.status).toBe(401);
  });
  it('catches up only the current cycle and honours a pause', async () => {
    const db = createSqliteD1(); const env = { DB: db, PICNIC_MODE: 'mock' };
    const data = configureFoodPlanner(createInitialData(), today);
    data.foodPlanner.settings.enabled = false;
    await save(db, data);
    const result = await runCurrentCycle(env, user, { ...deps, today: () => '2026-12-20' });
    expect(result.cycleStart).toBe('2026-12-19');
    expect(result.cycle).toBeNull();
    expect((await readUserData(db, user)).data!.foodPlanner.cycles).toHaveLength(0);
  });
});
describe('delivery and research safeguards', () => {
  it('chooses Amsterdam evening windows, never silently falls back to daytime', () => {
    const slot = (id: string, from: string, to: string): DeliverySlotView => ({ slotId: id, windowStart: from, windowEnd: to, cutOffTime: '2026-12-02T10:00:00Z', isAvailable: true, isSelected: false, minimumOrderValueCents: 4000, source: 'picnic' });
    const daytime = slot('day', '2026-12-02T11:00:00Z', '2026-12-02T12:00:00Z');
    const evening = slot('evening', '2026-12-02T17:00:00Z', '2026-12-02T18:00:00Z');
    const settings = configureFoodPlanner(createInitialData(), today).foodPlanner.settings;
    expect(eveningSlots([daytime, evening], settings).map((item) => item.slotId)).toEqual(['evening']);
    expect(eveningSlots([daytime], settings)).toHaveLength(0);
  });
  it('accepts actual allowed search sources only and labels unavailable live research honestly', async () => {
    expect(actualSources({ output: [{ action: { sources: [{ url: 'https://www.bbcgoodfood.com/recipes/real', title: 'Real search result' }, { url: 'javascript:alert(1)' }, { url: 'https://evil.example/recipe' }] } }] })).toEqual([{ url: 'https://www.bbcgoodfood.com/recipes/real', title: 'Real search result' }]);
    const result = await discoverRecipeIdeas({}, configureFoodPlanner(createInitialData(), today), today);
    expect(result.source).toBe('curated');
    expect(result.warnings[0]).toContain('niet geconfigureerd');
    expect(result.recipes.filter((recipe) => recipe.metadata?.source).length).toBeGreaterThanOrEqual(6);
  });
});
