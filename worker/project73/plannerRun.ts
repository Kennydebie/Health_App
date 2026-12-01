import { getIngredient } from '../../src/data/project73/ingredients';
import { mergeAppData } from '../../src/lib/appDataIntegrity';
import { budgetMessage, budgetSummary, budgetCategory } from '../../src/lib/foodPlanner/budget';
import { createCycle, cycleRequirements, plannerState, withPlanner } from '../../src/lib/foodPlanner/cycle';
import { shiftPlan } from '../../src/lib/foodPlanner/cyclePlanner';
import { formatSlot, proposalFromSlot, proposeDelivery } from '../../src/lib/foodPlanner/delivery';
import { recordPurchases, recordUsage } from '../../src/lib/foodPlanner/inventory';
import { learnFromSignal } from '../../src/lib/foodPlanner/preferences';
import { amsterdamDate, decideRun } from '../../src/lib/foodPlanner/schedule';
import { normalizeFoodPlanner } from '../../src/lib/foodPlanner/state';
import { shoppingTotals } from '../../src/lib/project73/grocery';
import { allRecipes } from '../../src/lib/project73/selectors';
import { APP_DATA_VERSION, restoreGoal75, withProject73Fields } from '../../src/lib/project73/upgrade';
import type { FoodPlannerState, ImplicitSignal, PlanningCycle, PlanningRunLog } from '../../src/types/foodPlanner';
import type { AppData } from '../../src/types/models';
import type { MealPlan } from '../../src/types/project73';
import type { CartSnapshot, IngredientRequirement, ShoppingItem, ShoppingPlan } from '../../src/types/shopping';
import { DataConflictError, readUserData, writeUserData, type D1Database, type StoredSnapshot } from '../dataStore';
import type { AssistantEnv } from './assistant';
import { mapWithConcurrency } from './http';
import { PicnicIntegrationError, type PicnicAdapter } from './picnicAdapter';
import { discoverRecipes } from './recipeDiscovery';
import { applyCartPlan, itemForRequirement, markExpiredOnAuthError, picnicMode, resolveAdapter, type Project73Deps, type Project73Env, type ResolvedAdapter } from './routes';
import * as store from './store';

/**
 * Planning pipeline (server side, used by the scheduled cron, the "Plan nu" button and the
 * app-open fallback). One run per user per cycle (database claim + cycle id). It plans meals,
 * matches Picnic products, keeps food + drinks within budget where possible, fills the cart
 * (never orders or pays), proposes an evening delivery slot and writes everything back to the
 * user's synced data with optimistic concurrency.
 */

export interface PlannerEnv extends Project73Env, AssistantEnv {
  DB?: D1Database;
}

export type RunOutcome = PlanningRunLog['outcome'];
export interface RunResult {
  outcome: RunOutcome;
  message: string;
  cycleStart: string | null;
  snapshot?: StoredSnapshot;
}

export function seedFor(userId: string, cycleStart: string) {
  let hash = 2166136261;
  for (const char of `${userId}:${cycleStart}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return Math.abs(hash) % 1_000_000;
}

/** Prepares stored data for the planner without running the client-side v12→v13 upgrade. */
export function plannerData(data: AppData | null): AppData | null {
  if (!data || data.version < 13) return null;
  const filled = withProject73Fields(data);
  // The v15 goal fix must run before the version moves to 15, or the client would skip it.
  const restored = data.version < 15 ? restoreGoal75(filled, amsterdamDate()) : filled;
  return { ...restored, version: Math.max(data.version, APP_DATA_VERSION) };
}

function cartCounts(cart: CartSnapshot) {
  const counts = new Map<string, number>();
  for (const line of cart.lines) counts.set(line.productId, (counts.get(line.productId) ?? 0) + line.count);
  return counts;
}

// ── Shopping list + cart ───────────────────────────────────────────────────

export interface CartStepResult {
  shopping: ShoppingPlan | null;
  cart: CartSnapshot | null;
  status: PlanningCycle['status'];
  cartNote: string;
  cartSyncedAt?: string;
  budget?: PlanningCycle['budget'];
  signals: Array<Omit<ImplicitSignal, 'id' | 'at'>>;
  notes: string[];
}

interface CartStepInput {
  env: PlannerEnv;
  userId: string;
  data: AppData;
  cycle: PlanningCycle;
  requirements: IngredientRequirement[];
  resolved: ResolvedAdapter;
  /** Shopping plan this cycle (re-sync) or the previous cycle (new cycle) used. */
  previous: ShoppingPlan | null;
  /** Same cycle re-sync: products the user took out of the cart stay out. */
  sameCycle: boolean;
  autoCart: boolean;
  now: string;
}

function itemProductIds(item: ShoppingItem) {
  return item.lines.map((line) => line.product.productId);
}

export async function buildAndSyncCart(input: CartStepInput): Promise<CartStepResult> {
  const { env, userId, data, cycle, resolved, previous, now } = input;
  const db = env.DB!;
  const adapter: PicnicAdapter = resolved.adapter;
  const settings = plannerState(data).settings;
  const allergens = data.planningPreferences.allergens;
  const signals: CartStepResult['signals'] = [];
  const notes: string[] = [];
  const match = (requirement: IngredientRequirement, mode: 'balanced' | 'cheapest') => itemForRequirement(env, userId, adapter, requirement, { mode, staplesAtHome: true, allergens });

  let items = await mapWithConcurrency(input.requirements, 3, (requirement) => match(requirement, 'balanced'));
  // Budget: re-pick food and drinks with the cheapest fitting packages when the list is over budget.
  let summary = budgetSummary({ items, source: adapter.source }, getIngredient, settings.foodBudgetCents);
  if (summary.overBudgetCents > 0) {
    const byId = new Map(input.requirements.map((requirement) => [requirement.ingredientId, requirement]));
    items = await mapWithConcurrency(items, 3, async (item) => {
      const requirement = byId.get(item.ingredientId);
      if (!requirement || item.status !== 'matched' || budgetCategory(item.ingredientId, getIngredient) === 'household') return item;
      const cheaper = await match(requirement, 'cheapest');
      return cheaper.status === 'matched' && cheaper.costCents < item.costCents ? cheaper : item;
    });
    const before = summary.foodAndDrinksCents;
    summary = budgetSummary({ items, source: adapter.source }, getIngredient, settings.foodBudgetCents);
    if (summary.foodAndDrinksCents < before) notes.push(`Goedkopere verpakkingen gekozen om dichter bij je budget te blijven (−€${((before - summary.foodAndDrinksCents) / 100).toFixed(2)}).`);
  }

  // Keep the user's own choices from the previous version of this cycle's list.
  if (previous && input.sameCycle) {
    const previousItems = new Map(previous.items.map((item) => [item.ingredientId, item]));
    items = items.map((item) => {
      const earlier = previousItems.get(item.ingredientId);
      return earlier?.manual && earlier.netAmount === item.netAmount ? earlier : item;
    });
  }

  const cartApplied: Record<string, number> = {};
  const cartAllowed = input.autoCart && (!resolved.demo || picnicMode(env) === 'mock');
  if (cartAllowed) {
    const cart = await adapter.getCart();
    const counts = cartCounts(cart);
    for (const [productId, applied] of Object.entries(previous?.cartApplied ?? {})) {
      const current = counts.get(productId) ?? 0;
      // Only units still in the cart can be ours; never more than the user can see.
      if (Math.min(applied, current) > 0) cartApplied[productId] = Math.min(applied, current);
      if (input.sameCycle && current < applied) {
        // The user took (some of) our units out: respect that and do not add them again.
        const item = items.find((entry) => itemProductIds(entry).includes(productId));
        if (item && item.status === 'matched') {
          items = items.map((entry) => entry === item ? { ...entry, status: 'removed', manual: true, note: 'Door jou uit het mandje gehaald; niet opnieuw toegevoegd.' } : entry);
          signals.push({ kind: 'cart_item_removed', itemId: item.ingredientId, productName: item.lines[0]?.product.name, cycleStart: cycle.id });
        }
      }
    }
  }

  const shopping: ShoppingPlan = {
    id: input.sameCycle && previous ? previous.id : `shop_${crypto.randomUUID()}`,
    mealPlanId: cycle.mealPlanId,
    createdAt: input.sameCycle && previous ? previous.createdAt : now,
    updatedAt: now,
    source: adapter.source,
    version: input.sameCycle && previous ? previous.version + 1 : 1,
    mode: 'balanced',
    budgetCents: settings.foodBudgetCents,
    items,
    totals: shoppingTotals(items),
    cartApplied,
    cartSyncedAt: input.sameCycle && previous ? previous.cartSyncedAt : null,
  };
  await store.saveShoppingPlan(db, userId, shopping);

  if (!cartAllowed) {
    const budget = budgetSummary(shopping, getIngredient, settings.foodBudgetCents, null);
    const cartNote = !input.autoCart
      ? 'Automatisch mandje vullen staat uit. Vul het mandje vanuit de boodschappenlijst.'
      : 'Picnic is niet gekoppeld: de lijst gebruikt voorbeeldprijzen en je mandje is niet gevuld. Koppel Picnic in Instellingen.';
    return { shopping, cart: null, status: input.autoCart ? 'needs_attention' : 'planned', cartNote, budget, signals, notes: [...notes, budgetMessage(budget)] };
  }

  const operationId = `sync_${crypto.randomUUID()}`;
  await store.claimSyncOperation(db, { id: operationId, user_id: userId, shopping_plan_id: shopping.id, idempotency_key: `planner:${operationId}`, operations: '[]' });
  const result = await applyCartPlan(db, userId, shopping, adapter, { countExistingItems: true, operationId });
  const budget = budgetSummary(result.plan, getIngredient, settings.foodBudgetCents, result.cart);
  const added = result.applied.filter((entry) => entry.action === 'add').reduce((sum, entry) => sum + entry.count, 0);
  const cartNote = result.status === 'synced'
    ? `Mandje bijgewerkt${added ? ` (${added} stuks toegevoegd)` : ''}. Je eigen producten zijn niet aangeraakt. Bestellen en betalen doe je zelf.`
    : `Mandje deels bijgewerkt${result.failure ? `: ${result.failure}` : ''}. Controleer het mandje.`;
  const unmatched = result.plan.items.filter((item) => item.status === 'no_match' || item.status === 'unavailable' || item.status === 'search_failed');
  if (unmatched.length) notes.push(`Niet gevonden bij Picnic: ${unmatched.map((item) => item.name).join(', ')}.`);
  return {
    shopping: result.plan,
    cart: result.cart,
    status: result.status === 'synced' && !unmatched.length ? 'cart_ready' : 'cart_partial',
    cartNote,
    cartSyncedAt: result.plan.cartSyncedAt ?? now,
    budget,
    signals,
    notes: [...notes, budgetMessage(budget)],
  };
}

// ── Purchases of the previous cycle ────────────────────────────────────────

/**
 * Picnic offers no order-history call in this connector, so a purchase is inferred: the previous
 * cycle's cart was filled by the app and none of those units are in the cart any more (the order
 * was placed and delivered). Those products are then recorded as bought (status "aanwezig").
 */
export function inferPurchases(state: FoodPlannerState, previousCycle: PlanningCycle | undefined, previousShopping: ShoppingPlan | null, cart: CartSnapshot | null, today: string, now: string): FoodPlannerState {
  if (!previousCycle || previousCycle.purchasesRecorded || !previousShopping || !cart || !previousCycle.cartSyncedAt) return state;
  if (today < previousCycle.mealWindowStart) return state;
  const counts = cartCounts(cart);
  const applied = Object.entries(previousShopping.cartApplied).filter(([, count]) => count > 0);
  if (!applied.length || applied.some(([productId]) => (counts.get(productId) ?? 0) > 0)) return state;
  const purchases = previousShopping.items.filter((item) => item.status === 'matched').map((item) => ({ itemId: item.ingredientId, amount: item.purchasedAmount }));
  return {
    ...state,
    inventory: recordPurchases(state.inventory, purchases, getIngredient, now),
    cycles: state.cycles.map((cycle) => cycle.id === previousCycle.id ? { ...cycle, purchasesRecorded: true, status: 'completed', updatedAt: now } : cycle),
  };
}

// ── Writing back ───────────────────────────────────────────────────────────

/** Writes with optimistic concurrency; on a conflict the newest stored data is merged in. */
export async function commitData(db: D1Database, userId: string, base: StoredSnapshot, next: AppData, tag: string): Promise<StoredSnapshot> {
  let revision = base.revision;
  let data = next;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      return await writeUserData(db, userId, data, revision, `${tag}_${attempt}`.slice(0, 100));
    } catch (error) {
      if (!(error instanceof DataConflictError) || !error.snapshot.data) throw error;
      const remote = plannerData(error.snapshot.data) ?? error.snapshot.data;
      const merged = mergeAppData(remote, next).data;
      // Settings changed on a device win over the copy this run started with.
      data = { ...merged, foodPlanner: { ...normalizeFoodPlanner(merged.foodPlanner), settings: normalizeFoodPlanner(remote.foodPlanner).settings } };
      revision = error.snapshot.revision;
    }
  }
  throw new Error('Opslaan mislukte door gelijktijdige wijzigingen.');
}

function addRun(state: FoodPlannerState, run: PlanningRunLog): FoodPlannerState {
  return { ...state, runs: [...state.runs, run].slice(-50) };
}

function updateCycle(state: FoodPlannerState, id: string, update: (cycle: PlanningCycle) => PlanningCycle): FoodPlannerState {
  return { ...state, cycles: state.cycles.map((cycle) => cycle.id === id ? update(cycle) : cycle) };
}

function withSignals(state: FoodPlannerState, signals: CartStepResult['signals'], now: string, data: AppData): FoodPlannerState {
  if (!signals.length) return state;
  const full = signals.map((signal, index) => ({ ...signal, id: `sig_${now.replace(/\D/g, '').slice(0, 14)}_${state.signals.length + index}`, at: now }));
  const recipes = new Map(allRecipes(data).map((recipe) => [recipe.id, recipe]));
  // Learn slowly: one removed product is a small nudge, never a dislike.
  const taste = full.reduce((current, signal) => learnFromSignal(current, signal, recipes, now), state.taste);
  return { ...state, taste, signals: [...state.signals, ...full] };
}

// ── The run ────────────────────────────────────────────────────────────────

export interface RunOptions {
  trigger: PlanningCycle['trigger'];
  now?: Date;
}

export async function runPlanner(env: PlannerEnv, deps: Project73Deps, userId: string, options: RunOptions): Promise<RunResult> {
  if (!env.DB) return { outcome: 'failed', message: 'Opslag niet beschikbaar.', cycleStart: null };
  const db = env.DB;
  const nowDate = options.now ?? new Date();
  const now = nowDate.toISOString();
  const today = amsterdamDate(nowDate);
  const snapshot = await readUserData(db, userId);
  const data = plannerData(snapshot.data);
  if (!data) return { outcome: 'skipped_not_due', message: 'Open de app eenmaal zodat je gegevens zijn bijgewerkt.', cycleStart: null };
  const state = plannerState(data);
  const decision = decideRun(nowDate, state.settings, state.cycles, options.trigger);
  if (!decision.run || !decision.cycleStart) {
    return { outcome: decision.reason === 'already_planned' ? 'skipped_duplicate' : 'skipped_not_due', message: decision.message, cycleStart: decision.cycleStart, snapshot };
  }
  const cycleStart = decision.cycleStart;
  const runId = `run_${crypto.randomUUID()}`;
  const existing = await store.claimPlanningRun(db, { id: runId, user_id: userId, cycle_start: cycleStart, run_key: `cycle:${cycleStart}`, trigger: options.trigger });
  if (existing) return { outcome: 'skipped_duplicate', message: existing.status === 'running' ? 'Deze cyclus wordt al gepland.' : 'Deze cyclus is al gepland.', cycleStart, snapshot };

  try {
    const resolved = await resolveAdapter(env, deps, userId, true);
    if (resolved instanceof Response) throw new Error('Picnic niet beschikbaar.');
    const adapter = resolved.adapter;
    const notes: string[] = [];

    // Delivery: propose the first evening slot; the user approves it later.
    let delivery: PlanningCycle['delivery'] = null;
    let deliveryNote: string | undefined;
    try {
      const slots = await adapter.getDeliverySlots();
      const choice = proposeDelivery(slots, nowDate, { eveningStartHour: state.settings.eveningStartHour, cycleStart, cycleLengthDays: state.settings.cycleLengthDays, source: adapter.source });
      delivery = choice.proposal;
      deliveryNote = choice.proposal ? `Voorstel: ${formatSlot(choice.proposal)}. ${choice.message} Keur het goed in de app.` : choice.message;
      if (!choice.proposal && choice.alternatives.length) {
        delivery = null;
        deliveryNote = `${choice.message} Alternatieven: ${choice.alternatives.slice(0, 3).map((slot) => formatSlot(slot)).join('; ')}.`;
      }
    } catch (error) {
      await markExpiredOnAuthError(env, userId, error);
      deliveryNote = 'Bezorgmomenten konden niet worden opgehaald.';
    }

    // Purchases of the previous cycle (inferred from an emptied cart).
    const previousCycle = [...state.cycles].filter((cycle) => cycle.startDate < cycleStart).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    const previousShopping = previousCycle?.shoppingPlanId ? await store.getShoppingPlan(db, userId, previousCycle.shoppingPlanId) : null;
    let baseState = state;
    if (!resolved.demo || picnicMode(env) === 'mock') {
      const cart = await adapter.getCart().catch(() => null);
      baseState = inferPurchases(state, previousCycle, previousShopping, cart, today, now);
    }

    // Recipe discovery (optional, max 2, with real sources only).
    let discovered: Awaited<ReturnType<typeof discoverRecipes>> | null = null;
    if (state.settings.onlineRecipeSearch) {
      const recipes = allRecipes(data);
      discovered = await discoverRecipes(env, {
        favorites: state.taste.favoriteIngredients.map((id) => getIngredient(id)?.name ?? id),
        dislikedStyles: state.taste.dislikedStyles,
        avoidIngredientIds: data.planningPreferences.dislikedIngredientIds,
        recentNames: state.history.slice(-30).map((entry) => entry.name),
        existing: recipes,
      }, now);
    }

    const created = createCycle(withPlanner(data, baseState), {
      now: nowDate,
      cycleStart,
      trigger: options.trigger,
      seed: seedFor(userId, cycleStart),
      usableFrom: delivery?.usableFrom ?? null,
      discovered: discovered?.recipes,
      discovery: discovered?.discovery,
    });
    let next = created.data;
    let nextState = plannerState(next);
    // Staples and spices used from stock slowly count down in the estimate.
    const usage = created.requirements.filter((requirement) => requirement.staple).map((requirement) => ({ itemId: requirement.ingredientId, amount: requirement.amount }));
    nextState = { ...nextState, inventory: recordUsage(nextState.inventory, usage, now) };

    let cartStep: CartStepResult | null = null;
    try {
      cartStep = await buildAndSyncCart({ env, userId, data: withPlanner(next, nextState), cycle: created.cycle, requirements: created.requirements, resolved, previous: previousShopping, sameCycle: false, autoCart: state.settings.autoCart, now });
    } catch (error) {
      await markExpiredOnAuthError(env, userId, error);
      const message = error instanceof PicnicIntegrationError && error.kind === 'auth' ? 'Picnic-login verlopen: log opnieuw in via Instellingen.' : 'Mandje vullen mislukte; het menu is wel gepland.';
      cartStep = { shopping: null, cart: null, status: 'needs_attention', cartNote: message, signals: [], notes: [] };
    }
    notes.push(...cartStep.notes);
    nextState = withSignals(nextState, cartStep.signals, now, next);
    nextState = updateCycle(nextState, cycleStart, (cycle) => ({
      ...cycle,
      status: cartStep!.status,
      shoppingPlanId: cartStep!.shopping?.id,
      budget: cartStep!.budget,
      cartSyncedAt: cartStep!.cartSyncedAt,
      cartNote: cartStep!.cartNote,
      delivery,
      deliveryNote,
      notes: [...cycle.notes, ...notes],
      updatedAt: now,
    }));
    const message = `Cyclus ${cycleStart} gepland. ${cartStep.cartNote}`;
    nextState = addRun(nextState, { at: now, cycleStart, trigger: options.trigger, outcome: 'created', message });
    next = withPlanner(next, nextState);
    const saved = await commitData(db, userId, snapshot, next, `planner_${runId}`);
    await store.finishPlanningRun(db, runId, 'completed', message);
    return { outcome: 'created', message, cycleStart, snapshot: saved };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Onbekende fout';
    await store.finishPlanningRun(db, runId, 'failed', message);
    return { outcome: 'failed', message: `Plannen mislukte: ${message}`, cycleStart };
  }
}

// ── Re-sync after changes (replaced meal, answered question) ───────────────

export async function updateCycleCart(env: PlannerEnv, deps: Project73Deps, userId: string, cycleId: string, now = new Date()): Promise<RunResult> {
  if (!env.DB) return { outcome: 'failed', message: 'Opslag niet beschikbaar.', cycleStart: cycleId };
  const db = env.DB;
  const snapshot = await readUserData(db, userId);
  const data = plannerData(snapshot.data);
  if (!data) return { outcome: 'failed', message: 'Geen gegevens gevonden.', cycleStart: cycleId };
  const state = plannerState(data);
  const cycle = state.cycles.find((item) => item.id === cycleId);
  const plan = cycle ? data.mealPlans.find((item) => item.id === cycle.mealPlanId) : null;
  if (!cycle || !plan) return { outcome: 'failed', message: 'Cyclus niet gevonden.', cycleStart: cycleId };
  if (cycle.status === 'ordered' || cycle.status === 'completed') return { outcome: 'skipped_not_due', message: 'Deze cyclus is al besteld.', cycleStart: cycleId, snapshot };
  const resolved = await resolveAdapter(env, deps, userId, true);
  if (resolved instanceof Response) return { outcome: 'failed', message: 'Picnic niet beschikbaar.', cycleStart: cycleId };
  const isoNow = now.toISOString();
  const today = amsterdamDate(now);
  const previous = cycle.shoppingPlanId ? await store.getShoppingPlan(db, userId, cycle.shoppingPlanId) : null;
  const { requirements } = cycleRequirements(data, state, plan, cycle, today);
  try {
    const step = await buildAndSyncCart({ env, userId, data, cycle, requirements, resolved, previous, sameCycle: true, autoCart: true, now: isoNow });
    let nextState = withSignals(state, step.signals, isoNow, data);
    nextState = updateCycle(nextState, cycleId, (item) => ({ ...item, status: step.status, shoppingPlanId: step.shopping?.id ?? item.shoppingPlanId, budget: step.budget, cartSyncedAt: step.cartSyncedAt ?? item.cartSyncedAt, cartNote: step.cartNote, updatedAt: isoNow }));
    const saved = await commitData(db, userId, snapshot, withPlanner(data, nextState), `cart_${cycleId}_${isoNow}`);
    return { outcome: 'created', message: step.cartNote, cycleStart: cycleId, snapshot: saved };
  } catch (error) {
    await markExpiredOnAuthError(env, userId, error);
    return { outcome: 'failed', message: error instanceof PicnicIntegrationError ? error.message : 'Mandje bijwerken mislukte.', cycleStart: cycleId };
  }
}

// ── Delivery approval ──────────────────────────────────────────────────────

/**
 * Selects the slot the user approved at Picnic (never a slot they did not approve) and moves the
 * meal plan when the groceries arrive later than planned.
 */
export async function approveDelivery(env: PlannerEnv, deps: Project73Deps, userId: string, cycleId: string, slotId: string, now = new Date()): Promise<RunResult & { code?: string }> {
  if (!env.DB) return { outcome: 'failed', message: 'Opslag niet beschikbaar.', cycleStart: cycleId };
  const db = env.DB;
  const snapshot = await readUserData(db, userId);
  const data = plannerData(snapshot.data);
  if (!data) return { outcome: 'failed', message: 'Geen gegevens gevonden.', cycleStart: cycleId };
  const state = plannerState(data);
  const cycle = state.cycles.find((item) => item.id === cycleId);
  if (!cycle) return { outcome: 'failed', message: 'Cyclus niet gevonden.', cycleStart: cycleId };
  const resolved = await resolveAdapter(env, deps, userId, picnicMode(env) === 'mock');
  if (resolved instanceof Response) return { outcome: 'failed', code: 'picnic_not_connected', message: 'Koppel eerst je Picnic-account.', cycleStart: cycleId };
  const slots = await resolved.adapter.getDeliverySlots();
  const slot = slots.find((item) => item.slotId === slotId && item.isAvailable);
  if (!slot) return { outcome: 'failed', code: 'slot_unavailable', message: 'Dit tijdvak is niet meer beschikbaar.', cycleStart: cycleId };
  await resolved.adapter.setDeliverySlot(slotId);
  const isoNow = now.toISOString();
  const proposal = proposalFromSlot(slot, state.settings.eveningStartHour, resolved.adapter.source, true, isoNow);
  let mealPlans: MealPlan[] = data.mealPlans;
  const notes: string[] = [];
  const plan = data.mealPlans.find((item) => item.id === cycle.mealPlanId);
  let mealWindowStart = cycle.mealWindowStart;
  if (plan && proposal.usableFrom > plan.startDate) {
    const shifted = shiftPlan(plan, proposal.usableFrom);
    if (shifted !== plan) {
      mealPlans = data.mealPlans.map((item) => item.id === plan.id ? shifted : item);
      mealWindowStart = proposal.usableFrom;
      notes.push(`Menu verschoven naar ${proposal.usableFrom} zodat het past bij de bezorging.`);
    }
  }
  const nextState = updateCycle(state, cycleId, (item) => ({ ...item, delivery: { ...proposal, alternatives: item.delivery?.alternatives ?? [] }, deliveryNote: `Bezorging goedgekeurd: ${formatSlot(proposal)}.${proposal.isEvening ? '' : ' (overdag, door jou gekozen)'}`, mealWindowStart, notes: [...item.notes, ...notes], updatedAt: isoNow }));
  const saved = await commitData(db, userId, snapshot, withPlanner({ ...data, mealPlans }, nextState), `slot_${cycleId}_${isoNow}`);
  return { outcome: 'created', message: `Bezorging goedgekeurd: ${formatSlot(proposal)}.`, cycleStart: cycleId, snapshot: saved };
}

// ── Scheduled run for all users ────────────────────────────────────────────

export async function runScheduled(env: PlannerEnv, deps: Project73Deps = {}, now = new Date()) {
  if (!env.DB) return [];
  const users = await store.listUserIds(env.DB, 50);
  const results: Array<{ userId: string; outcome: RunOutcome; message: string }> = [];
  for (const userId of users) {
    try {
      const result = await runPlanner(env, deps, userId, { trigger: 'scheduled', now });
      results.push({ userId, outcome: result.outcome, message: result.message });
    } catch (error) {
      results.push({ userId, outcome: 'failed', message: error instanceof Error ? error.message : 'unknown' });
    }
  }
  return results;
}
