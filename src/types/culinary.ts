import type { Cuisine, CookingMethod, FlavorProfile, MealSlot, NutrientsPer100 } from './project73';
import type { PicnicImageMetadata, PlannerImageMetadata } from './plannerImage';

export type CulinarySourceAccess = 'web_page' | 'video_metadata' | 'video_transcript' | 'search_result' | 'unknown';

export interface CulinaryDiscovery {
  recipeId: string;
  name: string;
  reason: string;
  score: number;
}

export interface CulinaryPremium {
  date: string;
  cents: number;
  name: string;
  recipeId: string;
  maxFoodDrinkCents: number;
}

export interface CulinaryRecipeView {
  /** Exact visual fingerprint computed from the full stored recipe by the server. */
  photoKey?: string | null;
  image?: string | null;
  imageMetadata?: PlannerImageMetadata | null;
  isFavorite?: boolean;
  slots?: MealSlot[];
  mainProtein?: string | null;
  id: string;
  name: string;
  cuisine: Cuisine | null;
  method: CookingMethod;
  flavors: FlavorProfile[];
  ingredients: Array<{ name: string; amount: number; unit: string }>;
  steps: string[];
  sourceUrl: string | null;
  sourceName: string | null;
  sourceAccess: CulinarySourceAccess;
  lastPlannedAt: string | null;
  lastEatenAt: string | null;
  estimatedCostCents: number | null;
  costVerifiedAt: string | null;
  nutrition: { kcal: number; protein: number; fiber: number };
  minutes: number;
  difficulty: 'quick' | 'normal' | 'adventurous';
  rating: 'liked' | 'neutral' | 'disliked' | null;
}

export interface CulinaryProductView {
  imageUrl?: string | null;
  imageMetadata?: PicnicImageMetadata | null;
  productId: string;
  name: string;
  category: string | null;
  priceCents: number | null;
  packageSize: string | null;
  verifiedAt: string | null;
  promoLabel: string | null;
  unavailable: boolean | null;
  nutrition?: NutrientsPer100 | null;
  alternatives: Array<{ productId: string; name: string; priceCents: number | null; packageSize: string | null }>;
  seasonal: { value: boolean; evidence: string; observedAt: string } | null;
  special: { value: boolean; evidence: string; observedAt: string } | null;
  readyMeal: { value: boolean; evidence: string; observedAt: string } | null;
  mealKit?: { value: boolean; evidence: string; observedAt: string } | null;
}

export interface RepertoireReport {
  days: 30;
  meals: number;
  cuisines: number;
  methods: number;
  flavors: number;
  mainIngredients: number;
  vegetables: number;
  sauces: number;
  repeatedDishes: number;
  common: Array<{ dimension: 'dish' | 'ingredient' | 'vegetable' | 'sauce' | 'method' | 'cuisine' | 'flavor'; label: string; count: number }>;
}

export interface CulinaryStatus {
  recipeCount: number;
  recipeNextOffset: number | null;
  productCount: number;
  recipes: CulinaryRecipeView[];
  products: CulinaryProductView[];
  repertoire: RepertoireReport;
  currentDiscovery: CulinaryDiscovery | null;
  premium: CulinaryPremium | null;
}

export interface CulinaryRecipePage {
  recipes: CulinaryRecipeView[];
  nextOffset: number | null;
  total: number;
}
