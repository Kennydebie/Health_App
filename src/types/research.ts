import type { CulinaryDiscovery, CulinaryPremium, CulinarySourceAccess } from './culinary';

export interface ResearchSettings {
  enabled: boolean;
  intervalDays: 2 | 3;
  localHour: number;
  researchModel: string;
  synthesisModel: string;
  searchRounds: number;
  maxApiCalls: number;
  maxWebSearchCalls: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  maxSeconds: number;
  perRoundBudgetMicrousd: number;
  monthlyBudgetMicrousd: number;
  maxCandidateRecipes: number;
  maxCandidatePlans: number;
  maxPricedPlans: number;
  updatedAt: string;
}
export type ResearchPhase = 'claimed' | 'researching' | 'synthesizing' | 'comparing' | 'pricing' | 'winner_committed' | 'cart_sync' | 'completed' | 'blocked' | 'failed';
export type ResearchStatus = 'running' | 'completed' | 'blocked' | 'failed';
export interface ResearchSource { url: string; title: string; retrievedAt: string; searchCallId: string; access?: CulinarySourceAccess }
export interface ResearchApiCall {
  id: string; stage: string; model: string; startedAt: string; durationMs: number;
  status: 'completed' | 'failed' | 'incomplete' | 'refused'; responseId: string | null;
  inputTokens: number | null; cachedInputTokens: number | null; outputTokens: number | null;
  reasoningTokens: number | null; webSearchCalls: number;
  estimatedCostMicrousd: number; uncertainCost: boolean; errorCode: string | null;
}
export interface ResearchCandidateScore {
  id: string; score: number; eligible: boolean;
  nutrition: number; variety: number; preference: number; convenience: number;
  foodDrinkCostCents: number | null; householdCostCents: number | null;
  unavailableCount: number; pricedAt: string | null;
  priceSource?: 'picnic' | 'demo';
  recipeIds: string[]; mealNames: string[]; warnings: string[];
  discovery?: CulinaryDiscovery;
}
export interface ResearchRoundSummary {
  id: string; cycleStart: string; dueSlot: string;
  trigger: 'scheduled' | 'manual' | 'app_open';
  startedAt: string; updatedAt: string; finishedAt: string | null;
  status: ResearchStatus; phase: ResearchPhase;
  settings: ResearchSettings;
  reservedCostMicrousd: number; actualCostMicrousd: number;
  uncertainCost: boolean;
  calls: ResearchApiCall[]; sources: ResearchSource[];
  recipesConsidered: number; recipesAccepted: number;
  candidates: ResearchCandidateScore[]; selectedCandidateId: string | null;
  selectedMealPlanId: string | null; selectedRecipeIds: string[];
  limitReason: string | null; notes: string[];
  /** Durable winner is saved before cart changes; retries resume the same plan. */
  shoppingPlanId?: string;
  cartAttempts?: number;
  archivedRecipes?: number;
  culinaryPremium?: CulinaryPremium;
}
