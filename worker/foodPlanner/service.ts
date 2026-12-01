import { z } from 'zod';
import { ingredients } from '../../src/data/project73/ingredients';
import { amsterdamDate, configureFoodPlanner, cycleForDate, inventoryQuestions, inventoryLocation, planFreezerMeal, recordMealMemory } from '../../src/lib/foodPlanner/model';
import { createPlan, replacePlannedMeal } from '../../src/lib/project73/actions';
import { activePlan, plannerContext } from '../../src/lib/project73/selectors';
import { eligibleRecipes, evaluatePlanQuality } from '../../src/lib/project73/mealPlanner';
import { isAcceptableProduct } from '../../src/lib/project73/grocery';
import { shoppingFingerprint, shoppingRequirements } from '../../src/lib/project73/shoppingFingerprint';
import { packageCoverage, parsePackageSize } from '../../src/lib/project73/units';
import { withProject73Fields } from '../../src/lib/project73/upgrade';
import { addDays } from '../../src/lib/project73/weightTrend';
import { dayIndex } from '../../src/lib/project73/weightTrend';
import type { AppData } from '../../src/types/models';
import type { InventoryEvent, InventoryRecord, PlannerCycle } from '../../src/types/foodPlanner';
import type { CartSnapshot, DeliverySlotView, ShoppingPlan } from '../../src/types/shopping';
import { DataConflictError, readUserData, writeUserData, type D1Database } from '../dataStore';
import { handleProject73, resolveAdapter, type Project73Deps, type Project73Env } from '../project73/routes';
import { isSameSite, json, readBody } from '../project73/http';
import { getShoppingPlan } from '../project73/store';
import { discoverRecipeIdeas } from './recipeDiscovery';
import * as store from './store';
import { cheaperMealSwap } from './budgetOptimizer';

export interface FoodPlannerEnv extends Project73Env { OPENAI_API_KEY?: string }
export interface FoodPlannerDeps extends Project73Deps { today?: () => string; discover?: typeof discoverRecipeIdeas }
class PlannerError extends Error { constructor(public code: string, message: string, public status = 409) { super(message); } }
async function mutateAccount(db: D1Database, userId: string, transform: (data: AppData) => AppData): Promise<AppData> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const snapshot = await readUserData(db, userId);
    if (!snapshot.data) throw new PlannerError('account_not_synced', 'Bewaar eerst je profiel in je account.');
    const data = transform(withProject73Fields(snapshot.data));
    try { await writeUserData(db, userId, data, snapshot.revision, crypto.randomUUID()); return data; }
    catch (error) { if (!(error instanceof DataConflictError)) throw error; }
  }
  throw new PlannerError('account_changed', 'Je account veranderde tijdens de planning. Probeer opnieuw.');
}
async function persistCycle(db: D1Database, userId: string, cycle: PlannerCycle): Promise<AppData> {
  cycle.updatedAt = new Date().toISOString();
  const data = await mutateAccount(db, userId, (data) => ({ ...data, foodPlanner: { ...data.foodPlanner, cycles: [...data.foodPlanner.cycles.filter((item) => item.cycleStart !== cycle.cycleStart), cycle].slice(-100) } }));
  await store.saveCycle(db, userId, cycle);
  return data;
}
async function internal<T>(env: FoodPlannerEnv, userId: string, path: string, body: unknown, deps: Project73Deps): Promise<T> {
  // Trust comes from the authenticated userId argument, never a browser-supplied identity.
  const response = await handleProject73(new Request(`https://planner.internal${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, userId, deps);
  if (!response) throw new PlannerError('unsupported', 'Deze Picnic-actie is niet beschikbaar.');
  const result = await response.json() as { code?: string; message?: string };
  if (!response.ok) throw new PlannerError(result.code ?? 'picnic_error', result.message ?? 'Picnic kon deze stap niet afronden.', response.status);
  return result as T;
}
export function eveningSlots(slots: DeliverySlotView[], settings: AppData['foodPlanner']['settings'], now = new Date()): DeliverySlotView[] {
  const hour = (date: string) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: settings.timezone, hour: 'numeric', hourCycle: 'h23' }).format(new Date(date)));
  return slots.filter((slot) => slot.isAvailable && new Date(slot.cutOffTime) > now && hour(slot.windowStart) >= settings.eveningStartHour && hour(slot.windowEnd) <= settings.eveningEndHour && amsterdamDate(new Date(slot.windowStart)) === amsterdamDate(new Date(slot.windowEnd))).sort((a, b) => a.windowStart.localeCompare(b.windowStart));
}
export async function importPurchases(env: FoodPlannerEnv, userId: string, deps: FoodPlannerDeps = {}) {
  if (!env.DB) throw new PlannerError('persistence_unavailable', 'Opslag is niet beschikbaar.', 503);
  const resolved = await resolveAdapter(env, deps, userId, false);
  if (resolved instanceof Response) return { imported: 0, available: false };
  if (!resolved.adapter.readCompletedPurchases) return { imported: 0, available: false };
  const purchases = await resolved.adapter.readCompletedPurchases();
  let imported = 0;
  for (const purchase of purchases) {
    // Account events are the atomic deduplication source, even if a separate import row write fails.
    await mutateAccount(env.DB, userId, (data) => {
      if (data.foodPlanner.inventoryEvents.some((event) => event.sourceId === purchase.id)) return data;
      const now = new Date().toISOString();
      const inventory = new Map(data.foodPlanner.inventory.map((item) => [item.ingredientId, item]));
      const events: InventoryEvent[] = [];
      for (const line of purchase.lines) {
        const candidates = ingredients.filter((ingredient) => isAcceptableProduct(ingredient, { name: line.name, brand: null }));
        if (candidates.length !== 1) continue; // Ambiguous labels never create invented stock.
        const ingredient = candidates[0];
        const pkg = parsePackageSize(line.unitQuantity);
        const coverage = ingredient.purchaseCategory ? 1 : pkg ? packageCoverage(pkg, ingredient) : null;
        const amount = coverage === null ? null : coverage * line.count;
        inventory.set(ingredient.id, { id: `stock-${ingredient.id}`, ingredientId: ingredient.id, name: ingredient.name, location: inventoryLocation(ingredient.id), status: 'probably_present', amount, unit: ingredient.unit, confirmedAt: null, purchasedAt: purchase.deliveredAt, openedAt: null, useBy: null, typicalUseDays: ingredient.shelfLifeDays, tracked: true, source: 'purchase', updatedAt: now } satisfies InventoryRecord);
        events.push({ id: `purchase:${purchase.id}:${line.productId}`, sourceId: purchase.id, ingredientId: ingredient.id, at: purchase.deliveredAt, kind: 'purchase', amount, unit: ingredient.unit });
      }
      // Include a marker when no safe ingredient match exists, so retries do not repeatedly import it.
      if (!events.length) events.push({ id: `purchase:${purchase.id}`, sourceId: purchase.id, ingredientId: 'unmatched', at: purchase.deliveredAt, kind: 'purchase', amount: null, unit: 'piece' });
      imported++;
      return { ...data, foodPlanner: { ...data.foodPlanner, inventory: [...inventory.values()], inventoryEvents: [...data.foodPlanner.inventoryEvents, ...events].slice(-3000) } };
    });
    await store.recordPurchaseImport(env.DB, userId, purchase.id, { deliveryId: purchase.deliveryId, deliveredAt: purchase.deliveredAt });
  }
  return { imported, available: true };
}
export async function readPlannerStatus(env: FoodPlannerEnv, userId: string, deps: FoodPlannerDeps = {}) {
  if (!env.DB) throw new PlannerError('persistence_unavailable', 'Opslag is niet beschikbaar.', 503);
  const snapshot = await readUserData(env.DB, userId);
  if (!snapshot.data) throw new PlannerError('account_not_synced', 'Bewaar eerst je profiel in je account.');
  const data = withProject73Fields(snapshot.data);
  const dates = cycleForDate(deps.today?.() ?? amsterdamDate(), data.foodPlanner.settings);
  const cycle = data.foodPlanner.cycles.find((item) => item.cycleStart === dates.cycleStart) ?? null;
  const shoppingPlan = cycle?.shoppingPlanId ? await getShoppingPlan(env.DB, userId, cycle.shoppingPlanId) : null;
  return { ...dates, enabled: data.foodPlanner.settings.enabled, cycle, shoppingPlan, scheduledExecution: 'site_mcp', checkoutEnabled: false };
}
async function runCycleAttempt(env: FoodPlannerEnv, userId: string, deps: FoodPlannerDeps = {}) {
  const db = env.DB;
  if (!db) throw new PlannerError('persistence_unavailable', 'Opslag is niet beschikbaar.', 503);
  const lease = await store.acquireLease(db, userId, 'planner', 240_000);
  if (!lease) throw new PlannerError('planner_busy', 'De planner werkt al aan je cyclus.');
  let cycle: PlannerCycle | undefined;
  try {
    const today = deps.today?.() ?? amsterdamDate();
    let data = withProject73Fields((await readUserData(db, userId)).data!);
    if (!data.foodPlanner.settings.enabled) return { ...(await readPlannerStatus(env, userId, deps)), paused: true };
    if (today < data.foodPlanner.settings.anchorDate) return { ...(await readPlannerStatus(env, userId, deps)), waitingForAnchor: true };
    const dates = cycleForDate(today, data.foodPlanner.settings);
    if (!data.foodPlanner.cycles.some((item) => item.cycleStart === dates.cycleStart)) {
      try { await importPurchases(env, userId, deps); data = withProject73Fields((await readUserData(db, userId)).data!); } catch { /* Stock stays unconfirmed if purchase history is unavailable. */ }
    }
    cycle = data.foodPlanner.cycles.find((item) => item.cycleStart === dates.cycleStart) ?? { id: `cycle-${dates.cycleStart}`, ...dates, mealPlanId: null, shoppingPlanId: null, phase: 'planning', foodDrinkCostCents: null, householdCostCents: null, totalCostCents: null, deliveryFeeCents: null, depositsCents: null, proposedSlot: null, slotAlternatives: [], approvedSlotId: null, deliveryDate: null, questions: [], warnings: [], discovery: 'unavailable', updatedAt: new Date().toISOString() };
    data = await persistCycle(db, userId, cycle);
    if (!cycle.mealPlanId || !data.mealPlans.some((plan) => plan.id === cycle!.mealPlanId)) {
      const discovery = await (deps.discover ?? discoverRecipeIdeas)(env, data, dates.cycleStart);
      cycle.discovery = discovery.source;
      cycle.warnings = discovery.warnings;
      data = await mutateAccount(db, userId, (current) => {
        const custom = discovery.recipes.filter((recipe) => recipe.source === 'ai');
        const enriched = { ...current, customRecipes: [...current.customRecipes.filter((recipe) => !custom.some((item) => item.id === recipe.id)), ...custom].slice(-500) };
        let next = createPlan(dates.cycleStart, 3, today, Number(dates.cycleStart.replaceAll('-', '')))(enriched);
        const freezer = current.foodPlanner.freezer.find((item) => item.status === 'available' && item.portionsRemaining >= 1 && item.recommendedUseBy >= dates.cycleEnd && dayIndex(today) - dayIndex(item.lastConfirmedAt.slice(0, 10)) <= 7 && enriched.customRecipes.concat(plannerContext(enriched, today).recipes).some((recipe) => recipe.id === item.recipeId && recipe.slots.includes('dinner')));
        const target = activePlan(next)?.meals.find((meal) => meal.slot === 'dinner' && !meal.locked && meal.status === 'planned');
        if (freezer && target) next = planFreezerMeal(next, freezer.id, target.id, today);
        cycle!.mealPlanId = activePlan(next)!.id;
        next.foodPlanner = { ...next.foodPlanner, cycles: [...next.foodPlanner.cycles.filter((item) => item.cycleStart !== cycle!.cycleStart), { ...cycle! }] };
        return recordMealMemory(next, activePlan(next)!);
      });
      await store.saveCycle(db, userId, cycle);
    }
    let plan = data.mealPlans.find((item) => item.id === cycle!.mealPlanId)!;
    if (plan.status !== 'active') throw new PlannerError('plan_changed', 'Deze cyclus heeft een ander actief menu. Open de planner om dit te bekijken.');
    const resolved = await resolveAdapter(env, deps, userId, false);
    if (resolved instanceof Response) {
      cycle.phase = 'awaiting_connection';
      cycle.warnings = [...new Set([...cycle.warnings, 'Je menu staat klaar. Koppel Picnic zelf via Instellingen om live prijzen en je mandje te gebruiken.'])];
      await persistCycle(db, userId, cycle);
      return readPlannerStatus(env, userId, deps);
    }
    cycle.picnicSource = resolved.adapter.source;
    if (!cycle.proposedSlot) {
      const slots = await resolved.adapter.getDeliverySlots();
      const evening = eveningSlots(slots, data.foodPlanner.settings);
      cycle.proposedSlot = evening[0] ?? null;
      cycle.slotAlternatives = (evening.length ? evening.slice(1) : slots.filter((slot) => slot.isAvailable && new Date(slot.cutOffTime) > new Date())).slice(0, 8);
      if (!evening.length) cycle.warnings.push('Er is geen passend avondslot beschikbaar. Er wordt geen dagslot zonder jouw goedkeuring geselecteerd.');
      const deliveryDate = evening[0] ? amsterdamDate(new Date(evening[0].windowEnd)) : null;
      const menuStart = deliveryDate ? addDays(deliveryDate, 1) : null;
      if (menuStart && menuStart > plan.startDate) {
        const shifted = { ...plan, startDate: menuStart, updatedAt: new Date().toISOString(), meals: plan.meals.map((meal) => meal.status === 'planned' && !meal.locked ? { ...meal, date: addDays(menuStart, Math.max(0, Math.round((Date.parse(`${meal.date}T12:00Z`) - Date.parse(`${plan.startDate}T12:00Z`)) / 86400000))), updatedAt: new Date().toISOString() } : meal) };
        data = await mutateAccount(db, userId, (current) => recordMealMemory({ ...current, mealPlans: current.mealPlans.map((item) => item.id === plan.id ? shifted : item) }, shifted));
        plan = shifted;
        cycle.warnings.push(`Het volledige dagmenu begint op ${menuStart}, de ochtend na de voorgestelde bezorging. Gebruik tot dan je eigen voorraad of een bevestigde diepvriesmaaltijd.`);
      }
      cycle.deliveryDate = deliveryDate;
    }
    const requirements = shoppingRequirements(data, plan, plan.startDate);
    cycle.questions = inventoryQuestions(data, requirements, today);
    if (cycle.questions.length) {
      cycle.phase = 'inventory_questions';
      await persistCycle(db, userId, cycle);
      return readPlannerStatus(env, userId, deps);
    }
    cycle.phase = 'pricing';
    await persistCycle(db, userId, cycle);
    const fingerprint = shoppingFingerprint(data, plan, plan.startDate);
    let shoppingPlan = cycle.shoppingPlanId ? await getShoppingPlan(db, userId, cycle.shoppingPlanId) : null;
    if (!shoppingPlan || shoppingPlan.sourceFingerprint !== fingerprint) {
      const prepared = await internal<{ plan: ShoppingPlan }>(env, userId, '/api/shopping/prepare', { mealPlanId: plan.id, sourceFingerprint: fingerprint, fromDate: plan.startDate, requirements, mode: 'cheapest', staplesAtHome: false, allergens: data.planningPreferences.allergens, budgetCents: data.foodPlanner.settings.foodBudgetCents, demo: false }, deps);
      shoppingPlan = prepared.plan;
      cycle.shoppingPlanId = shoppingPlan.id;
    }
    cycle.foodDrinkCostCents = shoppingPlan.totals.foodDrinkCostCents ?? shoppingPlan.totals.costCents;
    cycle.householdCostCents = shoppingPlan.totals.householdCostCents ?? 0;
    cycle.totalCostCents = shoppingPlan.totals.costCents;
    if (cycle.foodDrinkCostCents > data.foodPlanner.settings.foodBudgetCents || shoppingPlan.items.some((item) => item.netAmount > 0 && !['matched', 'staple_at_home', 'covered_by_pantry'].includes(item.status))) {
      if (cycle.foodDrinkCostCents > data.foodPlanner.settings.foodBudgetCents && (cycle.optimizationAttempts ?? 0) < 2) {
        const cheaper = cheaperMealSwap(data, plan, shoppingPlan);
        if (cheaper) {
          await mutateAccount(db, userId, (current) => recordMealMemory({ ...current, mealPlans: current.mealPlans.map((item) => item.id === plan.id ? cheaper : item) }, cheaper));
          cycle.optimizationAttempts = (cycle.optimizationAttempts ?? 0) + 1;
          cycle.shoppingPlanId = null;
          cycle.phase = 'pricing';
          await persistCycle(db, userId, cycle);
          return { needsRetry: true as const };
        }
      }
      cycle.phase = 'budget_review';
      cycle.warnings = [...new Set([...cycle.warnings, 'Het menu is geprijsd met de goedkoopste passende Picnic-verpakkingen. Los de zichtbare budgetoverschrijding of ontbrekende matches op via Boodschappen; het mandje is nog niet gewijzigd.'])];
      await persistCycle(db, userId, cycle);
      return readPlannerStatus(env, userId, deps);
    }
    const quality = evaluatePlanQuality(plan, plannerContext(data, plan.startDate));
    cycle.warnings = [...new Set([...cycle.warnings, ...quality.warnings])];
    if (quality.days.some((day) => day.mainMeals < 3 || day.kcal < data.profile.calorieTarget * 0.9 || day.protein < data.profile.proteinTarget * 0.9)) {
      cycle.phase = 'budget_review';
      cycle.warnings.push('Voedingsdoelen zijn met deze beperkingen onvoldoende gedekt. Bekijk het menu voordat het mandje wordt gevuld.');
      await persistCycle(db, userId, cycle);
      return readPlannerStatus(env, userId, deps);
    }
    if (data.foodPlanner.settings.autoFillCart) {
      cycle.phase = 'cart_sync';
      await persistCycle(db, userId, cycle);
      const preview = await internal<{ idempotencyKey: string; planVersion: number }>(env, userId, '/api/picnic/cart/preview', { shoppingPlanId: shoppingPlan.id, countExistingItems: true }, deps);
      const result = await internal<{ status: string; cart: CartSnapshot }>(env, userId, '/api/picnic/cart/sync', { shoppingPlanId: shoppingPlan.id, countExistingItems: true, idempotencyKey: preview.idempotencyKey, expectedVersion: preview.planVersion }, deps);
      if (result.status !== 'synced') throw new PlannerError('cart_partial', 'Het mandje is gedeeltelijk bijgewerkt. Opnieuw uitvoeren controleert eerst de actuele aantallen.');
      cycle.totalCostCents = result.cart.totalCents;
      cycle.cartSyncedAt = new Date().toISOString();
      cycle.depositsCents = result.cart.depositsCents ?? null;
      cycle.deliveryFeeCents = result.cart.fees?.filter((fee) => /deliver|bezorg/i.test(`${fee.type} ${fee.name}`)).reduce((sum, fee) => sum + fee.amount, 0) ?? null;
    }
    cycle.phase = cycle.approvedSlotId ? 'completed' : 'delivery_proposed';
    await persistCycle(db, userId, cycle);
    return readPlannerStatus(env, userId, deps);
  } catch (error) {
    if (cycle) { cycle.phase = 'failed'; cycle.warnings = [...new Set([...cycle.warnings, error instanceof PlannerError ? error.message : 'De cyclus kon niet worden afgerond. Opnieuw uitvoeren hervat vanaf het opgeslagen menu.'])]; await persistCycle(db, userId, cycle).catch(() => undefined); }
    throw error;
  } finally { await store.releaseLease(db, userId, 'planner', lease); }
}

export async function runCurrentCycle(env: FoodPlannerEnv, userId: string, deps: FoodPlannerDeps = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const result = await runCycleAttempt(env, userId, deps);
    if (!('needsRetry' in result)) return result;
  }
  return readPlannerStatus(env, userId, deps);
}

export async function handleFoodPlanner(request: Request, env: FoodPlannerEnv, userId: string | null, deps: FoodPlannerDeps = {}): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/api/food-planner/')) return null;
  if (!userId) return json({ code: 'auth_required' }, 401);
  if (request.method !== 'GET' && !isSameSite(request)) return json({ code: 'forbidden' }, 403);
  try {
    if (!env.DB) throw new PlannerError('persistence_unavailable', 'Opslag is niet beschikbaar.', 503);
    if (path.endsWith('/status') && request.method === 'GET') return json(await readPlannerStatus(env, userId, deps));
    if (path.endsWith('/activate') && request.method === 'POST') { await mutateAccount(env.DB, userId, (data) => configureFoodPlanner(data, deps.today?.() ?? amsterdamDate())); return json(await runCurrentCycle(env, userId, deps)); }
    if (path.endsWith('/run') && request.method === 'POST') return json(await runCurrentCycle(env, userId, deps));
    if (path.endsWith('/purchases/import') && request.method === 'POST') { await store.ensurePlannerSchema(env.DB); return json(await importPurchases(env, userId, deps)); }
    if (path.endsWith('/replace') && request.method === 'POST') {
      const body = await readBody(request, z.object({ mealId: z.string().max(120), recipeId: z.string().max(120).optional() }));
      if (!body.ok) return body.response;
      const lease = await store.acquireLease(env.DB, userId, 'planner');
      if (!lease) throw new PlannerError('planner_busy', 'De planner is bezig.');
      try { await mutateAccount(env.DB, userId, (data) => {
        const old = activePlan(data)?.meals.find((meal) => meal.id === body.value.mealId);
        if (!old || old.status !== 'planned') throw new PlannerError('meal_unavailable', 'Deze maaltijd kan niet worden vervangen.');
        if (body.value.recipeId && !eligibleRecipes(plannerContext(data, old.date), old.slot).some((recipe) => recipe.id === body.value.recipeId)) throw new PlannerError('recipe_unavailable', 'Dit gerecht past niet bij deze maaltijd of je actuele dieetvoorkeuren.');
        const next = replacePlannedMeal(body.value.mealId, deps.today?.() ?? amsterdamDate(), body.value.recipeId)(data);
        const plan = activePlan(next)!;
        const memory = data.foodPlanner.history.find((item) => item.mealId === old.id);
        if (memory) next.foodPlanner = { ...next.foodPlanner, history: [...next.foodPlanner.history.filter((item) => item.id !== `${memory.id}:replaced`), { ...memory, id: `${memory.id}:replaced`, mealId: `${memory.id}:replaced`, status: 'replaced', updatedAt: new Date().toISOString() }] };
        const remembered = recordMealMemory(next, plan);
        return body.value.recipeId ? { ...remembered, foodPlanner: { ...remembered.foodPlanner, history: remembered.foodPlanner.history.map((item) => item.mealId === old.id ? { ...item, chosenAgain: true } : item) } } : remembered;
      }); } finally { await store.releaseLease(env.DB, userId, 'planner', lease); }
      return json(await runCurrentCycle(env, userId, deps));
    }
    if (path.endsWith('/delivery/approve') && request.method === 'POST') {
      const body = await readBody(request, z.object({ cycleId: z.string().max(120), slotId: z.string().max(200), confirm: z.literal(true) }));
      if (!body.ok) return body.response;
      const data = withProject73Fields((await readUserData(env.DB, userId)).data!);
      const cycle = data.foodPlanner.cycles.find((item) => item.id === body.value.cycleId);
      if (!cycle || cycle.phase !== 'delivery_proposed') throw new PlannerError('cycle_unavailable', 'Vul eerst het mandje voor deze cyclus.');
      const resolved = await resolveAdapter(env, deps, userId, false);
      if (resolved instanceof Response) return resolved;
      const slots = await resolved.adapter.getDeliverySlots();
      const slot = slots.find((item) => item.slotId === body.value.slotId && item.isAvailable && new Date(item.cutOffTime) > new Date());
      if (!slot) throw new PlannerError('slot_unavailable', 'Dit slot is niet meer beschikbaar.');
      await resolved.adapter.setDeliverySlot(slot.slotId);
      const deliveryDate = amsterdamDate(new Date(slot.windowEnd));
      if (cycle.deliveryDate !== deliveryDate) await mutateAccount(env.DB, userId, (current) => {
        const plan = current.mealPlans.find((item) => item.id === cycle.mealPlanId);
        if (!plan) return current;
        const menuStart = addDays(deliveryDate, 1);
        const shifted = { ...plan, startDate: menuStart, meals: plan.meals.map((meal) => meal.status === 'planned' && !meal.locked ? { ...meal, date: addDays(menuStart, Math.max(0, Math.round((Date.parse(`${meal.date}T12:00Z`) - Date.parse(`${plan.startDate}T12:00Z`)) / 86400000))) } : meal), updatedAt: new Date().toISOString() };
        return recordMealMemory({ ...current, mealPlans: current.mealPlans.map((item) => item.id === plan.id ? shifted : item) }, shifted);
      });
      cycle.deliveryDate = deliveryDate; cycle.approvedSlotId = slot.slotId; cycle.proposedSlot = slot; cycle.phase = 'completed';
      await persistCycle(env.DB, userId, cycle);
      return json(await readPlannerStatus(env, userId, deps));
    }
    return json({ code: 'not_found' }, 404);
  } catch (error) { return error instanceof PlannerError ? json({ code: error.code, message: error.message }, error.status) : json({ code: 'planner_unavailable', message: 'De planner kon niet worden afgerond. Je opgeslagen gegevens blijven behouden.' }, 503); }
}
