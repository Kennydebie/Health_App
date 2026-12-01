/**
 * AI Food Planner: three-day planning cycles, meal history, inventory, freezer, feedback and
 * preference learning. Stored in the account payload (AppData.foodPlanner, schema v14) so it syncs,
 * merges and backs up like the rest of the data. Picnic credentials, carts and orders stay server-only.
 */
import type { Cuisine, FlavorProfile, CookingMethod, MealSlot, NutritionTotals } from './project73';
import type { ResearchSettings } from './research';
import type { CulinaryDiscovery, CulinaryPremium } from './culinary';

export type InventoryLocation = 'koelkast' | 'vriezer' | 'kast' | 'kruiden' | 'dranken' | 'huishouden';
export type InventoryStatus = 'present' | 'probably_present' | 'probably_out' | 'out' | 'unknown';
export const INVENTORY_STATUS_LABELS: Record<InventoryStatus, string> = {
  present: 'Aanwezig',
  probably_present: 'Waarschijnlijk aanwezig',
  probably_out: 'Waarschijnlijk op',
  out: 'Op',
  unknown: 'Onbekend',
};

export type InventoryEvidence = 'purchase' | 'user_confirmed' | 'user_low' | 'user_out' | 'initial_setup' | 'consumed_by_recipe';

export interface InventoryItem {
  /** Ingredient, drink, spice or household product id from the catalogue. */
  itemId: string;
  location: InventoryLocation;
  /** Last explicit observation; drives the status estimate. */
  lastEvidence: InventoryEvidence;
  lastEvidenceAt: string;
  /** Purchase date of the newest package, if known. */
  purchasedAt?: string;
  /** Amount bought or confirmed, in the catalogue unit (g, ml or pieces). */
  amount?: number;
  /** Amount used by planned recipes since the last observation (estimate). */
  usedSince?: number;
  updatedAt: string;
}

export type QuestionAnswer = 'yes' | 'low' | 'no';
export interface InventoryQuestion {
  id: string;
  itemId: string;
  /** Short Dutch question, e.g. "Heb je nog melk?" */
  text: string;
  reason: string;
  /** Essential ingredients are added to the cart until you say you have them (safe default). */
  essential: boolean;
  addedToCartByDefault: boolean;
  cycleStart: string;
  createdAt: string;
  answer?: QuestionAnswer;
  answeredAt?: string;
}

export type FreezerStatus = 'frozen' | 'planned' | 'eaten' | 'discarded';
export interface FreezerPortion {
  id: string;
  recipeId: string;
  name: string;
  portions: number;
  preparedOn: string;
  frozenOn: string;
  /** Recommended latest eating date (conservative). */
  useBy: string;
  status: FreezerStatus;
  /** When the user last confirmed it is still in the freezer. */
  confirmedAt: string;
  plannedMealId?: string;
  updatedAt: string;
}

export type MealOutcome = 'planned' | 'eaten' | 'skipped' | 'replaced' | 'frozen' | 'discarded';
export interface MealHistoryEntry {
  id: string;
  mealId: string;
  cycleStart: string | null;
  recipeId: string;
  name: string;
  slot: MealSlot;
  plannedFor: string;
  eatenOn?: string;
  mainIngredients: string[];
  cuisine: Cuisine | null;
  method: CookingMethod;
  flavors: FlavorProfile[];
  servings?: number;
  nutrition: Pick<NutritionTotals, 'kcal' | 'protein'>;
  totalMinutes: number;
  source: { kind: 'builtin' | 'custom' | 'ai' | 'web'; url?: string; name?: string };
  /** Whether the recipe was new to the user when planned. */
  wasNew: boolean;
  outcome: MealOutcome;
  /** Chosen again by the user (e.g. via "Kies zelf" or "opnieuw"). */
  chosenAgain?: boolean;
  replacedBy?: string;
  rating?: 'liked' | 'neutral' | 'disliked';
  updatedAt: string;
}

export type PortionFeedback = 'too_little' | 'enough' | 'too_much';
export interface CycleFeedback {
  id: string;
  cycleStart: string;
  createdAt: string;
  portions?: PortionFeedback;
  liked: string[];
  again: string[];
  notAgain: string[];
  /** Recipe ids with leftovers in the fridge. */
  leftovers: string[];
  /** Inventory item ids that ran out. */
  outOfStock: string[];
}

export type ImplicitSignalKind = 'meal_replaced' | 'meal_chosen_again' | 'meal_skipped' | 'cart_item_removed' | 'cart_item_added_manually' | 'purchase_differs';
export interface ImplicitSignal {
  id: string;
  kind: ImplicitSignalKind;
  at: string;
  recipeId?: string;
  itemId?: string;
  productName?: string;
  cycleStart?: string;
}

export interface TasteProfile {
  favoriteIngredients: string[];
  /** Explicit dislikes from the user (styles such as noodles or Chinese takeaway). */
  dislikedStyles: string[];
  preferredCuisines: Cuisine[];
  /** Learned scores (-1 … +1). Updated slowly so one change never becomes a permanent dislike. */
  recipeScores: Record<string, number>;
  ingredientScores: Record<string, number>;
  cuisineScores: Partial<Record<Cuisine, number>>;
  /** Recipes the user explicitly said they do not want again. */
  blockedRecipeIds: string[];
  /** Portion multiplier learned from "te weinig / te veel" feedback (0.85 … 1.15). */
  portionFactor: number;
  updatedAt: string;
}

export interface FoodPlannerSettings {
  /** First cycle start (Europe/Amsterdam calendar date). */
  firstCycleDate: string;
  cycleLengthDays: number;
  timeZone: 'Europe/Amsterdam';
  /** Food + drinks budget per cycle; household products are excluded. */
  foodBudgetCents: number;
  /** Days before a (nearly) identical dish may return. */
  cooldownDays: number;
  /** Target share of new dishes, judged over several cycles. */
  noveltyTarget: number;
  quickDinnerMaxMinutes: number;
  minQuickDinnersPerCycle: number;
  maxAdventurousDinnersPerCycle: number;
  /** Rice is fine, in moderation. */
  maxRiceMealsPerCycle: number;
  treatMealsPerWeek: number;
  autoPlan: boolean;
  /** Fill the Picnic cart automatically after planning (never orders or pays). */
  autoCart: boolean;
  preferEveningDelivery: boolean;
  /** Slots that start at or after this hour (local time) count as evening. */
  eveningStartHour: number;
  /** Search online for new recipes when an AI provider with web search is configured. */
  onlineRecipeSearch: boolean;
  startWeightKg: number;
  goalWeightKg: number;
}

export interface BudgetSummary {
  foodCents: number;
  drinksCents: number;
  /** foodCents + drinksCents; compared with the budget. */
  foodAndDrinksCents: number;
  householdCents: number;
  /** Delivery or service fees reported by Picnic's cart; null when the connector does not report them. */
  deliveryFeeCents: number | null;
  depositCents: number | null;
  totalCents: number;
  budgetCents: number;
  overBudgetCents: number;
  /** Estimated share of the food cost eaten within this cycle (rest stays in stock). */
  consumedFoodCents: number;
  source: 'picnic' | 'demo';
}

export interface DeliveryProposal {
  slotId: string;
  windowStart: string;
  windowEnd: string;
  isEvening: boolean;
  /** Date (Amsterdam) from which the groceries can be used in meals. */
  usableFrom: string;
  reason: string;
  alternatives: Array<{ slotId: string; windowStart: string; windowEnd: string; isEvening: boolean }>;
  /** The user approved this slot; only then the app selects it at Picnic. */
  approved: boolean;
  approvedAt?: string;
  source: 'picnic' | 'demo';
}

export type CycleStatus = 'planned' | 'cart_ready' | 'cart_partial' | 'needs_attention' | 'ordered' | 'completed';
export interface PlanningCycle {
  culinaryDiscovery?: CulinaryDiscovery;
  culinaryPremium?: CulinaryPremium;
  /** = startDate; one cycle per start date (idempotency). */
  id: string;
  startDate: string;
  endDate: string;
  mealPlanId: string;
  status: CycleStatus;
  createdAt: string;
  updatedAt: string;
  trigger: 'scheduled' | 'manual' | 'app_open';
  drinks: string[];
  household: string[];
  /** Spices/basics added because they are needed and probably out. */
  staples: string[];
  shoppingPlanId?: string;
  budget?: BudgetSummary;
  delivery?: DeliveryProposal | null;
  deliveryNote?: string;
  cartSyncedAt?: string;
  /** Set when the menu changes after planning ("Vervang gerecht"); the cart is stale until the next sync. */
  cartStaleAt?: string;
  cartNote?: string;
  /** First day of meals for this cycle (after the delivery). */
  mealWindowStart: string;
  /** Inventory updated with what was bought for this cycle. */
  purchasesRecorded?: boolean;
  /** Unanswered stock questions raised for this cycle. */
  questionIds: string[];
  noveltyShare: number;
  discovery: { searched: boolean; provider: string | null; found: number; note: string };
  notes: string[];
  feedbackId?: string;
  researchId?: string;
  uniqueMealShare?: number;
  nutritionWarnings?: string[];
}

export interface PlanningRunLog {
  at: string;
  cycleStart: string;
  trigger: PlanningCycle['trigger'];
  outcome: 'created' | 'skipped_duplicate' | 'skipped_not_due' | 'failed';
  message: string;
}

export interface FoodPlannerState {
  version: 1;
  settings: FoodPlannerSettings;
  taste: TasteProfile;
  cycles: PlanningCycle[];
  history: MealHistoryEntry[];
  inventory: InventoryItem[];
  questions: InventoryQuestion[];
  freezer: FreezerPortion[];
  feedback: CycleFeedback[];
  signals: ImplicitSignal[];
  /** Spices and basics setup done ("ik heb de meeste standaardkruiden"). */
  staplesSetupDone: boolean;
  runs: PlanningRunLog[];
  /** Picnic order ids already booked into the inventory (import is idempotent). */
  importedPurchaseIds: string[];
  researchSettings: ResearchSettings;
}
