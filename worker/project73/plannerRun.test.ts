import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialData } from '../../src/data/initialData';
import { migrateAppData } from '../../src/lib/appDataMigration';
import { plannerState } from '../../src/lib/foodPlanner/cycle';
import type { AppData } from '../../src/types/models';
import type { DeliverySlotView } from '../../src/types/shopping';
import { readUserData, writeUserData } from '../dataStore';
import { resetRateLimits } from './http';
import type { PicnicAdapter } from './picnicAdapter';
import { createMockAdapter, deliverMockCart, resetMockState, seedMockCart } from './picnicMock';
import { approveDelivery, readResearchStatus, runPlanner, runScheduled, updateCycleCart, type PlannerEnv } from './plannerRun';
import { resetSchemaCache } from './store';
import { createSqliteD1 } from './testing/sqliteD1';

const USER = 'planner-user';

function cartFixture(data: AppData) {
  // Exercise the happy path with a basket the illustrative demo catalogue can supply.
  return { ...data, foodPlanner: { ...data.foodPlanner, settings: { ...data.foodPlanner.settings, foodBudgetCents: 12000 } } };
}
function freshData(): AppData {
  return migrateAppData(createInitialData() as never);
}

async function setup(mutate: (data: AppData) => AppData = (data) => data) {
  const db = createSqliteD1();
  await writeUserData(db, USER, mutate(freshData()), 0, 'seed');
  const env: PlannerEnv = { DB: db, PICNIC_MODE: 'mock' };
  return { db, env };
}

async function stored(env: PlannerEnv) {
  return (await readUserData(env.DB!, USER)).data!;
}

async function cartOf(userId = USER) {
  return createMockAdapter(userId).getCart();
}

function at(iso: string) {
  vi.setSystemTime(new Date(iso));
  return new Date(iso);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  resetMockState();
  resetRateLimits();
  resetSchemaCache();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('planning run (server pipeline)', () => {
  it('records multi-step research and compares priced menus without touching an over-budget cart', async () => {
    const { env } = await setup((data) => ({ ...data, foodPlanner: { ...data.foodPlanner, settings: { ...data.foodPlanner.settings, foodBudgetCents: 500 } } }));
    env.OPENAI_API_KEY = 'test-key';
    seedMockCart(USER, 'demo_005', 1);
    const before = await cartOf();
    const source = 'https://example.test/recipes/apple-oats';
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      const request = JSON.parse(String(init?.body));
      const isSearch = Boolean(request.tools);
      expect(request.store).toBe(false);
      if (isSearch) expect(request.max_tool_calls).toBeGreaterThan(0);
      return Response.json({ id: 'response_' + fetcher.mock.calls.length, status: 'completed',
        usage: { input_tokens: 1100, output_tokens: 220, input_tokens_details: { cached_tokens: 100 }, output_tokens_details: { reasoning_tokens: 30 } },
        output: [...(isSearch ? [{ type: 'web_search_call', action: { sources: [{ url: source, title: 'Receptbron' }] } }] : []), { type: 'message', content: [{ type: 'output_text', text: isSearch ? 'Havermout met banaan.' : JSON.stringify({ recipes: [{
          name: 'Gebakken bananenpap', slot: 'breakfast', batchFriendly: false, sourceUrl: source, sourceName: 'Receptbron', totalMinutes: 20, prepMinutes: 5, method: 'oven', cuisine: 'scandinavisch', flavors: ['mild'], mainProtein: 'halfvolle_melk', carbBase: 'havermout', ingredients: [{ ingredientId: 'halfvolle_melk', gramsPerServing: 200 }, { ingredientId: 'havermout', gramsPerServing: 55 }, { ingredientId: 'banaan', gramsPerServing: 120 }], steps: ['Meng de ingrediënten.', 'Bak tot de pap stevig is.'],
        }] }) }] }] });
    });
    const early = at('2026-12-01T06:00:00Z');
    expect((await runPlanner(env, {}, USER, { trigger: 'scheduled', now: early, fetcher })).outcome).toBe('skipped_not_due');
    expect(fetcher).not.toHaveBeenCalled();
    const due = at('2026-12-01T07:00:00Z');
    const result = await runPlanner(env, {}, USER, { trigger: 'scheduled', now: due, fetcher });
    expect(result.outcome).toBe('created');
    const status = await readResearchStatus(env, USER, due);
    const [round] = status.rounds;
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(round.sources.map((item) => item.url)).toEqual([source]);
    expect(round.recipesAccepted).toBe(1);
    expect(round.archivedRecipes).toBe(1);
    expect(status.culinary.recipes).toEqual([expect.objectContaining({ name: 'Gebakken bananenpap', sourceAccess: 'search_result' })]);
    expect(round.calls.reduce((sum, call) => sum + call.webSearchCalls, 0)).toBe(2);
    expect(round.actualCostMicrousd).toBeGreaterThan(0);
    expect(round.candidates.filter((candidate) => candidate.priceSource === 'demo').length).toBeGreaterThanOrEqual(2);
    expect(round.status).toBe('blocked');
    expect(round.selectedCandidateId).toBeTruthy();
    expect(await cartOf()).toEqual(before);
    expect((await runPlanner(env, {}, USER, { trigger: 'scheduled', now: due, fetcher })).outcome).toBe('skipped_duplicate');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('plans the first cycle on 1 December, fills the cart without touching own items and never orders', async () => {
    const { env } = await setup(cartFixture);
    // A product the user added themselves (demo_000 = kipfilet 300 g) must survive untouched.
    seedMockCart(USER, 'demo_005', 1);
    const now = at('2026-12-01T06:00:00Z');
    const result = await runPlanner(env, {}, USER, { trigger: 'scheduled', now });
    expect(result.outcome).toBe('created');
    expect(result.cycleStart).toBe('2026-12-01');
    const data = await stored(env);
    const state = plannerState(data);
    const cycle = state.cycles.find((item) => item.id === '2026-12-01')!;
    expect(cycle).toBeTruthy();
    expect(cycle.shoppingPlanId).toBeTruthy();
    expect(['cart_ready', 'cart_partial']).toContain(cycle.status);
    // Evening slot proposed, not approved, and nothing selected at Picnic yet.
    expect(cycle.delivery?.isEvening).toBe(true);
    expect(cycle.delivery?.approved).toBe(false);
    const cart = await cartOf();
    expect(cart.selectedSlotId).toBeNull();
    expect(cart.lines.length).toBeGreaterThan(5);
    // The user's own product is still there with the same count.
    expect(cart.lines.find((line) => line.productId === 'demo_005')?.count).toBe(1);
    // Budget split: household is separate from food + drinks.
    expect(cycle.budget?.foodAndDrinksCents).toBe((cycle.budget?.foodCents ?? 0) + (cycle.budget?.drinksCents ?? 0));
    expect(cycle.budget?.budgetCents).toBe(12000);
    // The meal plan starts after the delivery.
    const plan = data.mealPlans.find((item) => item.id === cycle.mealPlanId)!;
    expect(plan.startDate >= cycle.delivery!.usableFrom).toBe(true);
    expect(state.runs.at(-1)?.outcome).toBe('created');
  });

  it('does not plan or fill the cart twice for the same cycle', async () => {
    const { env } = await setup(cartFixture);
    const now = at('2026-12-01T06:00:00Z');
    await runPlanner(env, {}, USER, { trigger: 'scheduled', now });
    const first = await cartOf();
    at('2026-12-01T07:00:00Z');
    const again = await runPlanner(env, {}, USER, { trigger: 'scheduled', now: new Date('2026-12-01T07:00:00Z') });
    const manual = await runPlanner(env, {}, USER, { trigger: 'manual', now: new Date('2026-12-01T07:00:00Z') });
    expect(again.outcome).toBe('skipped_duplicate');
    expect(manual.outcome).toBe('skipped_duplicate');
    const second = await cartOf();
    expect(second.totalCount).toBe(first.totalCount);
    expect(plannerState(await stored(env)).cycles).toHaveLength(1);
  });

  it('runs every three days and never back-fills a missed cycle', async () => {
    const { env } = await setup();
    await runPlanner(env, {}, USER, { trigger: 'scheduled', now: at('2026-12-01T06:00:00Z') });
    // Day 2 of the first cycle: nothing to do.
    expect((await runPlanner(env, {}, USER, { trigger: 'scheduled', now: at('2026-12-03T06:00:00Z') })).outcome).toBe('skipped_duplicate');
    // Next cycle starts 4 December.
    const next = await runPlanner(env, {}, USER, { trigger: 'scheduled', now: at('2026-12-04T06:00:00Z') });
    expect(next.outcome).toBe('created');
    expect(next.cycleStart).toBe('2026-12-04');
    // The cycle of 7 December is missed (app/cron down until the 9th): no automatic back-fill.
    const late = await runPlanner(env, {}, USER, { trigger: 'scheduled', now: at('2026-12-09T08:00:00Z') });
    expect(late.outcome).toBe('skipped_not_due');
    expect(plannerState(await stored(env)).cycles.map((cycle) => cycle.id)).toEqual(['2026-12-01', '2026-12-04']);
  });

  it('books completed Picnic orders from the order history into the stock, once', async () => {
    const { env } = await setup(cartFixture);
    seedMockCart(USER, 'demo_005', 1);
    await runPlanner(env, {}, USER, { trigger: 'scheduled', now: at('2026-12-01T06:00:00Z') });
    const firstPlan = plannerState(await stored(env)).cycles[0];
    // Kenny orders in the Picnic app; the delivery arrives on the evening of 2 December.
    deliverMockCart(USER, '2026-12-02T18:30:00Z');
    const next = await runPlanner(env, {}, USER, { trigger: 'scheduled', now: at('2026-12-04T06:00:00Z') });
    expect(next.outcome).toBe('created');
    const state = plannerState(await stored(env));
    expect(state.importedPurchaseIds).toEqual(['demo_order_1']);
    expect(state.cycles.find((cycle) => cycle.id === firstPlan.id)?.purchasesRecorded).toBe(true);
    const bought = state.inventory.filter((item) => item.lastEvidence === 'purchase' && item.purchasedAt === '2026-12-02T18:30:00Z');
    expect(bought.length).toBeGreaterThan(5);
    expect(state.cycles.at(-1)?.notes.join(' ')).toContain('Picnic-bestelling(en) gecontroleerd');
    // The same order is never booked twice.
    await runPlanner(env, {}, USER, { trigger: 'scheduled', now: at('2026-12-07T06:00:00Z') });
    expect(plannerState(await stored(env)).importedPurchaseIds).toEqual(['demo_order_1']);
  });

  it('respects products the user removed from the cart on a re-sync', async () => {
    const { env } = await setup(cartFixture);
    await runPlanner(env, {}, USER, { trigger: 'scheduled', now: at('2026-12-01T06:00:00Z') });
    const before = await cartOf();
    const removed = before.lines[0];
    await createMockAdapter(USER).removeFromCart(removed.productId, removed.count);
    const result = await updateCycleCart(env, {}, USER, '2026-12-01', at('2026-12-01T09:00:00Z'));
    expect(result.outcome).toBe('created');
    const after = await cartOf();
    expect(after.lines.find((line) => line.productId === removed.productId)).toBeUndefined();
    const state = plannerState(await stored(env));
    expect(state.signals.some((signal) => signal.kind === 'cart_item_removed')).toBe(true);
  });

  it('selects only the slot the user approved and moves the meals when delivery is later', async () => {
    const { env } = await setup();
    await runPlanner(env, {}, USER, { trigger: 'scheduled', now: at('2026-12-01T06:00:00Z') });
    const slots: DeliverySlotView[] = await createMockAdapter(USER).getDeliverySlots();
    const late = slots.filter((slot) => slot.isAvailable).at(-1)!;
    const result = await approveDelivery(env, {}, USER, '2026-12-01', late.slotId, at('2026-12-01T09:00:00Z'));
    expect(result.outcome).toBe('created');
    expect((await cartOf()).selectedSlotId).toBe(late.slotId);
    const data = await stored(env);
    const cycle = plannerState(data).cycles[0];
    expect(cycle.delivery?.approved).toBe(true);
    const plan = data.mealPlans.find((item) => item.id === cycle.mealPlanId)!;
    expect(plan.startDate >= cycle.delivery!.usableFrom).toBe(true);
    expect(cycle.mealWindowStart).toBe(plan.startDate);
  });

  it('never calls checkout or payment with a connected Picnic account', async () => {
    const { env } = await setup();
    const calls = { checkout: 0, payment: 0, confirm: 0, setSlot: 0 };
    const mock = createMockAdapter('live-double');
    const live: PicnicAdapter = {
      ...mock,
      source: 'demo',
      async startCheckout() { calls.checkout += 1; throw new Error('must not be called'); },
      async initiatePayment() { calls.payment += 1; throw new Error('must not be called'); },
      async confirmOrder() { calls.confirm += 1; throw new Error('must not be called'); },
      async setDeliverySlot(id) { calls.setSlot += 1; return mock.setDeliverySlot(id); },
    };
    const result = await runPlanner(env, { mockAdapter: () => live }, USER, { trigger: 'scheduled', now: at('2026-12-01T06:00:00Z') });
    expect(result.outcome).toBe('created');
    expect(calls).toEqual({ checkout: 0, payment: 0, confirm: 0, setSlot: 0 });
  });

  it('plans meals but leaves the cart alone when Picnic is not connected in live mode', async () => {
    const { env } = await setup();
    const liveEnv: PlannerEnv = { ...env, PICNIC_MODE: 'live' };
    const result = await runPlanner(liveEnv, {}, USER, { trigger: 'scheduled', now: at('2026-12-01T06:00:00Z') });
    expect(result.outcome).toBe('created');
    const cycle = plannerState(await stored(env)).cycles[0];
    expect(cycle.status).toBe('needs_attention');
    expect(cycle.cartNote).toMatch(/niet gekoppeld/);
    expect((await cartOf()).lines).toHaveLength(0);
  });

  it('runs the scheduled job for every stored user', async () => {
    const { env } = await setup();
    await writeUserData(env.DB!, 'second-user', freshData(), 0, 'seed2');
    const results = await runScheduled(env, {}, at('2026-12-01T05:30:00Z'));
    expect(results.map((item) => item.outcome).sort()).toEqual(['created', 'created']);
    const repeat = await runScheduled(env, {}, at('2026-12-01T06:30:00Z'));
    expect(repeat.every((item) => item.outcome === 'skipped_duplicate')).toBe(true);
  });

  it('does nothing before the first cycle date', async () => {
    const { env } = await setup();
    const result = await runPlanner(env, {}, USER, { trigger: 'scheduled', now: at('2026-11-29T06:00:00Z') });
    expect(result.outcome).toBe('skipped_not_due');
  });
});
