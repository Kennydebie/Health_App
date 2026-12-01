import { allIngredients, getIngredient } from '../../src/data/project73/ingredients';
import { mergeAppData } from '../../src/lib/appDataIntegrity';
import { budgetMessage, budgetSummary, budgetCategory } from '../../src/lib/foodPlanner/budget';
import { createCycle, cycleRequirements, prepareCycleInput, plannerState, withPlanner } from '../../src/lib/foodPlanner/cycle';
import { generateCycleCandidates, scoreCyclePlan, shiftPlan } from '../../src/lib/foodPlanner/cyclePlanner';
import { analyzeRepertoire30Days } from '../../src/lib/foodPlanner/culinaryMemory';
import { validatePlanNutrition } from '../../src/lib/foodPlanner/nutritionValidation';
import { formatSlot, proposalFromSlot, proposeDelivery } from '../../src/lib/foodPlanner/delivery';
import { upsertInventory } from '../../src/lib/foodPlanner/inventory';
import { learnFromSignal } from '../../src/lib/foodPlanner/preferences';
import { amsterdamDate, cycleStartFor, daysBetween, decideRun, zonedParts } from '../../src/lib/foodPlanner/schedule';
import { nextResearchDate, researchDueSlot } from '../../src/lib/foodPlanner/researchSettings';
import { normalizeFoodPlanner } from '../../src/lib/foodPlanner/state';
import { isAcceptableProduct, shoppingTotals } from '../../src/lib/project73/grocery';
import { packageCoverage, parsePackageSize } from '../../src/lib/project73/units';
import { allRecipes, nutritionOverrides } from '../../src/lib/project73/selectors';
import { eligibleRecipes } from '../../src/lib/project73/mealPlanner';
import { addDays } from '../../src/lib/project73/weightTrend';
import { APP_DATA_VERSION, restoreGoal75, withProject73Fields } from '../../src/lib/project73/upgrade';
import type { FoodPlannerState, ImplicitSignal, PlanningCycle, PlanningRunLog } from '../../src/types/foodPlanner';
import type { AppData } from '../../src/types/models';
import type { MealPlan, Recipe } from '../../src/types/project73';
import type { ResearchCandidateScore, ResearchRoundSummary } from '../../src/types/research';
import type { CulinaryPremium, CulinaryStatus } from '../../src/types/culinary';
import type { CartSnapshot, CompletedPurchase, IngredientRequirement, ShoppingItem, ShoppingPlan } from '../../src/types/shopping';
import { DataConflictError, readUserData, writeUserData, type D1Database, type StoredSnapshot } from '../dataStore';
import type { AssistantEnv } from './assistant';
import { mapWithConcurrency } from './http';
import { PicnicIntegrationError, type PicnicAdapter } from './picnicAdapter';
import { researchRecipes } from './researchAgent';
import { ResearchClient } from './researchClient';
import { exploreCulinaryProducts, getCulinaryProductSummary, readCulinaryUnitPrices } from './culinaryProducts';
import { estimateRecipeCosts, getCulinaryRecipePage, importExistingCulinaryRecipes, readCulinaryPlanningLibrary, recordCatalogRecipeCosts, recordCulinaryCosts, recordCulinaryMeals, rememberCulinaryRecipes } from './culinaryRecipes';
import { considerCulinaryPremium, shoppingCulinaryPremium } from './culinaryBudget';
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
  FOOD_RESEARCH_PROJECT_MONTHLY_LIMIT_USD?: string;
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
  quotedItems?: ShoppingItem[];
  nutritionPassed?: boolean;
  shoppingId?: string;
  culinaryPremium?: ShoppingPlan['culinaryPremium'];
}

function itemProductIds(item: ShoppingItem) {
  return item.lines.map((line) => line.product.productId);
}

function missingItems(items: ShoppingItem[]) {
  return items.filter((item) => item.netAmount > 0 && !['covered_by_pantry', 'staple_at_home', 'removed'].includes(item.status) && (item.status !== 'matched' || item.purchasedAmount + 0.001 < item.netAmount || item.lines.some((line) => line.product.isUnavailable || line.product.priceCents <= 0)));
}

function quoteRequirements(env: PlannerEnv, userId: string, data: AppData, adapter: PicnicAdapter, deadline = Infinity) {
  const cache = new Map<string, Promise<ShoppingItem>>();
  return async (requirements: IngredientRequirement[], mode: 'balanced' | 'cheapest') => mapWithConcurrency(requirements, 3, async (requirement) => {
    if (Date.now() >= deadline) throw new Error('pricing_time_limit');
    const key = JSON.stringify([mode, requirement.ingredientId, requirement.amount, requirement.netAmount, requirement.pantryAmount, requirement.staple]);
    let response = cache.get(key);
    if (!response) {
      response = itemForRequirement(env, userId, adapter, requirement, { mode, staplesAtHome: true, allergens: data.planningPreferences.allergens, searchMaxAgeMs: 30 * 60_000 });
      cache.set(key, response);
    }
    return { ...await response, meals: requirement.meals };
  });
}

export async function buildAndSyncCart(input: CartStepInput): Promise<CartStepResult> {
  const { env, userId, data, cycle, resolved, previous, now } = input;
  const db = env.DB!;
  const adapter: PicnicAdapter = resolved.adapter;
  const settings = plannerState(data).settings;
  const allergens = data.planningPreferences.allergens;
  const signals: CartStepResult['signals'] = [];
  const notes: string[] = [];
  const match = (requirement: IngredientRequirement, mode: 'balanced' | 'cheapest') => itemForRequirement(env, userId, adapter, requirement, { mode, staplesAtHome: true, allergens, searchMaxAgeMs: 30 * 60_000 });

  const euros = (cents: number) => `€${(cents / 100).toFixed(2).replace('.', ',')}`;
  // Prices a list: balanced packages first; over budget, food and drinks are re-picked cheapest.
  const priceList = async (requirements: IngredientRequirement[]) => {
    let priced = await mapWithConcurrency(requirements, 3, (requirement) => match(requirement, 'balanced'));
    let summary = budgetSummary({ items: priced, source: adapter.source }, getIngredient, settings.foodBudgetCents);
    let saved = 0;
    if (summary.overBudgetCents > 0) {
      const byId = new Map(requirements.map((requirement) => [requirement.ingredientId, requirement]));
      priced = await mapWithConcurrency(priced, 3, async (item) => {
        const requirement = byId.get(item.ingredientId);
        if (!requirement || item.status !== 'matched' || budgetCategory(item.ingredientId, getIngredient) === 'household') return item;
        const cheaper = await match(requirement, 'cheapest');
        return cheaper.status === 'matched' && cheaper.costCents < item.costCents ? cheaper : item;
      });
      const before = summary.foodAndDrinksCents;
      summary = budgetSummary({ items: priced, source: adapter.source }, getIngredient, settings.foodBudgetCents);
      saved = before - summary.foodAndDrinksCents;
    }
    return { items: priced, summary, saved };
  };

  const priced = input.quotedItems ? { items: input.quotedItems, saved: 0 } : await priceList(input.requirements);
  if (priced.saved > 0) notes.push(`Goedkopere verpakkingen gekozen om dichter bij je budget te blijven (−${euros(priced.saved)}).`);
  let items = priced.items;

  // Keep the user's own choices from the previous version of this cycle's list.
  if (previous && input.sameCycle) {
    const previousItems = new Map(previous.items.map((item) => [item.ingredientId, item]));
    items = items.map((item) => {
      const earlier = previousItems.get(item.ingredientId);
      return earlier?.manual && earlier.netAmount === item.netAmount ? earlier : item;
    });
  }

  const cartApplied: Record<string, number> = {};
  const priceCheck = budgetSummary({ items, source: adapter.source }, getIngredient, settings.foodBudgetCents);
  const missing = missingItems(items);
  const spendLimit = input.culinaryPremium?.maxFoodDrinkCents ?? settings.foodBudgetCents;
  const blocked = input.nutritionPassed === false ? 'De voedingscontrole vraagt aandacht.' : priceCheck.foodAndDrinksCents > spendLimit ? 'Eten en drinken komen boven je budget uit.' : missing.length ? `Niet alle producten zijn passend en beschikbaar: ${missing.map((item) => item.name).join(', ')}.` : null;
  const cartAllowed = input.autoCart && !blocked && (!resolved.demo || picnicMode(env) === 'mock');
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
    id: input.shoppingId ?? (input.sameCycle && previous ? previous.id : `shop_${crypto.randomUUID()}`),
    mealPlanId: cycle.mealPlanId,
    createdAt: input.sameCycle && previous ? previous.createdAt : now,
    updatedAt: now,
    source: adapter.source,
    version: input.sameCycle && previous ? previous.version + 1 : 1,
    mode: 'balanced',
    budgetCents: settings.foodBudgetCents,
    culinaryPremium: input.culinaryPremium,
    items,
    totals: shoppingTotals(items),
    cartApplied,
    cartSyncedAt: input.sameCycle && previous ? previous.cartSyncedAt : null,
  };
  await store.saveShoppingPlan(db, userId, shopping);

  if (!cartAllowed) {
    const budget = budgetSummary(shopping, getIngredient, settings.foodBudgetCents, null);
    const cartNote = blocked ? `${blocked} Het mandje is niet gewijzigd.` : !input.autoCart
      ? 'Automatisch mandje vullen staat uit. Vul het mandje vanuit de boodschappenlijst.'
      : 'Picnic is niet gekoppeld: de lijst gebruikt voorbeeldprijzen en je mandje is niet gevuld. Koppel Picnic in Instellingen.';
    return { shopping, cart: null, status: input.autoCart ? 'needs_attention' : 'planned', cartNote, budget, signals, notes: [...notes, budgetMessage(budget)] };
  }

  const operationId = `sync_${crypto.randomUUID()}`;
  await store.claimSyncOperation(db, { id: operationId, user_id: userId, shopping_plan_id: shopping.id, idempotency_key: `planner:${operationId}`, operations: '[]' });
  const result = await applyCartPlan(db, userId, shopping, adapter, { countExistingItems: true, operationId }).catch(async (error: unknown) => {
    if (!(error instanceof PicnicIntegrationError) || error.details?.resolveKey !== 'culinary_fresh_quote_blocked') throw error;
    return { blocked: true as const, message: error.message, plan: await store.getShoppingPlan(db, userId, shopping.id) ?? shopping };
  });
  if ('blocked' in result) {
    const budget = budgetSummary(result.plan, getIngredient, settings.foodBudgetCents);
    return { shopping: result.plan, cart: null, status: 'needs_attention', cartNote: result.message, budget, signals, notes: [...notes, budgetMessage(budget)] };
  }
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

/** Only recent deliveries are booked into the stock; older ones say little about what is left. */
const PURCHASE_IMPORT_DAYS = 21;

/**
 * Books completed Picnic orders (from the delivery history) into the inventory. Each order is
 * imported once. A product is linked to an ingredient through the app's own shopping plans
 * (exact product id) or, failing that, only when exactly one ingredient accepts its name;
 * ambiguous products never create stock.
 */
export function importCompletedPurchases(state: FoodPlannerState, purchases: CompletedPurchase[], plans: ShoppingPlan[], now: string): { state: FoodPlannerState; imported: number } {
  const seen = new Set(state.importedPurchaseIds);
  const byProduct = new Map<string, string>();
  for (const plan of plans) for (const item of plan.items) for (const line of item.lines) byProduct.set(line.product.productId, item.ingredientId);
  const since = Date.parse(now) - PURCHASE_IMPORT_DAYS * 86_400_000;
  let inventory = state.inventory;
  const importedIds: string[] = [];
  const latestDelivery = new Map<string, string>();
  for (const purchase of [...purchases].sort((a, b) => a.deliveredAt.localeCompare(b.deliveredAt))) {
    if (seen.has(purchase.id) || Date.parse(purchase.deliveredAt) < since || Date.parse(purchase.deliveredAt) > Date.parse(now)) continue;
    for (const line of purchase.lines) {
      if (line.count <= 0) continue;
      let ingredientId = byProduct.get(line.productId);
      if (!ingredientId) {
        const candidates = allIngredients.filter((ingredient) => isAcceptableProduct(ingredient, { name: line.name, brand: null }));
        if (candidates.length !== 1) continue;
        ingredientId = candidates[0].id;
      }
      const ingredient = getIngredient(ingredientId);
      if (!ingredient) continue;
      const pkg = parsePackageSize(line.unitQuantity);
      const coverage = pkg ? packageCoverage(pkg, ingredient) : null;
      inventory = upsertInventory(inventory, ingredientId, ingredient, 'purchase', purchase.deliveredAt, coverage == null ? {} : { amount: coverage * line.count, usedSince: 0 });
      latestDelivery.set(ingredientId, purchase.deliveredAt);
    }
    importedIds.push(purchase.id);
  }
  if (!importedIds.length) return { state, imported: 0 };
  const newest = [...latestDelivery.values()].sort().at(-1) ?? now;
  // Cycles whose cart was synced before the newest delivery are now bought.
  const cycles = state.cycles.map((cycle) => !cycle.purchasesRecorded && cycle.cartSyncedAt && cycle.cartSyncedAt <= newest ? { ...cycle, purchasesRecorded: true, status: 'completed' as const, updatedAt: now } : cycle);
  return { state: { ...state, inventory, cycles, importedPurchaseIds: [...state.importedPurchaseIds, ...importedIds] }, imported: importedIds.length };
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
      const currentPlanner = normalizeFoodPlanner(remote.foodPlanner);
      data = { ...merged, profile: remote.profile, activeGoal: remote.activeGoal, metabolicSettings: remote.metabolicSettings, planningPreferences: remote.planningPreferences, foodPlanner: { ...normalizeFoodPlanner(merged.foodPlanner), settings: currentPlanner.settings, researchSettings: currentPlanner.researchSettings } };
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
  forceResearch?: boolean;
  fetcher?: typeof fetch;
}

function researchMonthStart(now: Date) {
  const localMonth = amsterdamDate(now).slice(0, 7);
  const localMidnight = new Date(localMonth + '-01T00:00:00Z');
  const hour = zonedParts(localMidnight).hour;
  return new Date(localMidnight.getTime() - hour * 3600000).toISOString();
}

function newRound(cycleStart: string, dueSlot: string, now: string, settings: ResearchRoundSummary['settings'], trigger: RunOptions['trigger'], reserve: number): ResearchRoundSummary {
  return {
    id: 'research_' + crypto.randomUUID(), cycleStart, dueSlot, trigger,
    startedAt: now, updatedAt: now, finishedAt: null, status: 'running', phase: 'claimed', settings,
    reservedCostMicrousd: reserve, actualCostMicrousd: 0, uncertainCost: false,
    calls: [], sources: [], recipesConsidered: 0, recipesAccepted: 0, candidates: [],
    selectedCandidateId: null, selectedMealPlanId: null, selectedRecipeIds: [], limitReason: null, notes: [],
  };
}

function saveRound(db: D1Database, userId: string, round: ResearchRoundSummary) {
  round.updatedAt = new Date().toISOString();
  return store.saveResearchRound(db, userId, round);
}

async function finishRound(db: D1Database, userId: string, round: ResearchRoundSummary, status: 'completed' | 'blocked' | 'failed') {
  round.status = status;
  round.phase = status;
  round.finishedAt = new Date().toISOString();
  if (!round.uncertainCost) round.reservedCostMicrousd = round.actualCostMicrousd;
  await saveRound(db, userId, round);
}

async function compareMenus(env: PlannerEnv, userId: string, data: AppData, options: Parameters<typeof createCycle>[1], resolved: ResolvedAdapter | null, round: ResearchRoundSummary, save: () => Promise<void>, allowPremium: boolean) {
  round.phase = 'comparing';
  await save();
  const { input, state } = prepareCycleInput(data, options);
  const recipes = new Map(input.recipes.map((recipe) => [recipe.id, recipe]));
  const candidates = generateCycleCandidates(input, round.settings.maxCandidatePlans)
    .map((result) => ({ result, base: scoreCyclePlan(result, input) }))
    .sort((a, b) => b.base.total - a.base.total);
  const previews = candidates.map(({ result, base }) => {
    const score: ResearchCandidateScore = {
      id: result.candidateId, score: base.total, eligible: base.valid, ...base.metrics,
      foodDrinkCostCents: null, householdCostCents: null, unavailableCount: 0, pricedAt: null,
      recipeIds: result.plan.meals.map((meal) => meal.recipeId),
      mealNames: result.plan.meals.map((meal) => recipes.get(meal.recipeId)?.name ?? meal.recipeId),
      discovery: result.discovery,
      warnings: [...base.reasons, ...result.validation.issues.map((issue) => issue.message)].slice(0, 12),
    };
    return { result, score, items: undefined as ShoppingItem[] | undefined, feasible: false, premium: undefined as CulinaryPremium | undefined };
  });
  const quoteValid = resolved && (!resolved.demo || picnicMode(env) === 'mock');
  if (quoteValid) {
    round.phase = 'pricing';
    await save();
    const deadline = Date.parse(round.startedAt) + round.settings.maxSeconds * 1000;
    const quote = quoteRequirements(env, userId, data, resolved.adapter, deadline);
    const previousAwardDates = allowPremium && !resolved.demo
      ? (await store.listResearchRounds(env.DB!, userId, addDays(amsterdamDate(options.now), -16))).flatMap((past) => past.status !== 'failed' && past.culinaryPremium ? [past.culinaryPremium.date] : [])
      : [];
    // Each speculative cycle uses the untouched stock snapshot. Only the winner reserves leftovers.
    const shortlisted = [...previews].sort((a, b) => Number(b.score.eligible) - Number(a.score.eligible) || b.score.score - a.score.score).slice(0, round.settings.maxPricedPlans);
    // Include a basket with fewer different food products so price research can find real savings.
    const packageCount = (candidate: typeof previews[number]) => new Set(candidate.score.recipeIds.flatMap((id) => recipes.get(id)?.ingredients.filter((item) => !item.optional && !getIngredient(item.ingredientId)?.staple).map((item) => item.ingredientId) ?? [])).size;
    const compact = [...previews].filter((candidate) => candidate.score.eligible).sort((a, b) => packageCount(a) - packageCount(b))[0];
    if (compact && !shortlisted.includes(compact)) shortlisted[shortlisted.length - 1] = compact;
    for (const candidate of shortlisted) {
      if (Date.now() >= deadline) { round.limitReason ??= 'pricing_time_limit'; break; }
      const preview = createCycle(data, { ...options, selected: candidate.result });
      try {
        let items = await quote(preview.requirements, 'balanced');
        let summary = budgetSummary({ items, source: resolved.adapter.source }, getIngredient, state.settings.foodBudgetCents);
        if (summary.overBudgetCents > 0) {
          const cheaper = await quote(preview.requirements, 'cheapest');
          const optimized = budgetSummary({ items: cheaper, source: resolved.adapter.source }, getIngredient, state.settings.foodBudgetCents);
          if (optimized.foodAndDrinksCents < summary.foodAndDrinksCents && missingItems(cheaper).length <= missingItems(items).length) { items = cheaper; summary = optimized; }
        }
        const unavailable = missingItems(items).length;
        const wasteCents = items.filter((item) => item.wasteRisk === 'high').reduce((sum, item) => sum + Math.max(0, item.costCents - item.consumedCostCents), 0);
        const scored = scoreCyclePlan(candidate.result, input, { foodDrinkCostCents: summary.foodAndDrinksCents, unavailableCount: unavailable, wasteCents });
        candidate.items = items;
        candidate.feasible = scored.valid && !unavailable && !summary.overBudgetCents;
        if (allowPremium && !resolved.demo && scored.valid && !unavailable) {
          candidate.premium = considerCulinaryPremium({
            date: options.cycleStart, discovery: candidate.result.discovery, plan: candidate.result.plan, items,
            foodDrinkCostCents: summary.foodAndDrinksCents, budgetCents: state.settings.foodBudgetCents, previousAwardDates,
          });
        }
        Object.assign(candidate.score, { score: scored.total, foodDrinkCostCents: summary.foodAndDrinksCents, householdCostCents: summary.householdCents, unavailableCount: unavailable, pricedAt: new Date().toISOString(), warnings: [...scored.reasons, ...candidate.result.validation.issues.map((issue) => issue.message)].slice(0, 12), priceSource: resolved.adapter.source });
      } catch (error) {
        await markExpiredOnAuthError(env, userId, error);
        round.notes.push('Een kandidaat kon niet volledig worden geprijsd.');
        if (error instanceof PicnicIntegrationError && error.kind === 'auth') break;
      }
    }
  }
  const rank = (candidate: typeof previews[number]) => candidate.feasible && candidate.result.discovery ? 3 : candidate.premium ? 2 : candidate.feasible ? 1 : 0;
  const winner = previews.sort((a, b) => rank(b) - rank(a) || Number(b.score.eligible) - Number(a.score.eligible)
    || Number(Boolean(b.items)) - Number(Boolean(a.items)) || Number(Boolean(b.result.discovery)) - Number(Boolean(a.result.discovery)) || b.score.score - a.score.score)[0];
  if (!winner) throw new Error('Geen menu gegenereerd.');
  round.candidates = previews.map((candidate) => candidate.score);
  round.selectedCandidateId = winner.score.id;
  round.selectedMealPlanId = winner.result.plan.id;
  round.selectedRecipeIds = [...new Set(winner.score.recipeIds)];
  round.culinaryPremium = winner.premium;
  if (winner.premium) round.notes.push(`Incidentele culinaire uitzondering voor ${winner.premium.name}: €${(winner.premium.cents / 100).toFixed(2).replace('.', ',')} boven het budget, na vergelijking van alternatieve menu’s en verpakkingen.`);
  if (resolved?.adapter.source === 'picnic') {
    const costs = new Map<string, { id: string; cents: number }>();
    for (const candidate of previews) {
      if (!candidate.items) continue;
      for (const cost of estimateRecipeCosts(recipes.values(), candidate.items)) if (!costs.has(cost.id)) costs.set(cost.id, cost);
    }
    await recordCulinaryCosts(env.DB!, userId, [...costs.values()], new Date().toISOString());
  }
  return winner;
}

async function writeWinnerCart(env: PlannerEnv, userId: string, snapshot: StoredSnapshot, round: ResearchRoundSummary, resolved: ResolvedAdapter | null, items?: ShoppingItem[]) {
  const db = env.DB!;
  const fresh = await readUserData(db, userId);
  if (fresh.revision !== snapshot.revision) items = undefined;
  snapshot = fresh;
  const data = plannerData(snapshot.data);
  if (!data) throw new Error('Geen opgeslagen account gevonden.');
  const state = plannerState(data);
  const cycle = state.cycles.find((item) => item.id === round.cycleStart && item.researchId === round.id);
  const plan = data.mealPlans.find((item) => item.id === cycle?.mealPlanId);
  if (!cycle || !plan) throw new Error('Het opgeslagen menu is gewijzigd.');
  if (cycle.status === 'cart_ready' || cycle.status === 'ordered' || cycle.status === 'completed') {
    await finishRound(db, userId, round, 'completed');
    return { snapshot, message: cycle.cartNote ?? 'Het menu en mandje staan al klaar.' };
  }
  if (!resolved) {
    const message = 'Menu opgeslagen. Picnic is niet gekoppeld of niet bereikbaar. Controleer de verbinding voor live prijzen.';
    const nextState = updateCycle(state, cycle.id, (item) => ({ ...item, status: 'needs_attention', cartNote: message, updatedAt: new Date().toISOString() }));
    const saved = await commitData(db, userId, snapshot, withPlanner(data, nextState), 'research_connection_' + round.id);
    await finishRound(db, userId, round, 'blocked');
    return { snapshot: saved, message };
  }
  const today = amsterdamDate();
  const previousCycle = [...state.cycles].filter((item) => item.startDate < cycle.startDate).sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
  const previousId = cycle.shoppingPlanId ?? previousCycle?.shoppingPlanId;
  const previous = previousId ? await store.getShoppingPlan(db, userId, previousId) : null;
  const requirements = cycleRequirements(data, state, plan, cycle, today).requirements;
  const validPlan = canShopForPlan(data, plan);
  round.phase = 'cart_sync';
  round.cartAttempts = (round.cartAttempts ?? 0) + 1;
  round.shoppingPlanId ??= 'shop_' + round.id;
  await saveRound(db, userId, round);
  const step = await buildAndSyncCart({
    env, userId, data, cycle, requirements, resolved, previous,
    sameCycle: Boolean(cycle.shoppingPlanId), autoCart: state.settings.autoCart, now: new Date().toISOString(),
    quotedItems: items, nutritionPassed: validPlan && round.candidates.find((item) => item.id === round.selectedCandidateId)?.eligible !== false,
    shoppingId: round.shoppingPlanId,
    culinaryPremium: shoppingCulinaryPremium(round.culinaryPremium, cycle.id, plan, state.settings.foodBudgetCents),
  });
  const at = new Date().toISOString();
  let nextState = withSignals(state, step.signals, at, data);
  nextState = updateCycle(nextState, cycle.id, (item) => ({
    ...item, status: step.status, shoppingPlanId: step.shopping?.id, budget: step.budget,
    cartSyncedAt: step.cartSyncedAt, cartNote: step.cartNote, notes: [...item.notes, ...step.notes], updatedAt: at,
  }));
  nextState = addRun(nextState, { at, cycleStart: cycle.id, trigger: round.trigger, outcome: 'created', message: step.cartNote });
  const saved = await commitData(db, userId, snapshot, withPlanner(data, nextState), 'research_cart_' + round.id);
  await finishRound(db, userId, round, step.status === 'needs_attention' || step.status === 'cart_partial' ? 'blocked' : 'completed');
  return { snapshot: saved, message: step.cartNote };
}

function canShopForPlan(data: AppData, plan: MealPlan) {
  const recipes = allRecipes(data);
  const allowed = new Set(eligibleRecipes({ recipes, lookup: getIngredient, preferences: { ...data.planningPreferences, maxPrepMinutes: 60 } }).map((recipe) => recipe.id));
  const compatible = plan.meals.every((meal) => meal.status === 'skipped' || meal.status === 'replaced' || allowed.has(meal.recipeId));
  return compatible && validatePlanNutrition(plan, new Map(recipes.map((recipe) => [recipe.id, recipe])), getIngredient, { kcal: data.profile.calorieTarget, protein: data.profile.proteinTarget }, nutritionOverrides(data)).valid;
}

async function runClaimed(env: PlannerEnv, deps: Project73Deps, userId: string, options: RunOptions): Promise<RunResult> {
  const db = env.DB!;
  const nowDate = options.now ?? new Date();
  const now = nowDate.toISOString();
  const today = amsterdamDate(nowDate);
  const snapshot = await readUserData(db, userId);
  const data = plannerData(snapshot.data);
  if (!data) return { outcome: 'skipped_not_due', message: 'Open de app eenmaal om je gegevens te synchroniseren.', cycleStart: null };
  const state = plannerState(data);
  const decision = decideRun(nowDate, state.settings, state.cycles, options.trigger);
  const cycleStart = cycleStartFor(today, state.settings);
  if (!cycleStart || (options.trigger !== 'manual' && !state.settings.autoPlan)) return { outcome: 'skipped_not_due', message: decision.message, cycleStart, snapshot };
  const existingCycle = state.cycles.find((item) => item.id === cycleStart);
  const existingRound = existingCycle?.researchId ? await store.readResearchRound(db, userId, existingCycle.researchId) : null;
  if (existingRound?.status === 'running') {
    // Winner is in the account already. A crash here must never generate a second menu.
    if ((existingRound.cartAttempts ?? 0) >= 3) {
      existingRound.notes.push('Het menu is opgeslagen. Open Boodschappen om de Picnic-verbinding te controleren en het mandje opnieuw bij te werken.');
      await finishRound(db, userId, existingRound, 'blocked');
      return { outcome: 'failed', cycleStart, snapshot, message: existingRound.notes.at(-1)! };
    }
    const adapter = await resolveAdapter(env, deps, userId, picnicMode(env) === 'mock').catch(() => null);
    try {
      const resumed = await writeWinnerCart(env, userId, snapshot, existingRound, adapter instanceof Response ? null : adapter);
      return { outcome: 'created', cycleStart, ...resumed };
    } catch (error) {
      await markExpiredOnAuthError(env, userId, error);
      return { outcome: 'failed', cycleStart, snapshot, message: 'Het menu is opgeslagen. Het mandje wordt bij de volgende controle opnieuw bekeken.' };
    }
  }
  const settings = state.researchSettings;
  const slot = researchDueSlot(nowDate, state.settings.firstCycleDate, settings);
  const canResearch = settings.enabled && state.settings.onlineRecipeSearch && Boolean(env.OPENAI_API_KEY);
  if (canResearch && options.trigger !== 'manual' && zonedParts(nowDate).hour < settings.localHour) {
    return { outcome: 'skipped_not_due', message: 'Het ingestelde startuur voor onderzoek is nog niet bereikt.', cycleStart, snapshot };
  }
  const scheduledSlotDue = canResearch && slot && zonedParts(nowDate).hour >= settings.localHour;
  const automaticResearch = options.trigger !== 'manual' && scheduledSlotDue;
  const dueSlot = options.forceResearch ? 'manual:' + today : automaticResearch ? 'research:' + slot : 'menu:' + cycleStart;
  const doResearch = canResearch && (options.forceResearch || automaticResearch || (options.trigger === 'manual' && !existingCycle));
  if (!decision.run && !options.forceResearch && !automaticResearch) return { outcome: decision.reason === 'already_planned' ? 'skipped_duplicate' : 'skipped_not_due', message: decision.message, cycleStart, snapshot };
  const monthStart = researchMonthStart(nowDate);
  let round = newRound(cycleStart, dueSlot, now, settings, options.trigger, doResearch ? settings.perRoundBudgetMicrousd : 0);
  const projectLimit = Number(env.FOOD_RESEARCH_PROJECT_MONTHLY_LIMIT_USD ?? 100);
  const projectLimitMicrousd = Number.isFinite(projectLimit) && projectLimit > 0 ? Math.round(Math.min(projectLimit, 1000) * 1_000_000) : 100_000_000;
  let claimed = await store.beginResearchRound(db, userId, round, settings.monthlyBudgetMicrousd, monthStart, projectLimitMicrousd);
  if (!claimed) {
    const sameSlot = (await store.listResearchRounds(db, userId, '2026-01-01')).find((item) => item.dueSlot === dueSlot);
    if (sameSlot) {
      // An interrupted search keeps its conservative reservation. One recovery menu is allowed.
      const stale = sameSlot.status === 'running' && nowDate.getTime() - Date.parse(sameSlot.startedAt) > (sameSlot.settings.maxSeconds + 120) * 1000;
      if (stale) { sameSlot.notes.push('Onderbroken onderzoek. Mogelijke API-kosten blijven gereserveerd.'); await finishRound(db, userId, sameSlot, 'failed'); }
      if (!decision.run || existingCycle || (!stale && sameSlot.status === 'running')) return { outcome: 'skipped_duplicate', message: 'Deze onderzoeksronde is al gestart of uitgevoerd.', cycleStart, snapshot };
      round = newRound(cycleStart, 'menu:' + cycleStart, now, settings, options.trigger, 0);
      round.limitReason = 'research_already_run';
    } else {
      round.reservedCostMicrousd = 0;
      round.limitReason = 'monthly_cost_limit';
      round.notes.push('Het maandbudget van je account of de app is bereikt. Deze ronde gebruikt de bestaande receptenbibliotheek.');
    }
    claimed = await store.beginResearchRound(db, userId, round, Number.MAX_SAFE_INTEGER, monthStart);
    if (!claimed) return { outcome: 'skipped_duplicate', message: 'Deze cyclus wordt al verwerkt.', cycleStart, snapshot };
  }

  try {
    let baseState = state;
    await importExistingCulinaryRecipes(db, userId, data, now);
    await recordCulinaryMeals(db, userId, data, state);
    const recentIds = state.history.filter((meal) => Math.abs(daysBetween(meal.eatenOn ?? meal.plannedFor, today)) < state.settings.cooldownDays).map((meal) => meal.recipeId);
    const before = await readCulinaryPlanningLibrary(db, userId, recentIds);
    const existing = allRecipes(data);
    const repertoire = analyzeRepertoire30Days(state.history, new Map([...existing, ...before].map((recipe) => [recipe.id, recipe])), today, getIngredient);
    const adapter = await resolveAdapter(env, deps, userId, picnicMode(env) === 'mock').catch(() => null);
    const resolved = adapter instanceof Response ? null : adapter;
    let discoveries: Recipe[] = [];
    if (round.reservedCostMicrousd && env.OPENAI_API_KEY) {
      try {
        const client = new ResearchClient(env.OPENAI_API_KEY, round, (value) => store.saveResearchRound(db, userId, value), options.fetcher);
        const products = resolved?.adapter.source === 'picnic' ? (await getCulinaryProductSummary(db, userId)).products : [];
        discoveries = await researchRecipes(client, data, { repertoire, known: before, products });
      } catch { round.notes.push('Online onderzoek niet beschikbaar. De opgeslagen receptenbibliotheek wordt gebruikt.'); }
    } else if (!canResearch) round.notes.push('Online onderzoek is uitgeschakeld of OPENAI_API_KEY is niet ingesteld.');
    const timeAvailableForImages = Date.parse(round.startedAt) + round.settings.maxSeconds * 1000 - Date.now();
    const imageOptions = !options.fetcher && timeAvailableForImages > 15_000
      ? { allowIllustrations: true, maxRecipes: 2, maxMs: 6000 }
      : undefined;
    const remembered = await rememberCulinaryRecipes(db, userId, discoveries, round.sources, existing, now, imageOptions);
    round.archivedRecipes = remembered.inserted;
    const discovered = [...new Map([...before, ...remembered.recipes].map((recipe) => [recipe.id, recipe])).values()];
    let delivery: PlanningCycle['delivery'] = null;
    let deliveryNote: string | undefined;
    if (resolved) {
      try {
        const slots = await resolved.adapter.getDeliverySlots();
        const choice = proposeDelivery(slots, nowDate, { eveningStartHour: state.settings.eveningStartHour, cycleStart, cycleLengthDays: state.settings.cycleLengthDays, source: resolved.adapter.source });
        delivery = choice.proposal;
        deliveryNote = delivery ? 'Voorstel: ' + formatSlot(delivery) + '. Keur het goed in de app.' : choice.message + (choice.alternatives.length ? ' Alternatieven: ' + choice.alternatives.slice(0, 3).map((item) => formatSlot(item)).join('; ') : '');
        const purchases = await resolved.adapter.readCompletedPurchases?.();
        if (purchases?.length && (!resolved.demo || picnicMode(env) === 'mock')) {
          const recentPlans = (await Promise.all(state.cycles.slice(-4).map((item) => item.shoppingPlanId ? store.getShoppingPlan(db, userId, item.shoppingPlanId) : null))).filter((item): item is ShoppingPlan => Boolean(item));
          const imported = importCompletedPurchases(state, purchases, recentPlans, now);
          baseState = imported.state;
          if (imported.imported) round.notes.push(imported.imported + ' afgeleverde Picnic-bestelling(en) gecontroleerd voor voorraad.');
        }
      } catch (error) {
        await markExpiredOnAuthError(env, userId, error);
        deliveryNote ??= 'Picnic kon geen bezorgmomenten of aankoopinformatie leveren.';
      }
    }
    const baseData = withPlanner(data, baseState);
    const cycleOptions = {
      now: nowDate, cycleStart, trigger: options.trigger, seed: seedFor(userId, cycleStart),
      usableFrom: delivery?.usableFrom ?? null, discovered,
      discovery: {
        searched: round.calls.some((item) => item.webSearchCalls > 0), provider: round.calls.length ? 'openai' : null,
        found: discoveries.length, note: discoveries.length ? discoveries.length + ' gecontroleerde receptideeën. ' + remembered.inserted + ' recepten toegevoegd aan de permanente kennisbank.' : 'Opgeslagen receptenbibliotheek gebruikt.',
      },
    };
    const winner = await compareMenus(env, userId, baseData, cycleOptions, resolved, round, () => saveRound(db, userId, round), !existingCycle && decision.run);
    if (resolved?.adapter.source === 'picnic' && round.reservedCostMicrousd > 0 && Date.now() < Date.parse(round.startedAt) + round.settings.maxSeconds * 1000 - 25_000) {
      const terms = ['verse maaltijdpakketten', 'kant-en-klare maaltijden', 'koolrabi', 'verse kruiden', 'scholfilet', 'borlottibonen', 'seizoensgroenten', 'tahin'];
      const offset = Math.floor(daysBetween(state.settings.firstCycleDate, today) / 2) % terms.length;
      try {
        const catalog = await exploreCulinaryProducts(db, userId, resolved.adapter, [terms[offset], terms[(offset + 1) % terms.length]], 2);
        if (catalog.products) round.notes.push(`Picnic-assortiment verkend met ${catalog.queries} zoekopdrachten en ${catalog.products} gevonden producten.`);
      } catch (error) {
        await markExpiredOnAuthError(env, userId, error);
        round.notes.push('De aanvullende verkenning van het Picnic-assortiment kon niet worden afgerond.');
      }
    }
    if (discovered.length && resolved?.adapter.source === 'picnic') {
      const quotes = await readCulinaryUnitPrices(db, userId, addDays(today, -30));
      await recordCatalogRecipeCosts(db, userId, discovered, quotes);
    }
    await saveRound(db, userId, round);
    if (existingCycle || !decision.run) {
      // Research cadence is independent of the three-day menu cadence.
      round.notes.push('Onderzoek bewaard voor de volgende cyclus. Het huidige menu en mandje blijven staan.');
      if (baseState !== state) await commitData(db, userId, snapshot, baseData, 'research_library_' + round.id);
      await finishRound(db, userId, round, 'completed');
      return { outcome: 'created', message: 'Nieuwe onderzoeksronde opgeslagen voor je volgende menu.', cycleStart, snapshot: await readUserData(db, userId) };
    }
    const created = createCycle(baseData, { ...cycleOptions, selected: winner.result });
    const winnerState = updateCycle(plannerState(created.data), cycleStart, (item) => ({ ...item, researchId: round.id, culinaryPremium: winner.premium, delivery, deliveryNote, notes: [...item.notes, ...round.notes] }));
    const saved = await writeUserData(db, userId, withPlanner(created.data, winnerState), snapshot.revision, 'research_winner_' + round.id);
    round.phase = 'winner_committed';
    await saveRound(db, userId, round);
    await recordCulinaryMeals(db, userId, created.data, winnerState).catch(() => undefined);
    try {
      const result = await writeWinnerCart(env, userId, saved, round, resolved, winner.items);
      return { outcome: 'created', cycleStart, ...result };
    } catch (error) {
      await markExpiredOnAuthError(env, userId, error);
      round.notes.push('Het menu is opgeslagen. Mandjesynchronisatie wordt veilig hervat met het huidige Picnic-mandje.');
      await saveRound(db, userId, round);
      return { outcome: 'created', message: round.notes.at(-1)!, cycleStart, snapshot: saved };
    }
  } catch (error) {
    if (error instanceof DataConflictError) {
      round.notes.push('Je gegevens zijn tijdens het onderzoek bijgewerkt. De volgende uitvoering gebruikt de nieuwste instellingen.');
      await finishRound(db, userId, round, 'failed');
      return { outcome: 'failed', message: round.notes.at(-1)!, cycleStart, snapshot: error.snapshot };
    }
    round.notes.push('De onderzoeksronde is onderbroken.');
    await finishRound(db, userId, round, 'failed');
    return { outcome: 'failed', message: 'Onderzoek afgebroken. Opgeslagen gegevens zijn beschikbaar.', cycleStart };
  }
}

export async function runPlanner(env: PlannerEnv, deps: Project73Deps, userId: string, options: RunOptions): Promise<RunResult> {
  if (!env.DB) return { outcome: 'failed', message: 'Opslag niet beschikbaar.', cycleStart: null };
  const token = await store.acquireAccountLease(env.DB, userId, 'planner');
  if (!token) return { outcome: 'skipped_duplicate', message: 'Er loopt al een onderzoeksronde.', cycleStart: null };
  try { return await runClaimed(env, deps, userId, options); }
  finally { await store.releaseAccountLease(env.DB, userId, 'planner', token); }
}

export async function readResearchStatus(env: PlannerEnv, userId: string, now = new Date()) {
  if (!env.DB) throw new Error('Opslag niet beschikbaar.');
  const snapshot = await readUserData(env.DB, userId);
  const data = plannerData(snapshot.data);
  const state = normalizeFoodPlanner(data?.foodPlanner);
  const settings = state.researchSettings;
  const rounds = await store.listResearchRounds(env.DB, userId, '2026-01-01');
  const monthStart = researchMonthStart(now);
  const monthlyCostMicrousd = rounds.filter((item) => item.startedAt >= monthStart).reduce((sum, item) => sum + item.actualCostMicrousd, 0);
  const reservations = await store.sumBudgetReservations(env.DB, userId, monthStart);
  const slot = researchDueSlot(now, state.settings.firstCycleDate, settings);
  const nextRunDate = nextResearchDate(now, state.settings.firstCycleDate, settings, rounds.some((item) => item.dueSlot === 'research:' + slot) ? slot : null);
  const scheduled = await readSchedulerHeartbeat(env.DB);
  const runInProgress = rounds.some((round) => round.status === 'running' && now.getTime() - Date.parse(round.updatedAt) < (round.settings.maxSeconds + 120) * 1000);
  const date = amsterdamDate(now);
  if (data) await importExistingCulinaryRecipes(env.DB, userId, data, now.toISOString());
  const imageAccess = env.PICNIC_PRODUCT_IMAGES_ALLOWED === 'true'
    && (await store.getIntegration(env.DB, userId))?.status === 'connected';
  const [recipePage, products] = await Promise.all([
    getCulinaryRecipePage(env.DB, userId, data, state),
    getCulinaryProductSummary(env.DB, userId, imageAccess),
  ]);
  const current = state.cycles.find((cycle) => cycle.startDate <= date && cycle.endDate >= date);
  const activeMenu = data?.mealPlans.find((plan) => plan.id === current?.mealPlanId);
  const featured = current?.culinaryDiscovery;
  const featuredActive = Boolean(featured && activeMenu?.meals.some((meal) => meal.recipeId === featured.recipeId && meal.status !== 'replaced' && meal.status !== 'skipped'));
  const premium = rounds.find((round) => round.id === current?.researchId)?.culinaryPremium;
  const culinary: CulinaryStatus = {
    recipeCount: recipePage.total, recipes: recipePage.recipes, recipeNextOffset: recipePage.nextOffset, ...products,
    repertoire: analyzeRepertoire30Days(state.history, new Map(data ? allRecipes(data).map((recipe) => [recipe.id, recipe]) : []), date, getIngredient),
    currentDiscovery: featuredActive ? featured ?? null : null,
    premium: featuredActive && premium && activeMenu && shoppingCulinaryPremium(premium, current!.id, activeMenu, state.settings.foodBudgetCents) ? premium : null,
  };
  return { settings, rounds: rounds.slice(0, 16), nextRunDate, runInProgress, culinary, monthlyCostMicrousd, reservedCostMicrousd: Math.max(0, reservations - monthlyCostMicrousd), openAIConfigured: Boolean(env.OPENAI_API_KEY), scheduler: { mode: 'worker_cron' as const, verified: Boolean(scheduled && now.getTime() - Date.parse(scheduled) < 48 * 3600000), lastScheduledAt: scheduled ?? undefined } };
}

export async function readCulinaryRecipes(env: PlannerEnv, userId: string, offset: number) {
  if (!env.DB) throw new Error('Opslag niet beschikbaar.');
  const data = plannerData((await readUserData(env.DB, userId)).data);
  if (data) await importExistingCulinaryRecipes(env.DB, userId, data, new Date().toISOString());
  return getCulinaryRecipePage(env.DB, userId, data, normalizeFoodPlanner(data?.foodPlanner), offset);
}

export async function savePlannerResearchSettings(env: PlannerEnv, userId: string, settings: ResearchRoundSummary['settings']): Promise<RunResult> {
  if (!env.DB) return { outcome: 'failed', message: 'Opslag niet beschikbaar.', cycleStart: null };
  const snapshot = await readUserData(env.DB, userId);
  const data = plannerData(snapshot.data);
  if (!data) return { outcome: 'failed', message: 'Geen gesynchroniseerde gegevens gevonden.', cycleStart: null };
  const state = plannerState(data);
  const next = withPlanner(data, { ...state, researchSettings: { ...settings, updatedAt: new Date().toISOString() } });
  const saved = await writeUserData(env.DB, userId, next, snapshot.revision, 'research_settings_' + crypto.randomUUID());
  return { outcome: 'created', message: 'Onderzoeksinstellingen opgeslagen.', cycleStart: null, snapshot: saved };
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
  const resolved = await resolveAdapter(env, deps, userId, picnicMode(env) === 'mock');
  if (resolved instanceof Response) return { outcome: 'failed', message: 'Picnic niet beschikbaar.', cycleStart: cycleId };
  const isoNow = now.toISOString();
  const today = amsterdamDate(now);
  const previous = cycle.shoppingPlanId ? await store.getShoppingPlan(db, userId, cycle.shoppingPlanId) : null;
  const { requirements } = cycleRequirements(data, state, plan, cycle, today);
  try {
    const round = cycle.researchId ? await store.readResearchRound(db, userId, cycle.researchId) : null;
    const culinaryPremium = shoppingCulinaryPremium(round?.selectedMealPlanId === plan.id ? round.culinaryPremium : undefined, cycle.id, plan, state.settings.foodBudgetCents);
    const step = await buildAndSyncCart({ env, userId, data, cycle, requirements, resolved, previous, sameCycle: true, autoCart: true, now: isoNow, nutritionPassed: canShopForPlan(data, plan), culinaryPremium });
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

const SCHEDULER_SCHEMA = 'CREATE TABLE IF NOT EXISTS project73_research_scheduler (source TEXT PRIMARY KEY, last_seen_at TEXT NOT NULL)';

async function readSchedulerHeartbeat(db: D1Database) {
  await db.prepare(SCHEDULER_SCHEMA).run();
  const row = await db.prepare("SELECT last_seen_at FROM project73_research_scheduler WHERE source = 'worker_cron'").first<{ last_seen_at: string }>();
  return row?.last_seen_at ?? null;
}

export async function runScheduled(env: PlannerEnv, deps: Project73Deps = {}, now = new Date()) {
  if (!env.DB) return [];
  await dbPrepareHeartbeat(env.DB, now);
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

async function dbPrepareHeartbeat(db: D1Database, now: Date) {
  await db.prepare(SCHEDULER_SCHEMA).run();
  await db.prepare("INSERT INTO project73_research_scheduler (source, last_seen_at) VALUES ('worker_cron', ?) ON CONFLICT(source) DO UPDATE SET last_seen_at = excluded.last_seen_at").bind(now.toISOString()).run();
}
