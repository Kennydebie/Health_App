import { BASIC_PRODUCT_IDS, DRINK_AMOUNTS, DRINK_LASTS_DAYS, DRINK_OPTION_IDS, FIXED_DRINK_ID, HOUSEHOLD_ITEMS, inventoryLocationFor, SPECIAL_SPICE_IDS, STANDARD_SPICE_IDS } from '../../data/foodPlanner/catalog';
import type { InventoryEvidence, InventoryItem, InventoryQuestion, InventoryStatus, PlanningCycle, QuestionAnswer } from '../../types/foodPlanner';
import type { Ingredient } from '../../types/project73';
import type { IngredientRequirement } from '../../types/shopping';
import type { IngredientLookup } from '../project73/recipeMath';
import { daysBetween } from './schedule';

/**
 * Inventory Management. A purchase does not mean a product is still there: the status is
 * estimated from the last observation, purchase date, shelf life, package size and estimated use.
 * When the estimate is uncertain and matters for the plan, the app asks a short question.
 */

export interface StatusEstimate { status: InventoryStatus; confidence: 'high' | 'medium' | 'low'; reason: string }

const householdDays = new Map(HOUSEHOLD_ITEMS.map((item) => [item.id, item.usageDays]));

/** Days a product typically lasts at home once bought (shelf life for food, use for drinks/household). */
export function lastsDays(ingredient: Pick<Ingredient, 'id' | 'category' | 'shelfLifeDays' | 'staple'>) {
  if (ingredient.category === 'huishouden') return householdDays.get(ingredient.id) ?? 30;
  if (ingredient.category === 'dranken') return DRINK_LASTS_DAYS[ingredient.id] ?? 7;
  return ingredient.shelfLifeDays;
}

export function estimateStatus(item: InventoryItem | undefined, ingredient: Pick<Ingredient, 'id' | 'category' | 'shelfLifeDays' | 'staple'>, today: string): StatusEstimate {
  if (!item) return { status: 'unknown', confidence: 'low', reason: 'Nog niets over bekend.' };
  const age = Math.max(0, daysBetween(item.lastEvidenceAt.slice(0, 10), today));
  const lasts = Math.max(1, lastsDays(ingredient));
  const usedUp = item.amount != null && item.amount > 0 && (item.usedSince ?? 0) >= item.amount * 0.95;
  switch (item.lastEvidence) {
    case 'user_out':
      return { status: 'out', confidence: 'high', reason: 'Je gaf aan dat het op is.' };
    case 'user_low':
      return { status: 'probably_out', confidence: 'high', reason: 'Je gaf aan dat het bijna op is.' };
    case 'consumed_by_recipe':
      return { status: 'probably_out', confidence: 'medium', reason: 'Verbruikt in een recept.' };
    case 'user_confirmed':
    case 'initial_setup':
    case 'purchase': {
      if (usedUp) return { status: 'probably_out', confidence: 'medium', reason: 'Waarschijnlijk opgebruikt in je maaltijden.' };
      if (age > lasts) return { status: 'probably_out', confidence: age > lasts * 2 ? 'medium' : 'low', reason: `${age} dagen geleden ${item.lastEvidence === 'purchase' ? 'gekocht' : 'bevestigd'}; meestal ${lasts} dagen houdbaar of in gebruik.` };
      if (age <= 1 && item.lastEvidence !== 'initial_setup') return { status: 'present', confidence: 'high', reason: item.lastEvidence === 'purchase' ? 'Net gekocht.' : 'Net bevestigd.' };
      return { status: 'probably_present', confidence: age > lasts * 0.7 ? 'low' : 'medium', reason: `${age} dagen geleden ${item.lastEvidence === 'purchase' ? 'gekocht' : 'bevestigd'}.` };
    }
    default:
      return { status: 'unknown', confidence: 'low', reason: 'Onbekend.' };
  }
}

export function inventoryItem(items: InventoryItem[], itemId: string) {
  return items.find((item) => item.itemId === itemId);
}

export function upsertInventory(items: InventoryItem[], itemId: string, ingredient: Pick<Ingredient, 'id' | 'category' | 'staple'> | undefined, evidence: InventoryEvidence, at: string, extra: Partial<InventoryItem> = {}): InventoryItem[] {
  const existing = inventoryItem(items, itemId);
  const location = existing?.location ?? (ingredient ? inventoryLocationFor(ingredient) : 'kast');
  const next: InventoryItem = {
    itemId,
    location,
    lastEvidence: evidence,
    lastEvidenceAt: at,
    purchasedAt: evidence === 'purchase' ? at : existing?.purchasedAt,
    amount: extra.amount ?? (evidence === 'purchase' ? undefined : existing?.amount),
    usedSince: evidence === 'purchase' || evidence === 'user_confirmed' ? 0 : existing?.usedSince,
    updatedAt: at,
    ...extra,
  };
  return [...items.filter((item) => item.itemId !== itemId), next];
}

export function answerToEvidence(answer: QuestionAnswer): InventoryEvidence {
  return answer === 'yes' ? 'user_confirmed' : answer === 'low' ? 'user_low' : 'user_out';
}

/** "Ik heb de meeste standaardkruiden": standard spices and basics become probably present, except the exceptions. */
export function setupStaples(items: InventoryItem[], lookup: IngredientLookup, at: string, missing: string[] = []): InventoryItem[] {
  let next = items;
  for (const id of [...STANDARD_SPICE_IDS, ...BASIC_PRODUCT_IDS]) {
    const ingredient = lookup(id);
    next = upsertInventory(next, id, ingredient, missing.includes(id) ? 'user_out' : 'initial_setup', at);
  }
  return next;
}

export const ALL_SPICE_IDS: string[] = [...STANDARD_SPICE_IDS, ...SPECIAL_SPICE_IDS];

/** Short Dutch question text for an item. */
export function questionText(ingredient: Pick<Ingredient, 'name'>) {
  return `Heb je nog ${ingredient.name.toLowerCase()}?`;
}

export interface StockDecision {
  ingredientId: string;
  /** Buy the plan's need (true) or rely on stock (false). */
  buy: boolean;
  status: InventoryStatus;
  question: Omit<InventoryQuestion, 'id' | 'createdAt' | 'cycleStart'> | null;
  note: string;
}

/**
 * Decides per needed item whether to buy, rely on stock or ask, using the inventory estimate.
 * - Staples (spices, oil, basics): bought only when needed and probably out; unknown → ask, not bought.
 * - Perishable or essential ingredients with an uncertain estimate: bought by default AND asked,
 *   so nothing essential is silently left out ("Ja" removes it from the cart again).
 */
export function decideStock(requirement: Pick<IngredientRequirement, 'ingredientId' | 'staple' | 'netAmount'>, ingredient: Ingredient, items: InventoryItem[], today: string, answered: InventoryQuestion[]): StockDecision {
  const estimate = estimateStatus(inventoryItem(items, requirement.ingredientId), ingredient, today);
  const recentAnswer = answered.find((question) => question.itemId === requirement.ingredientId && question.answeredAt && daysBetween(question.answeredAt.slice(0, 10), today) <= 2);
  const base = { ingredientId: requirement.ingredientId, status: estimate.status };
  if (recentAnswer?.answer === 'yes') return { ...base, buy: false, question: null, note: 'Je gaf aan dat je dit nog hebt.' };
  if (recentAnswer?.answer === 'low' || recentAnswer?.answer === 'no') return { ...base, buy: true, question: null, note: 'Je gaf aan dat het (bijna) op is.' };
  if (requirement.staple) {
    if (estimate.status === 'present' || estimate.status === 'probably_present') return { ...base, buy: false, question: null, note: 'Basisvoorraad: waarschijnlijk in huis.' };
    if (estimate.status === 'out' || estimate.status === 'probably_out') return { ...base, buy: true, question: null, note: 'Nodig en waarschijnlijk op.' };
    return { ...base, buy: false, question: { itemId: ingredient.id, text: questionText(ingredient), reason: 'Nodig voor een gerecht; nog niet bekend of je dit hebt.', essential: false, addedToCartByDefault: false }, note: 'Onbekend: we vragen het even.' };
  }
  // Only fresh, perishable products are worth asking about; others are simply bought for the plan.
  const perishable = ingredient.shelfLifeDays <= 10;
  if (perishable && estimate.status === 'probably_present' && estimate.confidence !== 'high') {
    return { ...base, buy: true, question: { itemId: ingredient.id, text: questionText(ingredient), reason: estimate.reason, essential: true, addedToCartByDefault: true }, note: 'Onzeker: staat in je mandje tot je aangeeft dat je het nog hebt.' };
  }
  return { ...base, buy: true, question: null, note: '' };
}

/** Coca-Cola Zero plus two rotating, low-sugar drinks; skips drinks that are still in stock. */
export function planDrinks(items: InventoryItem[], lookup: IngredientLookup, today: string, previousCycles: Pick<PlanningCycle, 'drinks' | 'startDate'>[]) {
  const chosen: string[] = [];
  const cola = lookup(FIXED_DRINK_ID);
  if (cola && estimateStatus(inventoryItem(items, FIXED_DRINK_ID), cola, today).status !== 'present') chosen.push(FIXED_DRINK_ID);
  const recent = previousCycles.slice(-2).flatMap((cycle) => cycle.drinks);
  const recency = (id: string) => {
    const index = [...previousCycles].reverse().findIndex((cycle) => cycle.drinks.includes(id));
    return index === -1 ? 99 : index;
  };
  const options = DRINK_OPTION_IDS
    .filter((id) => {
      const ingredient = lookup(id);
      if (!ingredient) return false;
      const status = estimateStatus(inventoryItem(items, id), ingredient, today).status;
      return status !== 'present' && status !== 'probably_present';
    })
    .sort((a, b) => Number(recent.includes(a)) - Number(recent.includes(b)) || recency(b) - recency(a) || DRINK_OPTION_IDS.indexOf(a as typeof DRINK_OPTION_IDS[number]) - DRINK_OPTION_IDS.indexOf(b as typeof DRINK_OPTION_IDS[number]));
  // Prefer one cold drink and one tea (or another type) for variety.
  const unitOf = (id: string) => lookup(id)?.unit ?? 'ml';
  const first = options[0];
  const second = first ? options.find((id) => id !== first && unitOf(id) !== unitOf(first)) ?? options.find((id) => id !== first) : undefined;
  for (const id of [first, second]) if (id && !chosen.includes(id)) chosen.push(id);
  return chosen;
}

export function drinkRequirement(id: string, lookup: IngredientLookup): IngredientRequirement | null {
  const ingredient = lookup(id);
  if (!ingredient) return null;
  const amount = DRINK_AMOUNTS[id] ?? 1000;
  return { ingredientId: id, name: ingredient.name, unit: ingredient.unit, amount, pantryAmount: 0, netAmount: amount, staple: false, meals: [] };
}

export interface HouseholdDecision { itemId: string; add: boolean; question: StockDecision['question']; reason: string }

/** Household products are only added when they are probably running out; unknown items get one question. */
export function householdNeeds(items: InventoryItem[], lookup: IngredientLookup, today: string, answered: InventoryQuestion[]): HouseholdDecision[] {
  return HOUSEHOLD_ITEMS.flatMap(({ id }): HouseholdDecision[] => {
    const ingredient = lookup(id);
    if (!ingredient) return [];
    const item = inventoryItem(items, id);
    const recentAnswer = answered.find((question) => question.itemId === id && question.answeredAt && daysBetween(question.answeredAt.slice(0, 10), today) <= 2);
    if (recentAnswer) return [{ itemId: id, add: recentAnswer.answer !== 'yes', question: null, reason: recentAnswer.answer === 'yes' ? 'Je hebt nog genoeg.' : 'Je gaf aan dat het (bijna) op is.' }];
    const estimate = estimateStatus(item, ingredient, today);
    if (estimate.status === 'out' || (estimate.status === 'probably_out' && estimate.confidence !== 'low')) return [{ itemId: id, add: true, question: null, reason: estimate.reason }];
    if (estimate.status === 'probably_out') return [{ itemId: id, add: false, question: { itemId: id, text: questionText(ingredient), reason: estimate.reason, essential: false, addedToCartByDefault: false }, reason: 'Twijfel: we vragen het eerst.' }];
    if (estimate.status === 'unknown') return [{ itemId: id, add: false, question: null, reason: 'Nog onbekend; geef het aan in Voorraad.' }];
    return [{ itemId: id, add: false, question: null, reason: estimate.reason }];
  });
}

export function householdRequirement(id: string, lookup: IngredientLookup): IngredientRequirement | null {
  const ingredient = lookup(id);
  return ingredient ? { ingredientId: id, name: ingredient.name, unit: 'piece', amount: 1, pantryAmount: 0, netAmount: 1, staple: false, meals: [] } : null;
}

/** Records the products bought for a cycle as purchases (status "aanwezig" right after delivery). */
export function recordPurchases(items: InventoryItem[], purchases: Array<{ itemId: string; amount: number }>, lookup: IngredientLookup, at: string) {
  let next = items;
  for (const purchase of purchases) next = upsertInventory(next, purchase.itemId, lookup(purchase.itemId), 'purchase', at, { amount: purchase.amount, usedSince: 0 });
  return next;
}

/** Adds planned usage to items in stock so a jar slowly "runs out" in the estimate. */
export function recordUsage(items: InventoryItem[], usage: Array<{ itemId: string; amount: number }>, at: string) {
  return items.map((item) => {
    const used = usage.filter((entry) => entry.itemId === item.itemId).reduce((sum, entry) => sum + entry.amount, 0);
    return used ? { ...item, usedSince: (item.usedSince ?? 0) + used, updatedAt: at } : item;
  });
}
