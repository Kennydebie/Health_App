import type { CookingMethod, IngredientUnit, NutritionTotals, Recipe } from './project73';
import type { DeliverySlotView } from './shopping';

export type InventoryStatus = 'present' | 'probably_present' | 'probably_empty' | 'empty' | 'unknown';
export type InventoryLocation = 'fridge' | 'freezer' | 'cupboard' | 'spices' | 'drinks' | 'household';
export type PurchaseCategory = 'food' | 'drink' | 'household';
export interface InventoryRecord {
  id: string; ingredientId: string; name: string; location: InventoryLocation;
  status: InventoryStatus; amount: number | null; unit: IngredientUnit;
  confirmedAt: string | null; purchasedAt: string | null; openedAt: string | null;
  useBy: string | null; typicalUseDays: number | null; tracked: boolean;
  updatedAt: string; source: 'manual' | 'purchase' | 'estimate';
}
export interface InventoryEvent {
  id: string; ingredientId: string; at: string; kind: 'purchase' | 'consume' | 'confirm' | 'discard';
  amount: number | null; unit: IngredientUnit; sourceId?: string;
}
export interface InventoryQuestion { ingredientId: string; name: string; reason: string; location: InventoryLocation; requiredAmount?: number; unit?: IngredientUnit }
export interface FreezerMeal {
  id: string; recipeId: string; name: string; portionsRemaining: number;
  preparedAt: string; frozenAt: string; recommendedUseBy: string;
  lastConfirmedAt: string; status: 'available' | 'used' | 'discarded' | 'uncertain';
  updatedAt: string;
}
export interface MealMemory {
  id: string; mealId: string; recipeId: string; name: string; plannedDate: string;
  eatenAt: string | null; mainIngredientIds: string[]; cuisine: string;
  method: CookingMethod; flavorProfile: string[]; nutrition: NutritionTotals;
  totalMinutes: number; sourceUrl: string | null;
  status: 'planned' | 'eaten' | 'skipped' | 'replaced';
  feedback: 'liked' | 'repeat' | 'disliked' | null; chosenAgain: boolean; updatedAt: string;
}
export interface CycleFeedback {
  id: string; cycleStart: string; portions: 'too_much' | 'enough' | 'too_little' | null;
  recipeRatings: Array<{ recipeId: string; rating: 'liked' | 'repeat' | 'disliked' }>;
  leftovers: boolean | null; updatedAt: string;
}
export interface TasteProfile {
  favorites: string[]; lessPreferred: string[]; preferredCuisines: string[];
  noveltyTarget: number; cooldownDays: number; updatedAt: string;
}
export interface FoodPlannerSettings {
  enabled: boolean; anchorDate: string; cycleDays: 3; timezone: 'Europe/Amsterdam';
  foodBudgetCents: number; autoFillCart: boolean; onlineDiscovery: boolean;
  eveningStartHour: number; eveningEndHour: number; weeklyFlexibleMeals: number;
  cokeZeroPerCycle: number; rotatingDrinksPerCycle: number;
  profileConfigured: boolean; updatedAt: string;
}
export type CyclePhase = 'planning' | 'inventory_questions' | 'pricing' | 'budget_review' | 'cart_sync' | 'delivery_proposed' | 'completed' | 'awaiting_connection' | 'failed';
export interface PlannerCycle {
  id: string; cycleStart: string; cycleEnd: string; nextCycleDate: string;
  mealPlanId: string | null; shoppingPlanId: string | null; phase: CyclePhase;
  foodDrinkCostCents: number | null; householdCostCents: number | null; totalCostCents: number | null;
  deliveryFeeCents: number | null; depositsCents: number | null;
  proposedSlot: DeliverySlotView | null; slotAlternatives: DeliverySlotView[];
  approvedSlotId: string | null; deliveryDate: string | null;
  questions: InventoryQuestion[]; warnings: string[];
  discovery: 'online' | 'curated' | 'unavailable';
  optimizationAttempts?: number;
  picnicSource?: 'picnic' | 'demo';
  cartSyncedAt?: string | null;
  updatedAt: string;
}
export interface FoodPlannerState {
  version: 1; settings: FoodPlannerSettings; taste: TasteProfile;
  inventory: InventoryRecord[]; inventoryEvents: InventoryEvent[];
  freezer: FreezerMeal[]; history: MealMemory[]; feedback: CycleFeedback[];
  cycles: PlannerCycle[];
}
export interface RecipeSource { url: string; title: string; author: string | null; retrievedAt: string; adapted: boolean }
export interface RecipeMetadata {
  cuisine: string; flavorProfile: string[]; family: string;
  source: RecipeSource | null; novelty: 'familiar' | 'discovery';
}
export interface DiscoveredRecipes { recipes: Recipe[]; source: 'online' | 'curated' | 'unavailable'; warnings: string[] }
